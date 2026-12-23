import { describe, expect, it } from "vitest";

import { ErroDaBotApi, FachadaDaBotApiDoTelegram } from "./FachadaDaBotApiDoTelegram";
import { TOKEN } from "./falsosDoTelegram.test-utils";

interface Chamada {
  url: string;
  init: RequestInit | undefined;
}

/** Bot API falsa no nível do HTTP: responde por método, sem rede. */
function apiFalsa(respostas: Record<string, () => Response | Promise<Response>>) {
  const chamadas: Chamada[] = [];
  const falso: typeof fetch = async (entrada, init) => {
    const url = String(entrada);
    chamadas.push({ url, init });
    const metodo = url.split("/").at(-1) ?? "";
    const resposta = respostas[metodo] ?? respostas[url];
    if (resposta === undefined) throw new Error(`sem roteiro para ${url}`);
    return resposta();
  };
  return { chamadas, fetch: falso };
}

const ok = (result: unknown) => () => Response.json({ ok: true, result });
const falha = (status: number, extra: Record<string, unknown> = {}) => () =>
  Response.json({ ok: false, error_code: status, description: "Erro", ...extra }, { status });

function corpo(chamada: Chamada | undefined): Record<string, unknown> {
  return JSON.parse(String(chamada?.init?.body)) as Record<string, unknown>;
}

describe("FachadaDaBotApiDoTelegram", () => {
  it("getMe com o token informado devolve o @ do bot", async () => {
    const api = apiFalsa({ getMe: ok({ id: 1, is_bot: true, first_name: "Assistente", username: "meu_bot" }) });
    const fachada = new FachadaDaBotApiDoTelegram({ fetch: api.fetch, base: "https://falso" });
    expect(await fachada.obterBot(TOKEN)).toEqual({ id: 1, usuario: "meu_bot", nome: "Assistente" });
    expect(api.chamadas[0]?.url).toBe(`https://falso/bot${TOKEN}/getMe`);
  });

  it("getUpdates em long polling com offset, timeout e só mensagens e toques", async () => {
    const api = apiFalsa({ getUpdates: ok([{ update_id: 7 }]) });
    const fachada = new FachadaDaBotApiDoTelegram({ fetch: api.fetch });
    fachada.definirToken(TOKEN);
    const lidas = await fachada.buscarAtualizacoes(7, 50, new AbortController().signal);
    expect(lidas).toEqual([{ update_id: 7 }]);
    expect(corpo(api.chamadas[0])).toEqual({ offset: 7, timeout: 50, allowed_updates: ["message", "callback_query"] });
  });

  it("sendMessage leva os botões como inline_keyboard", async () => {
    const api = apiFalsa({ sendMessage: ok({ message_id: 42, chat: { id: 5, type: "private" } }) });
    const fachada = new FachadaDaBotApiDoTelegram({ fetch: api.fetch });
    fachada.definirToken(TOKEN);
    const id = await fachada.enviarMensagem(5, "Posso fazer?", [
      { texto: "Pode fazer", acao: "plano:aprovar:1" },
      { texto: "Cancelar", acao: "plano:cancelar:1" },
    ]);
    expect(id).toBe(42);
    expect(corpo(api.chamadas[0])).toEqual({
      chat_id: 5,
      text: "Posso fazer?",
      reply_markup: {
        inline_keyboard: [
          [
            { text: "Pode fazer", callback_data: "plano:aprovar:1" },
            { text: "Cancelar", callback_data: "plano:cancelar:1" },
          ],
        ],
      },
    });
  });

  it("sendDocument vai em multipart com o arquivo e o nome", async () => {
    const api = apiFalsa({ sendDocument: ok({ message_id: 1 }) });
    const fachada = new FachadaDaBotApiDoTelegram({ fetch: api.fetch });
    fachada.definirToken(TOKEN);
    await fachada.enviarDocumento(5, "planilha.xlsx", new Uint8Array([1, 2, 3]), "Sua planilha");
    const formulario = api.chamadas[0]?.init?.body;
    expect(formulario).toBeInstanceOf(FormData);
    const dados = formulario as FormData;
    expect(dados.get("chat_id")).toBe("5");
    expect(dados.get("caption")).toBe("Sua planilha");
    const arquivo = dados.get("document") as File;
    expect(arquivo.name).toBe("planilha.xlsx");
    expect(arquivo.size).toBe(3);
  });

  it("recusa documento acima de 50 MB sem chamar a API", async () => {
    const api = apiFalsa({});
    const fachada = new FachadaDaBotApiDoTelegram({ fetch: api.fetch });
    fachada.definirToken(TOKEN);
    await expect(fachada.enviarDocumento(5, "grande.zip", new Uint8Array(50 * 1024 * 1024 + 1))).rejects.toBeInstanceOf(ErroDaBotApi);
    expect(api.chamadas).toEqual([]);
  });

  it("getFile + download pelo caminho /file/bot<token>/<file_path>", async () => {
    const api = apiFalsa({
      getFile: ok({ file_id: "v", file_path: "voice/file_1.oga" }),
      [`https://api.telegram.org/file/bot${TOKEN}/voice/file_1.oga`]: () => new Response(new Uint8Array([9, 8])),
    });
    const fachada = new FachadaDaBotApiDoTelegram({ fetch: api.fetch });
    fachada.definirToken(TOKEN);
    expect(await fachada.baixarArquivo("v")).toEqual(new Uint8Array([9, 8]));
  });

  it("traduz as falhas: token, conflito, limite, rede", async () => {
    const fachada = (resposta: () => Response | Promise<Response>) => {
      const instancia = new FachadaDaBotApiDoTelegram({ fetch: apiFalsa({ getUpdates: resposta }).fetch });
      instancia.definirToken(TOKEN);
      return instancia.buscarAtualizacoes(1, 0, new AbortController().signal);
    };
    await expect(fachada(falha(401))).rejects.toMatchObject({ tipo: "token_recusado" });
    await expect(fachada(falha(409))).rejects.toMatchObject({ tipo: "conflito" });
    await expect(fachada(falha(429, { parameters: { retry_after: 7 } }))).rejects.toMatchObject({ tipo: "limite", esperarSegundos: 7 });
    await expect(fachada(falha(502))).rejects.toMatchObject({ tipo: "rede" });
    await expect(
      fachada(() => {
        throw new TypeError("fetch failed");
      }),
    ).rejects.toMatchObject({ tipo: "rede" });
  });

  it("o token nunca aparece na mensagem de erro", async () => {
    const instancia = new FachadaDaBotApiDoTelegram({ fetch: apiFalsa({ getMe: falha(401) }).fetch });
    const erro = await instancia.obterBot(TOKEN).catch((motivo: unknown) => motivo);
    expect(erro).toBeInstanceOf(ErroDaBotApi);
    expect((erro as Error).message).not.toContain(TOKEN);
  });

  it("sem token, nem tenta chamar", async () => {
    const api = apiFalsa({});
    const fachada = new FachadaDaBotApiDoTelegram({ fetch: api.fetch });
    await expect(fachada.enviarMensagem(1, "oi")).rejects.toMatchObject({ tipo: "token_recusado" });
    expect(api.chamadas).toEqual([]);
  });
});
