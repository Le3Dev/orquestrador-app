import { describe, expect, it, vi } from "vitest";
import { criarGrupoDoNotion } from "./notion";

const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });

function montar(respostas: (url: string, init?: RequestInit) => Response, confirmar = true) {
  const fetchFalso = vi.fn(async (url: unknown, init?: RequestInit) => respostas(String(url), init));
  const confirmarEscrita = vi.fn(async () => confirmar);
  const grupo = criarGrupoDoNotion({
    tokenValido: async () => "secret-teste",
    confirmarEscrita,
    fetch: fetchFalso as unknown as typeof fetch,
  });
  const ferramenta = (nome: string) => grupo.ferramentas.find((f) => f.nome === nome)!;
  const ctx = { orquestradorId: "o1", sinal: new AbortController().signal };
  return { fetchFalso, confirmarEscrita, ferramenta, ctx };
}

const texto = (r: { conteudo: readonly { tipo: string; texto?: string }[] }) => r.conteudo.map((c) => c.texto).join("");
const rt = (t: string) => [{ plain_text: t }];

describe("grupo do Notion", () => {
  it("busca páginas", async () => {
    const { ferramenta, ctx, fetchFalso } = montar(() =>
      json({ results: [{ object: "page", id: "p1", properties: { Nome: { type: "title", title: rt("Plano") } } }] }),
    );
    const r = await ferramenta("notion_buscar").executar({ consulta: "plano" }, ctx);
    expect(texto(r)).toContain("Conteúdo externo");
    expect(texto(r)).toContain("Plano");
    expect((fetchFalso.mock.calls[0]![1] as RequestInit).headers).toMatchObject({ "Notion-Version": "2022-06-28" });
  });

  it("lê página como markdown com limite", async () => {
    const { ferramenta, ctx } = montar((url) =>
      url.includes("/children")
        ? json({
            results: [
              { type: "heading_1", heading_1: { rich_text: rt("Titulo") } },
              { type: "paragraph", paragraph: { rich_text: rt("a".repeat(500)) } },
            ],
            has_more: false,
          })
        : json({ object: "page", properties: { T: { type: "title", title: rt("Minha") } } }),
    );
    const completo = await ferramenta("notion_ler_pagina").executar({ id: "p1" }, ctx);
    expect(texto(completo)).toContain("# Titulo");
    const curto = await ferramenta("notion_ler_pagina").executar({ id: "p1", limite: 100 }, ctx);
    expect(texto(curto)).toContain("cortado");
  });

  it("cria página após confirmação", async () => {
    const { ferramenta, ctx, fetchFalso, confirmarEscrita } = montar(() => json({ id: "n1", url: "https://notion.so/n1" }));
    const r = await ferramenta("notion_criar_pagina").executar({ pai: "p1", titulo: "Nova", conteudo: "a\nb" }, ctx);
    expect(confirmarEscrita).toHaveBeenCalledOnce();
    expect(r.erro).toBeUndefined();
    const corpo = JSON.parse(String((fetchFalso.mock.calls[0]![1] as RequestInit).body));
    expect(corpo.children).toHaveLength(2);
  });

  it("não escreve quando recusado", async () => {
    const { ferramenta, ctx, fetchFalso } = montar(() => json({}), false);
    const a = await ferramenta("notion_acrescentar").executar({ id: "p1", texto: "x" }, ctx);
    const b = await ferramenta("notion_criar_pagina").executar({ pai: "p1", titulo: "t" }, ctx);
    expect(texto(a)).toContain("O usuário recusou");
    expect(texto(b)).toContain("O usuário recusou");
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it("acrescenta parágrafos", async () => {
    const { ferramenta, ctx, fetchFalso } = montar(() => json({ results: [] }));
    const r = await ferramenta("notion_acrescentar").executar({ id: "p1", texto: "um\ndois" }, ctx);
    expect(r.erro).toBeUndefined();
    expect((fetchFalso.mock.calls[0]![1] as RequestInit).method).toBe("PATCH");
  });

  it("converte erro HTTP em mensagem clara", async () => {
    const { ferramenta, ctx } = montar(() => json({ message: "x" }, 404));
    const r = await ferramenta("notion_ler_pagina").executar({ id: "zzz" }, ctx);
    expect(r.erro).toBe(true);
    expect(texto(r)).toContain("não encontrado");
  });
});
