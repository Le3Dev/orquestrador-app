import { ts } from "./textos";

/** As tarefas prontas do Início, de pessoa física. */
export type IdDaTarefa = "gastos" | "comprovantes" | "viagem" | "curriculo" | "contrato" | "precos" | "fotos";

export interface TarefaPronta {
  id: IdDaTarefa;
  titulo: string;
  descricao: string;
  /** O nome da conversa que nasce dela. */
  conversa: string;
  /** O pedido-modelo, editável na Nova tarefa. */
  pedido: string;
}

export const IDS_DAS_TAREFAS: readonly IdDaTarefa[] = ["gastos", "comprovantes", "viagem", "curriculo", "contrato", "precos", "fotos"];

export function tarefasProntas(): TarefaPronta[] {
  return IDS_DAS_TAREFAS.map((id) => ({
    id,
    titulo: ts(`tarefa.${id}.titulo`),
    descricao: ts(`tarefa.${id}.descricao`),
    conversa: ts(`tarefa.${id}.conversa`),
    pedido: ts(`tarefa.${id}.pedido`),
  }));
}

/** Uma tarefa livre: o nome da conversa é o começo do pedido. */
export function tarefaLivre(pedido: string): TarefaPronta {
  const texto = pedido.trim().replace(/\s+/g, " ");
  const palavras = texto.split(" ").slice(0, 6).join(" ");
  return {
    id: "gastos",
    titulo: ts("tarefa.livre.titulo"),
    descricao: "",
    conversa: palavras.length > 40 ? `${palavras.slice(0, 39)}…` : palavras || ts("tarefa.nomePadrao"),
    pedido: texto,
  };
}
