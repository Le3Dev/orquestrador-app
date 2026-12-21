import { once } from "node:events";
import { Server } from "node:http";
import { AddressInfo } from "node:net";

import express from "express";
import { afterEach, describe, expect, it } from "vitest";

import { FachadaDoServidorDeEquipes } from "../equipes/FachadaDoServidorDeEquipes";
import { ServicoDaEquipe } from "../equipes/ServicoDaEquipe";
import { criarEquipeRoutes } from "./equipeRoutes";

interface Chamada {
  url: string;
  metodo: string;
  autorizacao: string | null;
  corpo: unknown;
}

const equipe = {
  id: "eq1",
  razaoSocial: "ACME Ltda",
  cnpj: "00.000.000/0001-00",
  assentosContratados: 5,
  assentosOcupados: 2,
  plano: "anual",
  situacao: "ativa",
  pagaAte: 1_800_000_000_000,
  assentosExcedentes: 0,
};
const assento = {
  id: "a1",
  email: "membro@acme.com",
  gestor: false,
  codigoDeAtivacao: "ABCD-1234",
  vinculadoEm: 1_700_000_000_000,
  ultimoUsoEm: null,
  consumoDoMes: { pedidos: 3, subagentes: 1, tokens: 1000 },
};

const tokenDoGestor = `h.${Buffer.from(JSON.stringify({ equipe: "eq1", nomeDaEquipe: "ACME", gestor: true })).toString("base64url")}.s`;

describe("rotas da equipe", () => {
  let servidor: Server;
  let chamadas: Chamada[];

  async function iniciar(opcoes: {
    responder?: (chamada: Chamada) => Response;
    token?: string | null;
    base?: string | null;
  }): Promise<string> {
    chamadas = [];
    const busca = (async (url: string, init?: RequestInit) => {
      const chamada: Chamada = {
        url,
        metodo: init?.method ?? "GET",
        autorizacao: new Headers(init?.headers).get("Authorization"),
        corpo: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
      };
      chamadas.push(chamada);
      if (opcoes.responder === undefined) throw new TypeError("fetch failed");
      return opcoes.responder(chamada);
    }) as typeof fetch;
    const token = opcoes.token === undefined ? tokenDoGestor : opcoes.token;
    const servico = new ServicoDaEquipe(
      new FachadaDoServidorDeEquipes({
        base: opcoes.base === undefined ? "https://licencas.exemplo" : opcoes.base,
        licenca: () => token,
        busca,
      }),
    );
    const aplicacao = express();
    aplicacao.use(express.json());
    aplicacao.use("/api", criarEquipeRoutes({ servico }));
    servidor = aplicacao.listen(0, "127.0.0.1");
    await once(servidor, "listening");
    return `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/api`;
  }

  const json = (corpo: unknown, status = 200) =>
    new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });

  afterEach(async () => {
    servidor.closeAllConnections();
    servidor.close();
    await once(servidor, "close");
  });

  it("GET /equipe/situacao lê o token sem rede", async () => {
    const base = await iniciar({});
    const resposta = await fetch(`${base}/equipe/situacao`);
    expect(await resposta.json()).toEqual({ ehGestor: true, equipe: { id: "eq1", nome: "ACME" } });
    expect(chamadas).toHaveLength(0);
  });

  it("GET /equipe/situacao sem licença responde sem equipe", async () => {
    const base = await iniciar({ token: null });
    expect(await (await fetch(`${base}/equipe/situacao`)).json()).toEqual({ ehGestor: false, equipe: null });
  });

  it("GET /equipe repassa /v1/equipes/minha com o Bearer da licença", async () => {
    const base = await iniciar({ responder: () => json({ equipe, assentos: [assento] }) });
    const resposta = await fetch(`${base}/equipe`);
    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual({ equipe, assentos: [assento] });
    expect(chamadas).toEqual([
      { url: "https://licencas.exemplo/v1/equipes/minha", metodo: "GET", autorizacao: `Bearer ${tokenDoGestor}`, corpo: undefined },
    ]);
  });

  it("POST /equipe/assentos/:id/vincular faz PUT do vínculo", async () => {
    const base = await iniciar({ responder: () => json({ assento }) });
    const resposta = await fetch(`${base}/equipe/assentos/a1/vincular`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "membro@acme.com" }),
    });
    expect(await resposta.json()).toEqual({ assento });
    expect(chamadas[0]).toMatchObject({
      url: "https://licencas.exemplo/v1/equipes/assentos/a1/vinculo",
      metodo: "PUT",
      corpo: { email: "membro@acme.com" },
    });
  });

  it("POST /equipe/assentos/:id/desvincular faz DELETE do vínculo", async () => {
    const livre = { ...assento, email: null, codigoDeAtivacao: null, vinculadoEm: null, consumoDoMes: null };
    const base = await iniciar({ responder: () => json({ assento: livre }) });
    const resposta = await fetch(`${base}/equipe/assentos/a1/desvincular`, { method: "POST" });
    expect(await resposta.json()).toEqual({ assento: livre });
    expect(chamadas[0]).toMatchObject({ url: "https://licencas.exemplo/v1/equipes/assentos/a1/vinculo", metodo: "DELETE" });
  });

  it("PUT /equipe/assentos-contratados repassa a quantidade", async () => {
    const base = await iniciar({ responder: () => json({ equipe: { ...equipe, assentosContratados: 8 } }) });
    const resposta = await fetch(`${base}/equipe/assentos-contratados`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ quantidade: 8 }),
    });
    expect(await resposta.json()).toEqual({ equipe: { ...equipe, assentosContratados: 8 } });
    expect(chamadas[0]).toMatchObject({ url: "https://licencas.exemplo/v1/equipes/assentos-contratados", metodo: "PUT", corpo: { quantidade: 8 } });
  });

  it("repassa o 409 e o motivo do servidor", async () => {
    const base = await iniciar({
      responder: () => json({ erro: "Este e-mail já está em outra equipe.", motivo: "email-em-outra-equipe" }, 409),
    });
    const resposta = await fetch(`${base}/equipe/assentos/a1/vincular`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "x@y.com" }),
    });
    expect(resposta.status).toBe(409);
    expect(await resposta.json()).toEqual({ erro: "Este e-mail já está em outra equipe.", motivo: "email-em-outra-equipe" });
  });

  it("repassa o 403 sem texto com mensagem pt-BR do motivo", async () => {
    const base = await iniciar({ responder: () => json({ motivo: "nao-e-gestor" }, 403) });
    const resposta = await fetch(`${base}/equipe`);
    expect(resposta.status).toBe(403);
    expect(await resposta.json()).toEqual({ erro: "Só o gestor da equipe pode fazer isto.", motivo: "nao-e-gestor" });
  });

  const consumo = {
    mes: "2026-12",
    pessoas: [
      {
        email: "membro@acme.com",
        assentoId: "a1",
        dias: [{ dia: "2026-12-01", pedidos: 4, subagentes: 2, tokensDeEntrada: 1200, tokensDeSaida: 300 }],
      },
      { email: "saiu@acme.com", assentoId: null, dias: [] },
    ],
  };
  const fatura = {
    id: "in_1",
    numero: "ACME-0001",
    criadaEm: 1_765_000_000_000,
    pagaEm: null,
    valor: 49_900,
    moeda: "brl",
    situacao: "aberta",
    urlDoPdf: "https://pay.stripe.com/invoice/in_1/pdf",
    urlDaFatura: null,
  };

  it("GET /equipe/consumo repassa o mês ao servidor", async () => {
    const base = await iniciar({ responder: () => json(consumo) });
    const resposta = await fetch(`${base}/equipe/consumo?mes=2026-12`);
    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual(consumo);
    expect(chamadas).toEqual([
      {
        url: "https://licencas.exemplo/v1/equipes/consumo?mes=2026-12",
        metodo: "GET",
        autorizacao: `Bearer ${tokenDoGestor}`,
        corpo: undefined,
      },
    ]);
  });

  it("GET /equipe/consumo sem mês não manda a consulta", async () => {
    const base = await iniciar({ responder: () => json(consumo) });
    expect((await fetch(`${base}/equipe/consumo`)).status).toBe(200);
    expect(chamadas[0]?.url).toBe("https://licencas.exemplo/v1/equipes/consumo");
  });

  it("GET /equipe/consumo com mês inválido responde 400 sem ir à rede", async () => {
    const base = await iniciar({ responder: () => json(consumo) });
    const resposta = await fetch(`${base}/equipe/consumo?mes=2026-13`);
    expect(resposta.status).toBe(400);
    expect((await resposta.json()).motivo).toBe("mes-invalido");
    expect(chamadas).toHaveLength(0);
  });

  it("GET /equipe/consumo fora do contrato responde 502 resposta-invalida", async () => {
    const base = await iniciar({
      responder: () => json({ mes: "2026-12", pessoas: [{ email: "x@y.com", assentoId: null, dias: [{ dia: "ontem" }] }] }),
    });
    const resposta = await fetch(`${base}/equipe/consumo`);
    expect(resposta.status).toBe(502);
    expect((await resposta.json()).motivo).toBe("resposta-invalida");
  });

  it("GET /equipe/faturas repassa /v1/equipes/faturas", async () => {
    const base = await iniciar({ responder: () => json({ faturas: [fatura] }) });
    const resposta = await fetch(`${base}/equipe/faturas`);
    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual({ faturas: [fatura] });
    expect(chamadas[0]).toMatchObject({ url: "https://licencas.exemplo/v1/equipes/faturas", metodo: "GET", autorizacao: `Bearer ${tokenDoGestor}` });
  });

  it("GET /equipe/faturas fora do contrato responde 502 resposta-invalida", async () => {
    const base = await iniciar({ responder: () => json({ faturas: [{ ...fatura, situacao: "estornada" }] }) });
    const resposta = await fetch(`${base}/equipe/faturas`);
    expect(resposta.status).toBe(502);
    expect((await resposta.json()).motivo).toBe("resposta-invalida");
  });

  it("GET /equipe/faturas repassa o 502 stripe-indisponivel", async () => {
    const base = await iniciar({ responder: () => json({ motivo: "stripe-indisponivel" }, 502) });
    const resposta = await fetch(`${base}/equipe/faturas`);
    expect(resposta.status).toBe(502);
    expect(await resposta.json()).toEqual({
      erro: "Não foi possível consultar as faturas no Stripe agora. Tente de novo em instantes.",
      motivo: "stripe-indisponivel",
    });
  });

  it("sem licença responde 401 sem-licenca", async () => {
    const base = await iniciar({ token: null, responder: () => json({}) });
    const resposta = await fetch(`${base}/equipe`);
    expect(resposta.status).toBe(401);
    expect((await resposta.json()).motivo).toBe("sem-licenca");
    expect(chamadas).toHaveLength(0);
  });

  it("sem URL do servidor responde 503 servidor-indisponivel", async () => {
    const base = await iniciar({ base: null, responder: () => json({}) });
    const resposta = await fetch(`${base}/equipe`);
    expect(resposta.status).toBe(503);
    expect((await resposta.json()).motivo).toBe("servidor-indisponivel");
  });

  it("falha de rede responde 503 servidor-indisponivel", async () => {
    const base = await iniciar({});
    const resposta = await fetch(`${base}/equipe`);
    expect(resposta.status).toBe(503);
    expect(await resposta.json()).toEqual({
      erro: "Não foi possível falar com o servidor de licenças. Verifique a conexão e tente de novo.",
      motivo: "servidor-indisponivel",
    });
  });
});
