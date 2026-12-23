import { problemaDosAnexosDaMensagem } from "../orquestracao/Anexo";
import { ehMotor, Motor, MOTOR_PADRAO } from "../orquestracao/Motor";
import { copiarPergunta, PerguntaDoApp } from "../perguntas/PerguntaDoApp";
import type { AcaoDoApp } from "./AcaoDoApp";
import { ErroDoChat } from "./ErroDoChat";
import type { EventoDoChat } from "./EventoDoChat";
import type { HistoricoDaConversa, TrocaDoChat } from "./HistoricoDoChat";
import { AnexoDaMensagem, AutorizacaoPendente, DadosDaMensagemDoChat, MensagemDoChat, ResolucaoDaAcao } from "./MensagemDoChat";
import type { CausaDaFalhaDaResposta, UsoDaResposta } from "./MotorDeChat";
import type { OrigemDaPergunta } from "./OrigemDaPergunta";

export const TAMANHO_MAXIMO_DA_PERGUNTA = 50_000;

/** Motivo gravado numa resposta que estava em andamento quando o servidor parou. */
export const MOTIVO_DA_INTERRUPCAO = "interrompida";

export type SituacaoDaConversa = "ocioso" | "respondendo";

export interface DadosDaConversaDoChat {
  sessaoId: string;
  sessaoIniciada: boolean;
  /** Conversas gravadas antes do campo não o têm: valem `false`. */
  alteracoesAutorizadas: boolean;
  mensagens: DadosDaMensagemDoChat[];
  /**
   * A sessão que cada motor abriu nesta conversa e quantas trocas ela já viu.
   * Conversas gravadas antes dos outros motores não o têm: a sessão iniciada é
   * a do Claude Code, que viu todas as trocas.
   */
  sessoesDosMotores?: Record<Motor, SessaoDoMotorNoChat>;
}

/** A sessão de um motor numa conversa do chat. Objeto de valor. */
export interface SessaoDoMotorNoChat {
  readonly sessao: string;
  /** Quantas trocas (pergunta e resposta) da conversa a sessão já viu. */
  readonly trocasVistas: number;
}

function ehSessaoDoMotor(valor: unknown): valor is SessaoDoMotorNoChat {
  if (typeof valor !== "object" || valor === null) {
    return false;
  }
  const { sessao, trocasVistas } = valor as { sessao?: unknown; trocasVistas?: unknown };
  return typeof sessao === "string" && sessao !== "" && typeof trocasVistas === "number" && Number.isInteger(trocasVistas) && trocasVistas >= 0;
}

/**
 * As sessões gravadas, só as de forma válida. Sem o registro do Claude Code
 * (conversas de antes dos outros motores), a sessão iniciada dele viu todas
 * as trocas (`historicoPara`).
 */
function lerSessoesDosMotores(dados: DadosDaConversaDoChat): Map<Motor, SessaoDoMotorNoChat> {
  const sessoes = new Map<Motor, SessaoDoMotorNoChat>();
  const gravadas: unknown = dados.sessoesDosMotores;
  if (typeof gravadas === "object" && gravadas !== null) {
    for (const [motor, sessao] of Object.entries(gravadas)) {
      if (ehMotor(motor) && ehSessaoDoMotor(sessao)) {
        sessoes.set(motor, Object.freeze({ sessao: sessao.sessao, trocasVistas: sessao.trocasVistas }));
      }
    }
  }
  return sessoes;
}

export interface NovaPergunta {
  mensagemDoUsuarioId: string;
  mensagemDoClaudeId: string;
  texto: string;
  /** Numa pergunta nova o tamanho de cada anexo é sempre conhecido: os limites da mensagem dependem dele. */
  anexos: readonly (AnexoDaMensagem & { tamanhoEmBytes: number })[];
  agora: Date;
  /** De onde veio a pergunta, quando não foi digitada (ex.: "escuta"). */
  origem?: OrigemDaPergunta;
}

/**
 * Raiz do agregado: a conversa do chat rápido com o Claude — uma só, com as
 * mensagens trocadas e a sessão do Claude Code que dá memória a ela.
 *
 * A regra central mora aqui: uma pergunta por vez. Enquanto o Claude
 * responde, não dá para perguntar de novo nem limpar a conversa.
 *
 * A conversa também guarda se o usuário autorizou o chat a editar arquivos e
 * rodar comandos. A autorização é única: vale para todas as perguntas
 * seguintes até ser revogada ou até a conversa ser limpa ("/clear").
 */
export class ConversaDoChat {
  /**
   * O motor que responde a pergunta em andamento (`responderCom`). Não é
   * gravado: uma resposta não sobrevive a um reinício do servidor.
   */
  private motorDaResposta: Motor = MOTOR_PADRAO;

  private constructor(
    private sessaoAtual: string,
    private sessaoJaIniciada: boolean,
    private alteracoesJaAutorizadas: boolean,
    private mensagensAtuais: MensagemDoChat[],
    private sessoesDosMotores: Map<Motor, SessaoDoMotorNoChat> = new Map(),
  ) {}

  static nova(sessaoId: string): ConversaDoChat {
    return new ConversaDoChat(sessaoId, false, false, []);
  }

  static reconstituir(dados: DadosDaConversaDoChat): ConversaDoChat {
    if (typeof dados.sessaoId !== "string" || dados.sessaoId === "" || !Array.isArray(dados.mensagens)) {
      throw new Error("Conversa do chat com formato inesperado.");
    }
    return new ConversaDoChat(
      dados.sessaoId,
      dados.sessaoIniciada === true,
      dados.alteracoesAutorizadas === true,
      dados.mensagens.map((mensagem) => MensagemDoChat.reconstituir(mensagem)),
      lerSessoesDosMotores(dados),
    );
  }

  /** A sessão do Claude Code desta conversa (e o id da conversa); muda quando a conversa é limpa. */
  get sessaoId(): string {
    return this.sessaoAtual;
  }

  /** Se a sessão do Claude Code já existe: a próxima pergunta a retoma em vez de criar outra. */
  get sessaoIniciada(): boolean {
    return this.sessaoJaIniciada;
  }

  /**
   * Marca o motor da resposta que começa. Só a do Claude Code inicia a sessão
   * `sessaoId`: a dos outros motores tem o id que eles dão (`registrarSessaoDoMotor`).
   */
  responderCom(motor: Motor): void {
    this.motorDaResposta = motor;
  }

  /** A sessão que o motor já abriu nesta conversa; nula: a próxima pergunta nele abre uma nova. */
  sessaoDoMotor(motor: Motor): string | null {
    if (motor === MOTOR_PADRAO) {
      return this.sessaoJaIniciada ? this.sessaoAtual : null;
    }
    return this.sessoesDosMotores.get(motor)?.sessao ?? null;
  }

  /** As trocas anteriores à pergunta em andamento (ou todas, sem ela) e quantas a sessão do motor já viu. */
  historicoPara(motor: Motor): HistoricoDaConversa {
    const fim = this.respostaEmAndamento === null ? this.mensagensAtuais.length : this.mensagensAtuais.length - 2;
    const trocas: TrocaDoChat[] = [];
    for (let indice = 0; indice + 1 < fim; indice += 2) {
      const pergunta = this.mensagensAtuais[indice];
      const resposta = this.mensagensAtuais[indice + 1];
      if (pergunta !== undefined && resposta !== undefined) {
        trocas.push(Object.freeze({ pergunta: pergunta.texto, resposta: resposta.texto }));
      }
    }
    const vistas = this.sessaoDoMotor(motor) === null ? 0 : (this.sessoesDosMotores.get(motor)?.trocasVistas ?? trocas.length);
    return { trocas, vistasPelaSessao: Math.min(vistas, trocas.length) };
  }

  /**
   * O motor abriu (ou retomou) a sessão dele para a pergunta em andamento: a
   * partir daqui ela viu todas as trocas até esta. Uma sessão de id novo
   * substitui a anterior. No Claude Code, a sessão é a `sessaoId`. Devolve se
   * algo mudou (para gravar). Com `trocasVistasMantidas` (um comando de barra,
   * que foi sem o histórico), a sessão continua sem ver as trocas que não viu.
   */
  registrarSessaoDoMotor(motor: Motor, sessao: string, trocasVistasMantidas: number | null = null): boolean {
    const anterior = this.sessoesDosMotores.get(motor);
    const trocasVistas =
      trocasVistasMantidas === null
        ? Math.ceil(this.mensagensAtuais.length / 2)
        : anterior !== undefined && anterior.sessao !== sessao
          ? 0
          : trocasVistasMantidas;
    let mudou = false;
    if (motor === MOTOR_PADRAO && !this.sessaoJaIniciada) {
      this.sessaoJaIniciada = true;
      mudou = true;
    }
    if (anterior === undefined || anterior.sessao !== sessao || anterior.trocasVistas !== trocasVistas) {
      this.sessoesDosMotores.set(motor, Object.freeze({ sessao, trocasVistas }));
      mudou = true;
    }
    return mudou;
  }

  get situacao(): SituacaoDaConversa {
    return this.respostaEmAndamento === null ? "ocioso" : "respondendo";
  }

  /** Se o chat pode editar arquivos e rodar comandos nas próximas perguntas. */
  get alteracoesAutorizadas(): boolean {
    return this.alteracoesJaAutorizadas;
  }

  get respostaEmAndamento(): MensagemDoChat | null {
    return this.mensagensAtuais.find((mensagem) => mensagem.respondendo) ?? null;
  }

  get totalDeMensagens(): number {
    return this.mensagensAtuais.length;
  }

  /** A pergunta que originou a resposta em andamento. */
  get perguntaEmAndamento(): MensagemDoChat | null {
    const resposta = this.respostaEmAndamento;
    if (resposta === null) {
      return null;
    }
    const indice = this.mensagensAtuais.indexOf(resposta);
    return this.mensagensAtuais[indice - 1] ?? null;
  }

  get mensagens(): DadosDaMensagemDoChat[] {
    return this.mensagensAtuais.map((mensagem) => mensagem.paraDados());
  }

  perguntar(pergunta: NovaPergunta): EventoDoChat {
    const texto = pergunta.texto.trim();
    if (texto === "" && pergunta.anexos.length === 0) {
      throw new ErroDoChat("dados_invalidos", "Escreva uma mensagem ou anexe um arquivo.");
    }
    if (texto.length > TAMANHO_MAXIMO_DA_PERGUNTA) {
      throw new ErroDoChat(
        "dados_invalidos",
        `A mensagem deve ter até ${TAMANHO_MAXIMO_DA_PERGUNTA} caracteres.`,
      );
    }
    const problemaDosAnexos = problemaDosAnexosDaMensagem(pergunta.anexos);
    if (problemaDosAnexos !== null) {
      throw new ErroDoChat("dados_invalidos", problemaDosAnexos);
    }
    if (this.respostaEmAndamento !== null) {
      throw new ErroDoChat("em_andamento", "Já há uma resposta em andamento.");
    }

    const doUsuario = MensagemDoChat.pergunta(
      pergunta.mensagemDoUsuarioId,
      texto,
      pergunta.anexos,
      pergunta.agora,
      pergunta.origem,
    );
    const doClaude = MensagemDoChat.resposta(pergunta.mensagemDoClaudeId, pergunta.agora);
    this.mensagensAtuais.push(doUsuario, doClaude);
    return { tipo: "pergunta_enviada", mensagemDoUsuario: doUsuario.paraDados(), mensagemDoClaude: doClaude.paraDados() };
  }

  /**
   * O Claude Code deu sinal de vida na sessão (mandou texto, usou uma
   * ferramenta, devolveu um resultado): ela existe a partir daqui, mesmo que a
   * resposta venha a falhar ou ser cancelada — como a `sessao_iniciada` do
   * Orquestrador. Devolve verdadeiro só na primeira vez.
   */
  registrarSessaoIniciada(): boolean {
    // A sessão dos outros motores não é a `sessaoId`: ela chega por `registrarSessaoDoMotor`.
    if (this.sessaoJaIniciada || this.motorDaResposta !== MOTOR_PADRAO) {
      return false;
    }
    this.sessaoJaIniciada = true;
    return true;
  }

  /** Acumula um trecho do texto da resposta. Sem resposta em andamento, é ignorado. */
  acrescentarTrecho(trecho: string): boolean {
    const resposta = this.respostaEmAndamento;
    if (resposta === null) {
      return false;
    }
    resposta.acrescentar(trecho);
    return true;
  }

  concluir(
    texto: string,
    acoes: readonly AcaoDoApp[],
    avisos: readonly string[],
    uso: UsoDaResposta,
    autorizacaoPendente: AutorizacaoPendente | null = null,
    perguntas: readonly PerguntaDoApp[] = [],
    previasParaFechar: readonly string[] = [],
  ): EventoDoChat {
    const resposta = this.respostaAtiva();
    // Uma resposta concluída no Claude Code prova que a sessão dele foi criada.
    if (this.motorDaResposta === MOTOR_PADRAO) {
      this.sessaoJaIniciada = true;
    }
    resposta.concluir(texto, acoes, avisos, uso, autorizacaoPendente, perguntas);
    return {
      tipo: "resposta_concluida",
      mensagemId: resposta.id,
      texto,
      acoes: [...acoes],
      perguntas: resposta.perguntas.map(copiarPergunta),
      // Só no evento (a tela fecha as prévias na hora): reler o histórico não as fecha de novo.
      ...(previasParaFechar.length === 0 ? {} : { previasParaFechar: [...previasParaFechar] }),
      avisos: [...avisos],
      uso,
      autorizacaoPendente: resposta.autorizacaoPendente === null ? null : { ...resposta.autorizacaoPendente },
    };
  }

  /**
   * O usuário autoriza o chat a editar arquivos e rodar comandos. Pode
   * acontecer a qualquer momento, inclusive durante uma resposta: vale a
   * partir da próxima pergunta. Já autorizado, não gera evento (nulo).
   */
  autorizarAlteracoes(): EventoDoChat | null {
    if (this.alteracoesJaAutorizadas) {
      return null;
    }
    this.alteracoesJaAutorizadas = true;
    return { tipo: "alteracoes_autorizadas" };
  }

  /** Tira a autorização; vale a partir da próxima pergunta. Sem autorização, não gera evento (nulo). */
  revogarAlteracoes(): EventoDoChat | null {
    if (!this.alteracoesJaAutorizadas) {
      return null;
    }
    this.alteracoesJaAutorizadas = false;
    return { tipo: "autorizacao_revogada" };
  }

  /**
   * Registra que o usuário resolveu o cartão de ação `indice` de uma resposta
   * (executou ou descartou), para o estado sobreviver a recarregar a tela.
   * Repetir a mesma resolução não gera evento (nulo).
   */
  resolverAcao(mensagemId: string, indice: number, resolucao: ResolucaoDaAcao): EventoDoChat | null {
    const mensagem = this.mensagensAtuais.find((candidata) => candidata.id === mensagemId);
    if (mensagem === undefined || !Number.isInteger(indice) || indice < 0 || indice >= mensagem.quantidadeDeAcoes) {
      throw new ErroDoChat("dados_invalidos", "Ação do chat não encontrada.");
    }
    if (mensagem.resolucaoDaAcao(indice) === resolucao) {
      return null;
    }
    mensagem.resolverAcao(indice, resolucao);
    return { tipo: "acao_resolvida", mensagemId, indice, resolucao };
  }

  /** `causa`: só a que muda a tela (ex.: "login_expirado"); vai no evento e fica gravada na mensagem. */
  falhar(motivo: string, uso: UsoDaResposta | null, causa?: CausaDaFalhaDaResposta): EventoDoChat {
    const resposta = this.respostaAtiva();
    if (uso !== null && this.motorDaResposta === MOTOR_PADRAO) {
      // Com consumo informado, o Claude Code chegou a rodar a sessão.
      this.sessaoJaIniciada = true;
    }
    resposta.falhar(motivo, uso, causa);
    return causa === undefined
      ? { tipo: "resposta_falhou", mensagemId: resposta.id, motivo, uso }
      : { tipo: "resposta_falhou", mensagemId: resposta.id, motivo, uso, causa };
  }

  /** Se a resposta em andamento está pausada; ela continua "em andamento" (bloqueia outra pergunta). */
  get respostaPausada(): boolean {
    return this.respostaEmAndamento?.pausada ?? false;
  }

  /** Confere se dá para pausar agora, antes de congelar o processo: há resposta e ela não está pausada. */
  conferirPausa(): void {
    const resposta = this.respostaAtiva();
    if (resposta.pausada) {
      throw new ErroDoChat("ja_pausada", "A resposta já está pausada.");
    }
  }

  /** Marca a resposta em andamento como pausada; o processo já foi congelado por quem chamou. */
  pausar(agora: Date): EventoDoChat {
    this.conferirPausa();
    const resposta = this.respostaAtiva();
    resposta.pausar(agora);
    return { tipo: "resposta_pausada", mensagemId: resposta.id, desde: agora.toISOString() };
  }

  /** A resposta pausada volta a andar; sem pausa, é recusado. */
  continuar(): EventoDoChat {
    const resposta = this.respostaEmAndamento;
    if (resposta === null || !resposta.pausada) {
      throw new ErroDoChat("sem_pausa", "A resposta não está pausada.");
    }
    resposta.continuar();
    return { tipo: "resposta_continuada", mensagemId: resposta.id };
  }

  /** Vale também com a resposta pausada: a pausa sai junto. */
  cancelar(): EventoDoChat {
    const resposta = this.respostaAtiva();
    resposta.cancelar();
    return { tipo: "resposta_cancelada", mensagemId: resposta.id };
  }

  /**
   * Começa uma conversa nova ("/clear"): as mensagens saem do agregado (o
   * histórico é arquivado pelo repositório), a próxima pergunta abre outra
   * sessão do Claude Code, sem memória da anterior, e a autorização para
   * alterar volta a não existir.
   */
  limpar(novaSessaoId: string): EventoDoChat {
    if (this.respostaEmAndamento !== null) {
      throw new ErroDoChat(
        "em_andamento",
        "Aguarde a resposta terminar ou cancele antes de limpar a conversa.",
      );
    }
    this.mensagensAtuais = [];
    this.sessaoAtual = novaSessaoId;
    this.sessaoJaIniciada = false;
    this.sessoesDosMotores = new Map();
    this.alteracoesJaAutorizadas = false;
    return { tipo: "conversa_limpa" };
  }

  /**
   * Usado ao subir o servidor: a resposta que rodava quando ele parou não tem
   * mais processo. Pausada ou não, vira interrompida.
   */
  interromperRespostaEmAndamento(): EventoDoChat | null {
    if (this.respostaEmAndamento === null) {
      return null;
    }
    return this.falhar(MOTIVO_DA_INTERRUPCAO, null);
  }

  paraDados(): DadosDaConversaDoChat {
    return {
      sessaoId: this.sessaoAtual,
      sessaoIniciada: this.sessaoJaIniciada,
      alteracoesAutorizadas: this.alteracoesJaAutorizadas,
      mensagens: this.mensagens,
      // Sem nenhuma sessão registrada, o campo fica de fora: a conversa gravada é a de sempre.
      ...(this.sessoesDosMotores.size === 0
        ? {}
        : {
            sessoesDosMotores: Object.fromEntries(
              [...this.sessoesDosMotores].map(([motor, sessao]) => [motor, { sessao: sessao.sessao, trocasVistas: sessao.trocasVistas }]),
            ),
          }),
    };
  }

  private respostaAtiva(): MensagemDoChat {
    const resposta = this.respostaEmAndamento;
    if (resposta === null) {
      throw new ErroDoChat("sem_resposta_em_andamento", "Não há resposta em andamento.");
    }
    return resposta;
  }
}
