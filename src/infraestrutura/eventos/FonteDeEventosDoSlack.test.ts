import { describe, expect, it, vi } from "vitest";

import { ErroDeIntegracao } from "../../integracoes";
import { DadosDoGatilhoDeEventoDa } from "../../rotinas/Gatilho";
import { FonteDeEventosDoSlack } from "./FonteDeEventosDoSlack";

const TOKEN = "xoxp-segredo-do-teste";
const DESDE = new Date("2026-12-01T10:00:00.000Z");
const SEGUNDOS = DESDE.getTime() / 1000;
const GATILHO: DadosDoGatilhoDeEventoDa<"slack"> = { tipo: "evento", fonte: "slack", evento: "mensagem", canal: "C123" };

const json = (corpo: unknown, status = 200, cabecalhos: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(corpo), { status, headers: cabecalhos });

type Respostas = Partial<Record<string, (url: URL) => Response>>;

/** Um Slack falso: responde por método da Web API. */
function slackFalso(respostas: Respostas = {}) {
  return vi.fn(async (endereco: string, _init?: RequestInit) => {
    const url = new URL(endereco);
    const metodo = url.pathname.replace("/api/", "");
    const padrao: Respostas = {
      "auth.test": () => json({ ok: true, user_id: "UEU", url: "https://acme.slack.com/" }),
      "users.info": (u) => json({ ok: true, user: { name: "ana", real_name: "Ana Souza", profile: { display_name: u.searchParams.get("user") === "UANA" ? "Ana" : "" } } }),
      "conversations.history": () => json({ ok: true, messages: [] }),
    };
    const responder = respostas[metodo] ?? padrao[metodo];
    if (responder === undefined) {
      throw new Error(`método inesperado: ${metodo}`);
    }
    return responder(url);
  });
}

function montar(fetchFalso: ReturnType<typeof vi.fn>, tokenValido: () => Promise<string> = async () => TOKEN, prazoEmMs?: number) {
  return new FonteDeEventosDoSlack({ tokenValido, fetch: fetchFalso as unknown as typeof fetch, prazoEmMs });
}

const chamadasDe = (fetchFalso: ReturnType<typeof vi.fn>, metodo: string): URL[] =>
  fetchFalso.mock.calls.map((c) => new URL(String(c[0]))).filter((u) => u.pathname === `/api/${metodo}`);

describe("FonteDeEventosDoSlack", () => {
  it("devolve as mensagens do canal a partir de `desde`, em ordem crescente, com autor e link", async () => {
    const fetchFalso = slackFalso({
      "conversations.history": () =>
        json({
          ok: true,
          messages: [
            { type: "message", user: "UBIA", text: "segunda", ts: `${SEGUNDOS + 120}.000200` },
            { type: "message", user: "UANA", text: "Deploy falhou\ndetalhes aqui", ts: `${SEGUNDOS + 60}.123456` },
          ],
        }),
    });
    const eventos = await montar(fetchFalso).buscarDesde(GATILHO, DESDE);

    expect(eventos.map((e) => e.id)).toEqual([`slack:C123:${SEGUNDOS + 60}.123456`, `slack:C123:${SEGUNDOS + 120}.000200`]);
    expect(eventos[0]).toMatchObject({
      fonte: "slack",
      evento: "mensagem",
      titulo: "Deploy falhou",
      texto: "Deploy falhou\ndetalhes aqui",
      autor: "Ana",
      link: `https://acme.slack.com/archives/C123/p${SEGUNDOS + 60}123456`,
    });
    expect(eventos[0]?.ocorridoEm.toISOString()).toBe("2026-12-01T10:01:00.123Z");
    expect(eventos[1]?.autor).toBe("Ana Souza");

    const [historico] = chamadasDe(fetchFalso, "conversations.history");
    expect(Object.fromEntries(historico!.searchParams)).toEqual({
      channel: "C123",
      oldest: `${SEGUNDOS}.000000`,
      inclusive: "true",
      limit: "50",
    });
    const init = fetchFalso.mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    expect(String(fetchFalso.mock.calls[0]?.[0])).not.toContain(TOKEN);
  });

  it("ignora as mensagens do dono do token e as de sistema; aceita as de robôs", async () => {
    const fetchFalso = slackFalso({
      "conversations.history": () =>
        json({
          ok: true,
          messages: [
            { type: "message", subtype: "bot_message", bot_id: "B1", username: "Alertas", text: "", attachments: [{ fallback: "CPU alta" }], ts: `${SEGUNDOS + 4}.000000` },
            { type: "message", subtype: "channel_join", user: "UANA", text: "entrou no canal", ts: `${SEGUNDOS + 3}.000000` },
            { type: "message", user: "UEU", text: "minha própria mensagem", ts: `${SEGUNDOS + 2}.000000` },
            { type: "message", user: "UANA", text: "antes do marcador", ts: `${SEGUNDOS - 1}.999999` },
          ],
        }),
    });
    const eventos = await montar(fetchFalso).buscarDesde(GATILHO, DESDE);
    expect(eventos).toHaveLength(1);
    expect(eventos[0]).toMatchObject({ autor: "Alertas", titulo: "CPU alta", texto: "CPU alta" });
    expect(chamadasDe(fetchFalso, "users.info")).toHaveLength(0);
  });

  it("consulta `auth.test` e o nome de cada autor uma vez só; sem nome, fica o id", async () => {
    const fetchFalso = slackFalso({
      "users.info": () => json({ ok: false, error: "missing_scope" }),
      "conversations.history": () =>
        json({ ok: true, messages: [{ user: "UANA", text: "b", ts: `${SEGUNDOS + 2}.000000` }, { user: "UANA", text: "a", ts: `${SEGUNDOS + 1}.000000` }] }),
    });
    const fonte = montar(fetchFalso);
    const eventos = await fonte.buscarDesde(GATILHO, DESDE);
    await fonte.buscarDesde(GATILHO, DESDE);
    expect(eventos.map((e) => e.autor)).toEqual(["UANA", "UANA"]);
    expect(chamadasDe(fetchFalso, "auth.test")).toHaveLength(1);
    expect(chamadasDe(fetchFalso, "conversations.history")).toHaveLength(2);
  });

  it("integração não conectada: repassa a mensagem das Integrações, sem chamar a rede", async () => {
    const fetchFalso = slackFalso();
    const fonte = montar(fetchFalso, async () => {
      throw new ErroDeIntegracao("nao_conectada", "Slack não está conectado.");
    });
    await expect(fonte.buscarDesde(GATILHO, DESDE)).rejects.toThrow("Slack não está conectado.");
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it.each([
    ["channel_not_found", "Canal não encontrado no Slack"],
    ["not_in_channel", "não participa desse canal"],
    ["missing_scope", "não concedeu a permissão"],
    ["token_revoked", "Slack não conectado"],
    ["ratelimited", "Limite de uso do Slack atingido."],
    ["algo_novo", "O Slack recusou a consulta (algo_novo)."],
  ])("erro %s do Slack vira mensagem clara", async (codigo, mensagem) => {
    const fetchFalso = slackFalso({ "conversations.history": () => json({ ok: false, error: codigo }) });
    await expect(montar(fetchFalso).buscarDesde(GATILHO, DESDE)).rejects.toThrow(mensagem);
  });

  it("429: lança o limite de uso com a espera do Retry-After, sem tentar de novo", async () => {
    const fetchFalso = slackFalso({ "conversations.history": () => json({ ok: false, error: "ratelimited" }, 429, { "Retry-After": "60" }) });
    await expect(montar(fetchFalso).buscarDesde(GATILHO, DESDE)).rejects.toThrow(
      "Limite de uso do Slack atingido. Nova tentativa possível em cerca de 60 s.",
    );
    expect(chamadasDe(fetchFalso, "conversations.history")).toHaveLength(1);
  });

  it("falha de rede: mensagem clara e sem o token", async () => {
    const fetchFalso = vi.fn().mockRejectedValue(new Error(`socket hang up (${TOKEN})`));
    const erro: unknown = await montar(fetchFalso).buscarDesde(GATILHO, DESDE).catch((e: unknown) => e);
    expect((erro as Error).message).toContain("Falha de rede ao consultar o Slack");
    expect((erro as Error).message).not.toContain(TOKEN);
  });

  it("chamada que não volta: aborta no prazo e falha", async () => {
    let sinalRecebido: AbortSignal | undefined;
    const fetchFalso = vi.fn((_url: string, init: RequestInit) => {
      sinalRecebido = init.signal ?? undefined;
      return new Promise<Response>(() => undefined);
    });
    await expect(montar(fetchFalso, undefined, 20).buscarDesde(GATILHO, DESDE)).rejects.toThrow("não respondeu");
    expect(sinalRecebido?.aborted).toBe(true);
  });
});
