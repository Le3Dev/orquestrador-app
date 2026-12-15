import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { mensagemComHistorico } from "../../chat/HistoricoDoChat";
import type {
  EventoDoMotorDeChat,
  MotorDeChat,
  PerguntaAoMotorDeChat,
  PreparoDoMotorDeChat,
  ResultadoDaResposta,
  UsoDaResposta,
} from "../../chat/MotorDeChat";
import type { EsforcoDeRaciocinio } from "../../orquestracao/EsforcoDeRaciocinio";
import type { Plataforma } from "../../orquestracao/InstrucoesDoOrquestrador";
import {
  contextoDePermissaoDoChat,
  contextoDosArgumentosDoChat,
  DONO_DOS_PROCESSOS_DO_CHAT,
  MOTIVO_DO_CANCELAMENTO_DO_CHAT,
  PoliticaDoChatNosMotores,
} from "../chatNosMotores/PoliticaDoChatNosMotores";
import { ambienteSemSessaoPai } from "../claudecode/ArgumentosDoClaudeCode";
import { prepararPastaDeArtefatos } from "../claudecode/MotorClaudeCodeCli";
import { mensagemDoErro } from "../motores/ApoioDosMotores";
import { classificarFalhaDoMotor } from "../motores/ClassificadorDeFalhasDosMotores";
import { DetectorDeEnderecosLocais } from "../motores/DetectorDeEnderecosLocais";
import { objeto, texto } from "../motores/LeituraDeJson";
import { ContextoDePermissao } from "../motores/PoliticaDePermissao";
import { ErroJsonRpc, ProcessoEncerradoError } from "../motores/ProcessoJsonRpc";
import { AcompanhamentoDeProcessos } from "../sistema/RastreadorDeProcessosDeixados";
import { nomeDoExecutavel, RegistroDeProcessos } from "../sistema/RegistroDeProcessos";
import { acaoDaChamada, AdaptadorDeEventosAcp, lerChamadaDeFerramenta } from "./AdaptadorDeEventosAcp";
import {
  CapacidadesDoAgenteAcp,
  ExecucaoDaFachadaAcp,
  FachadaAcp,
  ImagemParaAcp,
  PedidoDePermissaoAcp,
  RespostaDePermissaoAcp,
  SessaoAcp,
} from "./FachadaAcp";
import { PerfilAcp } from "./PerfilAcp";

/** Quanto esperar o agente reagir ao `session/cancel` antes de derrubar o processo. */
export const ESPERA_DO_CANCELAMENTO_DO_CHAT_MS = 3_000;

/** A marca do bloco com as instruções do chat no prompt (o ACP não tem prompt de sistema). */
export const MARCA_DAS_INSTRUCOES_DO_CHAT = "instrucoes-do-chat";

/** Um pedaço de fala que é só "Info: <uma linha>": aviso que o Copilot CLI mistura com a fala (o mesmo do `AdaptadorDeEventosAcp`). */
const AVISO_DO_CLI = /^Info: [^\r\n]{1,400}$/;

export interface DependenciasDoAcpNoChat {
  perfil: PerfilAcp;
  registro?: RegistroDeProcessos | null;
  acompanhamento?: AcompanhamentoDeProcessos | null;
  plataforma?: Plataforma;
  versaoDoApp?: string;
  ambienteBase?: NodeJS.ProcessEnv;
}

/**
 * A execução do CLI do perfil (compartilhada com a chamada curta): o comando,
 * os argumentos do turno para o `contexto` e, no perfil que lê a configuração
 * de um arquivo (Gemini), o arquivo só do dono, sem servidor MCP, apagado por `limpar`.
 */
export async function montarExecucaoAcp(
  dependencias: DependenciasDoAcpNoChat,
  contexto: ContextoDePermissao,
  modelo: string,
  pasta: string,
  dono: { orquestradorId: string; sessaoId: string },
  /** O esforço do papel (perguntas da escuta); ausente: o do próprio CLI. */
  esforco?: EsforcoDeRaciocinio,
): Promise<{ execucao: ExecucaoDaFachadaAcp; limpar: () => Promise<void> }> {
  const { perfil } = dependencias;
  let pastaDaConfiguracao: string | null = null;
  let ambienteDaConfiguracao: Record<string, string> = {};
  const limpar = async (): Promise<void> => {
    if (pastaDaConfiguracao !== null) {
      await rm(pastaDaConfiguracao, { recursive: true, force: true }).catch(() => undefined);
    }
  };
  const porArquivo = perfil.configuracaoPorArquivo;
  if (porArquivo !== undefined) {
    try {
      pastaDaConfiguracao = path.join(tmpdir(), "orquestrador-agentes", randomUUID());
      await mkdir(pastaDaConfiguracao, { recursive: true, mode: 0o700 });
      const arquivo = path.join(pastaDaConfiguracao, "configuracao.json");
      await writeFile(arquivo, JSON.stringify(porArquivo.conteudo({ contexto, servidor: null, ...(esforco === undefined ? {} : { esforco }) })), { encoding: "utf8", mode: 0o600 });
      ambienteDaConfiguracao = porArquivo.ambiente(arquivo);
    } catch (erro) {
      await limpar();
      throw erro;
    }
  }
  const comando = perfil.comando();
  return {
    execucao: {
      executavel: comando.executavel,
      argumentos: [...comando.argumentosIniciais, ...perfil.argumentosDoTurno({ contexto, modelo, ...(esforco === undefined ? {} : { esforco }) })],
      pasta,
      ambiente: { ...perfil.ambiente(ambienteSemSessaoPai(dependencias.ambienteBase ?? process.env)), ...ambienteDaConfiguracao },
      dono,
      nomeDoCli: perfil.nomeDoCli,
      informacoesDoCliente: { nome: "orquestrador-de-agentes", versao: dependencias.versaoDoApp ?? "1.0.0" },
      ...(perfil.registrarExecutavel === true ? { executavelNoRegistro: nomeDoExecutavel(comando.executavel) } : {}),
    },
    limpar,
  };
}

/** O motivo legível de uma falha do agente ACP (compartilhado com a chamada curta). */
export function motivoDaFalhaAcp(perfil: PerfilAcp, erro: unknown, erroPadrao: string): string {
  const mensagem = mensagemDoErro(erro);
  if (erro instanceof ErroJsonRpc && perfil.ehFaltaDeLogin(erro.message, erro.codigo)) {
    return `O ${perfil.nomeDoCli} não está logado. Rode "${perfil.comoEntrar}" no terminal e tente de novo.`;
  }
  if (erro instanceof ProcessoEncerradoError && /ENOENT/.test(mensagem)) {
    return `O ${perfil.nomeDoCli} não foi encontrado nesta máquina. Instale-o (${perfil.comoInstalar}), rode "${perfil.comoEntrar}" e tente de novo.`;
  }
  if (classificarFalhaDoMotor([mensagem, erroPadrao]).causa === "limite_de_uso") {
    return `Limite de uso do ${perfil.nomeDoCli} atingido; tente de novo quando a cota renovar (${mensagem.slice(0, 300)}).`;
  }
  const detalhe = erroPadrao.trim() === "" ? "" : ` (${erroPadrao.trim().slice(0, 600)})`;
  return erro instanceof ProcessoEncerradoError
    ? `O ${perfil.nomeDoCli} encerrou sem devolver resposta: ${mensagem}${detalhe}`
    : `O ${perfil.nomeDoCli} devolveu um erro: ${mensagem}`;
}

/** O motivo de um prompt que parou sem terminar a resposta (`stopReason` diferente de `end_turn`). */
export function motivoDaParadaAcp(perfil: PerfilAcp, motivoDeParada: string): string {
  switch (motivoDeParada) {
    case "max_tokens":
      return `O ${perfil.nomeDoCli} parou por limite de tokens da resposta.`;
    case "max_turn_requests":
      return `O ${perfil.nomeDoCli} atingiu o limite de passos sem terminar.`;
    case "refusal":
      return `O ${perfil.nomeDoCli} recusou o pedido.`;
    default:
      return `O ${perfil.nomeDoCli} terminou de forma inesperada (${motivoDeParada}).`;
  }
}

/** O prompt de uma sessão nova: as instruções do chat num bloco antes da mensagem (o ACP não tem prompt de sistema). */
export function promptComInstrucoesDoChat(instrucoes: string, mensagem: string, instrucoesDoUsuario = ""): string {
  const doUsuario = instrucoesDoUsuario === "" ? "" : `${instrucoesDoUsuario}\n\n`;
  return `<${MARCA_DAS_INSTRUCOES_DO_CHAT}>\n${instrucoes}\n</${MARCA_DAS_INSTRUCOES_DO_CHAT}>\n\n${doUsuario}${mensagem}`;
}

/** O que identifica o processo pronto: uma pergunta da escuta só é respondida por ele se bater (ver `MotorDeChat.preparar`). */
type ChaveDoProcessoPronto = Pick<
  PreparoDoMotorDeChat,
  | "sessaoId"
  | "sessaoDoMotor"
  | "modelo"
  | "esforco"
  | "alteracoesAutorizadas"
  | "permitirArtefatosOnline"
  | "pastaDaSessao"
  | "pastaDosProjetos"
  | "pastaDeArtefatos"
>;

function chaveDe(origem: ChaveDoProcessoPronto): ChaveDoProcessoPronto {
  return {
    sessaoId: origem.sessaoId,
    sessaoDoMotor: origem.sessaoDoMotor,
    modelo: origem.modelo,
    esforco: origem.esforco,
    alteracoesAutorizadas: origem.alteracoesAutorizadas,
    permitirArtefatosOnline: origem.permitirArtefatosOnline,
    pastaDaSessao: origem.pastaDaSessao,
    pastaDosProjetos: origem.pastaDosProjetos,
    pastaDeArtefatos: origem.pastaDeArtefatos,
  };
}

function chavesIguais(a: ChaveDoProcessoPronto, b: ChaveDoProcessoPronto): boolean {
  return (
    a.sessaoId === b.sessaoId &&
    a.sessaoDoMotor === b.sessaoDoMotor &&
    a.modelo === b.modelo &&
    a.esforco === b.esforco &&
    a.alteracoesAutorizadas === b.alteracoesAutorizadas &&
    a.permitirArtefatosOnline === b.permitirArtefatosOnline &&
    a.pastaDaSessao === b.pastaDaSessao &&
    a.pastaDosProjetos === b.pastaDosProjetos &&
    a.pastaDeArtefatos === b.pastaDeArtefatos
  );
}

/** O que um turno (uma pergunta) acumula enquanto o agente responde: a política, o adaptador e a fala. */
class TurnoDoChatAcp {
  readonly politica: PoliticaDoChatNosMotores;
  readonly adaptador: AdaptadorDeEventosAcp;
  /** Já saiu algo para a tela (fala ou ferramenta): refazer a pergunta por outro processo repetiria o que o usuário viu. */
  emitiu = false;
  private separarOProximoTrecho = false;

  constructor(
    contexto: ContextoDePermissao,
    readonly nomeDoTerminal: string,
    private readonly aoObservar: (evento: EventoDoMotorDeChat) => void,
  ) {
    this.politica = new PoliticaDoChatNosMotores(contexto);
    this.adaptador = new AdaptadorDeEventosAcp({ detector: new DetectorDeEnderecosLocais(), nomeDoTerminal });
  }

  atualizar(atualizacao: unknown): void {
    const tipo = texto(atualizacao, "sessionUpdate");
    if (tipo === "agent_message_chunk") {
      const pedaco = texto(objeto(atualizacao, "content"), "text");
      if (pedaco !== "" && !AVISO_DO_CLI.test(pedaco)) {
        this.emitiu = true;
        this.aoObservar({ tipo: "trecho_da_resposta", texto: this.separarOProximoTrecho ? `\n\n${pedaco.trimStart()}` : pedaco });
        this.separarOProximoTrecho = false;
      }
    }
    for (const evento of this.adaptador.traduzir(atualizacao)) {
      if (evento.tipo === "ferramenta_do_orquestrador") {
        this.emitiu = true;
        this.aoObservar({ tipo: "ferramenta_do_chat", ferramenta: evento.ferramenta, detalhe: evento.detalhe });
      } else if (evento.tipo === "texto_do_orquestrador") {
        // Uma fala fechada por uma ferramenta: a próxima começa num parágrafo novo.
        this.separarOProximoTrecho = true;
      }
    }
  }
}

/** Cada pedido passa pela política do chat; nunca "permitir sempre", que gravaria a liberação no CLI do usuário. */
function decidirPermissao(pedido: PedidoDePermissaoAcp, politica: PoliticaDoChatNosMotores, nomeDoTerminal: string): RespostaDePermissaoAcp {
  const chamada = lerChamadaDeFerramenta(pedido.chamada);
  // O chat não leva o servidor MCP do app: nenhuma chamada é dele.
  const acao = acaoDaChamada(chamada, () => false);
  const ferramenta = chamada.tipo === "execute" ? nomeDoTerminal : chamada.titulo || chamada.tipo;
  const detalhe = acao.tipo === "comando" ? acao.comando : (chamada.caminhos[0] ?? chamada.titulo);
  const decisao = politica.julgar({ acao, ferramenta, detalhe, caminhos: chamada.caminhos });
  if (decisao.permitido) {
    const opcao = pedido.opcoes.find((item) => item.tipo === "allow_once");
    return opcao === undefined ? null : { opcaoId: opcao.id };
  }
  const recusa = pedido.opcoes.find((item) => item.tipo === "reject_once") ?? pedido.opcoes.find((item) => item.tipo === "reject_always");
  return recusa === undefined ? null : { opcaoId: recusa.id };
}

/**
 * Um processo do agente com a sessão aberta: serve uma pergunta (o caminho
 * normal, que o encerra no fim) ou fica "pronto" para várias (`preparar`). As
 * chamadas do agente chegam ao `turno` de quem o estiver usando; sem turno
 * (processo ocioso), as atualizações são ignoradas e as permissões, negadas.
 */
class ProcessoDeChatAcp {
  readonly fachada: FachadaAcp;
  turno: TurnoDoChatAcp | null = null;
  sessao: SessaoAcp | null = null;
  capacidades: CapacidadesDoAgenteAcp | null = null;
  promptEmAndamento = false;
  /** A sessão já tem as instruções do chat (foi retomada ou já recebeu um prompt). */
  instrucoesLevadas = false;
  /** O histórico repetido por `session/load` não é de nenhuma pergunta. */
  private carregando = false;
  private encerramento: Promise<void> | null = null;

  constructor(
    private readonly montada: Awaited<ReturnType<typeof montarExecucaoAcp>>,
    private readonly dependencias: DependenciasDoAcpNoChat,
    nomeDoTerminal: string,
    readonly chave: ChaveDoProcessoPronto,
  ) {
    this.fachada = new FachadaAcp(
      montada.execucao,
      {
        aoAtualizar: (_sessaoId, atualizacao) => {
          if (!this.carregando) {
            this.turno?.atualizar(atualizacao);
          }
        },
        aoPedirPermissao: async (pedido) => (this.turno === null ? null : decidirPermissao(pedido, this.turno.politica, nomeDoTerminal)),
      },
      dependencias.registro ?? null,
      dependencias.acompanhamento ?? null,
    );
  }

  /** O processo ainda está de pé. */
  get vivo(): boolean {
    return !this.fachada.terminou && !this.fachada.foiDerrubada;
  }

  /** Se este processo pode responder a pergunta de `chave`: a sessão pode ser a do `preparar` ou a que ele mesmo abriu. */
  serveA(chave: ChaveDoProcessoPronto): boolean {
    if (chavesIguais(this.chave, chave)) {
      return true;
    }
    return this.sessao !== null && chavesIguais({ ...this.chave, sessaoDoMotor: this.sessao.sessaoId }, chave);
  }

  /** `initialize` e a sessão: retomada (`session/load`) quando dá, nova (`session/new`) quando não. */
  async abrir(sessaoDoMotor: string | null, pasta: string): Promise<void> {
    const { perfil } = this.dependencias;
    const capacidades = await this.fachada.inicializar();
    this.capacidades = capacidades;
    let sessao: SessaoAcp | undefined;
    if (sessaoDoMotor !== null && capacidades.carregaSessao) {
      this.carregando = true;
      try {
        sessao = await this.fachada.carregarSessao(sessaoDoMotor, pasta, []);
      } catch (erro) {
        if (!(erro instanceof ErroJsonRpc) || perfil.ehFaltaDeLogin(erro.message, erro.codigo)) {
          throw erro;
        }
        // A sessão sumiu do agente: outra, com as instruções e o histórico resumido.
      } finally {
        this.carregando = false;
      }
    }
    this.instrucoesLevadas = sessao !== undefined;
    this.sessao = sessao ?? (await this.fachada.novaSessao(pasta, []));
  }

  /** Encerra o processo (com calma) e apaga o que montou; nunca rejeita e só age uma vez. */
  encerrar(): Promise<void> {
    this.encerramento ??= (async () => {
      try {
        await this.fachada.encerrarComCalma();
      } catch {
        this.fachada.derrubar();
      }
      await this.limpar();
    })();
    return this.encerramento;
  }

  limpar(): Promise<void> {
    return this.montada.limpar().catch(() => undefined);
  }
}

/**
 * `MotorDeChat` sobre um CLI que fala o Agent Client Protocol (o GitHub
 * Copilot CLI, o Gemini CLI e os agentes cadastrados, cada um com o seu
 * `PerfilAcp`): um processo por pergunta, com o login do usuário no CLI.
 *
 * Sessão: a primeira pergunta abre uma sessão (`session/new`) e a informa em
 * `sessao_aberta`; as seguintes a retomam com `session/load` quando o agente
 * anuncia `loadSession` (o histórico que ele repete antes de responder o
 * `load` é ignorado). Sem isso, ou com a sessão perdida, abre outra e leva o
 * histórico resumido da conversa no início do prompt. O ACP não tem prompt de
 * sistema: as instruções do chat vão num bloco no começo do prompt de cada
 * sessão nova.
 *
 * Pasta: a raiz dos projetos. Permissões: cada `session/request_permission`
 * passa pela política do chat (`PoliticaDoChatNosMotores`), nunca "permitir
 * sempre"; sem autorização, a edição ou o comando negado vira o pedido de
 * autorização na tela. Por isso as negações do próprio CLI (as flags do
 * Copilot, o `tools.exclude` do Gemini) vão com o contexto de quem pode tudo
 * (`contextoDosArgumentosDoChat`): quem nega é o app. Sem servidor MCP do app
 * (nada a manter vivo junto do processo pronto além do arquivo de
 * configuração do Gemini, apagado quando ele é descartado).
 *
 * Os trechos da resposta são os `agent_message_chunk`, na ordem em que chegam.
 * Cancelamento: `session/cancel` e, sem reação, derruba o processo.
 *
 * Processo pronto (perguntas da escuta): `preparar` abre o processo e a sessão
 * com antecedência e o guarda NESTA instância; as perguntas com
 * `usarProcessoPronto` só enviam o `session/prompt` e o processo segue de pé
 * para a próxima. Pergunta digitada, preparo diferente, queda ou erro o
 * descartam (ver `MotorDeChat.preparar`). Como o esforço do Copilot vai nos
 * argumentos e o do Gemini no arquivo de configurações, o processo pronto já
 * abre com o esforço das perguntas da escuta.
 */
export class MotorDeChatAcp implements MotorDeChat {
  private readonly plataforma: Plataforma;
  private pronto: ProcessoDeChatAcp | null = null;
  /** O `preparar` em andamento, com a chave que ele abre e o processo que está subindo. */
  private preparo: { promessa: Promise<void>; chave: ChaveDoProcessoPronto; processo: ProcessoDeChatAcp | null } | null = null;
  /** Sobe a cada descarte: um `preparar` que termina depois de um descarte joga o processo fora. */
  private geracao = 0;

  constructor(private readonly dependencias: DependenciasDoAcpNoChat) {
    this.plataforma = dependencias.plataforma ?? "unix";
  }

  async preparar(preparo: PreparoDoMotorDeChat): Promise<void> {
    const chave = chaveDe(preparo);
    if (this.preparo !== null) {
      if (chavesIguais(this.preparo.chave, chave)) {
        return this.preparo.promessa;
      }
      this.descartarPronto();
    }
    const atual = this.pronto;
    if (atual !== null) {
      if (atual.turno !== null) {
        // Respondendo uma pergunta agora: o `preparar` seguinte (depois dela) reavalia.
        return;
      }
      if (atual.vivo && atual.serveA(chave)) {
        return;
      }
      this.descartarPronto();
    }
    const geracao = this.geracao;
    const registro: NonNullable<typeof this.preparo> = { promessa: Promise.resolve(), chave, processo: null };
    registro.promessa = this.abrirProcessoPronto(preparo, chave, geracao, registro);
    this.preparo = registro;
    try {
      await registro.promessa;
    } finally {
      if (this.preparo === registro) {
        this.preparo = null;
      }
    }
  }

  async liberar(): Promise<void> {
    const processo = this.pronto;
    this.descartarPronto();
    if (processo !== null) {
      await processo.encerrar();
    }
  }

  async responder(
    pergunta: PerguntaAoMotorDeChat,
    aoObservar: (evento: EventoDoMotorDeChat) => void,
    sinal: AbortSignal,
  ): Promise<ResultadoDaResposta> {
    if (sinal.aborted) {
      return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO_DO_CHAT, uso: null };
    }
    const inicio = Date.now();
    if (pergunta.usarProcessoPronto === true) {
      const resultado = await this.responderPeloProcessoPronto(pergunta, aoObservar, sinal, inicio);
      if (resultado !== null) {
        return resultado;
      }
    } else {
      // Uma resposta que não vem do processo pronto o invalida.
      this.descartarPronto();
    }
    return this.responderComProcessoNovo(pergunta, aoObservar, sinal, inicio);
  }

  /** Joga fora o processo pronto (e o que está subindo): encerra sem esperar quem chamou. */
  private descartarPronto(): void {
    this.geracao += 1;
    const processo = this.pronto;
    this.pronto = null;
    if (processo !== null) {
      void processo.encerrar();
    }
    const subindo = this.preparo?.processo ?? null;
    this.preparo = null;
    subindo?.fachada.derrubar();
  }

  private descartarSePronto(processo: ProcessoDeChatAcp): void {
    if (this.pronto === processo) {
      this.pronto = null;
      this.geracao += 1;
    }
    void processo.encerrar();
  }

  /** O contexto e a execução do CLI para a pasta e o modelo; o esforço só vai ao CLI nas perguntas da escuta. */
  private async montar(entrada: {
    chave: ChaveDoProcessoPronto;
    pastaDosAnexos: string | null;
    esforco: EsforcoDeRaciocinio | undefined;
  }): Promise<{ contexto: ContextoDePermissao; montada: Awaited<ReturnType<typeof montarExecucaoAcp>> }> {
    const { chave } = entrada;
    await mkdir(chave.pastaDosProjetos, { recursive: true });
    const contexto = contextoDePermissaoDoChat(
      { alteracoesAutorizadas: chave.alteracoesAutorizadas, pastaDosProjetos: chave.pastaDosProjetos, pastaDosAnexos: entrada.pastaDosAnexos },
      await prepararPastaDeArtefatos(chave.pastaDeArtefatos),
    );
    const montada = await montarExecucaoAcp(
      this.dependencias,
      contextoDosArgumentosDoChat(contexto),
      chave.modelo,
      chave.pastaDosProjetos,
      { orquestradorId: DONO_DOS_PROCESSOS_DO_CHAT, sessaoId: chave.sessaoId },
      entrada.esforco,
    );
    return { contexto, montada };
  }

  private async abrirProcessoPronto(
    preparo: PreparoDoMotorDeChat,
    chave: ChaveDoProcessoPronto,
    geracao: number,
    registro: { processo: ProcessoDeChatAcp | null },
  ): Promise<void> {
    const { perfil } = this.dependencias;
    let montada: Awaited<ReturnType<typeof montarExecucaoAcp>>;
    try {
      montada = (await this.montar({ chave, pastaDosAnexos: null, esforco: preparo.esforco })).montada;
    } catch (erro) {
      throw new Error(`Não foi possível preparar o ${perfil.nomeDoCli} para o chat: ${mensagemDoErro(erro)}`);
    }
    const processo = new ProcessoDeChatAcp(montada, this.dependencias, this.nomeDoTerminal(), chave);
    registro.processo = processo;
    try {
      await processo.abrir(preparo.sessaoDoMotor, preparo.pastaDosProjetos);
    } catch (erro) {
      const motivo = motivoDaFalhaAcp(perfil, erro, processo.fachada.erroPadrao);
      await processo.encerrar();
      if (geracao !== this.geracao) {
        return; // Descartado enquanto abria: ninguém espera por ele.
      }
      throw new Error(motivo);
    }
    if (geracao !== this.geracao) {
      await processo.encerrar();
      return;
    }
    this.pronto = processo;
    // Caiu sozinho (ou foi derrubado): sai do posto e apaga o que montou.
    void processo.fachada.saida.then(() => {
      if (this.pronto === processo) {
        this.pronto = null;
      }
      void processo.limpar();
    });
  }

  private nomeDoTerminal(): string {
    return this.plataforma === "windows" ? "PowerShell" : "Bash";
  }

  private async lerImagens(pergunta: PerguntaAoMotorDeChat): Promise<ImagemParaAcp[]> {
    return Promise.all(
      pergunta.anexos
        .filter((anexo) => anexo.categoria === "imagem")
        .map(async (anexo) => ({ tipoDeMidia: anexo.tipoDeMidia, base64: (await readFile(anexo.caminho)).toString("base64") })),
    );
  }

  /** Cancela com `session/cancel` e, sem reação a tempo (ou fora de um prompt), derruba o processo. Devolve o que desfaz a vigia. */
  private vigiarCancelamento(processo: ProcessoDeChatAcp, sinal: AbortSignal): () => void {
    let temporizador: NodeJS.Timeout | undefined;
    const aoAbortar = (): void => {
      if (processo.sessao === null || !processo.promptEmAndamento) {
        processo.fachada.derrubar();
        return;
      }
      processo.fachada.cancelar(processo.sessao.sessaoId);
      temporizador = setTimeout(() => processo.fachada.derrubar(), ESPERA_DO_CANCELAMENTO_DO_CHAT_MS);
      temporizador.unref();
    };
    sinal.addEventListener("abort", aoAbortar, { once: true });
    return () => {
      sinal.removeEventListener("abort", aoAbortar);
      if (temporizador !== undefined) {
        clearTimeout(temporizador);
      }
    };
  }

  /**
   * Responde pelo processo pronto, se ele vale para a pergunta; nulo: seguir
   * pelo caminho normal (não há processo válido ou ele falhou antes de a
   * tela ver qualquer coisa).
   */
  private async responderPeloProcessoPronto(
    pergunta: PerguntaAoMotorDeChat,
    aoObservar: (evento: EventoDoMotorDeChat) => void,
    sinal: AbortSignal,
    inicio: number,
  ): Promise<ResultadoDaResposta | null> {
    const chave = chaveDe(pergunta);
    if (this.preparo !== null && chavesIguais(this.preparo.chave, chave)) {
      // Já está subindo o que serve a esta pergunta: esperar costuma custar menos que abrir outro.
      await this.preparo.promessa.catch(() => undefined);
    }
    if (sinal.aborted) {
      return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO_DO_CHAT, uso: null };
    }
    const processo = this.pronto;
    if (processo === null || processo.turno !== null) {
      return null; // Nenhum pronto, ou ele está respondendo outra pergunta.
    }
    if (!processo.vivo || !processo.serveA(chave)) {
      this.descartarSePronto(processo);
      return null;
    }
    let turno: TurnoDoChatAcp;
    let imagens: ImagemParaAcp[];
    try {
      const contexto = contextoDePermissaoDoChat(pergunta, await prepararPastaDeArtefatos(pergunta.pastaDeArtefatos));
      turno = new TurnoDoChatAcp(contexto, this.nomeDoTerminal(), aoObservar);
      imagens = await this.lerImagens(pergunta);
    } catch {
      return null; // O caminho normal conta o que houve.
    }
    if (processo.turno !== null || this.pronto !== processo) {
      return null;
    }
    processo.turno = turno;
    const soltarVigia = this.vigiarCancelamento(processo, sinal);
    try {
      return await this.conduzirPergunta(processo, turno, pergunta, imagens, aoObservar, sinal, inicio);
    } catch (erro) {
      this.descartarSePronto(processo);
      if (sinal.aborted) {
        return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO_DO_CHAT, uso: null };
      }
      if (!turno.emitiu) {
        return null;
      }
      return {
        sucesso: false,
        motivo: motivoDaFalhaAcp(this.dependencias.perfil, erro, processo.fachada.erroPadrao),
        uso: this.usoDe(processo, inicio),
      };
    } finally {
      soltarVigia();
      processo.turno = null;
      if (!processo.vivo) {
        this.descartarSePronto(processo);
      }
    }
  }

  private async responderComProcessoNovo(
    pergunta: PerguntaAoMotorDeChat,
    aoObservar: (evento: EventoDoMotorDeChat) => void,
    sinal: AbortSignal,
    inicio: number,
  ): Promise<ResultadoDaResposta> {
    const { perfil } = this.dependencias;
    let contexto: ContextoDePermissao;
    let montada: Awaited<ReturnType<typeof montarExecucaoAcp>>;
    let imagens: ImagemParaAcp[];
    try {
      imagens = await this.lerImagens(pergunta);
      ({ contexto, montada } = await this.montar({
        chave: chaveDe(pergunta),
        pastaDosAnexos: pergunta.pastaDosAnexos,
        // O esforço só vale nas perguntas da escuta (as digitadas seguem com o do próprio CLI).
        esforco: pergunta.usarProcessoPronto === true ? pergunta.esforco : undefined,
      }));
    } catch (erro) {
      return { sucesso: false, motivo: `Não foi possível preparar o ${perfil.nomeDoCli} para o chat: ${mensagemDoErro(erro)}`, uso: null };
    }

    const turno = new TurnoDoChatAcp(contexto, this.nomeDoTerminal(), aoObservar);
    const processo = new ProcessoDeChatAcp(montada, this.dependencias, this.nomeDoTerminal(), chaveDe(pergunta));
    processo.turno = turno;
    const soltarVigia = this.vigiarCancelamento(processo, sinal);
    try {
      await processo.abrir(pergunta.sessaoDoMotor, pergunta.pastaDosProjetos);
      return await this.conduzirPergunta(processo, turno, pergunta, imagens, aoObservar, sinal, inicio);
    } catch (erro) {
      if (sinal.aborted) {
        return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO_DO_CHAT, uso: null };
      }
      return {
        sucesso: false,
        motivo: motivoDaFalhaAcp(perfil, erro, processo.fachada.erroPadrao),
        uso: processo.sessao === null ? null : this.usoDe(processo, inicio),
      };
    } finally {
      soltarVigia();
      await processo.encerrar();
    }
  }

  private usoDe(
    processo: ProcessoDeChatAcp,
    inicio: number,
    tokens: { tokensDeEntrada: number; tokensDeSaida: number } | null = null,
  ): UsoDaResposta {
    return {
      duracaoMs: Date.now() - inicio,
      tokensDeEntrada: tokens?.tokensDeEntrada ?? 0,
      tokensDeSaida: tokens?.tokensDeSaida ?? 0,
      modeloUsado: processo.sessao?.modeloAtual ?? null,
    };
  }

  /** O `session/prompt` da pergunta num processo com a sessão aberta; lança se o agente falhar. */
  private async conduzirPergunta(
    processo: ProcessoDeChatAcp,
    turno: TurnoDoChatAcp,
    pergunta: PerguntaAoMotorDeChat,
    imagens: ImagemParaAcp[],
    aoObservar: (evento: EventoDoMotorDeChat) => void,
    sinal: AbortSignal,
    inicio: number,
  ): Promise<ResultadoDaResposta> {
    const { sessao, capacidades } = processo;
    if (sessao === null || capacidades === null) {
      throw new Error("A sessão do agente não foi aberta.");
    }
    aoObservar({ tipo: "sessao_aberta", sessaoDoMotor: sessao.sessaoId });

    const retomada = processo.instrucoesLevadas;
    const mensagem = mensagemComHistorico(pergunta.mensagem, pergunta.historico, retomada);
    processo.promptEmAndamento = true;
    let resposta: Awaited<ReturnType<FachadaAcp["enviarPrompt"]>>;
    try {
      resposta = await processo.fachada.enviarPrompt(
        sessao.sessaoId,
        retomada ? mensagem : promptComInstrucoesDoChat(pergunta.instrucoes, mensagem, pergunta.instrucoesDoUsuario),
        capacidades.aceitaImagens ? imagens : [],
      );
    } finally {
      processo.promptEmAndamento = false;
    }
    processo.instrucoesLevadas = true;
    processo.fachada.resultadoChegou();
    turno.adaptador.finalizar();

    // O Copilot responde `end_turn` (e não `cancelled`) ao cancelamento de um turno que estava numa ferramenta.
    if (sinal.aborted || resposta.motivoDeParada === "cancelled") {
      return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO_DO_CHAT, uso: this.usoDe(processo, inicio, resposta.uso) };
    }
    if (resposta.motivoDeParada !== "end_turn") {
      return { sucesso: false, motivo: motivoDaParadaAcp(this.dependencias.perfil, resposta.motivoDeParada), uso: this.usoDe(processo, inicio, resposta.uso) };
    }
    return {
      sucesso: true,
      resposta: turno.adaptador.respostaFinal,
      uso: this.usoDe(processo, inicio, resposta.uso),
      autorizacaoPendente: turno.politica.autorizacaoPendente,
      avisos: turno.politica.avisos,
    };
  }
}
