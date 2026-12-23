import { once } from "node:events";
import { Server } from "node:http";
import { AddressInfo } from "node:net";

import express from "express";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  ArquivosFalsos,
  AssistenteFalso,
  BOT,
  BotFalso,
  mensagem,
  RepositorioEmMemoria,
  TOKEN,
  voz,
} from "../telegram/falsosDoTelegram.test-utils";
import { FilaDeTranscricoes } from "../telegram/FilaDeTranscricoes";
import { ServicoDoTelegram } from "../telegram/ServicoDoTelegram";
import { criarTelegramRoutes } from "./telegramRoutes";

describe("rotas do Telegram", () => {
  let servidor: Server;
  let base: string;
  let bot: BotFalso;
  let servico: ServicoDoTelegram;
  let assistente: AssistenteFalso;
  let transcricoes: FilaDeTranscricoes;

  beforeEach(async () => {
    bot = new BotFalso();
    assistente = new AssistenteFalso();
    transcricoes = new FilaDeTranscricoes(() => "audio-1", 5_000);
    servico = new ServicoDoTelegram({
      repositorio: new RepositorioEmMemoria(),
      bot,
      assistente,
      arquivos: new ArquivosFalsos(),
      transcricoes,
      gerarCodigo: () => "codigo-1",
      intervaloDoDigitandoEmMs: 0,
    });
    const aplicacao = express();
    aplicacao.use(express.json());
    aplicacao.use("/api", criarTelegramRoutes({ servico, transcricoes }));
    servidor = aplicacao.listen(0, "127.0.0.1");
    await once(servidor, "listening");
    base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/api/telegram`;
  });

  afterEach(async () => {
    servidor.closeAllConnections();
    servidor.close();
    await once(servidor, "close");
  });

  const postar = (caminho: string, corpo: unknown = {}) =>
    fetch(`${base}${caminho}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });

  it("começa desconectado; salvar o token devolve o link de pareamento sem o token", async () => {
    expect(await (await fetch(base)).json()).toEqual({ situacao: "desconectado" });
    const resposta = await postar("/token", { token: TOKEN });
    expect(resposta.status).toBe(200);
    const texto = await resposta.text();
    expect(texto).not.toContain(TOKEN);
    expect(JSON.parse(texto)).toMatchObject({
      situacao: "aguardando-pareamento",
      linkDePareamento: `https://t.me/${BOT.usuario}?start=codigo-1`,
    });
  });

  it("token inválido vira 400 com a mensagem para a pessoa", async () => {
    const resposta = await postar("/token", { token: "nao-e-token" });
    expect(resposta.status).toBe(400);
    expect(((await resposta.json()) as { erro: string }).erro).toContain("@BotFather");
    expect((await postar("/token", {})).status).toBe(400);
  });

  it("enviar sem conexão é 409; conectado manda ao chat vinculado", async () => {
    expect((await postar("/enviar", { texto: "oi" })).status).toBe(409);
    await postar("/token", { token: TOKEN });
    await servico.receber([mensagem(9, "/start codigo-1")]);
    const resposta = await postar("/enviar", { texto: "Resumo da reunião" });
    expect(resposta.status).toBe(204);
    expect(bot.textos(9).at(-1)).toBe("Resumo da reunião");
  });

  it("novo código e desconectar", async () => {
    await postar("/token", { token: TOKEN });
    expect(((await (await postar("/codigo")).json()) as { codigo: string }).codigo).toBe("codigo-1");
    expect((await postar("/desconectar")).status).toBe(204);
    expect(await (await fetch(base)).json()).toEqual({ situacao: "desconectado" });
  });

  it("transcrição pela tela: lista, baixa o áudio e devolve o texto", async () => {
    await postar("/token", { token: TOKEN });
    await servico.receber([mensagem(9, "/start codigo-1"), voz(9)]);
    let pendentes: { id: string }[] = [];
    for (let tentativa = 0; tentativa < 50 && pendentes.length === 0; tentativa++) {
      pendentes = ((await (await fetch(`${base}/transcricoes`)).json()) as { pendentes: { id: string }[] }).pendentes;
      if (pendentes.length === 0) await new Promise((resolver) => setTimeout(resolver, 10));
    }
    expect(pendentes).toEqual([{ id: "audio-1", tipoDeMidia: "audio/ogg" }]);
    const audio = await fetch(`${base}/transcricoes/audio-1/audio`);
    expect(audio.headers.get("content-type")).toBe("audio/ogg");
    expect(new Uint8Array(await audio.arrayBuffer())).toEqual(bot.audio);
    expect((await postar("/transcricoes/audio-1", { texto: "faz a planilha" })).status).toBe(204);
    await servico.aguardarPedidos();
    expect(assistente.pedidos).toEqual(["faz a planilha"]);
    expect((await postar("/transcricoes/audio-1", { texto: "de novo" })).status).toBe(404);
    expect((await fetch(`${base}/transcricoes/audio-1/audio`)).status).toBe(404);
  });
});
