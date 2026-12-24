/**
 * Contexto "Contas do Claude": as duas assinaturas do Claude Code que o app
 * alterna quando uma delas bate o limite de uso. São fixas: a principal e a
 * secundária. O app nunca lê nem grava o token delas — cada conta tem a própria
 * pasta de configuração (`CLAUDE_CONFIG_DIR`) e é o próprio `claude` que guarda
 * o login ali.
 */
export type ContaDoClaude = "principal" | "secundaria";

/** Na ordem de preferência: a principal sempre vem antes. */
export const CONTAS_DO_CLAUDE: readonly ContaDoClaude[] = ["principal", "secundaria"];

export function ehContaDoClaude(valor: unknown): valor is ContaDoClaude {
  return valor === "principal" || valor === "secundaria";
}

export function rotuloDaConta(conta: ContaDoClaude): string {
  return conta === "principal" ? "Principal" : "Secundária";
}

/** A outra conta do par. */
export function outraConta(conta: ContaDoClaude): ContaDoClaude {
  return conta === "principal" ? "secundaria" : "principal";
}

/** Por que o pedido passou de uma conta para a outra. */
export type CausaDaTrocaDeConta = "limite_de_uso" | "principal_liberada";

/** A conta que vai atender um turno: o id e a pasta de configuração que vai em `CLAUDE_CONFIG_DIR`. */
export interface ContaEscolhida {
  readonly id: ContaDoClaude;
  readonly pastaDeConfiguracao: string;
}

/** O estado de uma conta como a tela o mostra (`GET /contas-do-claude`). */
export interface SituacaoDaConta {
  readonly id: ContaDoClaude;
  readonly rotulo: string;
  /** Há um login de assinatura (claude.ai) nesta conta. */
  readonly conectada: boolean;
  readonly email: string | null;
  /** O plano da assinatura (ex.: "max", "pro", "team"). */
  readonly plano: string | null;
  /** ISO: até quando a conta está esgotada pelo limite de uso; nulo se está livre (ou sem horário conhecido). */
  readonly esgotadaAte: string | null;
}
