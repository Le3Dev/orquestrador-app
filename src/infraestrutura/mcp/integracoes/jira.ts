import { z } from "zod";
import type { GrupoDeFerramentasMcp } from "../GrupoDeFerramentasMcp";
import type { DependenciasDaIntegracao } from "./DependenciasDaIntegracao";
import { AVISO, campoSite, corta, criarClienteAtlassian, mensagemDeErro, rotuloDoSite, texto } from "./atlassian";

const LIMITE = 3000;
const chaveIssue = z.string().regex(/^[A-Za-z][A-Za-z0-9_]*-\d+$/, "Use o formato PROJ-123").describe("Chave da issue, ex.: PROJ-123");

/** Converte um documento ADF do Jira em texto simples. */
export function adfParaTexto(no: any): string {
  if (no == null) return "";
  if (typeof no === "string") return no;
  if (no.type === "text") return String(no.text ?? "");
  if (no.type === "hardBreak") return "\n";
  if (no.type === "mention") return String(no.attrs?.text ?? "");
  const filhos = Array.isArray(no.content) ? (no.content as any[]).map(adfParaTexto) : [];
  switch (no.type) {
    case "paragraph":
    case "heading":
    case "codeBlock":
      return `${filhos.join("")}\n`;
    case "listItem":
      return `- ${filhos.join("").trim()}\n`;
    default:
      return filhos.join("");
  }
}

const paraAdf = (t: string) => ({
  type: "doc",
  version: 1,
  content: t.split(/\n{2,}/).map((p) => ({ type: "paragraph", content: [{ type: "text", text: p }] })),
});

const pareceJql = (q: string) => /(=|!=|~|\bORDER BY\b|\bAND\b|\bOR\b|\bIN\b|\bIS\b)/i.test(q);
const escapa = (s: string) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');

export function criarGrupoDoJira(deps: DependenciasDaIntegracao): GrupoDeFerramentasMcp {
  const api = criarClienteAtlassian(deps, "jira", "Jira", "jira");
  return {
    ferramentas: [
      {
        nome: "jira_buscar",
        descricao: "Busca issues no Jira por JQL ou por texto livre (chave, resumo, status, responsável, atualização).",
        entrada: { consulta: z.string().min(1).describe("JQL ou texto livre"), limite: z.number().int().min(1).max(50).optional().describe("Máximo (padrão 20)"), site: campoSite },
        async executar(args, ctx) {
          try {
            const q = String(args.consulta);
            const jql = pareceJql(q) ? q : `text ~ "${escapa(q)}" ORDER BY updated DESC`;
            const n = typeof args.limite === "number" ? args.limite : 20;
            const { dados, site } = await api.chamar(
              ctx.sinal,
              typeof args.site === "string" ? args.site : undefined,
              `/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&maxResults=${n}&fields=summary,status,assignee,updated`,
            );
            const issues: any[] = dados?.issues ?? [];
            if (issues.length === 0) return texto(`${AVISO}\nSite: ${rotuloDoSite(site)}\nNenhuma issue.`);
            const linhas = issues.map(
              (i) => `- ${i.key} | ${i.fields?.summary ?? ""} | ${i.fields?.status?.name ?? "?"} | ${i.fields?.assignee?.displayName ?? "sem responsável"} | ${String(i.fields?.updated ?? "").slice(0, 10)}`,
            );
            return texto(`${AVISO}\nSite: ${rotuloDoSite(site)}\n${linhas.join("\n")}`);
          } catch (e) {
            return texto(mensagemDeErro("Jira", e), true);
          }
        },
      },
      {
        nome: "jira_ler_issue",
        descricao: "Lê uma issue do Jira com a descrição em texto e os últimos comentários.",
        entrada: { chave: chaveIssue, site: campoSite },
        async executar(args, ctx) {
          try {
            const chave = String(args.chave);
            const { dados: i, site } = await api.chamar(
              ctx.sinal,
              typeof args.site === "string" ? args.site : undefined,
              `/rest/api/3/issue/${encodeURIComponent(chave)}?fields=summary,status,assignee,issuetype,description,comment`,
            );
            const f = i?.fields ?? {};
            const cs: any[] = (f.comment?.comments ?? []).slice(-5);
            const coment = cs.map((c) => `--- ${c.author?.displayName ?? "?"} (${c.created ?? ""}):\n${corta(adfParaTexto(c.body).trim(), LIMITE)}`).join("\n");
            return texto(
              `${AVISO}\nSite: ${rotuloDoSite(site)}\n${i.key} | ${f.issuetype?.name ?? "?"} | ${f.status?.name ?? "?"} | ${f.assignee?.displayName ?? "sem responsável"} | ${f.summary ?? ""}\n\n${corta(adfParaTexto(f.description).trim(), LIMITE)}${coment ? `\n\nComentários:\n${coment}` : ""}`,
            );
          } catch (e) {
            return texto(mensagemDeErro("Jira", e), true);
          }
        },
      },
      {
        nome: "jira_criar_issue",
        descricao: "Cria uma issue no Jira. Pede confirmação ao usuário antes de criar.",
        entrada: { projeto: z.string().min(1).describe("Chave do projeto, ex.: PROJ"), tipo: z.string().min(1).describe("Tipo, ex.: Task, Bug"), resumo: z.string().min(1), descricao: z.string().optional(), site: campoSite },
        async executar(args, ctx) {
          try {
            const projeto = String(args.projeto);
            const tipo = String(args.tipo);
            const resumo = String(args.resumo);
            const desc = typeof args.descricao === "string" ? args.descricao : "";
            const ok = await deps.confirmarEscrita(
              { orquestradorId: ctx.orquestradorId, integracao: "jira", titulo: `Criar issue (${tipo}) no projeto ${projeto}`, detalhes: `Resumo: ${resumo}${desc ? `\n\n${desc}` : ""}` },
              ctx.sinal,
            );
            if (!ok) return texto("O usuário recusou a criação da issue. Nada foi criado.");
            const { dados, site } = await api.chamar(ctx.sinal, typeof args.site === "string" ? args.site : undefined, "/rest/api/3/issue", {
              corpo: { fields: { project: { key: projeto }, issuetype: { name: tipo }, summary: resumo, ...(desc ? { description: paraAdf(desc) } : {}) } },
            });
            return texto(`Issue criada: ${dados?.key ?? "?"} (site ${rotuloDoSite(site)}).`);
          } catch (e) {
            return texto(mensagemDeErro("Jira", e), true);
          }
        },
      },
      {
        nome: "jira_comentar",
        descricao: "Comenta numa issue do Jira. Pede confirmação ao usuário antes de postar.",
        entrada: { chave: chaveIssue, texto: z.string().min(1), site: campoSite },
        async executar(args, ctx) {
          try {
            const chave = String(args.chave);
            const t = String(args.texto);
            const ok = await deps.confirmarEscrita({ orquestradorId: ctx.orquestradorId, integracao: "jira", titulo: `Comentar em ${chave}`, detalhes: t }, ctx.sinal);
            if (!ok) return texto("O usuário recusou o comentário. Nada foi postado.");
            await api.chamar(ctx.sinal, typeof args.site === "string" ? args.site : undefined, `/rest/api/3/issue/${encodeURIComponent(chave)}/comment`, { corpo: { body: paraAdf(t) } });
            return texto(`Comentário postado em ${chave}.`);
          } catch (e) {
            return texto(mensagemDeErro("Jira", e), true);
          }
        },
      },
      {
        nome: "jira_transicionar",
        descricao: "Move uma issue do Jira para outro status (ex.: Em andamento, Concluído). Pede confirmação ao usuário.",
        entrada: { chave: chaveIssue, para: z.string().min(1).describe("Nome do status de destino"), site: campoSite },
        async executar(args, ctx) {
          try {
            const chave = String(args.chave);
            const para = String(args.para);
            const s = typeof args.site === "string" ? args.site : undefined;
            const ok = await deps.confirmarEscrita({ orquestradorId: ctx.orquestradorId, integracao: "jira", titulo: `Mover ${chave} para "${para}"`, detalhes: `Issue ${chave} → ${para}` }, ctx.sinal);
            if (!ok) return texto("O usuário recusou a transição. Nada foi alterado.");
            const base = `/rest/api/3/issue/${encodeURIComponent(chave)}/transitions`;
            const { dados } = await api.chamar(ctx.sinal, s, base);
            const lista: any[] = dados?.transitions ?? [];
            const alvo = para.trim().toLowerCase();
            const t = lista.find((x) => String(x.to?.name ?? "").toLowerCase() === alvo) ?? lista.find((x) => String(x.name ?? "").toLowerCase() === alvo);
            if (!t) return texto(`Jira: nenhuma transição para "${para}". Disponíveis: ${lista.map((x) => x.to?.name ?? x.name).join(", ") || "nenhuma"}.`, true);
            await api.chamar(ctx.sinal, s, base, { corpo: { transition: { id: t.id } } });
            return texto(`${chave} movida para "${t.to?.name ?? para}".`);
          } catch (e) {
            return texto(mensagemDeErro("Jira", e), true);
          }
        },
      },
    ],
  };
}
