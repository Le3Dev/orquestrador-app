import { describe, expect, it, vi } from "vitest";
import type { FerramentaMcp } from "../GrupoDeFerramentasMcp";
import { criarGrupoDasPlanilhas } from "./planilhas";

const ctx = { orquestradorId: "o1", sinal: new AbortController().signal };
const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });

function montar(fetchFalso: ReturnType<typeof vi.fn>, confirmar = true) {
  const confirmarEscrita = vi.fn().mockResolvedValue(confirmar);
  const grupo = criarGrupoDasPlanilhas({ tokenValido: async () => "tk", confirmarEscrita, fetch: fetchFalso as unknown as typeof fetch });
  return { f: (n: string): FerramentaMcp => grupo.ferramentas.find((x) => x.nome === n)!, confirmarEscrita };
}
const textoDe = (r: { conteudo: readonly { tipo: string; texto?: string }[] }) => r.conteudo[0]?.texto ?? "";

describe("planilhas", () => {
  it("lê intervalo como tabela", async () => {
    const fetchFalso = vi.fn().mockResolvedValue(json({ range: "Aba1!A1:B2", values: [["Nome", "Qtd"], ["Maçã", "3"]] }));
    const r = await montar(fetchFalso).f("planilhas_ler").executar({ id: "s1", intervalo: "A1:B2" }, ctx);
    expect(textoDe(r)).toContain("Maçã | 3");
    expect(textoDe(r)).toContain("Conteúdo externo");
  });

  it("cria planilha com cabeçalho após confirmar", async () => {
    const fetchFalso = vi.fn().mockImplementation(async () => json({ spreadsheetId: "n1", spreadsheetUrl: "https://x" }));
    const { f, confirmarEscrita } = montar(fetchFalso);
    const r = await f("planilhas_criar").executar({ titulo: "Nova", cabecalho: ["A", "B"], linhas: [[1, 2]] }, ctx);
    expect(confirmarEscrita).toHaveBeenCalledOnce();
    expect(fetchFalso).toHaveBeenCalledTimes(2);
    expect(textoDe(r)).toContain("Planilha criada");
  });

  it("acrescenta e atualiza após confirmar", async () => {
    const fetchFalso = vi.fn().mockImplementation(async () => json({ updates: { updatedRange: "Aba1!A3:B3" }, updatedCells: 2 }));
    const { f } = montar(fetchFalso);
    const a = await f("planilhas_acrescentar_linhas").executar({ id: "s1", intervalo: "Aba1", linhas: [["x", "y"]] }, ctx);
    const u = await f("planilhas_atualizar").executar({ id: "s1", intervalo: "Aba1!A1:B1", valores: [["x", "y"]] }, ctx);
    expect(String(fetchFalso.mock.calls[0]![0])).toContain(":append");
    expect((fetchFalso.mock.calls[1]![1] as RequestInit).method).toBe("PUT");
    expect(textoDe(a)).toContain("acrescentadas");
    expect(textoDe(u)).toContain("atualizado");
  });

  it("não escreve se recusado", async () => {
    const fetchFalso = vi.fn();
    const { f } = montar(fetchFalso, false);
    const rs = [
      await f("planilhas_criar").executar({ titulo: "X" }, ctx),
      await f("planilhas_acrescentar_linhas").executar({ id: "s1", intervalo: "Aba1", linhas: [["a"]] }, ctx),
      await f("planilhas_atualizar").executar({ id: "s1", intervalo: "A1", valores: [["a"]] }, ctx),
    ];
    expect(fetchFalso).not.toHaveBeenCalled();
    for (const r of rs) expect(textoDe(r)).toContain("O usuário recusou");
  });

  it("401 vira erro", async () => {
    const r = await montar(vi.fn().mockResolvedValue(json({}, 403))).f("planilhas_ler").executar({ id: "s1" }, ctx);
    expect(r.erro).toBe(true);
  });
});

