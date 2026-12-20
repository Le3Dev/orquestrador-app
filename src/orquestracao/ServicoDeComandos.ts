import {
  classificarTexto,
  ComandoDoPrompt,
  ComandoDoTurno,
  ListaDeComandos,
  MOTIVO_SEM_COMANDOS,
  motivoPeloCodigo,
  MOTORES_COM_COMANDOS,
} from "./ComandosDoMotor";
import { ContasParaOsTurnos } from "./ContasParaOsTurnos";
import { ErroDeOrquestracao } from "./ErroDeOrquestracao";
import { EVENTO_SSE_DO_BTW, EventoDoBtw } from "./EventoDeOrquestracao";
import { ModoDoTurno } from "./ModoDoTurno";
import { Motor } from "./Motor";
import { NivelDePermissao } from "./NivelDePermissao";
import { Orquestrador } from "./Orquestrador";
import { ExecutorDePerguntaDeLado, PedidoDaPerguntaDeLado } from "./PerguntaDeLado";
import { RepositorioDeOrquestradores } from "./RepositorioDeOrquestradores";
import { MensagemEnviada } from "./ServicoDeOrquestracao";

/** Quem monta a lista de comandos de um motor (disco, `init` do Claude Code, `skills/list` do Codex). */
export interface FonteDeComandos {
  listar(consulta: {
    orquestradorId: string;
    motor: Motor;
    pastaDoProjeto: string;
    modo: ModoDoTurno;
    nivelDePermissao: NivelDePermissao;
  }): Promise<ComandoDoPrompt[]>;
}

/** Quanto uma pergunta de lado pode levar antes de o processo ser encerrado. */
export const TEMPO_LIMITE_DO_BTW_MS = 5 * 60_000;
/** Intervalo mínimo entre dois `btw_parcial` da mesma pergunta. */
export const INTERVALO_DOS_PARCIAIS_DO_BTW_MS = 250;
/** Perguntas de lado ao mesmo tempo, por Orquestrador. */
export const MAXIMO_DE_BTW_SIMULTANEOS = 2;

export type CodigoDoErroDeComando =
  | "nao_e_comando"
  | "comando_do_app"
  | "comando_do_btw"
  | "comando_bloqueado"
  | "comando_desconhecido"
  | "argumento_obrigatorio"
  | "btw_indisponivel"
  | "btw_sem_conversa"
  | "btw_em_excesso";

/** Um comando que o app não executa: `status` é o HTTP; `motivo`, curto e em pt-BR, para a tela. */
export class ErroDeComando extends Error {
  constructor(
    public readonly codigo: CodigoDoErroDeComando,
    public readonly status: 400 | 409,
    public readonly motivo: string,
    mensagem: string,
  ) {
    super(mensagem);
    this.name = "ErroDeComando";
  }
}

export interface DependenciasDoServicoDeComandos {
  repositorio: Pick<RepositorioDeOrquestradores, "buscarPorId">;
  orquestracao: { enviarComando(id: string, texto: string, comando: ComandoDoTurno, modo: ModoDoTurno): Promise<MensagemEnviada> };
  fonte: FonteDeComandos;
  /** Quem responde a pergunta de lado em cada motor; motor sem executor não tem `/btw`. */
  perguntaDeLado: Partial<Record<Motor, ExecutorDePerguntaDeLado>>;
  /** Os avisos passageiros da tela (o `CanalDeEventos`): os eventos do `/btw` nunca entram no histórico. */
  avisos: { avisar(orquestradorId: string, nome: string, dados: unknown): void };
  /** A pasta de cada conta do Claude, para a pergunta de lado abrir a sessão da conta certa. */
  contasDoClaude?: Pick<ContasParaOsTurnos, "pastaDe"> | undefined;
  gerarId: () => string;
  tempoLimiteDoBtwMs?: number;
  intervaloDosParciaisMs?: number;
  agora?: () => number;
}

export interface PerguntaDeLadoIniciada {
  btwId: string;
  /** Resolve quando a pergunta termina (com ou sem resposta). Nunca rejeita. */
  conclusao: Promise<void>;
}

/**
 * Os comandos de barra do prompt do Orquestrador: a lista do motor, o envio
 * de um comando (um turno com o texto cru, pelo `ServicoDeOrquestracao`) e a
 * pergunta de lado (`/btw`), que roda fora da conversa.
 *
 * Só o que o usuário digita na tela chega aqui: as mensagens de vinculados e
 * de rotinas seguem pelo caminho normal, embrulhadas no bloco de
 * configuração, e nunca executam comando.
 */
export class ServicoDeComandos {
  private readonly perguntasEmAndamento = new Map<string, number>();

  constructor(private readonly dependencias: DependenciasDoServicoDeComandos) {}

  async listar(id: string, modo: ModoDoTurno = "execucao"): Promise<ListaDeComandos> {
    return this.listarDe(this.buscar(id), modo);
  }

  /**
   * Executa um comando digitado ("/compact foco no plano"). Os do app, o
   * `/btw`, os bloqueados e os desconhecidos são recusados com `ErroDeComando`
   * (400); com o Orquestrador ocupado, o `ServicoDeOrquestracao` recusa (409):
   * comandos não entram na fila.
   */
  async executar(id: string, texto: string, modo: ModoDoTurno = "execucao"): Promise<MensagemEnviada> {
    const orquestrador = this.buscar(id);
    const lista = await this.listarDe(orquestrador, modo);
    const digitado = texto.trim();
    const classificacao = classificarTexto(digitado, lista.comandos, lista.motor);
    switch (classificacao.tipo) {
      case "texto":
        throw new ErroDeComando("nao_e_comando", 400, "Comandos começam com /", "O texto não é um comando de barra.");
      case "app":
        throw new ErroDeComando(
          "comando_do_app",
          400,
          "Este comando é do app: a tela o executa",
          `O /${classificacao.nome} é tratado pela tela, não pelo motor.`,
        );
      case "btw":
        throw new ErroDeComando("comando_do_btw", 400, "Use a pergunta de lado (/btw)", "O /btw tem rota própria.");
      case "bloqueado":
        throw new ErroDeComando("comando_bloqueado", 400, classificacao.motivo, `O /${classificacao.nome} não pode ser usado aqui.`);
      case "desconhecido":
        throw new ErroDeComando("comando_desconhecido", 400, classificacao.motivo, `Comando desconhecido: /${classificacao.nome}.`);
      case "sem_argumento":
        throw new ErroDeComando("argumento_obrigatorio", 400, classificacao.motivo, `O /${classificacao.nome} precisa de argumento.`);
      default:
        return this.dependencias.orquestracao.enviarComando(id, digitado, classificacao.comando, modo);
    }
  }

  /**
   * Começa a pergunta de lado e devolve o id dela na hora; a resposta chega
   * pelos eventos `btw_parcial`, `btw_concluido` e `btw_falhou` (avisos
   * passageiros, fora do histórico). Pode rodar com o Orquestrador
   * trabalhando: a cópia da sessão não mexe na conversa principal.
   */
  perguntarDeLado(id: string, pergunta: string): PerguntaDeLadoIniciada {
    const orquestrador = this.buscar(id);
    const motor = orquestrador.configuracao.motorDoOrquestrador;
    const executor = this.dependencias.perguntaDeLado[motor];
    if (!MOTORES_COM_COMANDOS.includes(motor) || executor === undefined) {
      throw new ErroDeComando("btw_indisponivel", 400, MOTIVO_SEM_COMANDOS, "A pergunta de lado ainda não chega a este motor.");
    }
    const conta = motor === "claude-code" ? orquestrador.contaDoUltimoTurnoDoClaude : null;
    const sessao = orquestrador.sessaoDoMotor(motor, conta);
    if (!sessao.iniciada || sessao.id === "") {
      throw new ErroDeComando(
        "btw_sem_conversa",
        409,
        "A conversa ainda não começou",
        "Mande um pedido ao Orquestrador antes de usar o /btw.",
      );
    }
    const emAndamento = this.perguntasEmAndamento.get(id) ?? 0;
    if (emAndamento >= MAXIMO_DE_BTW_SIMULTANEOS) {
      throw new ErroDeComando(
        "btw_em_excesso",
        409,
        `No máximo ${MAXIMO_DE_BTW_SIMULTANEOS} perguntas de lado ao mesmo tempo`,
        "Espere uma pergunta de lado terminar.",
      );
    }
    const btwId = this.dependencias.gerarId();
    const pedido: PedidoDaPerguntaDeLado = {
      orquestradorId: id,
      btwId,
      motor,
      sessaoId: sessao.id,
      pasta: orquestrador.worktree?.caminho ?? orquestrador.pastaDeTrabalho.caminho,
      pastaDoProjeto: orquestrador.pastaDeTrabalho.caminho,
      pastaDeConfiguracaoDoClaude:
        conta === null ? null : (this.dependencias.contasDoClaude?.pastaDe(conta).pastaDeConfiguracao ?? null),
      configuracao: orquestrador.configuracao,
      pergunta: pergunta.trim(),
    };
    this.perguntasEmAndamento.set(id, emAndamento + 1);
    const conclusao = this.responderDeLado(executor, pedido).finally(() => {
      const restantes = (this.perguntasEmAndamento.get(id) ?? 1) - 1;
      if (restantes <= 0) {
        this.perguntasEmAndamento.delete(id);
      } else {
        this.perguntasEmAndamento.set(id, restantes);
      }
    });
    return { btwId, conclusao };
  }

  private async responderDeLado(perguntaDeLado: ExecutorDePerguntaDeLado, pedido: PedidoDaPerguntaDeLado): Promise<void> {
    const agora = this.dependencias.agora ?? Date.now;
    const intervalo = this.dependencias.intervaloDosParciaisMs ?? INTERVALO_DOS_PARCIAIS_DO_BTW_MS;
    const avisar = (evento: EventoDoBtw): void => {
      try {
        this.dependencias.avisos.avisar(pedido.orquestradorId, EVENTO_SSE_DO_BTW, evento);
      } catch (erro) {
        console.warn("[comandos] Falha ao avisar o /btw:", erro);
      }
    };
    // Parciais com no máximo um aviso por intervalo; o último que ficou para trás sai no timer.
    let ultimoAviso: number | null = null;
    let pendente: string | null = null;
    let timer: NodeJS.Timeout | undefined;
    const soltarPendente = (): void => {
      timer = undefined;
      if (pendente !== null) {
        ultimoAviso = agora();
        avisar({ tipo: "btw_parcial", btwId: pedido.btwId, texto: pendente });
        pendente = null;
      }
    };
    const aoParcial = (acumulado: string): void => {
      pendente = acumulado;
      const instante = agora();
      if (ultimoAviso === null || instante - ultimoAviso >= intervalo) {
        if (timer !== undefined) {
          clearTimeout(timer);
        }
        soltarPendente();
      } else if (timer === undefined) {
        timer = setTimeout(soltarPendente, intervalo - (instante - ultimoAviso));
        timer.unref();
      }
    };

    const sinal = AbortSignal.timeout(this.dependencias.tempoLimiteDoBtwMs ?? TEMPO_LIMITE_DO_BTW_MS);
    try {
      const resultado = await perguntaDeLado.perguntar(pedido, aoParcial, sinal);
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      avisar(
        resultado.sucesso
          ? { tipo: "btw_concluido", btwId: pedido.btwId, texto: resultado.texto }
          : { tipo: "btw_falhou", btwId: pedido.btwId, motivo: resultado.motivo },
      );
    } catch (erro) {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      console.warn(`[comandos] A pergunta de lado ${pedido.btwId} falhou:`, erro);
      avisar({ tipo: "btw_falhou", btwId: pedido.btwId, motivo: "A pergunta de lado falhou. Tente de novo." });
    }
  }

  private async listarDe(orquestrador: Orquestrador, modo: ModoDoTurno): Promise<ListaDeComandos> {
    const { configuracao } = orquestrador;
    const motor = configuracao.motorDoOrquestrador;
    if (!MOTORES_COM_COMANDOS.includes(motor)) {
      return { motor, comandos: [], ...motivoPeloCodigo("sem-comandos") };
    }
    const comandos = await this.dependencias.fonte.listar({
      orquestradorId: orquestrador.id,
      motor,
      pastaDoProjeto: orquestrador.pastaDeTrabalho.caminho,
      modo,
      nivelDePermissao: configuracao.nivelDePermissao,
    });
    return { motor, comandos };
  }

  private buscar(id: string): Orquestrador {
    const orquestrador = this.dependencias.repositorio.buscarPorId(id);
    if (orquestrador === null) {
      throw new ErroDeOrquestracao("nao_encontrado", "Orquestrador não encontrado.");
    }
    return orquestrador;
  }
}
