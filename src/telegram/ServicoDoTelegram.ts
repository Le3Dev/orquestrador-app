import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { ArquivosGerados, MarcaDosArquivos } from "./ArquivosGerados";
import { AssistenteDoTelegram, ResultadoDoAssistente } from "./AssistenteDoTelegram";
import { CanalDoCelular } from "./CanalDoCelular";
import { ErroDoTelegram } from "./ErroDoTelegram";
import {
  ArquivoDeVozDoTelegram,
  AtualizacaoDoTelegram,
  ErroDaBotApi,
  FachadaDaBotApiDoTelegram,
  FORMATO_DO_TOKEN,
  MensagemDoTelegram,
  TAMANHO_MAXIMO_DA_MENSAGEM,
  TAMANHO_MAXIMO_DO_DOCUMENTO,
  TAMANHO_MAXIMO_DO_DOWNLOAD,
  ToqueNoBotaoDoTelegram,
  UsuarioDoTelegram,
} from "./FachadaDaBotApiDoTelegram";
import { FilaDeTranscricoes } from "./FilaDeTranscricoes";
import { dividirMensagem, TEXTOS } from "./MensagensDoTelegram";
import { RepositorioDoVinculoDoTelegram } from "./RepositorioDoVinculoDoTelegram";
import { VinculoDoTelegram } from "./VinculoDoTelegram";

/** O que a tela mostra (espelhado em `web/src/shared/api/telegram.ts`). Nunca leva o token. */
export interface EstadoDoTelegram {
  situacao: "desconectado" | "aguardando-pareamento" | "conectado" | "erro";
  nomeDoBot?: string;
  linkDePareamento?: string;
  codigo?: string;
  contaVinculada?: string;
  erro?: string;
}

/** O que o serviço usa da fachada: os testes trocam por um bot falso. */
export type BotApiDoTelegram = Pick<
  FachadaDaBotApiDoTelegram,
  | "definirToken"
  | "obterBot"
  | "removerWebhook"
  | "enviarMensagem"
  | "removerBotoes"
  | "responderToque"
  | "avisarDigitando"
  | "enviarDocumento"
  | "baixarArquivo"
>;

export interface DependenciasDoServicoDoTelegram {
  repositorio: RepositorioDoVinculoDoTelegram;
  bot: BotApiDoTelegram;
  assistente: AssistenteDoTelegram;
  arquivos: ArquivosGerados;
  transcricoes: FilaDeTranscricoes;
  /** Padrão: 16 bytes aleatórios em base64url (22 caracteres, aceitos no `start` do Telegram). */
  gerarCodigo?: () => string;
  agora?: () => Date;
  /** Padrão: `fs.readFile`. */
  lerArquivo?: (caminho: string) => Promise<Uint8Array>;
  /** De quanto em quanto tempo renovar o "digitando…" (dura ~5 s no Telegram). 0 desliga. Padrão: 4 s. */
  intervaloDoDigitandoEmMs?: number;
}

/** Uma mensagem de texto da pessoa vinculada, como os interceptadores a recebem. */
export interface MensagemRecebidaDoTelegram {
  /** Identidade da mensagem no Telegram ("chat/mensagem"). */
  id: string;
  texto: string;
  autor: string;
}

/**
 * Ponto de extensão: olha a mensagem antes de ela virar pedido ao Assistente
 * (por exemplo, a palavra-chave de uma automação). Devolve a resposta à pessoa
 * quando a mensagem foi consumida; `null` deixa a mensagem seguir como pedido.
 */
export type InterceptadorDeMensagens = (mensagem: MensagemRecebidaDoTelegram) => Promise<string | null>;

/** Áudios mais longos que isso pedem texto: a transcrição local seria lenta demais. */
export const DURACAO_MAXIMA_DO_AUDIO_EM_S = 5 * 60;

const ACAO_DO_PLANO = /^plano:(aprovar|cancelar):(\d{1,9})$/;
/** Espaço para "Este é o plano. Posso fazer?" na última parte do plano. */
const FOLGA_DO_PLANO = 80;

interface PlanoPendente {
  numero: number;
  chatId: number;
  orquestradorId: string;
  mensagemId: number | null;
}

function descrever(erro: unknown): string {
  return erro instanceof Error ? `${erro.name}: ${erro.message}` : String(erro);
}

function nomeDaPessoa(usuario: UsuarioDoTelegram | undefined, reserva: string): string {
  if (usuario === undefined) return reserva;
  const nome = [usuario.first_name, usuario.last_name].filter((parte) => parte !== undefined && parte !== "").join(" ");
  if (usuario.username !== undefined && usuario.username !== "") {
    return nome === "" ? `@${usuario.username}` : `${nome} (@${usuario.username})`;
  }
  return nome === "" ? reserva : nome;
}

/**
 * Casos de uso dos pedidos pelo Telegram: conectar o bot da pessoa (token
 * cifrado, pareamento por código de uso único), receber as mensagens que a
 * `VigiaDoTelegram` busca, levar cada pedido ao Assistente (um Orquestrador),
 * pedir a decisão dos planos por botões e devolver a resposta e os arquivos.
 *
 * Os pedidos de uma pessoa são atendidos um de cada vez, na ordem em que
 * chegaram. O plano que espera decisão e a fila vivem só na memória.
 */
export class ServicoDoTelegram implements CanalDoCelular {
  readonly nome = "Telegram";

  private vinculo: VinculoDoTelegram | null;
  private erro: string | null = null;
  /** O token não pôde ser lido ou o Telegram passou a recusá-lo: a vigia para até a pessoa colar outro. */
  private semToken = false;
  private planoPendente: PlanoPendente | null = null;
  private numeroDoPlano = 0;
  private fila: Promise<void> = Promise.resolve();
  private controlador = new AbortController();
  private readonly ouvintes = new Set<() => void>();
  private readonly interceptadores = new Set<InterceptadorDeMensagens>();

  private readonly gerarCodigo: () => string;
  private readonly agora: () => Date;
  private readonly lerArquivo: (caminho: string) => Promise<Uint8Array>;
  private readonly intervaloDoDigitando: number;

  constructor(private readonly dependencias: DependenciasDoServicoDoTelegram) {
    this.gerarCodigo = dependencias.gerarCodigo ?? (() => randomBytes(16).toString("base64url"));
    this.agora = dependencias.agora ?? (() => new Date());
    this.lerArquivo = dependencias.lerArquivo ?? ((caminho) => readFile(caminho));
    this.intervaloDoDigitando = dependencias.intervaloDoDigitandoEmMs ?? 4_000;
    this.vinculo = dependencias.repositorio.buscar();
    const token = this.vinculo === null ? null : dependencias.repositorio.lerToken();
    if (this.vinculo !== null && token === null) {
      this.erro = "Não foi possível ler o token guardado do bot. Cole o token de novo.";
      this.semToken = true;
    }
    dependencias.bot.definirToken(token);
  }

  // ---------------------------------------------------------------- conexão

  estado(): EstadoDoTelegram {
    const vinculo = this.vinculo;
    if (vinculo === null) {
      return { situacao: "desconectado" };
    }
    const nomeDoBot = `@${vinculo.dados.bot.usuario}`;
    if (this.erro !== null) {
      return { situacao: "erro", nomeDoBot, erro: this.erro };
    }
    const chat = vinculo.dados.chat;
    if (chat !== null) {
      return { situacao: "conectado", nomeDoBot, contaVinculada: chat.nome };
    }
    const agora = this.agora();
    const codigo = vinculo.codigoValido(agora);
    const link = vinculo.linkDePareamento(agora);
    return {
      situacao: "aguardando-pareamento",
      nomeDoBot,
      ...(codigo === null ? {} : { codigo }),
      ...(link === null ? {} : { linkDePareamento: link }),
    };
  }

  /** Há um bot com token: a vigia deve buscar as mensagens. */
  temBot(): boolean {
    return this.vinculo !== null && !this.semToken;
  }

  /** O `offset` do próximo getUpdates. */
  deslocamento(): number {
    return (this.vinculo?.ultimaAtualizacao ?? 0) + 1;
  }

  /** Avisado quando o bot muda (token salvo ou desconectado): a vigia recomeça. */
  aoMudarConexao(ouvinte: () => void): () => void {
    this.ouvintes.add(ouvinte);
    return () => this.ouvintes.delete(ouvinte);
  }

  /** Registra um interceptador das mensagens de texto. Devolve a função que o tira. */
  aoReceberMensagem(interceptador: InterceptadorDeMensagens): () => void {
    this.interceptadores.add(interceptador);
    return () => this.interceptadores.delete(interceptador);
  }

  async salvarToken(tokenInformado: string): Promise<EstadoDoTelegram> {
    const token = tokenInformado.trim();
    if (!FORMATO_DO_TOKEN.test(token)) {
      throw new ErroDoTelegram(
        "dados_invalidos",
        "Esse token não parece com o que o @BotFather entrega. Copie de novo a linha inteira (números, dois-pontos e letras).",
      );
    }
    const { bot } = this.dependencias;
    let dadosDoBot;
    try {
      dadosDoBot = await bot.obterBot(token);
      await bot.removerWebhook(token);
    } catch (erro) {
      throw this.traduzirFalhaDaConexao(erro);
    }
    if (dadosDoBot.usuario === "") {
      throw new ErroDoTelegram("token_recusado", "Esse token não é de um bot do Telegram. Gere um no @BotFather.");
    }

    const anterior = this.vinculo;
    const mesmoBot = anterior !== null && anterior.dados.bot.id === dadosDoBot.id;
    const vinculo = mesmoBot
      ? VinculoDoTelegram.reconstituir({ ...anterior.dados, bot: dadosDoBot })
      : VinculoDoTelegram.novo(dadosDoBot, this.gerarCodigo(), this.agora());
    if (mesmoBot && vinculo.chatVinculado === null) {
      vinculo.gerarCodigo(this.gerarCodigo(), this.agora());
    }
    if (!mesmoBot) {
      this.reiniciarAtendimento();
    }
    try {
      await this.dependencias.repositorio.salvar(vinculo, token);
    } catch (erro) {
      console.error("[telegram] Falha ao gravar o vínculo do Telegram:", descrever(erro));
      throw new Error("Não foi possível guardar o token do bot. Confira o espaço em disco e tente de novo.");
    }
    this.vinculo = vinculo;
    this.erro = null;
    this.semToken = false;
    bot.definirToken(token);
    this.avisarMudanca();
    return this.estado();
  }

  async gerarNovoCodigo(): Promise<EstadoDoTelegram> {
    const vinculo = this.exigirVinculo();
    if (vinculo.chatVinculado !== null) {
      throw new ErroDoTelegram("dados_invalidos", "O Telegram já está conectado a uma conversa. Desconecte para parear outra.");
    }
    vinculo.gerarCodigo(this.gerarCodigo(), this.agora());
    await this.salvar();
    return this.estado();
  }

  async desconectar(): Promise<void> {
    this.vinculo = null;
    this.erro = null;
    this.semToken = false;
    this.reiniciarAtendimento();
    this.dependencias.bot.definirToken(null);
    try {
      await this.dependencias.repositorio.remover();
    } catch (erro) {
      console.error("[telegram] Falha ao apagar o vínculo do Telegram:", descrever(erro));
      throw new Error("Não foi possível apagar os dados do Telegram. Tente de novo.");
    }
    this.avisarMudanca();
  }

  /** A vigia conta como foi a última busca: `null` limpa o erro. Só erros que pedem ação da pessoa. */
  registrarFalhaDaBusca(erro: ErroDaBotApi | null): void {
    if (erro === null) {
      if (!this.semToken) this.erro = null;
      return;
    }
    if (erro.tipo === "token_recusado") {
      this.semToken = true;
      this.erro = "O Telegram deixou de aceitar o token do bot (ele pode ter sido trocado no @BotFather). Cole o token novo.";
    } else if (erro.tipo === "conflito") {
      this.erro = "Outro programa está lendo as mensagens deste bot. Feche esse programa ou crie um bot só para o app.";
    }
  }

  /** Para os pedidos em andamento (o app está fechando). */
  encerrar(): void {
    this.controlador.abort();
  }

  /** Resolve quando a fila de pedidos esvazia (testes e encerramento). */
  aguardarPedidos(): Promise<void> {
    return this.fila;
  }

  // ---------------------------------------------------------- envio avulso

  /** Manda um texto e, se informado, um arquivo à conversa vinculada ("me avisar no Telegram"). */
  async enviarAoTelegram(texto: string, caminhoDoArquivo?: string): Promise<void> {
    const chatId = this.vinculo?.chatVinculado ?? null;
    if (chatId === null || this.erro !== null) {
      throw new ErroDoTelegram("nao_conectado", "Conecte o Telegram no app antes de mandar mensagens para o celular.");
    }
    const conteudo = texto.trim();
    if (conteudo === "" && (caminhoDoArquivo === undefined || caminhoDoArquivo.trim() === "")) {
      throw new ErroDoTelegram("dados_invalidos", "Escreva a mensagem ou escolha um arquivo para mandar.");
    }
    let arquivo: { nome: string; dados: Uint8Array } | null = null;
    if (caminhoDoArquivo !== undefined && caminhoDoArquivo.trim() !== "") {
      arquivo = await this.lerParaEnviar(caminhoDoArquivo.trim());
    }
    try {
      if (conteudo !== "") {
        await this.enviarTexto(chatId, conteudo);
      }
      if (arquivo !== null) {
        await this.dependencias.bot.enviarDocumento(chatId, arquivo.nome, arquivo.dados);
      }
    } catch (erro) {
      console.warn("[telegram] Falha ao mandar ao Telegram:", descrever(erro));
      throw new ErroDoTelegram("sem_conexao", "Não foi possível mandar ao Telegram agora. Confira a internet e tente de novo.");
    }
  }

  estaConectado(): boolean {
    return (this.vinculo?.chatVinculado ?? null) !== null && this.erro === null;
  }

  enviarAoCelular(texto: string, caminhoDoArquivo?: string): Promise<void> {
    return this.enviarAoTelegram(texto, caminhoDoArquivo);
  }

  // ------------------------------------------------------------ recebimento

  /**
   * As novidades de um getUpdates. Cada `update_id` é registrado (e gravado)
   * antes de ser tratado: um reenvio do Telegram, ou a mesma leva depois de
   * reiniciar, não repete o pedido.
   */
  async receber(atualizacoes: readonly AtualizacaoDoTelegram[]): Promise<void> {
    const ordenadas = [...atualizacoes].sort((a, b) => a.update_id - b.update_id);
    for (const atualizacao of ordenadas) {
      const vinculo = this.vinculo;
      if (vinculo === null) return;
      if (!vinculo.registrarAtualizacao(atualizacao.update_id)) continue;
      await this.salvar();
      try {
        if (atualizacao.callback_query !== undefined) {
          await this.tratarToque(vinculo, atualizacao.callback_query);
        } else if (atualizacao.message !== undefined) {
          await this.tratarMensagem(vinculo, atualizacao.message);
        }
      } catch (erro) {
        console.warn(`[telegram] Falha ao tratar a atualização ${atualizacao.update_id}:`, descrever(erro));
      }
    }
  }

  private async tratarMensagem(vinculo: VinculoDoTelegram, mensagem: MensagemDoTelegram): Promise<void> {
    const chatId = mensagem.chat.id;
    const texto = mensagem.text?.trim() ?? "";
    const { bot } = this.dependencias;

    if (mensagem.chat.type !== "private") {
      await bot.enviarMensagem(chatId, TEXTOS.naoAutorizado);
      return;
    }

    const inicio = /^\/start(?:@\w+)?(?:\s+(\S+))?$/.exec(texto);
    if (inicio !== null) {
      await this.parear(vinculo, mensagem, inicio[1] ?? "");
      return;
    }
    if (vinculo.chatVinculado === null) {
      await bot.enviarMensagem(chatId, TEXTOS.semPareamento);
      return;
    }
    if (!vinculo.atende(chatId)) {
      await bot.enviarMensagem(chatId, TEXTOS.naoAutorizado);
      return;
    }

    const voz = mensagem.voice ?? mensagem.audio;
    if (voz !== undefined) {
      this.enfileirar(() => this.atenderVoz(chatId, voz));
      return;
    }
    if (texto === "") {
      await bot.enviarMensagem(chatId, TEXTOS.soTextoEVoz);
      return;
    }
    if (await this.interceptar(mensagem, texto)) {
      return;
    }
    this.enfileirar(() => this.atenderPedido(chatId, texto));
  }

  /** O primeiro interceptador que consome a mensagem responde por ela; falha de um não impede o pedido. */
  private async interceptar(mensagem: MensagemDoTelegram, texto: string): Promise<boolean> {
    const recebida: MensagemRecebidaDoTelegram = {
      id: `${mensagem.chat.id}/${mensagem.message_id}`,
      texto,
      autor: nomeDaPessoa(mensagem.from, `Conversa ${mensagem.chat.id}`),
    };
    for (const interceptador of this.interceptadores) {
      let resposta: string | null;
      try {
        resposta = await interceptador(recebida);
      } catch (erro) {
        console.warn("[telegram] Falha ao conferir a mensagem antes do pedido:", descrever(erro));
        continue;
      }
      if (resposta !== null) {
        await this.enviarTexto(mensagem.chat.id, resposta);
        return true;
      }
    }
    return false;
  }

  private async parear(vinculo: VinculoDoTelegram, mensagem: MensagemDoTelegram, codigo: string): Promise<void> {
    const chatId = mensagem.chat.id;
    const resultado = vinculo.parear(chatId, nomeDaPessoa(mensagem.from, `Conversa ${chatId}`), codigo, this.agora());
    const resposta: Record<typeof resultado, string> = {
      vinculado: TEXTOS.conectado,
      ja_vinculado: TEXTOS.jaConectado,
      outro_chat: TEXTOS.naoAutorizado,
      codigo_invalido: TEXTOS.codigoInvalido,
      codigo_expirado: TEXTOS.codigoExpirado,
    };
    if (resultado === "vinculado" || resultado === "codigo_expirado") {
      await this.salvar();
    }
    await this.dependencias.bot.enviarMensagem(chatId, resposta[resultado]);
  }

  private async tratarToque(vinculo: VinculoDoTelegram, toque: ToqueNoBotaoDoTelegram): Promise<void> {
    const { bot } = this.dependencias;
    const chatId = toque.message?.chat.id;
    if (chatId === undefined || !vinculo.atende(chatId)) {
      await bot.responderToque(toque.id, TEXTOS.naoAutorizado);
      return;
    }
    const acao = ACAO_DO_PLANO.exec(toque.data ?? "");
    const plano = this.planoPendente;
    if (acao === null || plano === null || Number(acao[2]) !== plano.numero) {
      await bot.responderToque(toque.id, TEXTOS.planoJaDecidido);
      return;
    }
    this.planoPendente = null;
    await bot.responderToque(toque.id);
    await this.tirarBotoes(plano);
    if (acao[1] === "aprovar") {
      this.enfileirar(() => this.executarPlano(plano));
    } else {
      this.enfileirar(() => this.cancelarPlano(plano));
    }
  }

  // ---------------------------------------------------------------- pedidos

  private enfileirar(tarefa: () => Promise<void>): void {
    this.fila = this.fila.then(tarefa).catch((erro: unknown) => {
      console.warn("[telegram] Falha num pedido do Telegram:", descrever(erro));
    });
  }

  private async atenderPedido(chatId: number, texto: string): Promise<void> {
    const sinal = this.controlador.signal;
    const parar = this.manterDigitando(chatId);
    try {
      await this.descartarPlanoPendente();
      await this.enviarTexto(chatId, TEXTOS.trabalhando);
      const id = await this.garantirAssistente();
      const marca = await this.dependencias.arquivos.marcar(id);
      const resultado = await this.dependencias.assistente.pedir(id, texto, sinal);
      if (sinal.aborted) return;
      await this.entregar(chatId, id, marca, resultado);
    } catch (erro) {
      if (sinal.aborted) return;
      console.warn("[telegram] Falha ao atender o pedido:", descrever(erro));
      await this.enviarTexto(chatId, TEXTOS.falhaGeral).catch(() => undefined);
    } finally {
      parar();
    }
  }

  private async atenderVoz(chatId: number, voz: ArquivoDeVozDoTelegram): Promise<void> {
    if ((voz.duration ?? 0) > DURACAO_MAXIMA_DO_AUDIO_EM_S || (voz.file_size ?? 0) > TAMANHO_MAXIMO_DO_DOWNLOAD) {
      await this.enviarTexto(chatId, TEXTOS.audioLongo);
      return;
    }
    const sinal = this.controlador.signal;
    const parar = this.manterDigitando(chatId);
    let texto: string | null = null;
    try {
      const conteudo = await this.dependencias.bot.baixarArquivo(voz.file_id, sinal);
      texto = await this.dependencias.transcricoes.transcrever(conteudo, voz.mime_type ?? "audio/ogg", sinal);
    } catch (erro) {
      if (sinal.aborted) return;
      console.warn("[telegram] Falha ao baixar o áudio:", descrever(erro));
    } finally {
      parar();
    }
    if (sinal.aborted) return;
    if (texto === null) {
      await this.enviarTexto(chatId, TEXTOS.audioIncompreensivel);
      return;
    }
    await this.enviarTexto(chatId, TEXTOS.entendi(texto));
    await this.atenderPedido(chatId, texto);
  }

  private async executarPlano(plano: PlanoPendente): Promise<void> {
    const sinal = this.controlador.signal;
    const parar = this.manterDigitando(plano.chatId);
    try {
      await this.enviarTexto(plano.chatId, TEXTOS.comecando);
      const marca = await this.dependencias.arquivos.marcar(plano.orquestradorId);
      const resultado = await this.dependencias.assistente.aprovarPlano(plano.orquestradorId, sinal);
      if (sinal.aborted) return;
      await this.entregar(plano.chatId, plano.orquestradorId, marca, resultado);
    } catch (erro) {
      if (sinal.aborted) return;
      console.warn("[telegram] Falha ao seguir com o plano:", descrever(erro));
      await this.enviarTexto(plano.chatId, TEXTOS.falhaGeral).catch(() => undefined);
    } finally {
      parar();
    }
  }

  private async cancelarPlano(plano: PlanoPendente): Promise<void> {
    try {
      await this.dependencias.assistente.descartarPlano(plano.orquestradorId);
    } catch (erro) {
      console.warn("[telegram] Falha ao descartar o plano:", descrever(erro));
    }
    await this.enviarTexto(plano.chatId, TEXTOS.cancelado);
  }

  /** Uma mensagem nova enquanto um plano espera decisão: o plano é descartado e vale o pedido novo. */
  private async descartarPlanoPendente(): Promise<void> {
    const plano = this.planoPendente;
    if (plano === null) return;
    this.planoPendente = null;
    await this.tirarBotoes(plano);
    try {
      await this.dependencias.assistente.descartarPlano(plano.orquestradorId);
    } catch (erro) {
      console.warn("[telegram] Falha ao descartar o plano anterior:", descrever(erro));
    }
  }

  private async entregar(chatId: number, orquestradorId: string, marca: MarcaDosArquivos, resultado: ResultadoDoAssistente): Promise<void> {
    switch (resultado.situacao) {
      case "concluido": {
        const partes = dividirMensagem(resultado.resposta);
        for (const parte of partes.length > 0 ? partes : [TEXTOS.pronto]) {
          await this.dependencias.bot.enviarMensagem(chatId, parte);
        }
        await this.enviarArquivosNovos(chatId, marca);
        return;
      }
      case "plano_para_aprovacao": {
        const numero = ++this.numeroDoPlano;
        const partes = dividirMensagem(resultado.plano, TAMANHO_MAXIMO_DA_MENSAGEM - FOLGA_DO_PLANO);
        const ultima = partes.pop();
        for (const parte of partes) {
          await this.dependencias.bot.enviarMensagem(chatId, parte);
        }
        const texto = ultima === undefined ? TEXTOS.planoProposto : `${ultima}\n\n${TEXTOS.planoProposto}`;
        const mensagemId = await this.dependencias.bot.enviarMensagem(chatId, texto, [
          { texto: "Pode fazer", acao: `plano:aprovar:${numero}` },
          { texto: "Cancelar", acao: `plano:cancelar:${numero}` },
        ]);
        this.planoPendente = { numero, chatId, orquestradorId, mensagemId };
        return;
      }
      default: {
        const motivo = resultado.motivo.trim().slice(0, 500) || "o Assistente parou no meio.";
        await this.enviarTexto(chatId, TEXTOS.naoTerminou(motivo));
      }
    }
  }

  private async enviarArquivosNovos(chatId: number, marca: MarcaDosArquivos): Promise<void> {
    let caminhos: readonly string[];
    try {
      caminhos = await this.dependencias.arquivos.novosDesde(marca);
    } catch (erro) {
      console.warn("[telegram] Falha ao procurar os arquivos gerados:", descrever(erro));
      return;
    }
    for (const caminho of caminhos) {
      const nome = path.basename(caminho);
      try {
        const dados = await this.lerArquivo(caminho);
        await this.dependencias.bot.enviarDocumento(chatId, nome, dados);
      } catch (erro) {
        console.warn(`[telegram] Falha ao mandar o arquivo ${nome}:`, descrever(erro));
        await this.enviarTexto(chatId, TEXTOS.falhaNoArquivo(nome)).catch(() => undefined);
      }
    }
  }

  // ------------------------------------------------------------- auxiliares

  private async garantirAssistente(): Promise<string> {
    const vinculo = this.exigirVinculo();
    const id = await this.dependencias.assistente.garantir(vinculo.assistenteId);
    if (id !== vinculo.assistenteId) {
      vinculo.definirAssistente(id);
      await this.salvar();
    }
    return id;
  }

  private async enviarTexto(chatId: number, texto: string): Promise<void> {
    for (const parte of dividirMensagem(texto)) {
      await this.dependencias.bot.enviarMensagem(chatId, parte);
    }
  }

  private async tirarBotoes(plano: PlanoPendente): Promise<void> {
    if (plano.mensagemId === null) return;
    await this.dependencias.bot.removerBotoes(plano.chatId, plano.mensagemId).catch((erro: unknown) => {
      console.warn("[telegram] Falha ao tirar os botões do plano:", descrever(erro));
    });
  }

  /** "Digitando…" no celular enquanto o Assistente trabalha. Devolve a função que para. */
  private manterDigitando(chatId: number): () => void {
    const avisar = () => {
      this.dependencias.bot.avisarDigitando(chatId).catch(() => undefined);
    };
    avisar();
    if (this.intervaloDoDigitando <= 0) return () => undefined;
    const relogio = setInterval(avisar, this.intervaloDoDigitando);
    relogio.unref?.();
    return () => clearInterval(relogio);
  }

  private async lerParaEnviar(caminho: string): Promise<{ nome: string; dados: Uint8Array }> {
    const nome = path.basename(caminho);
    if (!path.isAbsolute(caminho)) {
      throw new ErroDoTelegram("dados_invalidos", "Informe o caminho completo do arquivo.");
    }
    let dados: Uint8Array;
    try {
      dados = await this.lerArquivo(caminho);
    } catch (erro) {
      console.warn("[telegram] Falha ao ler o arquivo para o Telegram:", descrever(erro));
      throw new ErroDoTelegram("nao_encontrado", `Não foi possível abrir o arquivo "${nome}".`);
    }
    if (dados.byteLength > TAMANHO_MAXIMO_DO_DOCUMENTO) {
      throw new ErroDoTelegram("dados_invalidos", `O arquivo "${nome}" passa de 50 MB, o limite do Telegram.`);
    }
    return { nome, dados };
  }

  private exigirVinculo(): VinculoDoTelegram {
    if (this.vinculo === null) {
      throw new ErroDoTelegram("nao_conectado", "Conecte um bot do Telegram primeiro.");
    }
    return this.vinculo;
  }

  private async salvar(): Promise<void> {
    if (this.vinculo !== null) {
      await this.dependencias.repositorio.salvar(this.vinculo);
    }
  }

  /** Bot trocado ou desconectado: o que estava em andamento era de outra conversa. */
  private reiniciarAtendimento(): void {
    this.controlador.abort();
    this.controlador = new AbortController();
    this.planoPendente = null;
  }

  private avisarMudanca(): void {
    for (const ouvinte of this.ouvintes) {
      try {
        ouvinte();
      } catch (erro) {
        console.warn("[telegram] Falha ao avisar a mudança de conexão:", descrever(erro));
      }
    }
  }

  private traduzirFalhaDaConexao(erro: unknown): ErroDoTelegram {
    console.warn("[telegram] Falha ao validar o token do bot:", descrever(erro));
    if (erro instanceof ErroDaBotApi && erro.tipo === "token_recusado") {
      return new ErroDoTelegram("token_recusado", "O Telegram não reconheceu esse token. Confira se copiou certo ou gere outro no @BotFather.");
    }
    return new ErroDoTelegram("sem_conexao", "Não foi possível falar com o Telegram. Confira a internet e tente de novo.");
  }
}
