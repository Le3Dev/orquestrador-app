import type {
  CausaDaFalhaNaTela,
  CausaDaRecuperacao,
  CausaDaTrocaDeConta,
  CausaDaTrocaDeMotor,
  ContaDoClaude,
  ComunicacaoDoVinculo,
  DadosDaConfiguracao,
  DadosDaPausa,
  DadosDaRetomada,
  OrigemDoTurno,
  DadosDoAnexo,
  DadosDoConsumoDoTurno,
  DadosDoPedidoNaFila,
  DecisaoDoPlano,
  EventoRegistrado,
  JanelaDaCota,
  ModoDoTurno,
  Motor,
  PedidoDePermissao,
  PerguntaDoApp,
  SituacaoDoSubagente,
  SituacaoDoTurno,
  TarefaDoOrquestrador,
  UsoDoTurno,
} from "../api/tipos";
import { CERCAS_DO_ORQUESTRADOR, semBlocosDoApp } from "../blocosDoApp";
import { juntarEnderecos, normalizarEndereco } from "../enderecosLocais";
import { formatarDuracao, formatarMomento, formatarTokens, idCurto, mesclarCota } from "../formatacao";
import { t } from "../../i18n";
import { MOTOR_PADRAO, nomeCurtoDoMotor, rotuloDoMotor } from "../modelos";
import type { PermissaoDoComputador } from "../ponteDoDesktop";

export interface SubagenteNaTela {
  id: string;
  descricao: string;
  tarefa: string;
  /** "executor", "workflow" ou o nome do subagente pronto; nulo nos eventos antigos, sem o campo. */
  papel: string | null;
  situacao: SituacaoDoSubagente;
  iniciadoEm: string;
  encerradoEm: string | null;
  atividade: string;
  ultimaFerramenta: string | null;
  tokens: number;
  ferramentasUsadas: number;
  duracaoMs: number;
  resumo: string;
  resultado: string | null;
  textos: string[];
  /**
   * Quantas falas do Orquestrador já tinham chegado quando ele nasceu: ele pertence à fala de índice `passo - 1`.
   * Zero (ou ausente, nos estados gravados antes do campo) é o passo inicial, anterior a qualquer fala.
   */
  passo?: number;
}

export interface AcaoRegistrada {
  ferramenta: string;
  detalhe: string;
}

export type TipoDeLinhaDoLog = "sistema" | "spawn" | "ferramenta" | "texto" | "fim" | "erro";

/** Uma linha do terminal de eventos do turno. `origem` é "orquestrador" ou o id de um Subagente. */
export interface LinhaDoLog {
  sequencia: number;
  em: string;
  origem: string;
  tipo: TipoDeLinhaDoLog;
  texto: string;
}

/** O terminal mostra o fim do log; guardar mais que isso só pesaria a tela. */
const LIMITE_DO_LOG = 300;
/** Turno concluído já foi lido: guarda só o fim do log para poupar memória. */
const LIMITE_DO_LOG_DE_TURNO_CONCLUIDO = 50;

export interface TurnoNaTela {
  id: string;
  texto: string;
  anexos: DadosDoAnexo[];
  /** Instante do último evento do turno — junto com os sinais de vida, mostra se ele segue vivo. */
  ultimaAtividadeEm: string;
  iniciadoEm: string;
  encerradoEm: string | null;
  situacao: SituacaoDoTurno;
  configuracao: DadosDaConfiguracao;
  /** Em "planejamento" (Plan Mode), a resposta é um plano à espera de decisão. */
  modo: ModoDoTurno;
  /**
   * Nulo enquanto não há plano entregue. Além do Plan Mode, um pedido de
   * execução também pode terminar com um plano: o Orquestrador o propõe antes
   * de uma mudança grande.
   */
  decisaoDoPlano: DecisaoDoPlano | null;
  /**
   * Perguntas com opções com que o turno terminou, à espera da escolha do
   * usuário (a resposta vai como o próximo pedido). Vazias, ou ausentes, sem perguntas.
   */
  perguntas?: PerguntaDoApp[];
  /** Pedidos de permissão para usar integrações, com o estado mais recente. Vazios, ou ausentes, sem pedidos. */
  permissoes?: PedidoDePermissao[];
  /**
   * As permissões do macOS que faltaram a um comando do controle do computador neste pedido, sem repetir
   * (a conversa mostra o cartão que leva aos Ajustes). Vazias, ou ausentes, quando não faltou nenhuma.
   */
  permissoesDoComputadorFaltando?: PermissaoDoComputador[];
  /** As falas do Orquestrador, com o texto completo (o log guarda só a primeira linha de cada uma). */
  textosDoOrquestrador: string[];
  /** A hora de cada fala de `textosDoOrquestrador`, na mesma ordem. Ausente nos estados antigos. */
  emDosTextos?: string[];
  resposta: string | null;
  motivoDaFalha: string | null;
  /** "login_expirado" (`turno_falhou`): a tela oferece entrar de novo e repetir. Nula, ou ausente, nas demais. */
  causaDaFalha?: CausaDaFalhaNaTela | null;
  uso: UsoDoTurno | null;
  /**
   * Consumo medido do turno (principal e Subagentes), que chega depois do fim.
   * Nulo — ou ausente — enquanto não foi medido.
   */
  consumo?: DadosDoConsumoDoTurno | null;
  subagentes: SubagenteNaTela[];
  /** Ferramentas que o Orquestrador usou ele mesmo, sem Subagente (leituras, checagens, comandos curtos). */
  ferramentasDiretas: AcaoRegistrada[];
  permissoesNegadas: AcaoRegistrada[];
  /**
   * A lista de tarefas mais recente do Orquestrador (`TodoWrite`): cada
   * atualização substitui a anterior. Vazia, ou ausente, sem lista.
   */
  tarefas?: TarefaDoOrquestrador[];
  log: LinhaDoLog[];
  /**
   * A última etapa da autorrecuperação deste turno (travou ou falhou e o app
   * retoma sozinho), com a hora do evento. Nula, ou ausente, sem recuperação.
   */
  recuperacao?: RecuperacaoNaTela | null;
  /**
   * Turno que o app abriu sozinho para retomar outro: o `texto` é a mensagem
   * de retomada, não um pedido do usuário. Nula, ou ausente, nos pedidos comuns.
   */
  retomada?: DadosDaRetomada | null;
  /** "continuacao": o `texto` é a mensagem automática enviada após a decisão do usuário. Ausente = "usuario". */
  origem?: OrigemDoTurno;
  /**
   * Os endereços locais que o agente citou na resposta deste turno (evento com
   * `origem: "resposta"`). Citado de novo, o endereço mantém a prévia aberta
   * quando o turno termina. Vazia, ou ausente, sem citação.
   */
  enderecosDaResposta?: string[];
  /**
   * O motor que executa o turno (`turno_iniciado`). Ausente, ou "claude-code", nos turnos gravados antes dos
   * outros motores: o selo do motor só aparece quando não é o Claude Code.
   */
  motor?: Motor;
  /**
   * A última vez em que o pedido passou para outro motor (`motor_trocado`): o limite de uso ou a sobrecarga do
   * motor principal. Nula, ou ausente, sem troca.
   */
  trocaDeMotor?: TrocaDeMotorNaTela | null;
  /** A conta do Claude (principal ou secundária) que atende o turno (`turno_iniciado`); ausente: o login padrão. */
  contaDoClaude?: ContaDoClaude;
  /** A última troca de conta do Claude do turno (`conta_do_claude_trocada`). Nula, ou ausente, sem troca. */
  trocaDeConta?: TrocaDeContaNaTela | null;
  /** O turno nasceu de um comando de barra (`turno_iniciado.comando`): o nome, sem a barra. Ausente nos pedidos comuns. */
  comando?: string;
}

/** O evento `conta_do_claude_trocada` do turno, como a tela o mostra (`em` é a hora do evento). */
export interface TrocaDeContaNaTela {
  de: ContaDoClaude;
  para: ContaDoClaude;
  causa: CausaDaTrocaDeConta;
  /** Até quando `de` está esgotada (ISO), se o limite informou. */
  esgotadaAte?: string;
  em: string;
}

/** O evento `motor_trocado` do turno, como a tela o mostra (`em` é a hora do evento). */
export interface TrocaDeMotorNaTela {
  de: Motor;
  para: Motor;
  causa: CausaDaTrocaDeMotor;
  /** Quando o limite de `de` libera (ISO), se o motor informou. */
  liberaEm?: string;
  em: string;
}

/** O evento `recuperacao_do_turno` mais recente do turno, como a tela o mostra. */
export type RecuperacaoNaTela = Omit<Extract<EventoRegistrado, { tipo: "recuperacao_do_turno" }>, "tipo" | "turnoId" | "sequencia">;

/** A causa da recuperação, para as linhas do log e os cartões. A vigia vale em qualquer motor: o silêncio é do agente. */
export const CAUSAS_LEGIVEIS: Readonly<Record<CausaDaRecuperacao, string>> = {
  silencio: t("chatETelas.evento.causa.silencio"),
  limite_de_uso: t("chatETelas.evento.causa.limiteDeUso"),
  sobrecarga: t("chatETelas.evento.causa.sobrecarga"),
  rede: t("chatETelas.evento.causa.rede"),
};

/** Quantas comunicações de vínculo a conversa guarda (só as últimas: a tela acende a linha das recentes). */
export const COMUNICACOES_GUARDADAS = 10;

export interface EstadoDaConversa {
  ultimaSequencia: number;
  /**
   * As últimas comunicações dos vínculos deste Orquestrador (`comunicacao_do_vinculo`), da mais antiga à mais
   * recente. Não aparecem na conversa: só a linha do vínculo as mostra. Ausente, nenhuma.
   */
  comunicacoes?: readonly ComunicacaoDoVinculo[];
  turnos: TurnoNaTela[];
  cota: JanelaDaCota[] | null;
  /** Quando o usuário começou a conversa atual (/clear); nulo enquanto é a primeira. */
  conversaIniciadaEm: string | null;
  /**
   * O que o /clear deixou para trás, mostrado junto do separador da conversa
   * nova: a worktree com as alterações da conversa anterior e o plano pendente
   * descartado. Tudo falso enquanto é a primeira conversa.
   */
  avisosDaConversaNova: AvisosDaConversaNova;
  /**
   * Pedidos que os eventos puseram na fila e ainda não tiraram, na ordem de
   * chegada. Não é a fila inteira: os pedidos enfileirados antes de um /clear
   * não estão mais no histórico. A fila da tela é `filaDePedidos`.
   */
  pedidosEnfileirados: readonly DadosDoPedidoNaFila[];
  /** Ids que os eventos já tiraram da fila (removidos ou enviados). */
  pedidosRetirados: readonly string[];
  /**
   * Servidores de desenvolvimento que os agentes subiram nesta conversa
   * (evento do servidor, texto do orquestrador e resposta final): sem
   * repetição, o mais recente por último. O terminal oferece a prévia deles.
   */
  enderecosLocais: readonly string[];
  /**
   * A sequência do último evento que anunciou cada endereço de `enderecosLocais`.
   * A faixa de servidores usa para saber se um servidor que o usuário tirou da
   * lista foi anunciado de novo depois (e então volta).
   */
  sequenciasDosEnderecos: Readonly<Record<string, number>>;
  /**
   * O último endereço que o agente citou na resposta final (evento com
   * `origem: "resposta"`), com a sequência e a hora do evento: a tela abre a
   * prévia sozinha quando ele acabou de ser citado (não ao reler o histórico).
   * O que veio de uma ferramenta (log de API subindo, curl) fica só em
   * `enderecosLocais`, para abrir com um clique.
   */
  ultimoEnderecoDaResposta: EnderecoDetectado | null;
  /**
   * Como o último turno terminou, para a tela fechar as prévias que o agente
   * abriu e não são mais precisas (a tela só age em eventos recentes).
   */
  ultimoFimDeTurno: FimDeTurno | null;
  /**
   * O nome mais recente trazido por `orquestrador_renomeado`, que chega na hora;
   * nulo sem renomeação no histórico (vale o nome do resumo, consultado a cada
   * poucos segundos). Não muda com o /clear: o nome é do Orquestrador.
   */
  nome: string | null;
  /**
   * A pausa segundo os eventos `orquestrador_pausado` e `orquestrador_continuado`
   * (nula depois de continuar, cancelar ou começar outro pedido). Ausente sem
   * nenhum desses eventos no histórico: vale a do resumo (ver `pausaDoOrquestrador`).
   */
  pausa?: DadosDaPausa | null;
}

export interface EnderecoDetectado {
  url: string;
  sequencia: number;
  em: string;
}

/** O fim de um turno (concluído, cancelado ou falho), com o que decide quais prévias do agente fecham. */
export interface FimDeTurno {
  sequencia: number;
  em: string;
  /** Quando o turno começou: prévias abertas depois disso são do turno e ficam até o fim do próximo. */
  iniciadoEm: string;
  /** Os endereços citados na resposta do turno: as prévias deles ficam. */
  enderecosCitados: readonly string[];
  /** As prévias que o agente pediu para fechar (bloco `previa-do-app`); só o turno concluído traz. */
  previasParaFechar: readonly string[];
}

/** Os avisos do evento `conversa_limpa`. */
export interface AvisosDaConversaNova {
  worktreeComAlteracoes: boolean;
  planoDescartado: boolean;
}

/**
 * A pausa que a tela mostra. O evento chega na hora e o resumo só na próxima
 * consulta: vale o evento, se houver algum. Mas o resumo traz o modo mais novo
 * da mesma pausa (a que era "congelado" vira "retomada" se o processo cai).
 */
export function pausaDoOrquestrador(
  estado: EstadoDaConversa,
  pausaDoResumo: DadosDaPausa | null | undefined,
): DadosDaPausa | null {
  if (estado.pausa === undefined) {
    return pausaDoResumo ?? null;
  }
  if (estado.pausa !== null && pausaDoResumo?.desde === estado.pausa.desde) {
    return pausaDoResumo;
  }
  return estado.pausa;
}

/** Os Subagentes que executavam quando o processo congelou: não foram cancelados, estão parados com ele. */
export function subagentePausado(estado: EstadoDaConversa | undefined, subagente: SubagenteNaTela): boolean {
  return subagente.situacao === "executando" && estado?.pausa?.modo === "congelado";
}

export const SEM_AVISOS_DA_CONVERSA_NOVA: AvisosDaConversaNova = { worktreeComAlteracoes: false, planoDescartado: false };

export const ESTADO_INICIAL: EstadoDaConversa = {
  ultimaSequencia: 0,
  turnos: [],
  cota: null,
  conversaIniciadaEm: null,
  avisosDaConversaNova: SEM_AVISOS_DA_CONVERSA_NOVA,
  enderecosLocais: [],
  sequenciasDosEnderecos: {},
  ultimoEnderecoDaResposta: null,
  ultimoFimDeTurno: null,
  pedidosEnfileirados: [],
  pedidosRetirados: [],
  nome: null,
};

/**
 * A fila de pedidos que a tela mostra: a do servidor (`fila` do resumo do
 * Orquestrador), corrigida pelos eventos da fila.
 *
 * O resumo é a fila inteira, mas no instante da consulta (a lista é
 * consultada a cada poucos segundos); os eventos chegam na hora, mas só os da
 * conversa atual — depois de um /clear, o histórico começa de novo e a fila
 * continua. Juntando: os pedidos do resumo que nenhum evento tirou, seguidos
 * dos que os eventos puseram depois da consulta, sem repetir.
 */
export function filaDePedidos(
  estado: EstadoDaConversa,
  filaDoServidor: readonly DadosDoPedidoNaFila[],
): DadosDoPedidoNaFila[] {
  const retirados = new Set(estado.pedidosRetirados);
  const vistos = new Set<string>();
  const fila: DadosDoPedidoNaFila[] = [];
  for (const pedido of [...filaDoServidor, ...estado.pedidosEnfileirados]) {
    if (!retirados.has(pedido.id) && !vistos.has(pedido.id)) {
      vistos.add(pedido.id);
      fila.push(pedido);
    }
  }
  return fila;
}

type AlteracaoDeTurno = (turno: TurnoNaTela) => TurnoNaTela;

function alterarSubagente(
  turno: TurnoNaTela,
  subagenteId: string,
  alteracao: (subagente: SubagenteNaTela) => SubagenteNaTela,
): TurnoNaTela {
  return {
    ...turno,
    subagentes: turno.subagentes.map((subagente) => (subagente.id === subagenteId ? alteracao(subagente) : subagente)),
  };
}

function encerrar(turno: TurnoNaTela, situacao: SituacaoDoTurno, em: string): TurnoNaTela {
  return {
    ...turno,
    situacao,
    encerradoEm: em,
    subagentes: turno.subagentes.map((subagente) =>
      subagente.situacao === "executando" ? { ...subagente, situacao: "cancelado", encerradoEm: em } : subagente,
    ),
  };
}

/**
 * O texto do Orquestrador sem os blocos ```pergunta-do-app e ```previa-do-app
 * (inclusive uma cerca ainda pela metade, com `respondendo`):
 * as perguntas chegam prontas no fim do turno e viram cartão, e as prévias a
 * fechar chegam em `previasParaFechar`. Os dois blocos nunca aparecem na tela.
 */
export function semBlocosDoOrquestrador(texto: string, respondendo = false): string {
  return semBlocosDoApp(texto, CERCAS_DO_ORQUESTRADOR, respondendo);
}

function primeiraLinha(texto: string, limite = 110): string {
  const linha = texto.trim().split("\n")[0] ?? "";
  return linha.length > limite ? `${linha.slice(0, limite)}…` : linha;
}

/**
 * O turno terminou com um plano à espera de decisão? O servidor informa —
 * inclusive quando, num pedido de execução, o Orquestrador propôs um plano
 * antes de alterar. Eventos gravados antes do campo seguem a regra antiga: só
 * o Plan Mode entrega plano.
 */
function ficouComPlanoPendente(turno: TurnoNaTela, planoPendente: boolean | undefined): boolean {
  return planoPendente ?? turno.modo === "planejamento";
}

/** O que o Orquestrador faz com cada ferramenta, no gerúndio, para o terminal. */
const VERBOS_DAS_FERRAMENTAS: Readonly<Record<string, string>> = {
  Read: t("chatETelas.evento.verbo.lendo"),
  Grep: t("chatETelas.evento.verbo.buscando"),
  Glob: t("chatETelas.evento.verbo.listando"),
  PowerShell: t("chatETelas.evento.verbo.executando"),
  Bash: t("chatETelas.evento.verbo.executando"),
  WebFetch: t("chatETelas.evento.verbo.abrindo"),
  WebSearch: t("chatETelas.evento.verbo.pesquisando"),
};

/** Ex.: "lendo src/app.ts", "executando npm test", "usando TodoWrite". */
function atividadeDoOrquestrador(ferramenta: string, detalhe: string): string {
  const verbo = VERBOS_DAS_FERRAMENTAS[ferramenta] ?? t("chatETelas.evento.verbo.usando", { ferramenta });
  const alvo = primeiraLinha(detalhe);
  return alvo === "" ? verbo : `${verbo} ${alvo}`;
}

/** O marcador do plano como o Orquestrador pode escrevê-lo (entre crases, com espaço antes da barra). */
const MARCADOR_DO_PLANO = /`?[ \t]*<plano-para-aprovacao[ \t]*\/>[ \t]*`?/g;

/** Sem o marcador do plano e com os espaços colapsados: base para comparar fala e resposta. */
function normalizadoParaComparar(texto: string): string {
  return texto.replace(MARCADOR_DO_PLANO, " ").replace(/\s+/g, " ").trim();
}

/**
 * A resposta final também chega como último texto do orquestrador; sem tirá-la das falas ela apareceria duas vezes.
 * Os Subagentes que nasceram depois da fala tirada passam para a fala anterior (o `passo` acompanha o índice).
 * O servidor publica a resposta sem o marcador do plano e sem os blocos do fim (perguntas, prévias, vínculo);
 * por isso a última fala também sai quando, normalizada, contém a resposta normalizada.
 */
function semFalaDaResposta(turno: TurnoNaTela, resposta: string): TurnoNaTela {
  const alvo = resposta.trim();
  const alvoNormalizado = normalizadoParaComparar(resposta);
  const ultima = turno.textosDoOrquestrador.length - 1;
  const tiradas = turno.textosDoOrquestrador.flatMap((texto, indice) =>
    texto.trim() === alvo ||
    (indice === ultima && alvoNormalizado !== "" && normalizadoParaComparar(texto).includes(alvoNormalizado))
      ? [indice]
      : [],
  );
  if (tiradas.length === 0) {
    return turno;
  }
  const alinhadas = turno.emDosTextos?.length === turno.textosDoOrquestrador.length;
  return {
    ...turno,
    textosDoOrquestrador: turno.textosDoOrquestrador.filter((_, indice) => !tiradas.includes(indice)),
    ...(alinhadas && turno.emDosTextos !== undefined
      ? { emDosTextos: turno.emDosTextos.filter((_, indice) => !tiradas.includes(indice)) }
      : {}),
    subagentes: turno.subagentes.map((subagente) =>
      subagente.passo === undefined
        ? subagente
        : { ...subagente, passo: subagente.passo - tiradas.filter((indice) => indice < (subagente.passo ?? 0)).length },
    ),
  };
}

/** O que cada evento muda no turno a que pertence. */
function alteracaoDoTurno(evento: EventoRegistrado): AlteracaoDeTurno | null {
  switch (evento.tipo) {
    case "texto_do_orquestrador": {
      const texto = semBlocosDoOrquestrador(evento.texto);
      return texto.trim() === ""
        ? null
        : (turno) => ({
            ...turno,
            textosDoOrquestrador: [...turno.textosDoOrquestrador, texto],
            // Estado antigo, sem as horas: não dá para alinhá-las às falas que já existem.
            ...(turno.emDosTextos?.length === turno.textosDoOrquestrador.length
              ? { emDosTextos: [...turno.emDosTextos, evento.em] }
              : turno.textosDoOrquestrador.length === 0
                ? { emDosTextos: [evento.em] }
                : {}),
          });
    }

    case "ferramenta_do_orquestrador":
      return (turno) => ({
        ...turno,
        ferramentasDiretas: [...turno.ferramentasDiretas, { ferramenta: evento.ferramenta, detalhe: evento.detalhe }],
      });

    // A lista chega inteira a cada atualização: a última vale.
    case "tarefas_atualizadas":
      return (turno) => ({ ...turno, tarefas: evento.tarefas });

    case "permissao_do_computador_faltando":
      return (turno) =>
        turno.permissoesDoComputadorFaltando?.includes(evento.permissao) === true
          ? turno
          : { ...turno, permissoesDoComputadorFaltando: [...(turno.permissoesDoComputadorFaltando ?? []), evento.permissao] };

    case "permissao_negada":
      return (turno) => ({
        ...turno,
        permissoesNegadas: [...turno.permissoesNegadas, { ferramenta: evento.ferramenta, detalhe: evento.detalhe }],
      });

    // O endereço citado na resposta fica no turno: a prévia dele não fecha quando o turno termina.
    case "endereco_local_detectado": {
      const url = evento.origem === "resposta" ? normalizarEndereco(evento.url) : null;
      return url === null
        ? null
        : (turno) => ({
            ...turno,
            enderecosDaResposta: [...(turno.enderecosDaResposta ?? []).filter((citado) => citado !== url), url],
          });
    }

    case "subagente_iniciado":
      return (turno) => ({
        ...turno,
        subagentes: [
          ...turno.subagentes,
          {
            id: evento.subagenteId,
            descricao: evento.descricao,
            tarefa: evento.tarefa,
            papel: evento.papel ?? null,
            situacao: "executando",
            iniciadoEm: evento.em,
            encerradoEm: null,
            atividade: "",
            ultimaFerramenta: null,
            tokens: 0,
            ferramentasUsadas: 0,
            duracaoMs: 0,
            resumo: "",
            resultado: null,
            textos: [],
            passo: turno.textosDoOrquestrador.length,
          },
        ],
      });

    case "progresso_do_subagente":
      return (turno) =>
        alterarSubagente(turno, evento.subagenteId, (subagente) => ({
          ...subagente,
          atividade: evento.atividade,
          ultimaFerramenta: evento.ultimaFerramenta,
          tokens: evento.tokens,
          ferramentasUsadas: evento.ferramentasUsadas,
          duracaoMs: evento.duracaoMs,
        }));

    case "texto_do_subagente":
      return (turno) =>
        alterarSubagente(turno, evento.subagenteId, (subagente) => ({
          ...subagente,
          textos: [...subagente.textos, evento.texto],
        }));

    case "subagente_concluido":
      return (turno) =>
        alterarSubagente(turno, evento.subagenteId, (subagente) => ({
          ...subagente,
          situacao: evento.situacao,
          encerradoEm: evento.em,
          resumo: evento.resumo,
          tokens: evento.tokens,
          duracaoMs: evento.duracaoMs,
        }));

    case "resultado_do_subagente":
      return (turno) =>
        alterarSubagente(turno, evento.subagenteId, (subagente) => ({ ...subagente, resultado: evento.resultado }));

    case "turno_concluido":
      return (turno) => ({
        ...semFalaDaResposta(encerrar(turno, "concluido", evento.em), evento.resposta),
        resposta: evento.resposta,
        uso: evento.uso,
        // O plano entregue fica esperando o usuário aprovar ou descartar.
        decisaoDoPlano: ficouComPlanoPendente(turno, evento.planoPendente) ? "pendente" : turno.decisaoDoPlano,
        // As perguntas com opções esperam a escolha do usuário, como o plano espera a decisão.
        perguntas: evento.perguntas ?? [],
        permissoes: evento.permissoes ?? [],
      });

    case "plano_aprovado":
      return (turno) => ({ ...turno, decisaoDoPlano: "aprovado" });

    // Chega depois do fim do turno; uma medição nova substitui a anterior.
    case "consumo_do_turno_medido":
      return (turno) => ({ ...turno, consumo: evento.consumo });

    case "plano_descartado":
      return (turno) => ({ ...turno, decisaoDoPlano: "descartado" });

    case "turno_cancelado":
      return (turno) => encerrar(turno, "cancelado", evento.em);

    case "turno_interrompido":
      return (turno) => encerrar(turno, "interrompido", evento.em);

    case "turno_falhou":
      return (turno) => ({ ...encerrar(turno, "falhou", evento.em), motivoDaFalha: evento.motivo, causaDaFalha: evento.causa ?? null });

    // Cada etapa substitui a anterior: a transcrição mostra só onde a recuperação está.
    case "recuperacao_do_turno":
      return (turno) => ({
        ...turno,
        recuperacao: {
          etapa: evento.etapa,
          causa: evento.causa,
          tentativa: evento.tentativa,
          de: evento.de,
          resumo: evento.resumo,
          retomaEm: evento.retomaEm,
          em: evento.em,
        },
      });

    // O aviso da transcrição: o pedido segue em outro motor. A troca mais recente vale.
    case "motor_trocado":
      return (turno) => ({
        ...turno,
        trocaDeMotor: {
          de: evento.de,
          para: evento.para,
          causa: evento.causa,
          ...(evento.liberaEm === undefined ? {} : { liberaEm: evento.liberaEm }),
          em: evento.em,
        },
      });

    // O aviso da transcrição: o pedido segue na outra conta do Claude. A troca mais recente vale.
    case "conta_do_claude_trocada":
      return (turno) => ({
        ...turno,
        trocaDeConta: {
          de: evento.de,
          para: evento.para,
          causa: evento.causa,
          ...(evento.esgotadaAte === undefined ? {} : { esgotadaAte: evento.esgotadaAte }),
          em: evento.em,
        },
      });

    default:
      return null;
  }
}

/** Ex.: "14:32". O "agora" é a hora do evento: o mesmo histórico sempre dá o mesmo log. */
function horaDaRetomada(retomaEm: string, em: string): string {
  return formatarMomento(retomaEm, new Date(em));
}

/** A linha de cada etapa da autorrecuperação, curta: o detalhe fica no cartão da transcrição. */
function linhaDaRecuperacao(
  evento: Extract<EventoRegistrado, { tipo: "recuperacao_do_turno" }>,
): Pick<LinhaDoLog, "tipo" | "texto"> {
  const tentativa = t("chatETelas.evento.tentativa", { n: evento.tentativa, de: evento.de });
  const causa = CAUSAS_LEGIVEIS[evento.causa];
  switch (evento.etapa) {
    case "encerrado": {
      const rotulo = evento.causa === "silencio" ? t("chatETelas.evento.travado") : causa;
      return { tipo: "erro", texto: t("chatETelas.evento.encerrado", { rotulo, resumo: primeiraLinha(evento.resumo), tentativa }) };
    }
    case "aguardando": {
      const quando = evento.retomaEm === null
          ? t("chatETelas.evento.retomaEmInstantes")
          : t("chatETelas.evento.retomaAs", { hora: horaDaRetomada(evento.retomaEm, evento.em) });
      return { tipo: "sistema", texto: t("chatETelas.evento.aguardando", { quando, causa, tentativa }) };
    }
    case "retomando":
      return { tipo: "sistema", texto: t("chatETelas.evento.retomando", { tentativa }) };
    case "cancelada":
      return { tipo: "sistema", texto: t("chatETelas.evento.retomadaCancelada") };
    case "desistiu":
      return { tipo: "erro", texto: t("chatETelas.evento.naoRetomou", { resumo: primeiraLinha(evento.resumo) }) };
  }
}

/**
 * A linha que o evento deixa no terminal do turno (`turno`, antes do evento).
 * Eventos sem interesse para quem acompanha (textos parciais, cota) não
 * deixam linha.
 */
export function linhaDoLog(evento: EventoRegistrado, turno: TurnoNaTela): Omit<LinhaDoLog, "sequencia" | "em"> | null {
  switch (evento.tipo) {
    case "turno_iniciado": {
      const { modeloDoOrquestrador, modeloDosSubagentes, quantidadeDeSubagentes } = evento.configuracao;
      const quantidade =
        quantidadeDeSubagentes.modo === "fixa" ? `${quantidadeDeSubagentes.limite}` : `≤${quantidadeDeSubagentes.limite}`;
      const modo = evento.modo === "planejamento" ? t("chatETelas.evento.planMode") : "";
      const retomada = evento.retomada === undefined ? "" : t("chatETelas.evento.retomadaAutomatica", { tentativa: evento.retomada.tentativa });
      // Fora do Claude Code, o motor vem junto: os modelos sozinhos ("padrao") não dizem quem executa.
      const motor =
        evento.motor === undefined || evento.motor === MOTOR_PADRAO ? "" : `${rotuloDoMotor(evento.motor)} · `;
      return {
        origem: "orquestrador",
        tipo: "sistema",
        texto: t("chatETelas.evento.turnoIniciado", {
          retomada,
          modo,
          motor,
          orquestrador: modeloDoOrquestrador,
          subagentes: modeloDosSubagentes,
          quantidade,
        }),
      };
    }
    case "recuperacao_do_turno":
      return { origem: "orquestrador", ...linhaDaRecuperacao(evento) };
    case "sessao_iniciada":
      return {
        origem: "orquestrador",
        tipo: "sistema",
        texto: t("chatETelas.evento.sessaoConectada", { motor: rotuloDoMotor(turno.motor ?? MOTOR_PADRAO).toLowerCase() }),
      };
    case "texto_do_orquestrador": {
      // O bloco cru da pergunta não aparece no log: ela vira cartão no fim do turno.
      const texto = semBlocosDoOrquestrador(evento.texto);
      return texto.trim() === "" ? null : { origem: "orquestrador", tipo: "texto", texto: primeiraLinha(texto) };
    }
    // Atividade normal: o Orquestrador pode ler e rodar comandos curtos sozinho.
    // Como as ações dos Subagentes, some do histórico quando o pedido termina.
    case "ferramenta_do_orquestrador":
      return {
        origem: "orquestrador",
        tipo: "ferramenta",
        texto: atividadeDoOrquestrador(evento.ferramenta, evento.detalhe),
      };
    // Como as ferramentas, some do histórico quando o pedido termina: o progresso fica na barra.
    case "tarefas_atualizadas": {
      const concluidas = evento.tarefas.filter((tarefa) => tarefa.situacao === "concluida").length;
      const emAndamento = evento.tarefas.find((tarefa) => tarefa.situacao === "em_andamento");
      const progresso = t("chatETelas.evento.tarefas", { concluidas, total: evento.tarefas.length });
      return {
        origem: "orquestrador",
        tipo: "ferramenta",
        texto: emAndamento === undefined ? progresso : `${progresso} · ${primeiraLinha(emAndamento.texto)}`,
      };
    }
    case "subagente_iniciado":
      return {
        origem: "orquestrador",
        tipo: "spawn",
        texto: t("chatETelas.evento.instanciou", {
          papel: evento.papel ?? "executor",
          id: idCurto(evento.subagenteId),
          descricao: evento.descricao,
        }),
      };
    case "progresso_do_subagente":
      return {
        origem: evento.subagenteId,
        tipo: "ferramenta",
        texto: evento.ultimaFerramenta ? `${evento.ultimaFerramenta} · ${evento.atividade}` : evento.atividade,
      };
    case "subagente_concluido":
      return {
        origem: evento.subagenteId,
        tipo: evento.situacao === "concluido" ? "fim" : "erro",
        texto: t("chatETelas.evento.subagenteConcluido", {
          situacao: ROTULO_DA_SITUACAO[evento.situacao] ?? evento.situacao,
          duracao: formatarDuracao(evento.duracaoMs),
          tokens: formatarTokens(evento.tokens),
        }),
      };
    case "permissao_negada":
      return { origem: "orquestrador", tipo: "erro", texto: t("chatETelas.evento.bloqueado", { ferramenta: evento.ferramenta, detalhe: evento.detalhe }) };
    case "endereco_local_detectado":
      return { origem: "orquestrador", tipo: "sistema", texto: t("chatETelas.evento.servidorNoAr", { url: evento.url }) };
    case "turno_concluido": {
      // Sem tokens, o motor não informou o uso (alguns agentes ACP): "0 tokens" pareceria um turno de graça.
      const tokens = evento.uso.tokensDeEntrada + evento.uso.tokensDeSaida;
      const uso = t("chatETelas.evento.uso", {
        duracao: formatarDuracao(evento.uso.duracaoMs),
        tokens: tokens > 0 ? t("chatETelas.evento.nTokens", { n: formatarTokens(tokens) }) : t("chatETelas.evento.tokensNaoInformados"),
      });
      // Pedido de execução em que o Orquestrador preferiu propor um plano antes de alterar.
      const planoProposto = evento.planoPendente === true && turno.modo === "execucao";
      return {
        origem: "orquestrador",
        tipo: "fim",
        texto: planoProposto ? t("chatETelas.evento.planoProposto", { uso }) : t("chatETelas.evento.sinteseEntregue", { uso }),
      };
    }
    case "turno_cancelado":
      return { origem: "orquestrador", tipo: "erro", texto: t("chatETelas.evento.turnoCancelado") };
    case "turno_interrompido":
      return { origem: "orquestrador", tipo: "erro", texto: t("chatETelas.evento.turnoInterrompido") };
    case "turno_falhou":
      return { origem: "orquestrador", tipo: "erro", texto: t("chatETelas.evento.turnoFalhou", { motivo: primeiraLinha(evento.motivo) }) };
    case "plano_aprovado":
      return { origem: "orquestrador", tipo: "fim", texto: t("chatETelas.evento.planoAprovado") };
    case "plano_descartado":
      return { origem: "orquestrador", tipo: "sistema", texto: t("chatETelas.evento.planoDescartado") };
    // O pedido passou para outro motor (a reserva do Orquestrador): vem com o `turnoId` do turno que falhou, ou
    // do que já começa no motor de reserva.
    case "motor_trocado":
      return { origem: "orquestrador", tipo: "sistema", texto: textoDaTrocaDeMotor(evento) };
    case "conta_do_claude_trocada":
      return { origem: "orquestrador", tipo: "sistema", texto: textoDaTrocaDeConta(evento) };
    default:
      return null;
  }
}

/**
 * O que a tela diz de uma troca de motor. Ex.: "Trocou para Codex: limite do Claude atingido (libera às 14:30)";
 * por sobrecarga, "Trocou para Codex: Claude sobrecarregado". Sem horário do motor, não há "libera às".
 */
export function textoDaTrocaDeMotor(troca: Pick<TrocaDeMotorNaTela, "de" | "para" | "causa" | "liberaEm" | "em">): string {
  const para = rotuloDoMotor(troca.para);
  const de = nomeCurtoDoMotor(troca.de);
  if (troca.causa === "sobrecarga") {
    return t("chatETelas.evento.trocaSobrecarga", { para, de });
  }
  const libera = troca.liberaEm === undefined ? "" : t("chatETelas.evento.libera", { hora: horaDaRetomada(troca.liberaEm, troca.em) });
  return t("chatETelas.evento.trocaLimite", { para, de, libera });
}

const ROTULO_DA_CONTA: Readonly<Record<ContaDoClaude, string>> = {
  principal: t("chatETelas.evento.conta.principal"),
  secundaria: t("chatETelas.evento.conta.secundaria"),
};

const ROTULO_DA_SITUACAO: Readonly<Record<string, string>> = {
  concluido: t("chatETelas.evento.situacao.concluido"),
  falhou: t("chatETelas.evento.situacao.falhou"),
  cancelado: t("chatETelas.evento.situacao.cancelado"),
  executando: t("chatETelas.evento.situacao.executando"),
};

/**
 * O que a tela diz de uma troca de conta do Claude. Ex.: "Conta principal no limite até 15:00 — continuando na
 * secundária"; ao voltar, "Limite da principal renovou — voltando para ela". Sem horário, não há "até".
 */
export function textoDaTrocaDeConta(troca: Pick<TrocaDeContaNaTela, "de" | "para" | "causa" | "esgotadaAte" | "em">): string {
  if (troca.causa === "principal_liberada") {
    return t("chatETelas.evento.contaVoltou");
  }
  const ate = troca.esgotadaAte === undefined ? "" : t("chatETelas.evento.ate", { hora: horaDaRetomada(troca.esgotadaAte, troca.em) });
  return t("chatETelas.evento.contaNoLimite", { de: ROTULO_DA_CONTA[troca.de], ate, para: ROTULO_DA_CONTA[troca.para] });
}

/**
 * O servidor de desenvolvimento que o evento anuncia. A fonte é só o evento
 * `endereco_local_detectado`: um endereço citado no texto do orquestrador não
 * quer dizer que haja um servidor no ar. Um endereço que não seja http(s)
 * local (histórico editado, por exemplo) é descartado: ele iria para a prévia.
 */
function enderecosDoEvento(evento: EventoRegistrado): string[] {
  if (evento.tipo !== "endereco_local_detectado") {
    return [];
  }
  const url = normalizarEndereco(evento.url);
  return url === null ? [] : [url];
}

/** As sequências dos anúncios depois de `url` ser anunciado na `sequencia`; só guarda os endereços que ainda estão na lista. */
function sequenciasAposAnuncio(
  atuais: Readonly<Record<string, number>>,
  enderecos: readonly string[],
  url: string,
  sequencia: number,
): Readonly<Record<string, number>> {
  const todas = { ...atuais, [url]: sequencia };
  return Object.fromEntries(enderecos.map((endereco) => [endereco, todas[endereco] ?? 0]));
}

/**
 * O fim do turno que o evento encerra (concluído, cancelado ou falho), com o
 * que a tela precisa para fechar as prévias que o agente abriu. Nulo para os
 * outros eventos, ou se o turno não está na conversa.
 */
function fimDoTurno(estado: EstadoDaConversa, evento: EventoRegistrado): FimDeTurno | null {
  if (evento.tipo !== "turno_concluido" && evento.tipo !== "turno_cancelado" && evento.tipo !== "turno_falhou") {
    return null;
  }
  const turno = estado.turnos.find((candidato) => candidato.id === evento.turnoId);
  if (turno === undefined) {
    return null;
  }
  const paraFechar = evento.tipo === "turno_concluido" ? (evento.previasParaFechar ?? []) : [];
  return {
    sequencia: evento.sequencia,
    em: evento.em,
    iniciadoEm: turno.iniciadoEm,
    enderecosCitados: turno.enderecosDaResposta ?? [],
    previasParaFechar: paraFechar.flatMap((url) => normalizarEndereco(url) ?? []),
  };
}

function novoTurno(evento: Extract<EventoRegistrado, { tipo: "turno_iniciado" }>): TurnoNaTela {
  return {
    id: evento.turnoId,
    texto: evento.texto,
    anexos: evento.anexos ?? [],
    ultimaAtividadeEm: evento.em,
    iniciadoEm: evento.em,
    encerradoEm: null,
    situacao: "em_andamento",
    configuracao: {
      ...evento.configuracao,
      // Pedidos gravados antes da opção de commit e push rodaram com eles bloqueados;
      // e os anteriores à escolha do esforço, com o padrão do modelo.
      permitirCommitEPush: evento.configuracao.permitirCommitEPush ?? false,
      // Os anteriores à opção de artefatos online rodaram sem as ferramentas de publicação.
      permitirArtefatosOnline: evento.configuracao.permitirArtefatosOnline ?? false,
      // Os anteriores ao teto de contexto rodaram com o contexto econômico.
      esforcoDoOrquestrador: evento.configuracao.esforcoDoOrquestrador ?? "padrao",
      esforcoDosSubagentes: evento.configuracao.esforcoDosSubagentes ?? "padrao",
      // Os anteriores às instruções personalizadas rodaram sem elas.
      instrucoesPersonalizadas: evento.configuracao.instrucoesPersonalizadas ?? "",
    },
    // Pedidos gravados antes do Plan Mode foram todos de execução.
    modo: evento.modo ?? "execucao",
    decisaoDoPlano: null,
    perguntas: [],
    textosDoOrquestrador: [],
    resposta: null,
    motivoDaFalha: null,
    uso: null,
    consumo: null,
    subagentes: [],
    ferramentasDiretas: [],
    permissoesNegadas: [],
    tarefas: [],
    log: [],
    recuperacao: null,
    retomada: evento.retomada ?? null,
    ...(evento.origem === undefined ? {} : { origem: evento.origem }),
    // Os pedidos gravados antes dos outros motores rodaram no Claude Code.
    motor: evento.motor ?? MOTOR_PADRAO,
    trocaDeMotor: null,
    // Os pedidos gravados antes das contas do Claude rodaram no login padrão da máquina.
    ...(evento.contaDoClaude === undefined ? {} : { contaDoClaude: evento.contaDoClaude }),
    trocaDeConta: null,
    ...(evento.comando === undefined ? {} : { comando: evento.comando }),
  };
}

/**
 * Reconstrói a conversa a partir dos eventos do servidor. Função pura: o mesmo
 * histórico sempre produz a mesma tela.
 *
 * Ignora eventos já aplicados (pela sequência). Isso torna seguro reconectar o
 * SSE — inclusive a dupla montagem do StrictMode em desenvolvimento, que abre
 * a conexão duas vezes e recebe o histórico inteiro de novo.
 */
export function aplicarEvento(estado: EstadoDaConversa, evento: EventoRegistrado): EstadoDaConversa {
  if (evento.sequencia <= estado.ultimaSequencia) {
    return estado;
  }
  const proximo: EstadoDaConversa = { ...estado, ultimaSequencia: evento.sequencia };

  if (evento.tipo === "configuracao_alterada") {
    return proximo;
  }
  // A comunicação de um vínculo não deixa linha na conversa: fica guardada para a linha do vínculo acender.
  if (evento.tipo === "comunicacao_do_vinculo") {
    const { vinculoId, deId, paraId, natureza, quando } = evento;
    const comunicacoes = [...(estado.comunicacoes ?? []), { vinculoId, deId, paraId, natureza, quando }];
    return { ...proximo, comunicacoes: comunicacoes.slice(-COMUNICACOES_GUARDADAS) };
  }
  if (evento.tipo === "orquestrador_renomeado") {
    return { ...proximo, nome: evento.nome };
  }
  if (evento.tipo === "permissao_resolvida") {
    const { pedido } = evento;
    return {
      ...proximo,
      turnos: estado.turnos.map((turno) =>
        turno.permissoes?.some((existente) => existente.id === pedido.id) === true
          ? { ...turno, permissoes: turno.permissoes.map((existente) => (existente.id === pedido.id ? pedido : existente)) }
          : turno,
      ),
    };
  }
  if (evento.tipo === "orquestrador_pausado" || evento.tipo === "orquestrador_continuado") {
    return aplicarPausa(proximo, evento);
  }
  if (evento.tipo === "conversa_limpa") {
    // Conversa nova (/clear): os pedidos anteriores ficam arquivados no servidor
    // e saem da tela, e os servidores que eles subiram também. A cota fica: é da
    // assinatura, não da conversa.
    // A fila do Orquestrador continua, mas daqui em diante vem do resumo do
    // servidor: quem abrir o terminal depois não verá os eventos de antes do
    // /clear, e um terminal que reconectar depois dele pode ter perdido uma
    // retirada. Os retirados ficam, para filtrar um resumo defasado.
    // A worktree não é tocada: a conversa nova parte das alterações da anterior,
    // e o separador avisa (como avisa do plano pendente que se perdeu).
    return {
      ...proximo,
      turnos: [],
      conversaIniciadaEm: evento.em,
      avisosDaConversaNova: {
        worktreeComAlteracoes: evento.worktreeComAlteracoes === true,
        planoDescartado: evento.planoDescartado === true,
      },
      enderecosLocais: [],
      sequenciasDosEnderecos: {},
      ultimoEnderecoDaResposta: null,
      ultimoFimDeTurno: null,
      pedidosEnfileirados: [],
    };
  }
  // A cota não é atividade do turno. A `recuperacao_do_turno`, sim: segue abaixo
  // como os demais eventos do turno e renova a `ultimaAtividadeEm` dele.
  if (evento.tipo === "uso_da_cota") {
    return { ...proximo, cota: mesclarCota(proximo.cota, evento.janelas) };
  }
  if (evento.tipo === "pedido_enfileirado") {
    const { pedido } = evento;
    // Repetido, ou já retirado por um evento que chegou antes: nada muda.
    if (
      estado.pedidosRetirados.includes(pedido.id) ||
      estado.pedidosEnfileirados.some((enfileirado) => enfileirado.id === pedido.id)
    ) {
      return proximo;
    }
    return { ...proximo, pedidosEnfileirados: [...estado.pedidosEnfileirados, pedido] };
  }
  if (evento.tipo === "pedido_retirado_da_fila") {
    if (estado.pedidosRetirados.includes(evento.pedidoId)) {
      return proximo;
    }
    return {
      ...proximo,
      pedidosEnfileirados: estado.pedidosEnfileirados.filter((pedido) => pedido.id !== evento.pedidoId),
      pedidosRetirados: [...estado.pedidosRetirados, evento.pedidoId],
    };
  }

  const turnos = evento.tipo === "turno_iniciado" ? [...estado.turnos, novoTurno(evento)] : estado.turnos;
  // Um pedido novo, ou o cancelamento, tira da pausa (o servidor também avisa ao continuar).
  const saiuDaPausa = (evento.tipo === "turno_iniciado" || evento.tipo === "turno_cancelado") && estado.pausa != null;
  const [detectado] = enderecosDoEvento(evento);
  // Só o endereço citado na resposta abre a prévia sozinho; sem `origem`, é de ferramenta.
  const citadoNaResposta = evento.tipo === "endereco_local_detectado" && evento.origem === "resposta";
  const alteracao = alteracaoDoTurno(evento);
  const enderecosLocais = juntarEnderecos(estado.enderecosLocais, enderecosDoEvento(evento));

  return {
    ...proximo,
    ...(saiuDaPausa ? { pausa: null } : {}),
    enderecosLocais,
    sequenciasDosEnderecos:
      detectado === undefined
        ? estado.sequenciasDosEnderecos
        : sequenciasAposAnuncio(estado.sequenciasDosEnderecos, enderecosLocais, detectado, evento.sequencia),
    ultimoEnderecoDaResposta:
      detectado === undefined || !citadoNaResposta
        ? estado.ultimoEnderecoDaResposta
        : { url: detectado, sequencia: evento.sequencia, em: evento.em },
    ultimoFimDeTurno: fimDoTurno(estado, evento) ?? estado.ultimoFimDeTurno,
    turnos: turnos.map((turno) => {
      if (turno.id !== evento.turnoId) {
        return turno;
      }
      const alterado = { ...(alteracao === null ? turno : alteracao(turno)), ultimaAtividadeEm: evento.em };
      const linha = linhaDoLog(evento, turno);
      const log =
        linha === null ? alterado.log : [...alterado.log, { ...linha, sequencia: evento.sequencia, em: evento.em }];
      const limite = alterado.situacao === "em_andamento" ? LIMITE_DO_LOG : LIMITE_DO_LOG_DE_TURNO_CONCLUIDO;
      if (log === alterado.log && log.length <= limite) {
        return alterado;
      }
      return { ...alterado, log: log.length > limite ? log.slice(-limite) : log };
    }),
  };
}

/**
 * Pausa e continuação. No modo "congelado" o turno segue em andamento (os
 * Subagentes também: parados com o processo, não cancelados); no "retomada"
 * ele termina como "pausado", com os Subagentes que executavam cancelados, e
 * o Continuar abre um turno novo. A linha vai para o log do último turno.
 */
function aplicarPausa(
  proximo: EstadoDaConversa,
  evento: Extract<EventoRegistrado, { tipo: "orquestrador_pausado" | "orquestrador_continuado" }>,
): EstadoDaConversa {
  const pausa = evento.tipo === "orquestrador_pausado" ? evento.pausa : null;
  // Saiu da pausa pelo cancelamento: o `turno_cancelado` já conta no log.
  const texto =
    evento.tipo === "orquestrador_continuado"
      ? evento.cancelado === true
        ? null
        : evento.modo === "retomada"
          ? "orquestrador continuado · segue pela conversa"
          : "orquestrador continuado · de onde parou"
      : evento.pausa.modo === "congelado"
        ? "orquestrador pausado · congelado, continua de onde parou"
        : "orquestrador pausado · o continuar segue pela conversa";
  // O turno pausado vem no evento; sem ele, vale o último.
  const turnoId = evento.tipo === "orquestrador_pausado" ? evento.turnoId : undefined;
  const indice = turnoId === undefined ? proximo.turnos.length - 1 : proximo.turnos.findIndex((turno) => turno.id === turnoId);
  const turno = proximo.turnos[indice];
  if (turno === undefined || texto === null) {
    return { ...proximo, pausa };
  }
  const encerrado =
    pausa?.modo === "retomada" && turno.situacao === "em_andamento" ? encerrar(turno, "pausado", evento.em) : turno;
  const linha: LinhaDoLog = { origem: "orquestrador", tipo: "sistema", texto, sequencia: evento.sequencia, em: evento.em };
  return {
    ...proximo,
    pausa,
    turnos: proximo.turnos.map((atual, posicao) =>
      posicao === indice ? { ...encerrado, log: [...encerrado.log, linha] } : atual,
    ),
  };
}
