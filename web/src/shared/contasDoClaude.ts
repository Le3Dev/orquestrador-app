import type { SituacaoDaContaDoClaude } from "./api/tipos";

/** De quanto em quanto tempo a tela confere se o login terminou, e por quanto tempo desiste de esperar. */
export const INTERVALO_DO_LOGIN_MS = 3_000;
export const LIMITE_DO_LOGIN_MS = 180_000;

export const EXPLICACAO_DAS_CONTAS =
  "A conta principal é usada primeiro. Ao bater o limite de uso, o pedido continua na secundária, com a conversa repassada, e volta sozinho para a principal quando o limite renovar. Sem conta livre, passa ao próximo motor da reserva. Só assinaturas (Pro, Max ou Team). Cada conta tem a própria configuração: as skills e os plugins de ~/.claude não valem nela.";

/** Até quando a conta está esgotada, se ainda estiver (o horário passou: livre). */
export function esgotadaAteAgora(conta: SituacaoDaContaDoClaude, agora: Date): string | null {
  return conta.esgotadaAte !== null && new Date(conta.esgotadaAte).getTime() > agora.getTime() ? conta.esgotadaAte : null;
}
