import { describe, expect, it, vi } from "vitest";
import type { FerramentaMcp } from "../GrupoDeFerramentasMcp";
import { criarGrupoDosDocs } from "./docs";

const ctx = { orquestradorId: "o1", sinal: new AbortController().signal };
const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });

function montar(fetchFalso: ReturnType<typeof vi.fn>, confirmar = true) {
  const confirmarEscrita = vi.fn().mockResolvedValue(confirmar);
  const grupo = criarGrupoDosDocs({ tokenValido: async () => "tk", confirmarEscrita, fetch: fetchFalso as unknown as typeof fetch });
  return { f: (n: string): FerramentaMcp => grupo.ferramentas.find((x) => x.nome === n)!, confirmarEscrita };
}
const textoDe = (r: { conteudo: readonly { tipo: string; texto?: string }[] }) => r.conteudo[0]?.texto ?? "";

const doc = {
  documentId: "d1",
  title: "Plano",
  body: {
    content: [
      { endIndex: 8, paragraph: { paragraphStyle: { namedStyleType: "HEADING_1" }, elements: [{ textRun: { content: "Metas\n" } }] } },
      { endIndex: 20, paragraph: { paragraphStyle: { namedStyleType: "NORMAL_TEXT" }, elements: [{ textRun: { content: "Crescer.\n" } }] } },
    ],
  },
};

describe("docs", () => {
  it("lê documento com títulos", async () => {
    const r = await montar(vi.fn().mockResolvedValue(json(doc))).f("docs_ler").executar({ id: "d1" }, ctx);
    expect(textoDe(r)).toContain("# Metas");
    expect(textoDe(r)).toContain("Conteúdo externo");
  });

  it("cria documento após confirmar", async () => {
    const fetchFalso = vi.fn().mockImplementation(async () => json({ documentId: "n1" }));
    const { f, confirmarEscrita } = montar(fetchFalso);
    const r = await f("docs_criar").executar({ titulo: "Novo", conteudo: "Oi" }, ctx);
    expect(confirmarEscrita).toHaveBeenCalledOnce();
    expect(fetchFalso).toHaveBeenCalledTimes(2);
    expect(textoDe(r)).toContain("Documento criado");
  });

  it("acrescenta no fim após confirmar", async () => {
    const fetchFalso = vi.fn().mockResolvedValueOnce(json(doc)).mockResolvedValueOnce(json({}));
    const r = await montar(fetchFalso).f("docs_acrescentar").executar({ id: "d1", texto: "Mais" }, ctx);
    expect(JSON.parse(String((fetchFalso.mock.calls[1]![1] as RequestInit).body)).requests[0].insertText.location.index).toBe(19);
    expect(textoDe(r)).toContain("acrescentado");
  });

  it("não escreve se recusado", async () => {
    const fetchFalso = vi.fn();
    const { f } = montar(fetchFalso, false);
    const r1 = await f("docs_criar").executar({ titulo: "X" }, ctx);
    const r2 = await f("docs_acrescentar").executar({ id: "d1", texto: "Y" }, ctx);
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(textoDe(r1)).toContain("O usuário recusou");
    expect(textoDe(r2)).toContain("O usuário recusou");
  });

  it("401 vira erro", async () => {
    const r = await montar(vi.fn().mockResolvedValue(json({}, 401))).f("docs_ler").executar({ id: "d1" }, ctx);
    expect(r.erro).toBe(true);
  });
});

