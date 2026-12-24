import { describe, expect, it, vi } from "vitest";
import type { FerramentaMcp } from "../GrupoDeFerramentasMcp";
import { criarGrupoDoGithub } from "./github";

const ctx = { orquestradorId: "o1", sinal: new AbortController().signal };
const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });

function montar(fetchFalso: ReturnType<typeof vi.fn>, confirmar = true) {
  const confirmarEscrita = vi.fn().mockResolvedValue(confirmar);
  const grupo = criarGrupoDoGithub({ tokenValido: async () => "tk", confirmarEscrita, fetch: fetchFalso as unknown as typeof fetch });
  return { f: (n: string): FerramentaMcp => grupo.ferramentas.find((x) => x.nome === n)!, confirmarEscrita };
}
const textoDe = (r: { conteudo: readonly { tipo: string; texto?: string }[] }) => r.conteudo[0]?.texto ?? "";

describe("github", () => {
  it("lista issues marcando PRs", async () => {
    const fetchFalso = vi.fn().mockResolvedValue(json([{ number: 1, state: "open", title: "Bug" }, { number: 2, state: "open", title: "Feat", pull_request: {} }]));
    const r = await montar(fetchFalso).f("github_listar_issues").executar({ repo: "a/b" }, ctx);
    expect(textoDe(r)).toContain("#2 [PR]");
    expect(textoDe(r)).not.toContain("#1 [PR]");
  });

  it("lê issue com comentários", async () => {
    const fetchFalso = vi
      .fn()
      .mockResolvedValueOnce(json({ number: 1, state: "open", title: "Bug", body: "descr", comments: 1 }))
      .mockResolvedValueOnce(json([{ user: { login: "ana" }, body: "comentário", created_at: "d" }]));
    const r = await montar(fetchFalso).f("github_ler_issue").executar({ repo: "a/b", numero: 1 }, ctx);
    expect(textoDe(r)).toContain("ana");
  });

  it("cria issue após confirmar", async () => {
    const fetchFalso = vi.fn().mockResolvedValue(json({ number: 9, html_url: "u" }));
    const { f, confirmarEscrita } = montar(fetchFalso);
    const r = await f("github_criar_issue").executar({ repo: "a/b", titulo: "T" }, ctx);
    expect(confirmarEscrita).toHaveBeenCalledOnce();
    expect(textoDe(r)).toContain("#9");
  });

  it("não comenta se recusado", async () => {
    const fetchFalso = vi.fn();
    const r = await montar(fetchFalso, false).f("github_comentar").executar({ repo: "a/b", numero: 1, comentario: "oi" }, ctx);
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(textoDe(r)).toContain("O usuário recusou");
  });

  it("401 vira erro", async () => {
    const r = await montar(vi.fn().mockResolvedValue(json({}, 401))).f("github_listar_repositorios").executar({}, ctx);
    expect(r.erro).toBe(true);
  });
});
