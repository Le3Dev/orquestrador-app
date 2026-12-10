import { describe, expect, it, vi } from "vitest";
import { ErroDeIntegracao } from "../../../integracoes";
import { criarGrupoDoSlack } from "./slack";

const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });

function montar(respostas: (url: string, init?: RequestInit) => Response, confirmar = true) {
  const fetchFalso = vi.fn(async (url: unknown, init?: RequestInit) => respostas(String(url), init));
  const confirmarEscrita = vi.fn(async () => confirmar);
  const grupo = criarGrupoDoSlack({
    tokenValido: async () => "xoxb-teste",
    confirmarEscrita,
    fetch: fetchFalso as unknown as typeof fetch,
  });
  const ferramenta = (nome: string) => grupo.ferramentas.find((f) => f.nome === nome)!;
  const ctx = { orquestradorId: "o1", sinal: new AbortController().signal };
  return { fetchFalso, confirmarEscrita, ferramenta, ctx };
}

const texto = (r: { conteudo: readonly { tipo: string; texto?: string }[] }) => r.conteudo.map((c) => c.texto).join("");

describe("grupo do Slack", () => {
  it("expõe as quatro ferramentas", () => {
    const { ferramenta } = montar(() => json({ ok: true }));
    for (const n of ["slack_listar_canais", "slack_ler_mensagens", "slack_buscar", "slack_postar"]) expect(ferramenta(n)).toBeDefined();
  });

  it("lê mensagens com o nome do autor", async () => {
    const { ferramenta, ctx } = montar((url) =>
      url.includes("conversations.history")
        ? json({ ok: true, messages: [{ user: "U1", text: "oi", ts: "1700000000.000100" }] })
        : json({ ok: true, user: { real_name: "Ana" } }),
    );
    const r = await ferramenta("slack_ler_mensagens").executar({ canal: "C1" }, ctx);
    expect(r.erro).toBeUndefined();
    expect(texto(r)).toContain("Conteúdo externo");
    expect(texto(r)).toContain("Ana");
    expect(texto(r)).toContain("oi");
  });

  it("posta após confirmação", async () => {
    const { ferramenta, ctx, fetchFalso, confirmarEscrita } = montar(() => json({ ok: true, ts: "1.2" }));
    const r = await ferramenta("slack_postar").executar({ canal: "C1", texto: "olá", thread: "1.1" }, ctx);
    expect(confirmarEscrita).toHaveBeenCalledOnce();
    expect(r.erro).toBeUndefined();
    const corpo = JSON.parse(String((fetchFalso.mock.calls[0]![1] as RequestInit).body));
    expect(corpo).toMatchObject({ channel: "C1", text: "olá", thread_ts: "1.1" });
  });

  it("não escreve quando o usuário recusa", async () => {
    const { ferramenta, ctx, fetchFalso } = montar(() => json({ ok: true }), false);
    const r = await ferramenta("slack_postar").executar({ canal: "C1", texto: "olá" }, ctx);
    expect(texto(r)).toContain("O usuário recusou");
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it("converte ok:false em erro claro", async () => {
    const { ferramenta, ctx } = montar(() => json({ ok: false, error: "channel_not_found" }));
    const r = await ferramenta("slack_listar_canais").executar({}, ctx);
    expect(r.erro).toBe(true);
    expect(texto(r)).toContain("Canal não encontrado");
  });

  it("explica a falta do escopo de busca", async () => {
    const { ferramenta, ctx } = montar(() => json({ ok: false, error: "missing_scope" }));
    const r = await ferramenta("slack_buscar").executar({ consulta: "x" }, ctx);
    expect(r.erro).toBe(true);
    expect(texto(r)).toContain("search:read");
  });

  it("traduz ErroDeIntegracao", async () => {
    const grupo = criarGrupoDoSlack({
      tokenValido: async () => {
        throw new ErroDeIntegracao("nao_conectada", "Slack não conectado: conecte em Configurações > Integrações");
      },
      confirmarEscrita: async () => true,
      fetch: vi.fn() as unknown as typeof fetch,
    });
    const r = await grupo.ferramentas[0]!.executar({}, { orquestradorId: "o1", sinal: new AbortController().signal });
    expect(r.erro).toBe(true);
    expect(texto(r)).toContain("Slack não conectado");
  });
});
