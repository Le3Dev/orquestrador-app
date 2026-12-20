import { copiarPedidoDePermissao, PedidoDePermissao } from "../integracoes/PermissaoDoApp";
import { copiarPergunta, PerguntaDoApp } from "../perguntas/PerguntaDoApp";
import { Anexo, problemaDosAnexosDaMensagem } from "./Anexo";
import { EstadoDoBloco, estadoDoBlocoDosDados } from "./BlocoDeConfiguracaoIncremental";
import {
  AlteracoesDaConfiguracao,
  ConfiguracaoDoOrquestrador,
  DadosDaConfiguracao,
} from "./ConfiguracaoDoOrquestrador";
import { ConsumoDoTurno } from "./ConsumoDoTurno";
import { ContaDoClaude } from "../contas-do-claude/ContaDoClaude";
import { contextoDaTroca as montarContextoDaTroca } from "./ContextoDaConversa";
import { ErroDeOrquestracao } from "./ErroDeOrquestracao";
import { CausaDaRecuperacao, EventoDeOrquestracao, EventoDoMotor, UsoDoTurno } from "./EventoDeOrquestracao";
import { ModoDoTurno } from "./ModoDoTurno";
import type { CausaDaFalha } from "./MotorDeAgentes";
import { ehMotor, Motor, MOTOR_PADRAO } from "./Motor";
import { PastaDeTrabalho } from "./PastaDeTrabalho";
import { DadosDaPausa, ehDadosDaPausa, ModoDaPausa } from "./Pausa";
import {
  DadosDoPedidoNaFila,
  MotivoDaRetiradaDaFila,
  PedidoNaFila,
  TAMANHO_MAXIMO_DA_MENSAGEM,
} from "./PedidoNaFila";
import {
  NomeDaPredefinicao,
  PredefinicaoDeConfiguracao,
  predefinicaoCorrespondente,
} from "./PredefinicaoDeConfiguracao";
import { DadosDoTurno, OrigemDoTurno, Turno } from "./Turno";

export { TAMANHO_MAXIMO_DA_MENSAGEM } from "./PedidoNaFila";

export const TAMANHO_MAXIMO_DO_NOME = 60;
/** Quantos pedidos cabem na fila de um Orquestrador. */
export const LIMITE_DA_FILA = 10;

/** `pausado`: sempre que há uma pausa (ver ADR-51), com o turno congelado ou já encerrado como `pausado`. */
export type SituacaoDoOrquestrador = "ocioso" | "trabalhando" | "pausado";

/** O nome aparado, de 1 a `TAMANHO_MAXIMO_DO_NOME` caracteres: vale ao criar e ao renomear. */
function nomeValido(nome: string): string {
  const aparado = nome.trim();
  if (aparado === "") {
    throw new ErroDeOrquestracao("dados_invalidos", "Dê um nome ao orquestrador.");
  }
  if (aparado.length > TAMANHO_MAXIMO_DO_NOME) {
    throw new ErroDeOrquestracao(
      "dados_invalidos",
      `O nome do orquestrador deve ter até ${TAMANHO_MAXIMO_DO_NOME} caracteres.`,
    );
  }
  return aparado;
}

/**
 * Os textos gravados por motor, só os de motor conhecido (`serve`) e com
 * conteúdo: um `orquestrador.json` editado à mão não pode derrubar a leitura.
 */
function textosPorMotor(
  gravados: Partial<Record<Motor, string>> | undefined,
  serve: (motor: Motor) => boolean,
): Partial<Record<Motor, string>> {
  const validos: Partial<Record<Motor, string>> = {};
  for (const [motor, texto] of Object.entries(gravados ?? {})) {
    if (ehMotor(motor) && serve(motor) && typeof texto === "string" && texto.trim() !== "") {
      validos[motor] = texto;
    }
  }
  return validos;
}

/**
 * A fila do Orquestrador já tem `LIMITE_DA_FILA` pedidos: conflito com o
 * estado atual (HTTP 409), como um turno em andamento. Fica à parte do
 * `ErroDeOrquestracao` porque `fila_cheia` não está entre os `MotivoDoErro`.
 */
export class ErroDeFilaCheia extends Error {
  readonly motivo = "fila_cheia";

  constructor(mensagem: string) {
    super(mensagem);
    this.name = "ErroDeFilaCheia";
  }
}

/**
 * Worktree git isolado deste Orquestrador. `ativo` diz se ele existe e está em
 * uso agora (um turno rodando dentro dele); entre turnos sem alterações, o
 * worktree é removido e o estado volta a `null`.
 */
export interface DadosDoWorktree {
  branch: string;
  caminho: string;
  ativo: boolean;
}

/**
 * A retomada automática marcada depois de um turno que travou ou falhou (ver
 * ADR-36). Fica no agregado, e no `orquestrador.json`, para sobreviver a um
 * reinício do app durante a espera.
 */
export interface DadosDaRetomadaPendente {
  /** O turno que travou ou falhou. */
  deTurnoId: string;
  causa: CausaDaRecuperacao;
  /** A tentativa que a retomada vai fazer (1 na primeira). */
  tentativa: number;
  /** ISO: quando retomar. */
  retomarEm: string;
}

export interface DadosDoOrquestrador {
  id: string;
  nome: string;
  pastaDeTrabalho: string;
  /** A sessão do Claude Code: o id gerado pelo app. As dos outros motores ficam em `sessoesDosMotores`. */
  sessaoId: string;
  /** Se a sessão do Claude Code já existe. */
  sessaoIniciada: boolean;
  criadoEm: string;
  configuracao: DadosDaConfiguracao;
  turnos: DadosDoTurno[];
  worktree?: DadosDoWorktree | null;
  /** Ausente nos `orquestrador.json` gravados antes da fila: vale fila vazia. */
  fila?: DadosDoPedidoNaFila[];
  /**
   * Se algum pedido da conversa atual já levou instruções personalizadas.
   * Ausente nos dados gravados antes de elas existirem: vale `false`.
   */
  instrucoesNaConversa?: boolean | undefined;
  /** Ausente nos dados gravados antes de a retomada ser gravada: vale nenhuma. */
  retomadaPendente?: DadosDaRetomadaPendente | null | undefined;
  /**
   * As sessões que os motores diferentes do Claude Code criaram nesta
   * conversa: o id que cada um devolveu. Ausente nos dados gravados antes dos
   * outros motores: vale nenhuma.
   */
  sessoesDosMotores?: Partial<Record<Motor, string>> | undefined;
  /**
   * O último bloco `<configuracao-do-pedido>` completo enviado à sessão do
   * Claude Code (hash, linhas e contador de pedidos). Ausente: o próximo vai completo.
   */
  blocoDaSessao?: EstadoDoBloco | null | undefined;
  /**
   * O último `liberaEm` conhecido do limite de uso de cada motor (ISO): enquanto
   * não passa, um pedido novo não começa nesse motor. Ausente nos dados gravados
   * antes dos outros motores: vale nenhum.
   */
  liberaEmDosMotores?: Partial<Record<Motor, string>> | undefined;
  /** A pausa pedida pelo usuário (ver ADR-51). Ausente nos dados gravados antes dela: vale nenhuma. */
  pausa?: DadosDaPausa | null | undefined;
}

export interface NovoOrquestrador {
  id: string;
  nome: string;
  pastaDeTrabalho: PastaDeTrabalho;
  sessaoId: string;
  configuracao: ConfiguracaoDoOrquestrador;
  agora: Date;
}

/**
 * Raiz do agregado: uma conversa com o Claude sobre uma pasta de trabalho,
 * com os Turnos dessa conversa.
 *
 * A regra central mora aqui: um Orquestrador atende um pedido por vez. Vários
 * Orquestradores podem trabalhar ao mesmo tempo, cada um na sua pasta — é a
 * separação que permite cuidar de dois projetos em paralelo sem que um pedido
 * atropele o outro.
 *
 * Os pedidos que chegam enquanto ele trabalha esperam na fila (até
 * `LIMITE_DA_FILA`), na ordem em que chegaram.
 *
 * Cada mudança de estado devolve o evento correspondente, que o serviço grava
 * no histórico e publica para a tela.
 */
export class Orquestrador {
  private constructor(
    public readonly id: string,
    private nomeAtual: string,
    public readonly pastaDeTrabalho: PastaDeTrabalho,
    private sessaoAtual: string,
    private readonly criadoEmMs: number,
    private sessaoJaIniciada: boolean,
    private configuracaoAtual: ConfiguracaoDoOrquestrador,
    private turnos: Turno[],
    private worktreeAtual: DadosDoWorktree | null,
    private filaAtual: PedidoNaFila[],
    private instrucoesJaEnviadas: boolean,
    private retomadaAtual: DadosDaRetomadaPendente | null,
    /** As sessões criadas pelos motores que não são o Claude Code (o Claude usa `sessaoAtual`). */
    private sessoesDosOutrosMotores: Partial<Record<Motor, string>>,
    private liberaEmPorMotor: Partial<Record<Motor, string>>,
    private pausaAtual: DadosDaPausa | null,
    private blocoEnviado: EstadoDoBloco | null = null,
  ) {}

  /** O último bloco de configuração completo enviado à sessão do Claude Code, ou `null`. */
  get blocoDaSessao(): EstadoDoBloco | null {
    return this.blocoEnviado;
  }

  registrarBlocoDaSessao(estado: EstadoDoBloco | null): void {
    this.blocoEnviado = estado;
  }

  static criar(novo: NovoOrquestrador): Orquestrador {
    return new Orquestrador(
      novo.id,
      nomeValido(novo.nome),
      novo.pastaDeTrabalho,
      novo.sessaoId,
      novo.agora.getTime(),
      false,
      novo.configuracao,
      [],
      null,
      [],
      false,
      null,
      {},
      {},
      null,
    );
  }

  static reconstituir(dados: DadosDoOrquestrador): Orquestrador {
    return new Orquestrador(
      dados.id,
      dados.nome,
      PastaDeTrabalho.reconstituir(dados.pastaDeTrabalho),
      dados.sessaoId,
      Date.parse(dados.criadoEm),
      dados.sessaoIniciada,
      ConfiguracaoDoOrquestrador.de(dados.configuracao),
      dados.turnos.map((turno) => Turno.reconstituir(turno)),
      // Ao reabrir, nenhum turno está de fato rodando: um worktree salvo como
      // "ativo" era de um turno interrompido pela queda do servidor.
      dados.worktree === undefined || dados.worktree === null ? null : { ...dados.worktree, ativo: false },
      (dados.fila ?? []).map((pedido) => PedidoNaFila.reconstituir(pedido)),
      dados.instrucoesNaConversa ?? false,
      dados.retomadaPendente === undefined || dados.retomadaPendente === null ? null : { ...dados.retomadaPendente },
      // A sessão do Claude Code vive em `sessaoId`: uma entrada dele aqui não vale.
      textosPorMotor(dados.sessoesDosMotores, (motor) => motor !== MOTOR_PADRAO),
      textosPorMotor(dados.liberaEmDosMotores, () => true),
      ehDadosDaPausa(dados.pausa) ? { desde: dados.pausa.desde, modo: dados.pausa.modo } : null,
      estadoDoBlocoDosDados(dados.blocoDaSessao),
    );
  }

  get nome(): string {
    return this.nomeAtual;
  }

  /**
   * Troca o nome, com a mesma regra da criação. Só muda o que a tela mostra:
   * vale também com um turno em andamento. Trocar pelo mesmo nome não conta
   * como alteração (`null`, sem evento).
   */
  renomear(nome: string): EventoDeOrquestracao | null {
    const novo = nomeValido(nome);
    if (novo === this.nomeAtual) {
      return null;
    }
    this.nomeAtual = novo;
    return { tipo: "orquestrador_renomeado", nome: novo };
  }

  get configuracao(): ConfiguracaoDoOrquestrador {
    return this.configuracaoAtual;
  }

  /** O worktree isolado deste Orquestrador, ou `null` quando não há um. */
  get worktree(): DadosDoWorktree | null {
    return this.worktreeAtual === null ? null : { ...this.worktreeAtual };
  }

  /** Registra o worktree em uso para o turno atual. */
  usarWorktree(branch: string, caminho: string): void {
    this.worktreeAtual = { branch, caminho, ativo: true };
  }

  /** O worktree segue existindo mas nenhum turno o usa agora. */
  liberarWorktree(): void {
    if (this.worktreeAtual !== null) {
      this.worktreeAtual = { ...this.worktreeAtual, ativo: false };
    }
  }

  /** Worktree removido: sem estado a expor. */
  limparWorktree(): void {
    this.worktreeAtual = null;
  }

  /** A sessão do Claude Code da conversa atual; muda quando a conversa é limpa. */
  get sessaoId(): string {
    return this.sessaoAtual;
  }

  /**
   * Se a sessão do Claude Code já existe. Define se o próximo turno começa uma
   * sessão nova ou retoma a anterior — é o que dá memória à conversa.
   */
  get sessaoIniciada(): boolean {
    return this.sessaoJaIniciada;
  }

  /**
   * A sessão que `motor` guarda da conversa atual. No Claude Code, o id
   * gerado pelo app. Nos outros, o que o próprio motor criou; sem sessão ainda,
   * `id` vazio e `iniciada` falsa: o próximo turno dele cria uma.
   */
  sessaoDoMotor(motor: Motor, conta: ContaDoClaude | null = null): { id: string; iniciada: boolean } {
    if (motor === "claude-code") {
      // Cada conta do Claude tem a própria pasta de configuração: a sessão de uma não abre na outra. A conta
      // só tem a sessão se algum turno dela chegou a anunciá-la; o login padrão segue a marca de sempre.
      const iniciada =
        conta === null
          ? this.sessaoJaIniciada
          : this.turnos.some((turno) => turno.conta === conta && turno.sessaoIniciada === true);
      return { id: this.sessaoAtual, iniciada };
    }
    const id = this.sessoesDosOutrosMotores[motor];
    return id === undefined ? { id: "", iniciada: false } : { id, iniciada: true };
  }

  /**
   * Guarda a sessão que um motor criou (o id que ele devolveu). Vazio não vale,
   * e o Claude Code não entra aqui: a sessão dele é a que o app gerou.
   */
  registrarSessaoDoMotor(motor: Motor, sessaoId: string): void {
    const id = sessaoId.trim();
    if (motor === "claude-code" || id === "") {
      return;
    }
    this.sessoesDosOutrosMotores = { ...this.sessoesDosOutrosMotores, [motor]: id };
  }

  /** O último `liberaEm` conhecido do limite de uso do motor (ISO), ou `null`. */
  liberaEmDoMotor(motor: Motor): string | null {
    return this.liberaEmPorMotor[motor] ?? null;
  }

  /**
   * Guarda quando o limite de uso do motor libera. Sem horário (ou ilegível),
   * não há o que guardar: o pedido seguinte tenta o motor de novo.
   */
  registrarLimiteDoMotor(motor: Motor, liberaEm: string | null): void {
    if (liberaEm === null || Number.isNaN(Date.parse(liberaEm))) {
      return;
    }
    this.liberaEmPorMotor = { ...this.liberaEmPorMotor, [motor]: liberaEm };
  }

  /** O motor respondeu bem: o limite que se conhecia dele já não vale. */
  liberarLimiteDoMotor(motor: Motor): void {
    if (this.liberaEmPorMotor[motor] === undefined) {
      return;
    }
    const restantes = { ...this.liberaEmPorMotor };
    delete restantes[motor];
    this.liberaEmPorMotor = restantes;
  }

  /**
   * O motor com que um pedido novo começa: o do Orquestrador, salvo se o
   * limite de uso dele ainda não liberou — então o primeiro da reserva cujo
   * limite já liberou. Com todos no limite, o principal: o pedido tenta e entra
   * na espera de sempre.
   *
   * `preferido`: o motor que o pedido pede para continuar (a execução de um
   * Plano segue no motor que o propôs, que guarda a conversa dele); vale se
   * está na ordem do Orquestrador e fora do limite.
   */
  motorParaComecar(agora: Date, preferido?: Motor): Motor {
    const ordem = this.configuracaoAtual.motoresEmOrdem;
    const livre = (motor: Motor): boolean => this.limiteAtivoDoMotor(motor, agora) === null;
    if (preferido !== undefined && ordem.includes(preferido) && livre(preferido)) {
      return preferido;
    }
    return ordem.find(livre) ?? this.configuracaoAtual.motorDoOrquestrador;
  }

  /** Quando o limite de uso do motor libera (ISO), se ainda não liberou em `agora`; senão `null`. */
  limiteAtivoDoMotor(motor: Motor, agora: Date): string | null {
    const liberaEm = this.liberaEmPorMotor[motor];
    return liberaEm !== undefined && Date.parse(liberaEm) > agora.getTime() ? liberaEm : null;
  }

  /**
   * O que a sessão de `motor` não viu da conversa, para ele assumir o pedido
   * sem perder o fio (ver `contextoDaTroca`). Um turno em andamento não entra:
   * é o pedido que vai rodar agora.
   */
  contextoDaTroca(motor: Motor, conta: ContaDoClaude | null = null): string | null {
    // Os turnos de comando de barra não são conversa: nem entram no contexto, nem contam como participação.
    return montarContextoDaTroca(
      this.turnos.filter((turno) => turno.comando === null).map((turno) => ({
        texto: turno.texto,
        resposta: turno.resposta,
        situacao: turno.situacao,
        motivoDaFalha: turno.motivoDaFalha,
        motor: turno.motor,
        conta: turno.conta,
      })),
      motor,
      conta,
    );
  }

  /** A conta do Claude do último turno que rodou no Claude Code; `null` se foi o login padrão ou não houve. */
  get contaDoUltimoTurnoDoClaude(): ContaDoClaude | null {
    return [...this.turnos].reverse().find((turno) => turno.motor === "claude-code")?.conta ?? null;
  }

  /** A conta do Claude que atendeu o turno; `null` no login padrão, em outro motor ou sem o turno. */
  contaDoTurno(turnoId: string): ContaDoClaude | null {
    return this.turnos.find((turno) => turno.id === turnoId)?.conta ?? null;
  }

  get criadoEm(): Date {
    return new Date(this.criadoEmMs);
  }

  get turnoEmAndamento(): Turno | null {
    return this.turnos.find((turno) => turno.emAndamento) ?? null;
  }

  get situacao(): SituacaoDoOrquestrador {
    if (this.pausaAtual !== null) {
      return "pausado";
    }
    return this.turnoEmAndamento === null ? "ocioso" : "trabalhando";
  }

  /** A pausa pedida pelo usuário, ou `null` sem nenhuma (ver ADR-51). */
  get pausa(): DadosDaPausa | null {
    return this.pausaAtual === null ? null : { ...this.pausaAtual };
  }

  /**
   * Confere se dá para pausar agora: só com um turno em andamento e sem outra
   * pausa. Vem antes de congelar os processos, para não parar nada à toa.
   */
  conferirPausa(): void {
    if (this.pausaAtual !== null) {
      throw new ErroDeOrquestracao("orquestrador_pausado", `"${this.nome}" já está pausado.`);
    }
    if (this.turnoEmAndamento === null) {
      throw new ErroDeOrquestracao("sem_turno_em_andamento", `"${this.nome}" não está trabalhando em nenhum pedido.`);
    }
  }

  /**
   * Pausa o turno em andamento. `congelado`: os processos já estão parados e
   * o turno segue em andamento. `retomada`: o processo vai ser encerrado, e o
   * turno termina `pausado` (`encerrarTurnoPausado`).
   */
  pausar(modo: ModoDaPausa, agora: Date): EventoDeOrquestracao {
    this.conferirPausa();
    const turno = this.turnoEmAndamento as Turno;
    this.pausaAtual = { desde: agora.toISOString(), modo };
    return { tipo: "orquestrador_pausado", orquestradorId: this.id, turnoId: turno.id, pausa: { ...this.pausaAtual } };
  }

  /**
   * O turno pausado terminou sem processo para continuar: fica `pausado`, e a
   * pausa passa a `retomada`. Se ela estava `congelado` (o processo morreu ou
   * o app fechou), devolve o `orquestrador_pausado` do modo novo; senão `null`.
   */
  encerrarTurnoPausado(turnoId: string, agora: Date): EventoDeOrquestracao | null {
    const turno = this.turnoAtivo(turnoId);
    turno.pausar(agora);
    const anterior = this.pausaAtual;
    this.pausaAtual = { desde: anterior?.desde ?? agora.toISOString(), modo: "retomada" };
    if (anterior !== null && anterior.modo === "retomada") {
      return null;
    }
    return { tipo: "orquestrador_pausado", orquestradorId: this.id, turnoId, pausa: { ...this.pausaAtual } };
  }

  /** Sai da pausa; `sem_pausa` se não havia uma. */
  continuar(): EventoDeOrquestracao {
    if (this.pausaAtual === null) {
      throw new ErroDeOrquestracao("sem_pausa", `"${this.nome}" não está pausado.`);
    }
    const { modo } = this.pausaAtual;
    this.pausaAtual = null;
    return { tipo: "orquestrador_continuado", orquestradorId: this.id, modo };
  }

  /**
   * Sai da pausa porque o usuário cancelou, ou porque o turno concluiu antes
   * de a pausa valer. Sem pausa, `null`.
   */
  limparPausa(cancelado: boolean): EventoDeOrquestracao | null {
    if (this.pausaAtual === null) {
      return null;
    }
    const { modo } = this.pausaAtual;
    this.pausaAtual = null;
    return { tipo: "orquestrador_continuado", orquestradorId: this.id, modo, ...(cancelado ? { cancelado: true as const } : {}) };
  }

  get ultimoTurno(): Turno | null {
    return this.turnos.at(-1) ?? null;
  }

  get totalDeTurnos(): number {
    return this.turnos.length;
  }

  /**
   * O turno cujo Plano aguarda a decisão do usuário. Só o último turno conta:
   * um pedido novo deixa para trás o Plano anterior.
   */
  get turnoComPlanoPendente(): Turno | null {
    const ultimo = this.ultimoTurno;
    return ultimo !== null && ultimo.planoPendente ? ultimo : null;
  }

  /** A retomada automática marcada, ou `null` sem nenhuma. */
  get retomadaPendente(): DadosDaRetomadaPendente | null {
    return this.retomadaAtual === null ? null : { ...this.retomadaAtual };
  }

  /** Marca (ou remarca) a retomada automática; no máximo uma por Orquestrador. */
  agendarRetomada(retomada: DadosDaRetomadaPendente): void {
    this.retomadaAtual = { ...retomada };
  }

  /** Tira a retomada marcada; diz se havia uma. */
  limparRetomada(): boolean {
    const havia = this.retomadaAtual !== null;
    this.retomadaAtual = null;
    return havia;
  }

  /** Os pedidos à espera, na ordem em que vão sair (o primeiro sai antes). */
  get fila(): readonly PedidoNaFila[] {
    return [...this.filaAtual];
  }

  /**
   * Guarda um pedido no fim da fila. Vale com ou sem turno em andamento: sem
   * turno, o pedido espera até o usuário mandar enviar.
   */
  enfileirarPedido(pedido: PedidoNaFila, naFrente = false): EventoDeOrquestracao {
    if (this.filaAtual.length >= LIMITE_DA_FILA) {
      throw new ErroDeFilaCheia(`A fila de "${this.nome}" está cheia (máximo ${LIMITE_DA_FILA} pedidos).`);
    }
    if (naFrente) {
      // A mensagem mandada com o Orquestrador congelado (ver ADR-51): sai antes das outras.
      this.filaAtual.unshift(pedido);
      return { tipo: "pedido_enfileirado", pedido: pedido.paraDados(), naFrente: true };
    }
    this.filaAtual.push(pedido);
    return { tipo: "pedido_enfileirado", pedido: pedido.paraDados() };
  }

  /** O pedido da fila com esse id. */
  pedidoDaFila(pedidoId: string): PedidoNaFila {
    const pedido = this.filaAtual.find((candidato) => candidato.id === pedidoId);
    if (pedido === undefined) {
      throw new ErroDeOrquestracao("nao_encontrado", "Pedido não encontrado na fila.");
    }
    return pedido;
  }

  /** Tira o pedido da fila: o usuário o removeu ou ele virou um turno (`enviado`). */
  retirarDaFila(pedidoId: string, motivo: MotivoDaRetiradaDaFila): EventoDeOrquestracao {
    const pedido = this.pedidoDaFila(pedidoId);
    this.filaAtual = this.filaAtual.filter((candidato) => candidato !== pedido);
    return { tipo: "pedido_retirado_da_fila", pedidoId, motivo };
  }

  /**
   * O pedido que sai sozinho da fila depois do turno `turnoId`, ou `null`
   * quando a fila deve esperar o usuário. Ela só anda se esse turno ainda é o
   * último da conversa e terminou concluído, sem Plano aguardando decisão:
   * cancelado, com falha, interrompido ou com Plano pendente, a fila pausa
   * (o usuário segue com "enviar agora"). Outro turno já iniciado depois dele
   * também pausa: a fila anda quando esse outro terminar.
   */
  proximoDaFilaApos(turnoId: string): PedidoNaFila | null {
    const ultimo = this.ultimoTurno;
    if (ultimo === null || ultimo.id !== turnoId || ultimo.situacao !== "concluido" || ultimo.planoPendente) {
      return null;
    }
    return this.filaAtual[0] ?? null;
  }

  /** Aplicativos liberados ao controle do computador até o fim do pedido: só em memória, nunca gravados. */
  private readonly aplicativosLiberados = new Set<string>();

  liberarAplicativo(aplicativo: string): void {
    this.aplicativosLiberados.add(aplicativo);
  }

  aplicativoLiberado(aplicativo: string): boolean {
    return this.aplicativosLiberados.has(aplicativo);
  }

  /** Esquece os aplicativos liberados (nova mensagem do usuário ou controle do computador desligado). */
  limparAplicativosLiberados(): void {
    this.aplicativosLiberados.clear();
  }

  /** Vale a partir do próximo turno; um turno em andamento segue com a configuração com que começou. */
  alterarConfiguracao(alteracoes: AlteracoesDaConfiguracao): EventoDeOrquestracao {
    this.configuracaoAtual = this.configuracaoAtual.com(alteracoes);
    if (!this.configuracaoAtual.controleDoComputador) {
      this.aplicativosLiberados.clear();
    }
    return { tipo: "configuracao_alterada", configuracao: this.configuracaoAtual.paraDados() };
  }

  /**
   * Aplica uma predefinição (ex.: "Modo econômico"): só os campos dela mudam,
   * e a configuração segue editável depois. Vale a partir do próximo turno.
   */
  aplicarPredefinicao(predefinicao: PredefinicaoDeConfiguracao): EventoDeOrquestracao {
    this.configuracaoAtual = predefinicao.aplicarEm(this.configuracaoAtual);
    if (!this.configuracaoAtual.controleDoComputador) {
      this.aplicativosLiberados.clear();
    }
    return {
      tipo: "configuracao_alterada",
      configuracao: this.configuracaoAtual.paraDados(),
      predefinicao: predefinicao.nome,
    };
  }

  /** A predefinição cujos campos batem com a configuração atual, ou `null`. */
  get predefinicaoCorrespondente(): NomeDaPredefinicao | null {
    return predefinicaoCorrespondente(this.configuracaoAtual);
  }

  /**
   * Registra quanto um turno já encerrado gastou. Um turno que não terminou
   * com sucesso (cancelado, com falha, interrompido) pode ter parado antes de
   * gastar tudo o que gastaria: o consumo fica marcado como parcial.
   */
  registrarConsumoDoTurno(turnoId: string, consumo: ConsumoDoTurno): EventoDeOrquestracao {
    const turno = this.turnos.find((candidato) => candidato.id === turnoId);
    if (turno === undefined || turno.emAndamento) {
      throw new ErroDeOrquestracao(
        "sem_turno_em_andamento",
        `O turno ${turnoId} não está encerrado em "${this.nome}" para registrar o consumo.`,
      );
    }
    const medido = turno.situacao === "concluido" ? consumo : consumo.comoParcial();
    return { tipo: "consumo_do_turno_medido", turnoId, consumo: medido.paraDados() };
  }

  /**
   * Começa uma conversa nova ("/clear") no mesmo Orquestrador: os turnos saem
   * do agregado (o histórico anterior é arquivado pelo repositório) e o
   * próximo turno abre outra sessão do Claude Code, sem memória da anterior.
   * Nome, pasta, configuração, worktree e a fila de pedidos continuam os mesmos;
   * uma retomada marcada sai junto com o turno que ela retomaria. As sessões
   * dos outros motores também se perdem (cada um abre outra); o limite de uso
   * de cada motor é da assinatura, não da conversa, e fica.
   *
   * Um Plano pendente é descartado junto. `worktreeComAlteracoes` avisa que o
   * worktree segue com trabalho: worktrees sem alterações são removidos ao
   * fim de cada turno, então um worktree registrado aqui é um que ficou.
   */
  limparConversa(novaSessaoId: string): EventoDeOrquestracao {
    if (this.pausaAtual !== null) {
      throw new ErroDeOrquestracao(
        "orquestrador_pausado",
        `"${this.nome}" está pausado. Continue ou cancele o pedido pausado antes de limpar a conversa.`,
      );
    }
    if (this.turnoEmAndamento !== null) {
      throw new ErroDeOrquestracao(
        "turno_em_andamento",
        `Cancele o pedido em andamento de "${this.nome}" antes de limpar a conversa.`,
      );
    }

    const turnosAnteriores = this.turnos.length;
    const planoDescartado = this.turnoComPlanoPendente !== null;
    const worktreeComAlteracoes = this.worktreeAtual !== null;

    this.turnos = [];
    this.retomadaAtual = null;
    this.sessaoAtual = novaSessaoId;
    this.sessaoJaIniciada = false;
    this.sessoesDosOutrosMotores = {};
    this.blocoEnviado = null;
    this.instrucoesJaEnviadas = false;
    return { tipo: "conversa_limpa", turnosAnteriores, planoDescartado, worktreeComAlteracoes };
  }

  /**
   * `motor`: quem executa o turno; sem ele, o motor do Orquestrador. Num motor
   * de reserva, o turno roda com a configuração dele (`paraMotor`), e é essa a
   * que o evento registra.
   */
  iniciarTurno(
    turnoId: string,
    texto: string,
    agora: Date,
    anexos: readonly Anexo[] = [],
    modo: ModoDoTurno = "execucao",
    motor: Motor = this.configuracaoAtual.motorDoOrquestrador,
    /** O turno continua a pausa (ver ADR-51): só ele começa com o Orquestrador pausado, e a pausa sai. */
    continuandoPausa = false,
    /** A conta do Claude que atende o turno (só vale no Claude Code); `null`: o login padrão da máquina. */
    conta: ContaDoClaude | null = null,
    /** O comando de barra que o turno executa (nome sem a barra); nulo nos pedidos normais. */
    comando: string | null = null,
    /** "continuacao": mensagem automática do app (retomada após um cartão de permissão). */
    origem: OrigemDoTurno = "usuario",
  ): EventoDeOrquestracao {
    const mensagem = texto.trim();
    if (mensagem === "") {
      throw new ErroDeOrquestracao("dados_invalidos", "Escreva uma mensagem para o orquestrador.");
    }
    if (mensagem.length > TAMANHO_MAXIMO_DA_MENSAGEM) {
      throw new ErroDeOrquestracao(
        "dados_invalidos",
        `A mensagem deve ter até ${TAMANHO_MAXIMO_DA_MENSAGEM} caracteres.`,
      );
    }
    const problemaDosAnexos = problemaDosAnexosDaMensagem(anexos);
    if (problemaDosAnexos !== null) {
      throw new ErroDeOrquestracao("dados_invalidos", problemaDosAnexos);
    }
    if (this.turnoEmAndamento !== null) {
      throw new ErroDeOrquestracao(
        "turno_em_andamento",
        `"${this.nome}" ainda está trabalhando no pedido anterior. Aguarde terminar ou cancele.`,
      );
    }
    if (this.pausaAtual !== null && !continuandoPausa) {
      throw new ErroDeOrquestracao(
        "orquestrador_pausado",
        `"${this.nome}" está pausado. Continue, mande uma mensagem ou cancele o pedido pausado.`,
      );
    }

    if (continuandoPausa) {
      this.pausaAtual = null;
    }
    const dadosDosAnexos = anexos.map((anexo) => anexo.paraDados());
    const contaDoTurno = motor === "claude-code" ? conta : null;
    this.turnos.push(Turno.iniciar(turnoId, mensagem, agora, dadosDosAnexos, modo, motor, contaDoTurno, origem, comando));
    // Seja a própria retomada ou um pedido do usuário, a marcada deixa de valer.
    this.retomadaAtual = null;
    return {
      tipo: "turno_iniciado",
      turnoId,
      texto: mensagem,
      configuracao: this.configuracaoAtual.paraMotor(motor).paraDados(),
      anexos: dadosDosAnexos,
      modo,
      motor,
      ...(contaDoTurno === null ? {} : { contaDoClaude: contaDoTurno }),
      ...(origem === "continuacao" ? { origem } : {}),
      ...(comando === null ? {} : { comando }),
    };
  }

  /**
   * Registra se o pedido que começa leva instruções personalizadas e diz se
   * ele precisa revogar as anteriores: sem instruções agora, mas com
   * instruções já enviadas nesta conversa (que seguem no histórico da sessão).
   * Quem nunca usou instruções nunca recebe a revogação.
   */
  registrarInstrucoesDoPedido(comInstrucoes: boolean): { revogarAnteriores: boolean } {
    const revogarAnteriores = !comInstrucoes && this.instrucoesJaEnviadas;
    if (comInstrucoes) {
      this.instrucoesJaEnviadas = true;
    }
    return { revogarAnteriores };
  }

  /** O usuário aprovou o Plano: a execução vem num turno novo, na mesma sessão. */
  aprovarPlano(): EventoDeOrquestracao {
    const turno = this.turnoDoPlanoPendente();
    turno.decidirPlano("aprovado");
    return { tipo: "plano_aprovado", turnoId: turno.id };
  }

  descartarPlano(): EventoDeOrquestracao {
    const turno = this.turnoDoPlanoPendente();
    turno.decidirPlano("descartado");
    return { tipo: "plano_descartado", turnoId: turno.id };
  }

  /**
   * A sessão que o turno anuncia (`sessao_iniciada`) é a do motor que o
   * executa: no Claude Code, a que o app gerou passa a existir; nos outros, o
   * id que o evento traz, se trouxer.
   */
  registrarDoMotor(turnoId: string, evento: EventoDoMotor): EventoDeOrquestracao {
    if (evento.tipo === "sessao_iniciada") {
      const turnoDoEvento = this.turnos.find((turno) => turno.id === turnoId);
      const motor = turnoDoEvento?.motor ?? MOTOR_PADRAO;
      if (motor === "claude-code") {
        // Numa conta do Claude a sessão nasce na pasta da conta (marcada no próprio turno), não no login padrão.
        if (turnoDoEvento?.conta === null || turnoDoEvento?.conta === undefined) {
          this.sessaoJaIniciada = true;
        }
      } else if (evento.sessaoDoMotor !== undefined) {
        this.registrarSessaoDoMotor(motor, evento.sessaoDoMotor);
      }
    }
    this.turnoAtivo(turnoId).registrar(evento);
    return { ...evento, turnoId };
  }

  /**
   * `planoProposto`: num turno de execução, o Orquestrador respondeu com um
   * Plano em vez de executar (pedido grande) — ele fica pendente como o de um
   * turno de planejamento.
   *
   * `perguntas`: as perguntas com opções que o Orquestrador fez na resposta
   * (blocos ```pergunta-do-app), já fora do texto.
   *
   * `previasParaFechar`: os endereços das prévias ao vivo que ele pediu para
   * fechar (bloco ```previa-do-app), já fora do texto. Só vão no evento, para a
   * tela agir na hora: não ficam no turno, para reler o histórico não fechar
   * prévias de novo.
   */
  concluirTurno(
    turnoId: string,
    resposta: string,
    uso: UsoDoTurno,
    agora: Date,
    planoProposto = false,
    perguntas: readonly PerguntaDoApp[] = [],
    previasParaFechar: readonly string[] = [],
    permissoes: readonly PedidoDePermissao[] = [],
  ): EventoDeOrquestracao {
    const turno = this.turnoAtivo(turnoId);
    turno.concluir(resposta, uso, agora, planoProposto, perguntas, permissoes);
    return {
      tipo: "turno_concluido",
      turnoId,
      resposta,
      uso,
      planoPendente: turno.planoPendente,
      perguntas: turno.perguntas.map(copiarPergunta),
      permissoes: turno.permissoes.map(copiarPedidoDePermissao),
      ...(previasParaFechar.length === 0 ? {} : { previasParaFechar: [...previasParaFechar] }),
    };
  }

  /** O pedido de permissão com esse id, em qualquer turno; nulo se não existe. */
  buscarPedidoDePermissao(pedidoId: string): PedidoDePermissao | null {
    for (const turno of this.turnos) {
      const pedido = turno.buscarPermissao(pedidoId);
      if (pedido !== null) {
        return copiarPedidoDePermissao(pedido);
      }
    }
    return null;
  }

  /**
   * O último pedido do usuário que originou o pedido de permissão: o texto do
   * turno dele ou, se foi uma continuação automática, o do turno do usuário
   * anterior. Nulo se o pedido não existe.
   */
  textoDoPedidoDoUsuario(pedidoId: string): string | null {
    let indice = this.turnos.findIndex((turno) => turno.buscarPermissao(pedidoId) !== null);
    if (indice < 0) {
      return null;
    }
    while (indice > 0 && this.turnos[indice]?.origem === "continuacao") {
      indice -= 1;
    }
    return this.turnos[indice]?.texto ?? null;
  }

  /**
   * Registra a decisão do usuário sobre um pedido de permissão. Idempotente
   * para a mesma resolução; resolver de outro jeito um pedido já resolvido é erro.
   */
  resolverPermissao(pedidoId: string, resolucao: "permitida" | "recusada"): EventoDeOrquestracao {
    const atual = this.buscarPedidoDePermissao(pedidoId);
    if (atual === null) {
      throw new ErroDeOrquestracao("nao_encontrado", "Pedido de permissão não encontrado.");
    }
    if (atual.estado !== "pendente" && atual.estado !== resolucao) {
      throw new ErroDeOrquestracao("dados_invalidos", `Este pedido já foi ${atual.estado === "permitida" ? "permitido" : "recusado"}.`);
    }
    const pedido = this.turnos.map((turno) => turno.resolverPermissao(pedidoId, resolucao)).find((p) => p !== null);
    return { tipo: "permissao_resolvida", orquestradorId: this.id, pedido: pedido ?? { ...atual, estado: resolucao } };
  }

  cancelarTurno(turnoId: string, agora: Date): EventoDeOrquestracao {
    this.turnoAtivo(turnoId).cancelar(agora);
    return { tipo: "turno_cancelado", turnoId };
  }

  /** `causa`: a da falha classificada; só "login_expirado" vai no evento (a tela oferece entrar de novo). */
  falharTurno(turnoId: string, motivo: string, agora: Date, causa?: CausaDaFalha): EventoDeOrquestracao {
    this.turnoAtivo(turnoId).falhar(motivo, agora);
    return causa === "login_expirado"
      ? { tipo: "turno_falhou", turnoId, motivo, causa }
      : { tipo: "turno_falhou", turnoId, motivo };
  }

  /**
   * Usado ao reabrir o histórico: um turno que estava rodando quando o servidor parou.
   * Pausado, ele não é interrompido: termina `pausado` e a pausa passa a
   * `retomada` (o processo congelado morreu junto com o servidor; ver ADR-51).
   */
  interromperTurnoEmAndamento(agora: Date): EventoDeOrquestracao | null {
    const turno = this.turnoEmAndamento;
    if (turno === null) {
      if (this.pausaAtual?.modo === "congelado") {
        // Pausa congelada sem turno: nada a seguir no mesmo processo.
        this.pausaAtual = { ...this.pausaAtual, modo: "retomada" };
      }
      return null;
    }
    if (this.pausaAtual !== null) {
      return this.encerrarTurnoPausado(turno.id, agora);
    }
    turno.interromper(agora);
    return { tipo: "turno_interrompido", turnoId: turno.id };
  }

  paraDados(): DadosDoOrquestrador {
    return {
      id: this.id,
      nome: this.nomeAtual,
      pastaDeTrabalho: this.pastaDeTrabalho.caminho,
      sessaoId: this.sessaoAtual,
      sessaoIniciada: this.sessaoJaIniciada,
      criadoEm: new Date(this.criadoEmMs).toISOString(),
      configuracao: this.configuracaoAtual.paraDados(),
      turnos: this.turnos.map((turno) => turno.paraDados()),
      worktree: this.worktreeAtual === null ? null : { ...this.worktreeAtual },
      fila: this.filaAtual.map((pedido) => pedido.paraDados()),
      instrucoesNaConversa: this.instrucoesJaEnviadas,
      retomadaPendente: this.retomadaAtual === null ? null : { ...this.retomadaAtual },
      sessoesDosMotores: { ...this.sessoesDosOutrosMotores },
      liberaEmDosMotores: { ...this.liberaEmPorMotor },
      pausa: this.pausaAtual === null ? null : { ...this.pausaAtual },
      ...(this.blocoEnviado === null ? {} : { blocoDaSessao: { ...this.blocoEnviado, linhas: [...this.blocoEnviado.linhas] } }),
    };
  }

  private turnoDoPlanoPendente(): Turno {
    const turno = this.turnoComPlanoPendente;
    if (turno === null) {
      throw new ErroDeOrquestracao("sem_plano_pendente", `"${this.nome}" não tem plano aguardando aprovação.`);
    }
    return turno;
  }

  private turnoAtivo(turnoId: string): Turno {
    const turno = this.turnos.find((candidato) => candidato.id === turnoId);
    if (turno === undefined || !turno.emAndamento) {
      throw new ErroDeOrquestracao(
        "sem_turno_em_andamento",
        `O turno ${turnoId} não está em andamento em "${this.nome}".`,
      );
    }
    return turno;
  }
}
