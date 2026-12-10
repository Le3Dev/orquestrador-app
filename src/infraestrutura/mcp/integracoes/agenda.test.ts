import { describe, expect, it, vi } from "vitest";
import type { FerramentaMcp } from "../GrupoDeFerramentasMcp";
import { criarGrupoDaAgenda } from "./agenda";

const ctx = { orquestradorId: "o1", sinal: new AbortController().signal };
const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });

function montar(fetchFalso: ReturnType<typeof vi.fn>, confirmar = true) {
  const confirmarEscrita = vi.fn().mockResolvedValue(confirmar);
  const grupo = criarGrupoDaAgenda({ tokenValido: async () => "tk", confirmarEscrita, fetch: fetchFalso as unknown as typeof fetch });
  return { f: (n: string): FerramentaMcp => grupo.ferramentas.find((x) => x.nome === n)!, confirmarEscrita };
}
const textoDe = (r: { conteudo: readonly { tipo: string; texto?: string }[] }) => r.conteudo[0]?.texto ?? "";

describe("agenda", () => {
  it("lista eventos", async () => {
    const fetchFalso = vi.fn().mockResolvedValue(json({ items: [{ id: "e1", summary: "Reunião", start: { dateTime: "2026-12-11T10:00:00Z" }, end: { dateTime: "2026-12-11T11:00:00Z" } }] }));
    const r = await montar(fetchFalso).f("agenda_listar_eventos").executar({ inicio: "2026-12-11", fim: "2026-12-12" }, ctx);
    expect(textoDe(r)).toContain("Reunião");
    expect(textoDe(r)).toContain("Conteúdo externo");
  });

  it("cria evento após confirmar", async () => {
    const fetchFalso = vi.fn().mockResolvedValue(json({ id: "e2" }));
    const { f, confirmarEscrita } = montar(fetchFalso);
    const r = await f("agenda_criar_evento").executar({ titulo: "X", inicio: "2026-12-15T14:00:00-03:00", fim: "2026-12-15T15:00:00-03:00", convidados: ["a@b.com"] }, ctx);
    expect(confirmarEscrita).toHaveBeenCalledOnce();
    expect(fetchFalso).toHaveBeenCalledOnce();
    expect(textoDe(r)).toContain("Evento criado");
  });

  it("não cria se recusado", async () => {
    const fetchFalso = vi.fn();
    const r = await montar(fetchFalso, false).f("agenda_criar_evento").executar({ titulo: "X", inicio: "2026-12-15T14:00:00Z", fim: "2026-12-15T15:00:00Z" }, ctx);
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(textoDe(r)).toContain("O usuário recusou");
  });

  it("401 vira erro", async () => {
    const r = await montar(vi.fn().mockResolvedValue(json({}, 401))).f("agenda_listar_eventos").executar({ inicio: "2026-12-11", fim: "2026-12-12" }, ctx);
    expect(r.erro).toBe(true);
  });
});
