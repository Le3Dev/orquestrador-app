import { describe, expect, it, vi } from "vitest";

import { BuscaHttp } from "./FonteDeEventosDoGitHub";
import { FonteDeEventosDoSlack } from "./FonteDeEventosDoSlack";

const AGORA = new Date("2026-11-17T11:00:00.000Z");
const MARCADOR = "2026-11-17T10:00:00.000Z";
const DESDE_S = Date.parse(MARCADOR) / 1000;

function resposta(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });
}

function ts(minutosDepois: number): string {
  return (DESDE_S + minutosDepois * 60).toFixed(6);
}

/** Um Slack de mentira: `auth.test` devolve o usuário "UEU" e cada canal tem as suas mensagens. */
function slackCom(canais: Record<string, unknown[]>, extras: { auth?: unknown; erroDoHistorico?: string } = {}) {
  return vi.fn<BuscaHttp>(async (url, opcoes) => {
    const corpo = new URLSearchParams(String(opcoes?.body ?? ""));
    if (url.endsWith("/auth.test")) {
      return resposta(extras.auth ?? { ok: true, user_id: "UEU", url: "https://time.slack.com/" });
    }
    if (extras.erroDoHistorico !== undefined) {
      return resposta({ ok: false, error: extras.erroDoHistorico });
    }
    return resposta({ ok: true, messages: canais[corpo.get("channel") ?? ""] ?? [] });
  });
}

function fonteCom(busca: ReturnType<typeof slackCom>): FonteDeEventosDoSlack {
  return new FonteDeEventosDoSlack({ obterToken: () => Promise.resolve("token-slack"), busca, agora: () => AGORA });
}

describe("FonteDeEventosDoSlack", () => {
  it("sem marcador só inicializa, sem chamar a API", async () => {
    const busca = slackCom({});

    const resultado = await fonteCom(busca).buscar({ evento: "mensagem", filtro: { canais: ["C1"] }, desde: null });

    expect(resultado).toEqual({ eventos: [], marcador: AGORA.toISOString() });
    expect(busca).not.toHaveBeenCalled();
  });

  it("converte as mensagens novas do canal (da mais antiga à mais nova) e pede só o que veio depois do marcador", async () => {
    const busca = slackCom({
      C1: [
        { type: "message", user: "UANA", text: "deploy quebrou", ts: ts(20) },
        { type: "message", user: "UBIA", text: "alguém viu?", ts: ts(10) },
      ],
    });

    const resultado = await fonteCom(busca).buscar({ evento: "mensagem", filtro: { canais: ["C1"] }, desde: MARCADOR });

    const historico = busca.mock.calls.find(([url]) => String(url).endsWith("/conversations.history")) as [string, RequestInit];
    expect(Object.fromEntries(new URLSearchParams(String(historico[1].body)))).toEqual({
      channel: "C1",
      oldest: DESDE_S.toFixed(6),
      limit: "15",
    });
    expect(historico[1].headers).toMatchObject({ Authorization: "Bearer token-slack" });
    expect(resultado.eventos.map((evento) => evento.paraDados())).toEqual([
      {
        fonte: "slack",
        tipo: "mensagem",
        id: `C1/${ts(10)}`,
        titulo: null,
        texto: "alguém viu?",
        autor: "UBIA",
        url: `https://time.slack.com/archives/C1/p${ts(10).replace(".", "")}`,
        ocorridoEm: new Date((DESDE_S + 600) * 1000).toISOString(),
        repositorio: null,
        canal: "C1",
      },
      expect.objectContaining({ texto: "deploy quebrou", autor: "UANA" }),
    ]);
    expect(resultado.marcador).toBe(new Date((DESDE_S + 1200) * 1000).toISOString());
  });

  it("ignora as mensagens do próprio usuário por padrão, e as conta se o filtro pedir", async () => {
    const mensagens = [
      { type: "message", user: "UEU", text: "eu mesmo", ts: ts(5) },
      { type: "message", user: "UANA", text: "outra pessoa", ts: ts(6) },
    ];

    const padrao = await fonteCom(slackCom({ C1: mensagens })).buscar({ evento: "mensagem", filtro: { canais: ["C1"] }, desde: MARCADOR });
    const incluindo = await fonteCom(slackCom({ C1: mensagens })).buscar({
      evento: "mensagem",
      filtro: { canais: ["C1"], ignorarMinhasMensagens: false },
      desde: MARCADOR,
    });

    expect(padrao.eventos.map((evento) => evento.texto)).toEqual(["outra pessoa"]);
    expect(incluindo.eventos.map((evento) => evento.texto)).toEqual(["eu mesmo", "outra pessoa"]);
  });

  it("descarta o ruído (entrou no canal, mensagem editada) mas mantém mensagens de bots", async () => {
    const busca = slackCom({
      C1: [
        { type: "message", subtype: "channel_join", user: "UANA", text: "entrou", ts: ts(1) },
        { type: "message", subtype: "bot_message", bot_id: "B1", username: "alertas", text: "CPU alta", ts: ts(2) },
        { type: "message", subtype: "message_changed", ts: ts(3) },
      ],
    });

    const resultado = await fonteCom(busca).buscar({ evento: "mensagem", filtro: { canais: ["C1"] }, desde: MARCADOR });

    expect(resultado.eventos.map((evento) => [evento.autor, evento.texto])).toEqual([["alertas", "CPU alta"]]);
  });

  it("vigia no máximo 5 canais, mesmo que o filtro traga mais", async () => {
    const busca = slackCom({});

    await fonteCom(busca).buscar({
      evento: "mensagem",
      filtro: { canais: ["C1", "C2", "C3", "C4", "C5", "C6", "C7"] },
      desde: MARCADOR,
    });

    const canais = busca.mock.calls
      .filter(([url]) => String(url).endsWith("/conversations.history"))
      .map(([, opcoes]) => new URLSearchParams(String((opcoes as RequestInit).body)).get("channel"));
    expect(canais).toEqual(["C1", "C2", "C3", "C4", "C5"]);
  });

  it("consulta auth.test uma vez só", async () => {
    const busca = slackCom({});
    const fonte = fonteCom(busca);

    await fonte.buscar({ evento: "mensagem", filtro: { canais: ["C1"] }, desde: MARCADOR });
    await fonte.buscar({ evento: "mensagem", filtro: { canais: ["C1"] }, desde: MARCADOR });

    expect(busca.mock.calls.filter(([url]) => String(url).endsWith("/auth.test"))).toHaveLength(1);
  });

  it.each([
    ["not_in_channel", /canal "C1" não encontrado ou sem acesso/],
    ["invalid_auth", /conecte o Slack de novo/],
    ["missing_scope", /faltam permissões/],
    ["ratelimited", /limite de uso do Slack/],
    ["algo_novo", /algo_novo/],
  ])("erro %s do Slack vira mensagem em português", async (codigo, mensagem) => {
    const busca = slackCom({}, { erroDoHistorico: codigo });

    await expect(fonteCom(busca).buscar({ evento: "mensagem", filtro: { canais: ["C1"] }, desde: MARCADOR })).rejects.toThrow(mensagem);
  });

  it("HTTP 429 também é limite de uso", async () => {
    const busca = vi.fn<BuscaHttp>(async () => resposta({}, 429));

    await expect(fonteCom(busca).buscar({ evento: "mensagem", filtro: { canais: ["C1"] }, desde: MARCADOR })).rejects.toThrow(/limite de uso/);
  });
});
