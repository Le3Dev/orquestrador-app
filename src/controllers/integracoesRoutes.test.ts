import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { Server } from "node:http";
import { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import express from "express";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { CofreDeTokens } from "../integracoes/cofre";
import { ServicoDeConfirmacoes } from "../integracoes/confirmacoes";
import { RepositorioDeIntegracoes } from "../integracoes/repositorio";
import { ClienteDoServidorDeLicencas } from "../integracoes/servidorDeLicencas";
import { ServicoDeIntegracoes } from "../integracoes/servico";
import { criarIntegracoesRoutes } from "./integracoesRoutes";

describe("rotas de integrações", () => {
  let pasta: string;
  let servidor: Server;
  let base: string;
  let respostas: unknown[];
  let confirmacoes: ServicoDeConfirmacoes;

  beforeEach(async () => {
    pasta = await mkdtemp(path.join(tmpdir(), "rotas-integracoes-"));
    respostas = [];
    const servico = new ServicoDeIntegracoes({
      repositorio: await RepositorioDeIntegracoes.abrir(pasta),
      cofre: await CofreDeTokens.abrir(pasta, {}),
      ambiente: { INTEGRACAO_GITHUB_CLIENT_ID: "id", INTEGRACAO_GITHUB_CLIENT_SECRET: "seg" },
      abrirNavegador: () => undefined,
      redirectDoPopup: "http://127.0.0.1:3200/api/integracoes/retorno",
      busca: (async () => new Response(JSON.stringify(respostas.shift() ?? {}))) as unknown as typeof fetch,
    });
    const aplicacao = express();
    aplicacao.use(express.json());
    confirmacoes = new ServicoDeConfirmacoes({ avisador: { avisar: () => undefined } });
    aplicacao.use("/api", criarIntegracoesRoutes({ servico, confirmacoes }));
    servidor = aplicacao.listen(0, "127.0.0.1");
    await once(servidor, "listening");
    base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/api`;
  });

  afterEach(async () => {
    servidor.close();
    await rm(pasta, { recursive: true, force: true });
  });

  const chamar = (metodo: string, caminho: string, corpo?: unknown) =>
    fetch(base + caminho, {
      method: metodo,
      headers: { "Content-Type": "application/json" },
      ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
    });

  it("lista as cinco integrações sem tokens", async () => {
    const corpo = (await (await chamar("GET", "/integracoes")).json()) as { integracoes: Array<{ id: string; configurada: boolean }> };
    expect(corpo.integracoes.map((i) => i.id)).toEqual([
      "github",
      "gmail",
      "agenda",
      "slack",
      "notion",
      "drive",
      "docs",
      "planilhas",
      "outlook",
      "jira",
      "confluence",
      "netlify",
    ]);
    expect(corpo.integracoes.find((i) => i.id === "github")?.configurada).toBe(true);
    expect(corpo.integracoes.find((i) => i.id === "slack")?.configurada).toBe(false);
  });

  it("com o cache do servidor vazio, a lista aguarda a configuração e já vem configurada", async () => {
    const pastaB = await mkdtemp(path.join(tmpdir(), "rotas-integracoes-srv-"));
    const busca = (async () =>
      new Response(JSON.stringify({ provedores: { github: { clientId: "cid" } } }))) as unknown as typeof fetch;
    const servicoB = new ServicoDeIntegracoes({
      repositorio: await RepositorioDeIntegracoes.abrir(pastaB),
      cofre: await CofreDeTokens.abrir(pastaB, {}),
      ambiente: {},
      abrirNavegador: () => undefined,
      redirectDoPopup: "http://127.0.0.1:3200/api/integracoes/retorno",
      servidor: new ClienteDoServidorDeLicencas({ base: "https://licencas.exemplo", licenca: () => "tok", busca }),
    });
    const app = express();
    app.use("/api", criarIntegracoesRoutes({ servico: servicoB, confirmacoes }));
    const srv = app.listen(0, "127.0.0.1");
    await once(srv, "listening");
    try {
      const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/integracoes`;
      const corpo = (await (await fetch(url)).json()) as { integracoes: Array<{ id: string; configurada: boolean }> };
      expect(corpo.integracoes.find((i) => i.id === "github")?.configurada).toBe(true);
      expect(corpo.integracoes.find((i) => i.id === "slack")?.configurada).toBe(false);
    } finally {
      srv.close();
      await rm(pastaB, { recursive: true, force: true });
    }
  });

  it("conectar sem client ID dá 409 com mensagem clara; id inválido dá 404", async () => {
    const r = await chamar("POST", "/integracoes/slack/conectar");
    expect(r.status).toBe(409);
    expect(((await r.json()) as { erro: string }).erro).toMatch(/não configurada/);
    expect((await chamar("POST", "/integracoes/xyz/conectar")).status).toBe(404);
  });

  it("cancelar limpa o login pendente; id inválido dá 404", async () => {
    await chamar("POST", "/integracoes/github/conectar");
    const antes = (await (await chamar("GET", "/integracoes")).json()) as { integracoes: Array<{ id: string; conectando: boolean }> };
    expect(antes.integracoes.find((i) => i.id === "github")?.conectando).toBe(true);
    const r = await chamar("POST", "/integracoes/github/cancelar");
    expect(r.status).toBe(200);
    expect(((await r.json()) as { integracao: { conectando: boolean } }).integracao.conectando).toBe(false);
    const depois = (await (await chamar("GET", "/integracoes")).json()) as { integracoes: Array<{ id: string; conectando: boolean }> };
    expect(depois.integracoes.find((i) => i.id === "github")?.conectando).toBe(false);
    expect((await chamar("POST", "/integracoes/xyz/cancelar")).status).toBe(404);
  });

  it("fluxo completo: conectar, concluir, ligar, testar e desconectar", async () => {
    const inicio = (await (await chamar("POST", "/integracoes/github/conectar")).json()) as { modo: string; url: string; redirectUri: string };
    expect(inicio.modo).toBe("popup");
    const estado = new URL(inicio.url).searchParams.get("state");
    respostas.push({ access_token: "segredo-tok" }, { login: "eu" });
    const concluida = await chamar("POST", "/integracoes/github/concluir", { urlDeRetorno: `${inicio.redirectUri}?code=c&state=${estado}` });
    expect(concluida.status).toBe(200);
    expect(JSON.stringify(await concluida.json())).not.toContain("segredo-tok");

    const ligada = (await (await chamar("PUT", "/integracoes/github/orquestradores", { orquestradorId: "o1", ligada: true })).json()) as {
      integracao: { orquestradoresLigados: string[] };
    };
    expect(ligada.integracao.orquestradoresLigados).toEqual(["o1"]);
    expect((await chamar("PUT", "/integracoes/github/orquestradores", { ligada: true })).status).toBe(400);

    respostas.push({ login: "eu" });
    expect(await (await chamar("POST", "/integracoes/github/testar")).json()).toEqual({ ok: true, conta: "eu" });

    const fim = (await (await chamar("POST", "/integracoes/github/desconectar")).json()) as { integracao: { conectada: boolean } };
    expect(fim.integracao.conectada).toBe(false);
    expect((await chamar("POST", "/integracoes/github/testar")).status).toBe(409);
  });

  it("lista as confirmações pendentes do orquestrador e aprova ou recusa pelo id", async () => {
    const pedido = { orquestradorId: "o1", integracao: "gmail" as const, titulo: "Enviar", detalhes: "corpo" };
    const aprovada = confirmacoes.confirmarEscrita(pedido, new AbortController().signal);
    const recusada = confirmacoes.confirmarEscrita(pedido, new AbortController().signal);

    const lista = (await (await chamar("GET", "/integracoes/confirmacoes?orquestradorId=o1")).json()) as {
      confirmacoes: Array<{ id: string; titulo: string }>;
    };
    expect(lista.confirmacoes).toHaveLength(2);
    expect(lista.confirmacoes[0]).toMatchObject({ orquestradorId: "o1", integracao: "gmail", titulo: "Enviar", detalhes: "corpo" });
    expect(((await (await chamar("GET", "/integracoes/confirmacoes?orquestradorId=o2")).json()) as { confirmacoes: unknown[] }).confirmacoes).toEqual([]);
    expect((await chamar("GET", "/integracoes/confirmacoes")).status).toBe(400);

    const [primeira, segunda] = lista.confirmacoes;
    expect((await chamar("POST", `/integracoes/confirmacoes/${primeira?.id}`, { aprovar: true })).status).toBe(200);
    expect((await chamar("POST", `/integracoes/confirmacoes/${segunda?.id}`, { aprovar: false })).status).toBe(200);
    expect(await aprovada).toBe(true);
    expect(await recusada).toBe(false);
    expect((await chamar("POST", `/integracoes/confirmacoes/${primeira?.id}`, { aprovar: true })).status).toBe(404);
    expect((await chamar("POST", "/integracoes/confirmacoes/x", { aprovar: "sim" })).status).toBe(400);
  });

  it("concluir com URL ou estado inválido dá 400", async () => {
    expect((await chamar("POST", "/integracoes/github/concluir", { urlDeRetorno: "http://127.0.0.1/?state=x" })).status).toBe(400);
    expect((await chamar("POST", "/integracoes/github/concluir", {})).status).toBe(400);
  });
});
