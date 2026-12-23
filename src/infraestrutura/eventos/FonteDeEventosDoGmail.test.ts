import { describe, expect, it } from "vitest";

import { Gatilho } from "../../rotinas/Gatilho";
import { buscaDoGmail, FonteDeEventosDoGmail } from "./FonteDeEventosDoGmail";

const AGORA = new Date("2026-12-23T12:00:00.000Z");
const DESDE = "2026-12-23T11:00:00.000Z";

interface EmailFalso {
  id: string;
  recebidoEm: string;
  de: string;
  assunto: string;
  anexos?: string[];
}

function caixaFalsa(emails: EmailFalso[]) {
  const urls: string[] = [];
  const busca = async (url: string): Promise<Response> => {
    urls.push(url);
    const caminho = new URL(url).pathname;
    if (caminho.endsWith("/messages")) {
      return Response.json({ messages: emails.map((email) => ({ id: email.id })) });
    }
    const email = emails.find((item) => caminho.endsWith(`/messages/${item.id}`));
    if (email === undefined) return new Response("", { status: 404 });
    return Response.json({
      id: email.id,
      internalDate: String(Date.parse(email.recebidoEm)),
      snippet: "Segue o boleto do mês.",
      payload: {
        headers: [
          { name: "From", value: email.de },
          { name: "Subject", value: email.assunto },
        ],
        parts: [{ filename: "" }, ...(email.anexos ?? []).map((nome) => ({ filename: nome }))],
      },
    });
  };
  return { busca, urls };
}

const FILTRO_BOLETO = { remetente: "banco", assuntoContem: "boleto", comAnexoPdf: true, ignorarMinhasMensagens: true };

describe("FonteDeEventosDoGmail", () => {
  it("a primeira consulta só marca agora: os e-mails antigos não disparam (nem pede o token)", async () => {
    const fonte = new FonteDeEventosDoGmail({
      obterToken: () => Promise.reject(new Error("não deveria pedir")),
      agora: () => AGORA,
    });
    await expect(fonte.buscar({ evento: "email-recebido", filtro: {}, desde: null })).resolves.toEqual({ eventos: [], marcador: AGORA.toISOString() });
  });

  it("traduz os e-mails novos, com remetente, assunto, trecho e anexos; o PDF entra na busca do Gmail", async () => {
    const caixa = caixaFalsa([
      { id: "m2", recebidoEm: "2026-12-23T11:30:00.000Z", de: "Banco <cobranca@banco.com.br>", assunto: "Seu boleto", anexos: ["boleto.pdf"] },
      { id: "m1", recebidoEm: "2026-12-23T11:10:00.000Z", de: "Loja <oi@loja.com>", assunto: "Promoção" },
    ]);
    const fonte = new FonteDeEventosDoGmail({ obterToken: async () => "tk", busca: caixa.busca, agora: () => AGORA });

    const resultado = await fonte.buscar({ evento: "email-recebido", filtro: FILTRO_BOLETO, desde: DESDE });

    expect(decodeURIComponent(caixa.urls[0] ?? "")).toContain("has:attachment filename:pdf");
    expect(resultado.eventos.map((evento) => evento.id)).toEqual(["m1", "m2"]);
    expect(resultado.marcador).toBe("2026-12-23T11:30:00.000Z");
    const boleto = resultado.eventos[1];
    expect(boleto?.paraDados()).toMatchObject({ fonte: "gmail", tipo: "email-recebido", titulo: "Seu boleto", autor: "Banco <cobranca@banco.com.br>" });
    expect(boleto?.texto).toContain("Anexos: boleto.pdf");
    expect(boleto?.texto).toContain("Trecho: Segue o boleto do mês.");

    // Os filtros de remetente e assunto são do gatilho.
    const gatilho = Gatilho.criar({ tipo: "evento", fonte: "gmail", evento: "email-recebido", filtro: FILTRO_BOLETO });
    expect(resultado.eventos.filter((evento) => gatilho.aceita(evento)).map((evento) => evento.id)).toEqual(["m2"]);
  });

  it("é idempotente: o que chegou até o marcador não volta na consulta seguinte", async () => {
    const caixa = caixaFalsa([{ id: "m1", recebidoEm: "2026-12-23T11:10:00.000Z", de: "a@b.com", assunto: "Oi" }]);
    const fonte = new FonteDeEventosDoGmail({ obterToken: async () => "tk", busca: caixa.busca, agora: () => AGORA });

    const primeira = await fonte.buscar({ evento: "email-recebido", filtro: {}, desde: DESDE });
    const segunda = await fonte.buscar({ evento: "email-recebido", filtro: {}, desde: primeira.marcador });

    expect(primeira.eventos).toHaveLength(1);
    expect(segunda).toEqual({ eventos: [], marcador: primeira.marcador });
  });

  it("sem a integração conectada, a consulta falha com mensagem clara (a vigia registra e tenta depois)", async () => {
    const fonte = new FonteDeEventosDoGmail({ obterToken: () => Promise.reject(new Error("Conecte o Gmail.")), agora: () => AGORA });
    await expect(fonte.buscar({ evento: "email-recebido", filtro: {}, desde: DESDE })).rejects.toThrow("Gmail: a integração não está conectada");
  });

  it("acesso recusado vira mensagem para reconectar", async () => {
    const fonte = new FonteDeEventosDoGmail({ obterToken: async () => "tk", busca: async () => new Response("", { status: 401 }), agora: () => AGORA });
    await expect(fonte.buscar({ evento: "email-recebido", filtro: {}, desde: DESDE })).rejects.toThrow("conecte o Gmail de novo");
  });

  it("a busca deixa de fora o que a pessoa mandou e dá uma folga de 1 minuto no 'after'", () => {
    expect(buscaDoGmail(Date.parse(DESDE), false)).toBe(`after:${Date.parse(DESDE) / 1000 - 60} -from:me -in:sent -in:drafts`);
  });
});
