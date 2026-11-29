import type { SituacaoDoTurno } from "../../shared/api/tipos";

export type EstadoDaPilula = "trabalhando" | "pausado" | "aguardando" | "concluido" | "erro" | "pronto";

/** O estado do orquestrador a partir do último pedido: o que está acontecendo agora vence o que já passou. */
export function estadoDaPilula(
  ultimoTurno: { situacao: SituacaoDoTurno } | undefined,
  pausado: boolean,
  perguntaPendente: boolean,
): EstadoDaPilula {
  if (pausado) {
    return "pausado";
  }
  if (ultimoTurno?.situacao === "em_andamento") {
    return "trabalhando";
  }
  if (perguntaPendente) {
    return "aguardando";
  }
  if (ultimoTurno?.situacao === "falhou") {
    return "erro";
  }
  if (ultimoTurno?.situacao === "concluido") {
    return "concluido";
  }
  return "pronto";
}
