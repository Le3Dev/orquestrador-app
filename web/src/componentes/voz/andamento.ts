import type { EventoRegistrado, PedidoDePermissao } from "../../shared/api/tipos";
import { t } from "../../i18n";
import { textoSemMarkdown } from "./fala";

/** Onde está o pedido de voz depois de enviado. */
export type Andamento =
  | { etapa: "trabalhando"; turnoId: string | null; atividade: string | null }
  | { etapa: "permissao"; turnoId: string; pedido: PedidoDePermissao; resposta: string }
  | { etapa: "concluido"; turnoId: string | null; resposta: string }
  | { etapa: "erro"; turnoId: string | null; mensagem: string };

export const ANDAMENTO_INICIAL: Andamento = { etapa: "trabalhando", turnoId: null, atividade: null };

/** Folga para o relógio: o turno pode ser registrado um instante antes de a resposta do POST chegar. */
const FOLGA_MS = 2_000;
const MAXIMO_DA_ATIVIDADE = 90;

function curto(texto: string): string {
  const linha = texto.replace(/\s+/g, " ").trim();
  return linha.length > MAXIMO_DA_ATIVIDADE ? `${linha.slice(0, MAXIMO_DA_ATIVIDADE - 1)}…` : linha;
}

/** O nome do que o Orquestrador pede para usar, para o cartão de permissão. */
export function alvoDaPermissao(pedido: PedidoDePermissao): string {
  if (pedido.tipo === "aplicativo") return pedido.aplicativo;
  if (pedido.tipo === "opcao") return pedido.nomeDaOpcao;
  return pedido.nomeDaIntegracao;
}

/**
 * Aplica um evento do Orquestrador da voz ao andamento. Só valem os turnos que
 * começaram depois de `enviadoEm` (ms): a conexão repete o histórico, e os
 * pedidos anteriores não devem aparecer de novo.
 */
export function aplicarEventoDaVoz(atual: Andamento, evento: EventoRegistrado, enviadoEm: number): Andamento {
  if (evento.tipo === "turno_iniciado") {
    const em = Date.parse(evento.em);
    if (Number.isNaN(em) || em < enviadoEm - FOLGA_MS) return atual;
    return { etapa: "trabalhando", turnoId: evento.turnoId, atividade: null };
  }
  if (evento.tipo === "permissao_resolvida") {
    if (atual.etapa !== "permissao" || atual.pedido.id !== evento.pedido.id) return atual;
    return evento.pedido.estado === "permitida"
      ? { etapa: "trabalhando", turnoId: atual.turnoId, atividade: null }
      : { etapa: "concluido", turnoId: atual.turnoId, resposta: t("voz.recusada") };
  }
  if (!("turnoId" in evento) || atual.turnoId === null || evento.turnoId !== atual.turnoId) return atual;

  switch (evento.tipo) {
    case "ferramenta_do_orquestrador":
      if (atual.etapa !== "trabalhando") return atual;
      return { ...atual, atividade: curto(evento.detalhe !== "" ? `${evento.ferramenta}: ${evento.detalhe}` : evento.ferramenta) };
    case "progresso_do_subagente":
      if (atual.etapa !== "trabalhando" || evento.atividade.trim() === "") return atual;
      return { ...atual, atividade: curto(evento.atividade) };
    case "subagente_iniciado":
      if (atual.etapa !== "trabalhando") return atual;
      return { ...atual, atividade: curto(evento.descricao) };
    case "turno_concluido": {
      const resposta = textoSemMarkdown(evento.resposta);
      const pendente = evento.permissoes?.find((pedido) => pedido.estado === "pendente");
      if (pendente !== undefined) return { etapa: "permissao", turnoId: evento.turnoId, pedido: pendente, resposta };
      return { etapa: "concluido", turnoId: evento.turnoId, resposta: resposta !== "" ? resposta : t("voz.pronto") };
    }
    case "turno_falhou":
      return { etapa: "erro", turnoId: evento.turnoId, mensagem: evento.motivo };
    case "turno_cancelado":
    case "turno_interrompido":
      return { etapa: "erro", turnoId: evento.turnoId, mensagem: t("voz.interrompido") };
    default:
      return atual;
  }
}
