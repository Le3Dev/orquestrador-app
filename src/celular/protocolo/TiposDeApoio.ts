import { ResumoDeTexto, resumoDeTextoValido } from "./ResumoDeTexto";
import {
  ehBooleano,
  ehId,
  ehInteiroNaoNegativo,
  ehListaDe,
  ehRegistro,
  ehTexto,
  ehTextoOuNulo,
  ehUmDe,
} from "./validacao";

/** Sistema do celular pareado. */
export type PlataformaDoCelular = "ios" | "android";

export const PLATAFORMAS_DO_CELULAR: readonly PlataformaDoCelular[] = ["ios", "android"];

/** Como o Orquestrador está, do ponto de vista de quem olha o celular. */
export type SituacaoDoOrquestradorNoCelular = "livre" | "trabalhando" | "precisa-de-voce" | "falhou" | "pausado";

export const SITUACOES_DO_ORQUESTRADOR_NO_CELULAR: readonly SituacaoDoOrquestradorNoCelular[] = [
  "livre",
  "trabalhando",
  "precisa-de-voce",
  "falhou",
  "pausado",
];

/** O que o Orquestrador espera do usuário: aprovar um plano ou responder uma pergunta. */
export interface PendenciaNoCelular {
  tipo: "plano" | "pergunta";
  /** Turno que propôs o plano ou fez a pergunta. */
  turnoId: string;
  /** Uma linha curta para a lista (ex.: o começo do plano ou da pergunta). */
  resumo: string;
}

/** Um Orquestrador na lista do celular. */
export interface ResumoDoOrquestrador {
  id: string;
  nome: string;
  situacao: SituacaoDoOrquestradorNoCelular;
  pendencia: PendenciaNoCelular | null;
  subagentesAtivos: number;
  /** Data ISO 8601 da última atividade, ou `null` se nunca trabalhou. */
  ultimaAtividadeEm: string | null;
  /** Se o usuário quer aviso (push) no celular quando este Orquestrador precisar dele. */
  avisarNoCelular: boolean;
}

/** Uma pergunta do Orquestrador ao usuário. */
export interface PerguntaNoCelular {
  texto: string;
  opcoes: string[];
  /** Se aceita mais de uma opção. */
  multipla: boolean;
}

export type SituacaoDoTurnoNoCelular = "em-andamento" | "concluido" | "falhou" | "cancelado";

export const SITUACOES_DO_TURNO_NO_CELULAR: readonly SituacaoDoTurnoNoCelular[] = [
  "em-andamento",
  "concluido",
  "falhou",
  "cancelado",
];

/** Plano proposto num turno, resumido. `pendente` enquanto espera aprovação. */
export type PlanoNoCelular = ResumoDeTexto & { pendente: boolean };

/** Um turno da conversa (pedido do usuário e o que o Orquestrador fez), já resumido para o celular. */
export interface TurnoNoCelular {
  id: string;
  /** Texto do pedido do usuário. */
  pedido: string;
  iniciadoEm: string;
  concluidoEm: string | null;
  situacao: SituacaoDoTurnoNoCelular;
  /** Síntese final resumida; a completa vem por `ver-sintese-completa`. */
  sintese: ResumoDeTexto | null;
  /** Plano resumido; o completo vem por `ver-plano-completo`. */
  plano: PlanoNoCelular | null;
  perguntas: PerguntaNoCelular[];
}

/** Uma janela de limite da assinatura de um motor (ex.: 5 horas do Claude). */
export interface CotaNoCelular {
  /** Motor dono da cota (ex.: "claude", "codex"). */
  motor: string;
  /** Nome da janela (ex.: "5 horas", "7 dias"). */
  nome: string;
  /** Quanto já foi usado, de 0 a 1. Quem envia limita a [0, 1]; quem recebe tolera e limita ao mostrar. */
  utilizacao: number;
  renovaEm: string | null;
}

function pendenciaValida(x: unknown): x is PendenciaNoCelular {
  return ehRegistro(x) && ehUmDe(x.tipo, ["plano", "pergunta"] as const) && ehId(x.turnoId) && ehTexto(x.resumo);
}

export function resumoDoOrquestradorValido(x: unknown): x is ResumoDoOrquestrador {
  return (
    ehRegistro(x) &&
    ehId(x.id) &&
    ehTexto(x.nome) &&
    ehUmDe(x.situacao, SITUACOES_DO_ORQUESTRADOR_NO_CELULAR) &&
    (x.pendencia === null || pendenciaValida(x.pendencia)) &&
    ehInteiroNaoNegativo(x.subagentesAtivos) &&
    ehTextoOuNulo(x.ultimaAtividadeEm) &&
    ehBooleano(x.avisarNoCelular)
  );
}

function perguntaValida(x: unknown): x is PerguntaNoCelular {
  return ehRegistro(x) && ehTexto(x.texto) && ehListaDe(x.opcoes, ehTexto) && ehBooleano(x.multipla);
}

function planoValido(x: unknown): x is PlanoNoCelular {
  return resumoDeTextoValido(x) && ehBooleano((x as ResumoDeTexto & Record<string, unknown>).pendente);
}

export function turnoNoCelularValido(x: unknown): x is TurnoNoCelular {
  return (
    ehRegistro(x) &&
    ehId(x.id) &&
    ehTexto(x.pedido) &&
    ehTexto(x.iniciadoEm) &&
    ehTextoOuNulo(x.concluidoEm) &&
    ehUmDe(x.situacao, SITUACOES_DO_TURNO_NO_CELULAR) &&
    (x.sintese === null || resumoDeTextoValido(x.sintese)) &&
    (x.plano === null || planoValido(x.plano)) &&
    ehListaDe(x.perguntas, perguntaValida)
  );
}

export function cotaNoCelularValida(x: unknown): x is CotaNoCelular {
  return (
    ehRegistro(x) &&
    ehTexto(x.motor) &&
    ehTexto(x.nome) &&
    typeof x.utilizacao === "number" &&
    Number.isFinite(x.utilizacao) &&
    ehTextoOuNulo(x.renovaEm)
  );
}
