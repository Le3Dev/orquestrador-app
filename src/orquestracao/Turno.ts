import { copiarPedidoDePermissao, PedidoDePermissao } from "../integracoes/PermissaoDoApp";
import { copiarPergunta, PerguntaDoApp } from "../perguntas/PerguntaDoApp";
import { ContaDoClaude } from "../contas-do-claude/ContaDoClaude";
import { categoriaPeloTipoDeMidia, DadosDoAnexo } from "./Anexo";
import { ErroDeOrquestracao } from "./ErroDeOrquestracao";
import { EventoDoMotor, UsoDoTurno } from "./EventoDeOrquestracao";
import { DecisaoDoPlano, ModoDoTurno } from "./ModoDoTurno";
import { Motor, MOTOR_PADRAO } from "./Motor";
import { DadosDoSubagente, Subagente } from "./Subagente";

/**
 * `pausado`: o usuário pausou e o processo não pôde ficar congelado (Windows,
 * app fechado, processo morto durante a pausa); o trabalho continua num turno
 * novo, na mesma sessão, quando ele mandar continuar (ver ADR-51).
 */
export type SituacaoDoTurno = "em_andamento" | "concluido" | "cancelado" | "falhou" | "interrompido" | "pausado";

/**
 * Quem originou o turno: `usuario` (mensagem dele) ou `continuacao` (mensagem
 * automática do app ao retomar o pedido depois de um cartão de permissão).
 */
export type OrigemDoTurno = "usuario" | "continuacao";

export interface DadosDoTurno {
  id: string;
  texto: string;
  iniciadoEm: string;
  encerradoEm: string | null;
  situacao: SituacaoDoTurno;
  resposta: string;
  motivoDaFalha: string | null;
  uso: UsoDoTurno | null;
  subagentes: DadosDoSubagente[];
  anexos: DadosDoAnexo[];
  /** Ausente em turnos gravados antes do modo de planejamento: valem como execução. */
  modo?: ModoDoTurno;
  decisaoDoPlano?: DecisaoDoPlano | null;
  /** Perguntas com opções da resposta final. Ausente em turnos gravados antes do campo: vale []. */
  perguntas?: PerguntaDoApp[];
  /** Pedidos de permissão para integrações da resposta final. Ausente em turnos gravados antes do campo: vale []. */
  permissoes?: PedidoDePermissao[];
  /**
   * O id do motor que executou o turno (embutido ou agente cadastrado). Ausente
   * em turnos gravados antes dos outros motores: valem `claude-code`.
   */
  motor?: Motor;
  /**
   * Se o motor anunciou a sessão neste turno (`sessao_iniciada`), ou seja, se
   * chegou a receber o pedido. Ausente ou nulo em turnos gravados antes do
   * campo: não se sabe (ver `Turno.sessaoIniciada`).
   */
  sessaoIniciada?: boolean | null;
  /**
   * A conta do Claude (principal ou secundária) que atendeu o turno no Claude
   * Code. Ausente ou nula: o login padrão da máquina (turnos de antes das
   * contas, ou de outro motor).
   */
  conta?: ContaDoClaude | null;
  /** Ausente (turnos antigos e os do usuário): vale "usuario". */
  origem?: OrigemDoTurno | undefined;
  /** O comando de barra que o turno executou (nome sem a barra). Ausente nos turnos normais. */
  comando?: string | undefined;
}

/**
 * Uma mensagem do usuário ao Orquestrador e tudo o que ela desencadeou: os
 * Subagentes lançados e a resposta final. Objeto interno do agregado
 * `Orquestrador`.
 *
 * Num turno de planejamento, a resposta final é um Plano: ao concluir, ele
 * fica pendente até o usuário aprová-lo ou descartá-lo. O mesmo vale para um
 * turno de execução em que o Orquestrador propôs um Plano antes de mexer.
 */
export class Turno {
  private constructor(
    public readonly id: string,
    public readonly texto: string,
    private readonly iniciadoEmMs: number,
    private encerradoEmMs: number | null,
    private situacaoAtual: SituacaoDoTurno,
    private respostaFinal: string,
    private motivo: string | null,
    private usoFinal: UsoDoTurno | null,
    private readonly subagentes: Subagente[],
    public readonly anexos: readonly DadosDoAnexo[],
    public readonly modo: ModoDoTurno,
    private decisao: DecisaoDoPlano | null,
    private perguntasDaResposta: readonly PerguntaDoApp[],
    /** O motor que executa o turno (o do Orquestrador, ou o de reserva que assumiu o pedido). */
    public readonly motor: Motor,
    private sessaoAnunciada: boolean | null,
    /** A conta do Claude que atendeu o turno; nula no login padrão e nos outros motores. */
    public readonly conta: ContaDoClaude | null = null,
    private pedidosDePermissao: PedidoDePermissao[] = [],
    public readonly origem: OrigemDoTurno = "usuario",
    /** O comando de barra que o turno executa (nome sem a barra); nulo nos turnos normais. */
    public readonly comando: string | null = null,
  ) {}

  static iniciar(
    id: string,
    texto: string,
    agora: Date,
    anexos: readonly DadosDoAnexo[] = [],
    modo: ModoDoTurno = "execucao",
    motor: Motor = MOTOR_PADRAO,
    conta: ContaDoClaude | null = null,
    origem: OrigemDoTurno = "usuario",
    comando: string | null = null,
  ): Turno {
    return new Turno(id, texto, agora.getTime(), null, "em_andamento", "", null, null, [], anexos, modo, null, [], motor, false, conta, [], origem, comando);
  }

  static reconstituir(dados: DadosDoTurno): Turno {
    return new Turno(
      dados.id,
      dados.texto,
      Date.parse(dados.iniciadoEm),
      dados.encerradoEm === null ? null : Date.parse(dados.encerradoEm),
      dados.situacao,
      dados.resposta,
      dados.motivoDaFalha,
      dados.uso,
      dados.subagentes.map((subagente) => Subagente.reconstituir(subagente)),
      // Turnos gravados antes de existirem anexos não têm o campo; os que só
      // tinham imagens não têm a categoria (o arquivo pode vir sem ela): deduz-se pelo tipo gravado.
      (dados.anexos ?? []).map((anexo) => ({
        ...anexo,
        categoria: anexo.categoria ?? categoriaPeloTipoDeMidia(anexo.tipoDeMidia),
      })),
      // Nem os gravados antes do modo de planejamento: eram todos de execução.
      dados.modo ?? "execucao",
      dados.decisaoDoPlano ?? null,
      (dados.perguntas ?? []).map(copiarPergunta),
      // Nem os gravados antes dos outros motores: rodaram no Claude Code.
      dados.motor ?? MOTOR_PADRAO,
      // Nem os gravados antes da marca da sessão: não se sabe se o motor viu o pedido.
      dados.sessaoIniciada ?? null,
      dados.conta ?? null,
      (dados.permissoes ?? []).map(copiarPedidoDePermissao),
      dados.origem === "continuacao" ? "continuacao" : "usuario",
      dados.comando ?? null,
    );
  }

  get situacao(): SituacaoDoTurno {
    return this.situacaoAtual;
  }

  get emAndamento(): boolean {
    return this.situacaoAtual === "em_andamento";
  }

  get iniciadoEm(): Date {
    return new Date(this.iniciadoEmMs);
  }

  get resposta(): string {
    return this.respostaFinal;
  }

  get motivoDaFalha(): string | null {
    return this.motivo;
  }

  get subagentesAtivos(): number {
    return this.subagentes.filter((subagente) => subagente.ativo).length;
  }

  /**
   * `null` em turnos de execução que não propuseram Plano e em planejamentos
   * que não chegaram a entregá-lo.
   */
  get decisaoDoPlano(): DecisaoDoPlano | null {
    return this.decisao;
  }

  /** As perguntas com opções que o Orquestrador fez na resposta final; vazio se nenhuma. */
  get perguntas(): readonly PerguntaDoApp[] {
    return this.perguntasDaResposta;
  }

  /** Os pedidos de permissão para integrações da resposta final; vazio se nenhum. */
  get permissoes(): readonly PedidoDePermissao[] {
    return this.pedidosDePermissao;
  }

  /** O pedido de permissão com esse id, ou nulo se não é deste turno. */
  buscarPermissao(pedidoId: string): PedidoDePermissao | null {
    return this.pedidosDePermissao.find((pedido) => pedido.id === pedidoId) ?? null;
  }

  /** Registra a decisão do usuário sobre um pedido de permissão deste turno. */
  resolverPermissao(pedidoId: string, estado: "permitida" | "recusada"): PedidoDePermissao | null {
    const pedido = this.buscarPermissao(pedidoId);
    if (pedido === null) {
      return null;
    }
    pedido.estado = estado;
    return copiarPedidoDePermissao(pedido);
  }

  /**
   * Se o motor anunciou a sessão neste turno (`sessao_iniciada`): só então o
   * pedido chegou a ele. Falso enquanto o processo não nasceu ou não registrou
   * a sessão; `null` em turnos gravados antes da marca (não se sabe).
   */
  get sessaoIniciada(): boolean | null {
    return this.sessaoAnunciada;
  }

  /** O Plano deste turno aguarda o usuário aprovar ou descartar. */
  get planoPendente(): boolean {
    return this.decisao === "pendente";
  }

  /** Aplica o que o motor observou. Eventos que não mudam o resumo do turno são ignorados. */
  registrar(evento: EventoDoMotor): void {
    switch (evento.tipo) {
      case "sessao_iniciada":
        this.sessaoAnunciada = true;
        return;
      case "subagente_iniciado":
        if (!this.subagentes.some((subagente) => subagente.id === evento.subagenteId)) {
          this.subagentes.push(Subagente.iniciar(evento.subagenteId, evento.descricao));
        }
        return;
      case "progresso_do_subagente":
        this.subagente(evento.subagenteId)?.registrarProgresso(evento.tokens, evento.duracaoMs);
        return;
      case "subagente_concluido":
        this.subagente(evento.subagenteId)?.concluir(
          evento.situacao,
          evento.resumo,
          evento.tokens,
          evento.duracaoMs,
        );
        return;
      default:
        return;
    }
  }

  /**
   * `planoProposto`: num turno de execução, o Orquestrador achou o pedido
   * grande e respondeu com um Plano em vez de executar.
   * `perguntas`: as perguntas com opções da resposta, já fora do texto.
   */
  concluir(
    resposta: string,
    uso: UsoDoTurno,
    agora: Date,
    planoProposto = false,
    perguntas: readonly PerguntaDoApp[] = [],
    permissoes: readonly PedidoDePermissao[] = [],
  ): void {
    this.respostaFinal = resposta;
    this.perguntasDaResposta = perguntas.map(copiarPergunta);
    this.pedidosDePermissao = permissoes.map(copiarPedidoDePermissao);
    this.usoFinal = uso;
    if (this.modo === "planejamento" || planoProposto) {
      // A resposta é o Plano: nada foi executado ainda, o usuário decide.
      this.decisao = "pendente";
    }
    this.encerrar("concluido", agora);
  }

  decidirPlano(decisao: Exclude<DecisaoDoPlano, "pendente">): void {
    if (!this.planoPendente) {
      throw new ErroDeOrquestracao("sem_plano_pendente", "Este pedido não tem plano aguardando aprovação.");
    }
    this.decisao = decisao;
  }

  cancelar(agora: Date): void {
    this.encerrar("cancelado", agora);
  }

  falhar(motivo: string, agora: Date): void {
    this.motivo = motivo;
    this.encerrar("falhou", agora);
  }

  /** Pausado sem processo vivo para continuar: segue num turno novo, na mesma sessão (ver ADR-51). */
  pausar(agora: Date): void {
    this.encerrar("pausado", agora);
  }

  /** O servidor parou no meio do turno; o processo do Claude Code já não existe. */
  interromper(agora: Date): void {
    this.encerrar("interrompido", agora);
  }

  paraDados(): DadosDoTurno {
    return {
      id: this.id,
      texto: this.texto,
      iniciadoEm: new Date(this.iniciadoEmMs).toISOString(),
      encerradoEm: this.encerradoEmMs === null ? null : new Date(this.encerradoEmMs).toISOString(),
      situacao: this.situacaoAtual,
      resposta: this.respostaFinal,
      motivoDaFalha: this.motivo,
      uso: this.usoFinal,
      subagentes: this.subagentes.map((subagente) => subagente.paraDados()),
      anexos: [...this.anexos],
      modo: this.modo,
      decisaoDoPlano: this.decisao,
      perguntas: this.perguntasDaResposta.map(copiarPergunta),
      permissoes: this.pedidosDePermissao.map(copiarPedidoDePermissao),
      motor: this.motor,
      sessaoIniciada: this.sessaoAnunciada,
      ...(this.conta === null ? {} : { conta: this.conta }),
      ...(this.origem === "continuacao" ? { origem: this.origem } : {}),
      ...(this.comando === null ? {} : { comando: this.comando }),
    };
  }

  private encerrar(situacao: Exclude<SituacaoDoTurno, "em_andamento">, agora: Date): void {
    this.situacaoAtual = situacao;
    this.encerradoEmMs = agora.getTime();
    for (const subagente of this.subagentes) {
      subagente.interromper();
    }
  }

  private subagente(id: string): Subagente | undefined {
    return this.subagentes.find((subagente) => subagente.id === id);
  }
}
