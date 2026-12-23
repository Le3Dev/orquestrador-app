import { describe, expect, it, vi } from "vitest";
import type { FerramentaMcp } from "../GrupoDeFerramentasMcp";
import { criarGrupoDoNetlify } from "./netlify";

const ctx = { orquestradorId: "o1", sinal: new AbortController().signal };
const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });

function montar(fetchFalso: ReturnType<typeof vi.fn>, confirmar = true) {
  const confirmarEscrita = vi.fn().mockResolvedValue(confirmar);
  const grupo = criarGrupoDoNetlify({ tokenValido: async () => "tk", confirmarEscrita, fetch: fetchFalso as unknown as typeof fetch });
  return { f: (n: string): FerramentaMcp => grupo.ferramentas.find((x) => x.nome === n)!, confirmarEscrita };
}
const textoDe = (r: { conteudo: readonly { tipo: string; texto?: string }[] }) => r.conteudo[0]?.texto ?? "";

describe("netlify", () => {
  it("lista sites", async () => {
    const fetchFalso = vi.fn().mockResolvedValue(json([{ id: "s1", name: "meu", ssl_url: "https://meu.app", published_deploy: { state: "ready" } }]));
    const r = await montar(fetchFalso).f("netlify_listar_sites").executar({}, ctx);
    expect(textoDe(r)).toContain("Conteúdo externo");
    expect(textoDe(r)).toContain("meu");
    expect(textoDe(r)).toContain("ready");
  });

  it("lê deploy com erro de build", async () => {
    const fetchFalso = vi.fn().mockResolvedValue(json({ id: "d1", state: "error", error_message: "build quebrou" }));
    const r = await montar(fetchFalso).f("netlify_ler_deploy").executar({ deploy: "d1" }, ctx);
    expect(textoDe(r)).toContain("build quebrou");
  });

  it("redeploy após confirmar", async () => {
    const fetchFalso = vi.fn().mockResolvedValue(json({ id: "b1", deploy_id: "d2" }));
    const { f, confirmarEscrita } = montar(fetchFalso);
    const r = await f("netlify_redeploy").executar({ site: "s1" }, ctx);
    expect(confirmarEscrita).toHaveBeenCalledOnce();
    expect(fetchFalso.mock.calls[0]![0]).toContain("/sites/s1/builds");
    expect(textoDe(r)).toContain("d2");
  });

  it("não restaura se recusado", async () => {
    const fetchFalso = vi.fn();
    const r = await montar(fetchFalso, false).f("netlify_restaurar_deploy").executar({ site: "s1", deploy: "d1" }, ctx);
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(textoDe(r)).toContain("O usuário recusou");
  });

  it("401 vira erro", async () => {
    const r = await montar(vi.fn().mockResolvedValue(json({}, 401))).f("netlify_listar_deploys").executar({ site: "s1" }, ctx);
    expect(r.erro).toBe(true);
  });
});
