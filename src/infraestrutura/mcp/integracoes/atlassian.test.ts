import { describe, expect, it, vi } from "vitest";
import type { FerramentaMcp } from "../GrupoDeFerramentasMcp";
import { criarGrupoDoConfluence } from "./confluence";
import { criarGrupoDoJira } from "./jira";

const ctx = { orquestradorId: "o1", sinal: new AbortController().signal };
const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const RECURSOS = [{ id: "cid1", name: "Acme", url: "https://acme.atlassian.net" }, { id: "cid2", name: "Outro", url: "https://outro.atlassian.net" }];
const textoDe = (r: { conteudo: readonly { tipo: string; texto?: string }[] }) => r.conteudo[0]?.texto ?? "";

/** Roteia por URL: accessible-resources + respostas por trecho do caminho. */
function roteado(rotas: Record<string, () => Response>) {
  return vi.fn(async (url: string) => {
    if (url.includes("accessible-resources")) return json(RECURSOS);
    for (const [trecho, resp] of Object.entries(rotas)) if (url.includes(trecho)) return resp();
    return json({}, 500);
  });
}
const montar = <T extends "jira" | "confluence">(tipo: T, fetchFalso: ReturnType<typeof vi.fn>, confirmar = true) => {
  const confirmarEscrita = vi.fn().mockResolvedValue(confirmar);
  const deps = { tokenValido: async () => "tk", confirmarEscrita, fetch: fetchFalso as unknown as typeof fetch };
  const grupo = tipo === "jira" ? criarGrupoDoJira(deps) : criarGrupoDoConfluence(deps);
  return { f: (n: string): FerramentaMcp => grupo.ferramentas.find((x) => x.nome === n)!, confirmarEscrita };
};
const chamadasA = (f: ReturnType<typeof vi.fn>, trecho: string) => f.mock.calls.filter((c) => String(c[0]).includes(trecho));

describe("jira", () => {
  it("busca usando o primeiro site e informa qual", async () => {
    const f = roteado({ "search/jql": () => json({ issues: [{ key: "P-1", fields: { summary: "Algo", status: { name: "To Do" }, updated: "2026-01-02T00" } }] }) });
    const r = await montar("jira", f).f("jira_buscar").executar({ consulta: "login" }, ctx);
    expect(textoDe(r)).toContain("Site: Acme");
    expect(textoDe(r)).toContain("P-1");
    expect(String(f.mock.calls[1]![0])).toContain("/ex/jira/cid1/");
    expect(decodeURIComponent(String(f.mock.calls[1]![0]))).toContain('text ~ "login"');
  });

  it("escolhe o site pelo nome e guarda o cache dos sites", async () => {
    const f = roteado({ "search/jql": () => json({ issues: [] }) });
    const { f: ferr } = montar("jira", f);
    await ferr("jira_buscar").executar({ consulta: "project = X", site: "outro" }, ctx);
    await ferr("jira_buscar").executar({ consulta: "project = X" }, ctx);
    expect(chamadasA(f, "accessible-resources")).toHaveLength(1);
    expect(String(chamadasA(f, "search/jql")[0]![0])).toContain("/ex/jira/cid2/");
  });

  it("lê issue convertendo ADF e comentários", async () => {
    const adf = (t: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: t }] }] });
    const f = roteado({ "/issue/P-1": () => json({ key: "P-1", fields: { summary: "S", description: adf("descrição aqui"), comment: { comments: [{ author: { displayName: "Ana" }, body: adf("oi") }] } } }) });
    const r = await montar("jira", f).f("jira_ler_issue").executar({ chave: "P-1" }, ctx);
    expect(textoDe(r)).toContain("descrição aqui");
    expect(textoDe(r)).toContain("Ana");
  });

  it("cria issue após confirmar", async () => {
    const f = roteado({ "/rest/api/3/issue": () => json({ key: "P-9" }, 201) });
    const { f: ferr, confirmarEscrita } = montar("jira", f);
    const r = await ferr("jira_criar_issue").executar({ projeto: "P", tipo: "Task", resumo: "R" }, ctx);
    expect(confirmarEscrita).toHaveBeenCalledOnce();
    expect(textoDe(r)).toContain("P-9");
  });

  it("recusado não faz nenhum fetch", async () => {
    const f = vi.fn();
    const r = await montar("jira", f, false).f("jira_comentar").executar({ chave: "P-1", texto: "oi" }, ctx);
    expect(f).not.toHaveBeenCalled();
    expect(textoDe(r)).toContain("O usuário recusou");
  });

  it("transiciona pelo nome do status", async () => {
    let post: any;
    const f = vi.fn(async (url: string, init?: any) => {
      if (url.includes("accessible-resources")) return json(RECURSOS);
      if (init?.method === "POST") {
        post = JSON.parse(init.body);
        return new Response(null, { status: 204 });
      }
      return json({ transitions: [{ id: "31", name: "Fazer", to: { name: "Concluído" } }] });
    });
    const r = await montar("jira", f as any).f("jira_transicionar").executar({ chave: "P-1", para: "concluído" }, ctx);
    expect(post).toEqual({ transition: { id: "31" } });
    expect(r.erro).toBeUndefined();
  });

  it("401 vira erro", async () => {
    const r = await montar("jira", vi.fn().mockResolvedValue(json({}, 401))).f("jira_buscar").executar({ consulta: "x" }, ctx);
    expect(r.erro).toBe(true);
    expect(textoDe(r)).toContain("reconecte");
  });
});

describe("confluence", () => {
  it("busca páginas", async () => {
    const f = roteado({ "/wiki/rest/api/search": () => json({ results: [{ title: "Guia", content: { id: "11" }, resultGlobalContainer: { title: "Eng" } }] }) });
    const r = await montar("confluence", f).f("confluence_buscar").executar({ consulta: "guia" }, ctx);
    expect(textoDe(r)).toContain("11 | Guia");
    expect(String(f.mock.calls[1]![0])).toContain("/ex/confluence/cid1/");
  });

  it("lê página em texto e corta", async () => {
    const f = roteado({ "/wiki/api/v2/pages/11": () => json({ id: "11", title: "Guia", body: { storage: { value: `<p>Olá <b>mundo</b></p><p>${"x".repeat(7000)}</p>` } } }) });
    const r = await montar("confluence", f).f("confluence_ler_pagina").executar({ id: "11" }, ctx);
    expect(textoDe(r)).toContain("Olá mundo");
    expect(textoDe(r)).toContain("[... cortado]");
    expect(textoDe(r)).not.toContain("<b>");
  });

  it("cria página após confirmar", async () => {
    const f = roteado({ "/wiki/api/v2/spaces": () => json({ results: [{ id: "77" }] }), "/wiki/api/v2/pages": () => json({ id: "99" }) });
    const { f: ferr, confirmarEscrita } = montar("confluence", f);
    const r = await ferr("confluence_criar_pagina").executar({ espaco: "ENG", titulo: "T", conteudo: "oi", pai: "5" }, ctx);
    expect(confirmarEscrita).toHaveBeenCalledOnce();
    const corpo = JSON.parse(chamadasA(f, "/wiki/api/v2/pages")[0]![1].body);
    expect(corpo).toMatchObject({ spaceId: "77", parentId: "5", title: "T" });
    expect(textoDe(r)).toContain("99");
  });

  it("recusado não faz nenhum fetch", async () => {
    const f = vi.fn();
    const r = await montar("confluence", f, false).f("confluence_criar_pagina").executar({ espaco: "E", titulo: "T", conteudo: "c" }, ctx);
    expect(f).not.toHaveBeenCalled();
    expect(textoDe(r)).toContain("O usuário recusou");
  });

  it("403 vira erro", async () => {
    const r = await montar("confluence", vi.fn().mockResolvedValue(json({}, 403))).f("confluence_buscar").executar({ consulta: "x" }, ctx);
    expect(r.erro).toBe(true);
  });
});
