import { t } from "../i18n";
import type { SituacaoDaContaDoClaude } from "./api/tipos";

/** De quanto em quanto tempo a tela confere se o login terminou, e por quanto tempo desiste de esperar. */
export const INTERVALO_DO_LOGIN_MS = 3_000;
export const LIMITE_DO_LOGIN_MS = 180_000;

export const EXPLICACAO_DAS_CONTAS =
  t("chatETelas.contasDoClaude.thePrimaryAccountIsUsed");

/** A linha de cada conta sem login: o papel dela, em poucas palavras. */
export const PAPEL_DA_CONTA: Readonly<Record<string, string>> = {
  principal: t("chatETelas.contasDoClaude.usedFirst"),
  secundaria: t("chatETelas.contasDoClaude.takesOverWhenThePrimary"),
};

/** Até quando a conta está esgotada, se ainda estiver (o horário passou: livre). */
export function esgotadaAteAgora(conta: SituacaoDaContaDoClaude, agora: Date): string | null {
  return conta.esgotadaAte !== null && new Date(conta.esgotadaAte).getTime() > agora.getTime() ? conta.esgotadaAte : null;
}
