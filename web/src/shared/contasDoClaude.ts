import type { SituacaoDaContaDoClaude } from "./api/tipos";

/** De quanto em quanto tempo a tela confere se o login terminou, e por quanto tempo desiste de esperar. */
export const INTERVALO_DO_LOGIN_MS = 3_000;
export const LIMITE_DO_LOGIN_MS = 180_000;

export const EXPLICACAO_DAS_CONTAS =
  "A principal é usada primeiro. No limite, o pedido segue na secundária e volta sozinho quando renovar. Só assinaturas (Pro, Max ou Team). Skills e plugins de ~/.claude não valem nelas.";

/** A linha de cada conta sem login: o papel dela, em poucas palavras. */
export const PAPEL_DA_CONTA: Readonly<Record<string, string>> = {
  principal: "Usada primeiro.",
  secundaria: "Assume quando a principal bate o limite.",
};

/** Até quando a conta está esgotada, se ainda estiver (o horário passou: livre). */
export function esgotadaAteAgora(conta: SituacaoDaContaDoClaude, agora: Date): string | null {
  return conta.esgotadaAte !== null && new Date(conta.esgotadaAte).getTime() > agora.getTime() ? conta.esgotadaAte : null;
}
