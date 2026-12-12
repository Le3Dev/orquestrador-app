import { describe, expect, it, vi } from "vitest";

import { FonteDeEventosDoGitHub } from "./FonteDeEventosDoGitHub";

const AGORA = new Date("2026-11-17T11:00:00.000Z");
const MARCADOR = "2026-11-17T10:00:00.000Z";

function resposta(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });
}

function fonteCom(busca: (url: string, opcoes?: RequestInit) => Promise<Response>): FonteDeEventosDoGitHub {
  return new FonteDeEventosDoGitHub({ obterToken: () => Promise.resolve("token-github"), busca, agora: () => AGORA });
}

const PR = (numero: number, criadoEm: string, extras: Record<string, unknown> = {}): Record<string, unknown> => ({
  number: numero,
  title: `PR ${numero}`,
  body: `corpo ${numero}`,
  user: { login: "maria" },
  html_url: `https://github.com/dono/repo/pull/${numero}`,
  created_at: criadoEm,
  ...extras,
});

describe("FonteDeEventosDoGitHub", () => {
  it("sem marcador só inicializa: devolve agora, nenhum evento e não chama a API", async () => {
    const busca = vi.fn();

    const resultado = await fonteCom(busca).buscar({ evento: "pr_aberto", filtro: { repositorios: ["dono/repo"] }, desde: null });

    expect(resultado).toEqual({ eventos: [], marcador: AGORA.toISOString() });
    expect(busca).not.toHaveBeenCalled();
  });

  it("PRs abertos: pede os pulls abertos do repositório com o token e devolve só os novos, do mais antigo ao mais novo", async () => {
    const busca = vi.fn().mockResolvedValue(
      resposta([PR(3, "2026-11-17T10:40:00Z"), PR(2, "2026-11-17T10:20:00Z"), PR(1, "2026-11-17T09:00:00Z")]),
    );

    const resultado = await fonteCom(busca).buscar({
      evento: "pr_aberto",
      filtro: { repositorios: ["dono/repo"] },
      desde: MARCADOR,
    });

    const [url, opcoes] = busca.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.github.com/repos/dono/repo/pulls?state=open&sort=created&direction=desc&per_page=30");
    expect(opcoes.headers).toMatchObject({ Authorization: "Bearer token-github", Accept: "application/vnd.github+json" });
    expect(resultado.eventos.map((evento) => evento.paraDados())).toEqual([
      {
        fonte: "github",
        tipo: "pr_aberto",
        id: "dono/repo#2",
        titulo: "PR 2",
        texto: "corpo 2",
        autor: "maria",
        url: "https://github.com/dono/repo/pull/2",
        ocorridoEm: "2026-11-17T10:20:00.000Z",
        repositorio: "dono/repo",
        canal: null,
      },
      expect.objectContaining({ id: "dono/repo#3" }),
    ]);
    expect(resultado.marcador).toBe("2026-11-17T10:40:00.000Z");
  });

  it("sem novidade, o marcador não anda", async () => {
    const busca = vi.fn().mockResolvedValue(resposta([PR(1, "2026-11-17T09:00:00Z")]));

    const resultado = await fonteCom(busca).buscar({ evento: "pr_aberto", filtro: { repositorios: ["dono/repo"] }, desde: MARCADOR });

    expect(resultado).toEqual({ eventos: [], marcador: MARCADOR });
  });

  it("issues novas: ignora os PRs que a API mistura nas issues e usa `since`", async () => {
    const busca = vi.fn().mockResolvedValue(
      resposta([
        PR(5, "2026-11-17T10:30:00Z", { pull_request: { url: "x" } }),
        PR(4, "2026-11-17T10:10:00Z"),
        PR(2, "2026-11-10T10:10:00Z"),
      ]),
    );

    const resultado = await fonteCom(busca).buscar({ evento: "issue_nova", filtro: { repositorios: ["dono/repo"] }, desde: MARCADOR });

    expect((busca.mock.calls[0] as [string])[0]).toContain("/repos/dono/repo/issues?state=open&sort=created&direction=desc&per_page=30&since=2026-11-17T10%3A00%3A00.000Z");
    expect(resultado.eventos.map((evento) => [evento.tipo, evento.id])).toEqual([["issue_nova", "dono/repo#4"]]);
  });

  it("CI quebrado: runs com conclusion failure, pela data de atualização", async () => {
    const busca = vi.fn().mockResolvedValue(
      resposta({
        total_count: 3,
        workflow_runs: [
          {
            id: 99,
            run_attempt: 2,
            name: "CI",
            display_title: "Corrige login",
            conclusion: "failure",
            head_branch: "main",
            head_commit: { message: "fix: login" },
            actor: { login: "joao" },
            html_url: "https://github.com/dono/repo/actions/runs/99",
            updated_at: "2026-11-17T10:50:00Z",
          },
          { id: 98, conclusion: "success", updated_at: "2026-11-17T10:45:00Z" },
          { id: 97, conclusion: "failure", name: "CI", display_title: "Velho", updated_at: "2026-11-17T08:00:00Z" },
        ],
      }),
    );

    const resultado = await fonteCom(busca).buscar({ evento: "ci_quebrado", filtro: { repositorios: ["dono/repo"] }, desde: MARCADOR });

    expect((busca.mock.calls[0] as [string])[0]).toBe("https://api.github.com/repos/dono/repo/actions/runs?status=failure&per_page=30");
    expect(resultado.eventos.map((evento) => evento.paraDados())).toEqual([
      expect.objectContaining({
        tipo: "ci_quebrado",
        id: "dono/repo/runs/99/2",
        titulo: "CI: Corrige login",
        texto: "Branch: main\nCommit: fix: login",
        autor: "joao",
        ocorridoEm: "2026-11-17T10:50:00.000Z",
        repositorio: "dono/repo",
      }),
    ]);
  });

  it("junta vários repositórios em ordem cronológica", async () => {
    const busca = vi.fn(async (url: string) =>
      resposta(url.includes("/dono/a/") ? [PR(1, "2026-11-17T10:30:00Z")] : [PR(7, "2026-11-17T10:10:00Z")]),
    );

    const resultado = await fonteCom(busca).buscar({ evento: "pr_aberto", filtro: { repositorios: ["dono/a", "dono/b"] }, desde: MARCADOR });

    expect(resultado.eventos.map((evento) => evento.id)).toEqual(["dono/b#7", "dono/a#1"]);
  });

  it.each([
    [401, /conecte o GitHub de novo/],
    [403, /negou o acesso/],
    [404, /dono\/repo.*não encontrado/],
    [500, /HTTP 500/],
  ])("HTTP %i vira erro em português (e nada é entregue)", async (status, mensagem) => {
    const busca = vi.fn().mockResolvedValue(resposta({ message: "x" }, status));

    await expect(
      fonteCom(busca).buscar({ evento: "pr_aberto", filtro: { repositorios: ["dono/repo"] }, desde: MARCADOR }),
    ).rejects.toThrow(mensagem);
  });

  it("sem token (integração não conectada) a consulta falha com o erro da integração", async () => {
    const fonte = new FonteDeEventosDoGitHub({ obterToken: () => Promise.reject(new Error("GitHub não está conectado.")), busca: vi.fn() });

    await expect(fonte.buscar({ evento: "pr_aberto", filtro: { repositorios: ["dono/repo"] }, desde: MARCADOR })).rejects.toThrow(
      "GitHub não está conectado.",
    );
  });

  it("um item fora do formato não derruba os demais", async () => {
    const busca = vi.fn().mockResolvedValue(resposta([{ number: 9, created_at: "ontem" }, PR(8, "2026-11-17T10:30:00Z")]));

    const resultado = await fonteCom(busca).buscar({ evento: "pr_aberto", filtro: { repositorios: ["dono/repo"] }, desde: MARCADOR });

    expect(resultado.eventos.map((evento) => evento.id)).toEqual(["dono/repo#8"]);
  });
});
