import type { Ata } from "../../shared/api/reunioes";
import { ts } from "./textos";

/** "05:07", "1:02:03". */
export function formatarTempo(segundos: number): string {
  const total = Math.max(0, Math.floor(segundos));
  const horas = Math.floor(total / 3600);
  const minutos = Math.floor((total % 3600) / 60);
  const resto = total % 60;
  const dois = (valor: number) => String(valor).padStart(2, "0");
  return horas > 0 ? `${horas}:${dois(minutos)}:${dois(resto)}` : `${dois(minutos)}:${dois(resto)}`;
}

/** A ata em texto corrido, para mandar no Telegram. */
export function ataEmTexto(titulo: string, ata: Ata): string {
  const linhas = [titulo, "", ts("reunioes.resumo"), ata.resumo];
  if (ata.decisoes.length > 0) {
    linhas.push("", ts("reunioes.decisoes"), ...ata.decisoes.map((decisao) => `- ${decisao}`));
  }
  if (ata.tarefas.length > 0) {
    linhas.push(
      "",
      ts("reunioes.tarefas"),
      ...ata.tarefas.map((tarefa) => `- ${tarefa.oque}${tarefa.quem ? ` (${tarefa.quem})` : ""}${tarefa.quando ? ` · ${tarefa.quando}` : ""}`),
    );
  }
  return linhas.join("\n");
}
