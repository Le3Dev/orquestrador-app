import { z } from "zod";
import type { GrupoDeFerramentasMcp } from "../GrupoDeFerramentasMcp";
import type { DependenciasDaIntegracao } from "./DependenciasDaIntegracao";
import { AVISO, ErroDeApi, campoSite, corta, criarClienteAtlassian, mensagemDeErro, rotuloDoSite, texto } from "./atlassian";

const LIMITE = 6000;
const escapa = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Converte o "storage format" (XHTML) do Confluence em texto simples. */
export function storageParaTexto(html: string): string {
  return html
    .replace(/<(br|\/p|\/h[1-6]|\/li|\/tr)\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const pareceCql = (q: string) => /(=|!=|~|\bORDER BY\b|\bAND\b|\bOR\b)/i.test(q);
const aspas = (s: string) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');

export function criarGrupoDoConfluence(deps: DependenciasDaIntegracao): GrupoDeFerramentasMcp {
  const api = criarClienteAtlassian(deps, "confluence", "Confluence", "confluence");
  const siteDe = (a: Readonly<Record<string, unknown>>) => (typeof a.site === "string" ? a.site : undefined);
  return {
    ferramentas: [
      {
        nome: "confluence_buscar",
        descricao: "Busca páginas no Confluence por CQL ou por texto livre (id, título, espaço).",
        entrada: { consulta: z.string().min(1).describe("CQL ou texto livre"), limite: z.number().int().min(1).max(50).optional().describe("Máximo (padrão 20)"), site: campoSite },
        async executar(args, ctx) {
          try {
            const q = String(args.consulta);
            const cql = pareceCql(q) ? q : `type = page AND text ~ "${aspas(q)}"`;
            const n = typeof args.limite === "number" ? args.limite : 20;
            const { dados, site } = await api.chamar(ctx.sinal, siteDe(args), `/wiki/rest/api/search?cql=${encodeURIComponent(cql)}&limit=${n}`);
            const r: any[] = dados?.results ?? [];
            if (r.length === 0) return texto(`${AVISO}\nSite: ${rotuloDoSite(site)}\nNenhum resultado.`);
            const linhas = r.map((x) => `- ${x.content?.id ?? "?"} | ${x.title ?? x.content?.title ?? ""} | ${x.resultGlobalContainer?.title ?? x.content?.space?.name ?? ""} | ${String(x.lastModified ?? "").slice(0, 10)}`);
            return texto(`${AVISO}\nSite: ${rotuloDoSite(site)}\n${linhas.join("\n")}`);
          } catch (e) {
            return texto(mensagemDeErro("Confluence", e), true);
          }
        },
      },
      {
        nome: "confluence_ler_pagina",
        descricao: "Lê uma página do Confluence pelo id, em texto simples (cortado em ~6000 caracteres).",
        entrada: { id: z.string().regex(/^\d+$/, "Use o id numérico da página"), site: campoSite },
        async executar(args, ctx) {
          try {
            const { dados: p, site } = await api.chamar(ctx.sinal, siteDe(args), `/wiki/api/v2/pages/${encodeURIComponent(String(args.id))}?body-format=storage`);
            const corpo = storageParaTexto(String(p?.body?.storage?.value ?? ""));
            return texto(`${AVISO}\nSite: ${rotuloDoSite(site)}\n${p?.title ?? ""} (id ${p?.id ?? args.id}, v${p?.version?.number ?? "?"})\n\n${corta(corpo, LIMITE)}`);
          } catch (e) {
            return texto(mensagemDeErro("Confluence", e), true);
          }
        },
      },
      {
        nome: "confluence_criar_pagina",
        descricao: "Cria uma página no Confluence (texto simples ou HTML de storage). Pede confirmação ao usuário antes de criar.",
        entrada: {
          espaco: z.string().min(1).describe("Chave do espaço, ex.: ENG"),
          titulo: z.string().min(1),
          conteudo: z.string().min(1),
          pai: z.string().optional().describe("Id da página pai (opcional)"),
          site: campoSite,
        },
        async executar(args, ctx) {
          try {
            const espaco = String(args.espaco);
            const titulo = String(args.titulo);
            const conteudo = String(args.conteudo);
            const pai = typeof args.pai === "string" && args.pai ? args.pai : undefined;
            const ok = await deps.confirmarEscrita(
              { orquestradorId: ctx.orquestradorId, integracao: "confluence", titulo: `Criar página "${titulo}" no espaço ${espaco}`, detalhes: conteudo },
              ctx.sinal,
            );
            if (!ok) return texto("O usuário recusou a criação da página. Nada foi criado.");
            const s = siteDe(args);
            const { dados: esp } = await api.chamar(ctx.sinal, s, `/wiki/api/v2/spaces?keys=${encodeURIComponent(espaco)}`);
            const spaceId = esp?.results?.[0]?.id;
            if (!spaceId) throw new ErroDeApi(`Confluence: espaço "${espaco}" não encontrado.`);
            const valor = conteudo.trimStart().startsWith("<") ? conteudo : conteudo.split(/\n{2,}/).map((p) => `<p>${escapa(p).replace(/\n/g, "<br/>")}</p>`).join("");
            const { dados, site } = await api.chamar(ctx.sinal, s, "/wiki/api/v2/pages", {
              corpo: { spaceId, status: "current", title: titulo, ...(pai ? { parentId: pai } : {}), body: { representation: "storage", value: valor } },
            });
            return texto(`Página criada: ${dados?.id ?? "?"} "${titulo}" (site ${rotuloDoSite(site)}).`);
          } catch (e) {
            return texto(mensagemDeErro("Confluence", e), true);
          }
        },
      },
    ],
  };
}
