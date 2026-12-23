import type { Reuniao } from "./Reuniao";

const CARACTERES_PROIBIDOS_NO_NOME = /[<>:"/\\|?*\u0000-\u001f]/g;

function doisDigitos(numero: number): string {
  return String(numero).padStart(2, "0");
}

/** "2026-12-23 14h05 - Título.md", no horário local; sem caracteres que o Windows recusa. */
export function nomeDoArquivoDaAta(reuniao: Reuniao): string {
  const inicio = reuniao.inicio;
  const data = `${inicio.getFullYear()}-${doisDigitos(inicio.getMonth() + 1)}-${doisDigitos(inicio.getDate())}`;
  const hora = `${doisDigitos(inicio.getHours())}h${doisDigitos(inicio.getMinutes())}`;
  const titulo = reuniao.titulo.replace(CARACTERES_PROIBIDOS_NO_NOME, " ").replace(/\s+/g, " ").trim().replace(/\.+$/, "").slice(0, 80).trim();
  return `${data} ${hora}${titulo === "" ? "" : ` - ${titulo}`}.md`;
}

/** A ata legível, em Markdown, com a transcrição completa no fim. Só para reuniões com ata. */
export function ataEmMarkdown(reuniao: Reuniao): string {
  const ata = reuniao.ata;
  if (ata === null) {
    throw new Error("A reunião ainda não tem ata.");
  }
  const quando = reuniao.inicio.toLocaleString("pt-BR", { dateStyle: "full", timeStyle: "short" });
  const minutos = Math.max(1, Math.round(reuniao.duracaoMs() / 60_000));
  const linhas: string[] = [`# ${reuniao.titulo}`, "", `${quando} · cerca de ${minutos} min`, "", "## Resumo", "", ata.resumo, ""];

  linhas.push("## Decisões", "");
  if (ata.decisoes.length === 0) linhas.push("Nenhuma decisão registrada.");
  for (const decisao of ata.decisoes) linhas.push(`- ${decisao}`);
  linhas.push("");

  linhas.push("## Tarefas", "");
  if (ata.tarefas.length === 0) linhas.push("Nenhuma tarefa registrada.");
  for (const tarefa of ata.tarefas) {
    const detalhes = [tarefa.quem === undefined ? null : `quem: ${tarefa.quem}`, tarefa.quando === undefined ? null : `até: ${tarefa.quando}`]
      .filter((detalhe): detalhe is string => detalhe !== null)
      .join("; ");
    linhas.push(`- [ ] ${tarefa.oque}${detalhes === "" ? "" : ` (${detalhes})`}`);
  }
  linhas.push("");

  linhas.push("## E-mail de retorno (rascunho)", "", `**Assunto:** ${ata.emailDeRetorno.assunto}`, "", ata.emailDeRetorno.corpo, "");
  linhas.push("## Transcrição", "", ...reuniao.transcricao().split("\n").map((linha) => `${linha}  `), "");
  return linhas.join("\n");
}
