import { describe, expect, it, vi } from "vitest";

import { ErroDeIntegracao } from "../../integracoes";
import { DadosDoGatilhoDeEventoDa, EventoDoGitHub } from "../../rotinas/Gatilho";
import { FonteDeEventosDoGitHub } from "./FonteDeEventosDoGitHub";

const TOKEN = "gho_segredo_do_teste";
const DESDE = new Date("2026-12-01T10:00:00.000Z");

const json = (corpo: unknown, status = 200, cabecalhos: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(corpo), { status, headers: cabecalhos });

const gatilho = (evento: EventoDoGitHub): DadosDoGatilhoDeEventoDa<"github"> => ({
  tipo: "evento",
  fonte: "github",
  evento,
  repositorio: "acme/loja",
});

function montar(fetchFalso: ReturnType<typeof vi.fn>, tokenValido: () => Promise<string> = async () => TOKEN, prazoEmMs?: number) {
  return new FonteDeEventosDoGitHub({ tokenValido, fetch: fetchFalso as unknown as typeof fetch, prazoEmMs });
}

function urlChamada(fetchFalso: ReturnType<typeof vi.fn>, indice = 0): URL {
  return new URL(String(fetchFalso.mock.calls[indice]?.[0]));
}

describe("FonteDeEventosDoGitHub", () => {
  it("pr_aberto: devolve os PRs criados a partir de `desde`, em ordem crescente", async () => {
    const fetchFalso = vi.fn().mockResolvedValue(
      json([
        { number: 12, title: "Mais novo", html_url: "https://github.com/acme/loja/pull/12", created_at: "2026-12-01T10:07:00Z", user: { login: "bia" }, body: "corpo" },
        { number: 11, title: "Novo", html_url: "https://github.com/acme/loja/pull/11", created_at: "2026-12-01T10:05:00Z", user: { login: "ana" }, body: null },
        { number: 10, title: "Antigo", html_url: "https://github.com/acme/loja/pull/10", created_at: "2026-12-01T09:59:59Z", user: { login: "ana" } },
      ]),
    );
    const eventos = await montar(fetchFalso).buscarDesde(gatilho("pr_aberto"), DESDE);

    expect(eventos.map((e) => e.id)).toEqual(["github:pr:acme/loja#11", "github:pr:acme/loja#12"]);
    expect(eventos[0]).toMatchObject({ fonte: "github", evento: "pr_aberto", titulo: "Novo", autor: "ana", texto: null, link: "https://github.com/acme/loja/pull/11" });
    expect(eventos[0]?.ocorridoEm.toISOString()).toBe("2026-12-01T10:05:00.000Z");

    const url = urlChamada(fetchFalso);
    expect(url.origin + url.pathname).toBe("https://api.github.com/repos/acme/loja/pulls");
    expect(Object.fromEntries(url.searchParams)).toEqual({ state: "all", sort: "created", direction: "desc", per_page: "50" });
    const init = fetchFalso.mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("issue_nova: exclui os pull requests e as issues criadas antes (só atualizadas depois)", async () => {
    const fetchFalso = vi.fn().mockResolvedValue(
      json([
        { number: 5, title: "Bug novo", html_url: "https://github.com/acme/loja/issues/5", created_at: "2026-12-01T10:01:00Z", user: { login: "ana" }, body: "quebrou" },
        { number: 4, title: "É um PR", created_at: "2026-12-01T10:00:30Z", pull_request: { url: "x" } },
        { number: 3, title: "Antiga comentada agora", created_at: "2026-11-01T08:00:00Z" },
      ]),
    );
    const eventos = await montar(fetchFalso).buscarDesde(gatilho("issue_nova"), DESDE);

    expect(eventos.map((e) => e.id)).toEqual(["github:issue:acme/loja#5"]);
    expect(eventos[0]).toMatchObject({ evento: "issue_nova", titulo: "Bug novo", texto: "quebrou" });
    const url = urlChamada(fetchFalso);
    expect(url.pathname).toBe("/repos/acme/loja/issues");
    expect(url.searchParams.get("since")).toBe("2026-12-01T10:00:00Z");
    expect(url.searchParams.get("state")).toBe("all");
  });

  it("ci_quebrado: só execuções concluídas com falha, pelo instante em que terminaram", async () => {
    const fetchFalso = vi.fn().mockResolvedValue(
      json({
        total_count: 3,
        workflow_runs: [
          { id: 900, name: "CI", display_title: "feat: carrinho", conclusion: "failure", status: "completed", html_url: "https://github.com/acme/loja/actions/runs/900", created_at: "2026-12-01T09:55:00Z", updated_at: "2026-12-01T10:03:00Z", head_branch: "main", run_number: 41, actor: { login: "ana" } },
          { id: 899, name: "CI", display_title: "ok", conclusion: "success", status: "completed", created_at: "2026-12-01T10:01:00Z", updated_at: "2026-12-01T10:02:00Z" },
          { id: 898, name: "CI", display_title: "falha velha", conclusion: "failure", status: "completed", created_at: "2026-12-01T09:00:00Z", updated_at: "2026-12-01T09:10:00Z" },
        ],
      }),
    );
    const eventos = await montar(fetchFalso).buscarDesde(gatilho("ci_quebrado"), DESDE);

    expect(eventos.map((e) => e.id)).toEqual(["github:run:900"]);
    expect(eventos[0]).toMatchObject({ evento: "ci_quebrado", titulo: "CI: feat: carrinho", autor: "ana" });
    expect(eventos[0]?.texto).toContain("no ramo main");
    expect(eventos[0]?.ocorridoEm.toISOString()).toBe("2026-12-01T10:03:00.000Z");
    const url = urlChamada(fetchFalso);
    expect(url.pathname).toBe("/repos/acme/loja/actions/runs");
    expect(url.searchParams.get("status")).toBe("failure");
  });

  it("devolve no máximo 50 eventos, os mais antigos primeiro", async () => {
    const issues = Array.from({ length: 80 }, (_, i) => ({
      number: i + 1,
      title: `Issue ${i + 1}`,
      created_at: new Date(DESDE.getTime() + (i + 1) * 1000).toISOString(),
    })).reverse();
    const eventos = await montar(vi.fn().mockResolvedValue(json(issues))).buscarDesde(gatilho("issue_nova"), DESDE);
    expect(eventos).toHaveLength(50);
    expect(eventos[0]?.id).toBe("github:issue:acme/loja#1");
    expect(eventos[49]?.id).toBe("github:issue:acme/loja#50");
  });

  it("ignora itens malformados em vez de falhar a consulta", async () => {
    const fetchFalso = vi.fn().mockResolvedValue(json([{ number: 1, title: "sem data" }, "lixo", { number: 2, title: "ok", created_at: "2026-12-01T10:00:01Z" }]));
    const eventos = await montar(fetchFalso).buscarDesde(gatilho("pr_aberto"), DESDE);
    expect(eventos.map((e) => e.id)).toEqual(["github:pr:acme/loja#2"]);
  });

  it("integração não conectada: repassa a mensagem das Integrações, sem chamar a rede", async () => {
    const fetchFalso = vi.fn();
    const fonte = montar(fetchFalso, async () => {
      throw new ErroDeIntegracao("nao_conectada", "GitHub não está conectado.");
    });
    await expect(fonte.buscarDesde(gatilho("pr_aberto"), DESDE)).rejects.toThrow("GitHub não está conectado.");
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it.each([
    [401, {}, "reconecte em Configurações > Integrações"],
    [403, {}, "Sem permissão para ler o repositório acme/loja"],
    [404, {}, "Repositório acme/loja não encontrado"],
    [500, {}, "respondeu com erro 500"],
    [429, { "retry-after": "30" }, "Limite de uso do GitHub atingido. Nova tentativa possível em cerca de 30 s."],
    [403, { "retry-after": "600" }, "Limite de uso do GitHub atingido. Nova tentativa possível em cerca de 10 min."],
    [403, { "x-ratelimit-remaining": "0" }, "Limite de uso do GitHub atingido."],
  ])("HTTP %i %o vira erro claro, numa chamada só", async (status, cabecalhos, mensagem) => {
    const fetchFalso = vi.fn().mockResolvedValue(json({ message: "x" }, status, cabecalhos));
    await expect(montar(fetchFalso).buscarDesde(gatilho("issue_nova"), DESDE)).rejects.toThrow(mensagem);
    expect(fetchFalso).toHaveBeenCalledOnce();
  });

  it("falha de rede: mensagem clara e sem o token", async () => {
    const fetchFalso = vi.fn().mockRejectedValue(new Error(`getaddrinfo ENOTFOUND api.github.com (Bearer ${TOKEN})`));
    const erro: unknown = await montar(fetchFalso).buscarDesde(gatilho("pr_aberto"), DESDE).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(Error);
    expect((erro as Error).message).toContain("Falha de rede ao consultar o GitHub");
    expect((erro as Error).message).not.toContain(TOKEN);
  });

  it("chamada que não volta: aborta no prazo e falha", async () => {
    let sinalRecebido: AbortSignal | undefined;
    const fetchFalso = vi.fn((_url: string, init: RequestInit) => {
      sinalRecebido = init.signal ?? undefined;
      return new Promise<Response>(() => undefined);
    });
    await expect(montar(fetchFalso, undefined, 20).buscarDesde(gatilho("pr_aberto"), DESDE)).rejects.toThrow("não respondeu");
    expect(sinalRecebido?.aborted).toBe(true);
  });
});
