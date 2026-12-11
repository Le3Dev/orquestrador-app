import { describe, expect, it, vi } from "vitest";
import type { FerramentaMcp } from "../GrupoDeFerramentasMcp";
import { criarGrupoDoDrive } from "./drive";

const ctx = { orquestradorId: "o1", sinal: new AbortController().signal };
const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });

function montar(fetchFalso: ReturnType<typeof vi.fn>) {
  const grupo = criarGrupoDoDrive({ tokenValido: async () => "tk", confirmarEscrita: vi.fn().mockResolvedValue(true), fetch: fetchFalso as unknown as typeof fetch });
  return (n: string): FerramentaMcp => grupo.ferramentas.find((x) => x.nome === n)!;
}
const textoDe = (r: { conteudo: readonly { tipo: string; texto?: string }[] }) => r.conteudo[0]?.texto ?? "";

describe("drive", () => {
  it("busca arquivos", async () => {
    const fetchFalso = vi.fn().mockResolvedValue(json({ files: [{ id: "f1", name: "Relatório", mimeType: "application/pdf", owners: [{ displayName: "Ana" }] }] }));
    const r = await montar(fetchFalso)("drive_buscar").executar({ consulta: "relatório", tipo: "pdf" }, ctx);
    expect(textoDe(r)).toContain("Relatório");
    expect(textoDe(r)).toContain("Conteúdo externo");
    expect(String(fetchFalso.mock.calls[0]![0])).toContain("fullText");
  });

  it("lê Doc exportado e corta o texto longo", async () => {
    const fetchFalso = vi
      .fn()
      .mockResolvedValueOnce(json({ id: "d1", name: "Doc", mimeType: "application/vnd.google-apps.document" }))
      .mockResolvedValueOnce(new Response("a".repeat(7000)));
    const r = await montar(fetchFalso)("drive_ler").executar({ id: "d1" }, ctx);
    expect(textoDe(r)).toContain("cortado");
    expect(String(fetchFalso.mock.calls[1]![0])).toContain("export");
  });

  it("PDF devolve só metadados", async () => {
    const fetchFalso = vi.fn().mockResolvedValue(json({ id: "p1", name: "a.pdf", mimeType: "application/pdf" }));
    const r = await montar(fetchFalso)("drive_ler").executar({ id: "p1" }, ctx);
    expect(textoDe(r)).toContain("só metadados");
    expect(fetchFalso).toHaveBeenCalledOnce();
  });

  it("401 vira erro", async () => {
    const r = await montar(vi.fn().mockResolvedValue(json({}, 401)))("drive_buscar").executar({ consulta: "x" }, ctx);
    expect(r.erro).toBe(true);
    expect(textoDe(r)).toContain("reconecte");
  });
});
