import { once } from "node:events";
import { Server } from "node:http";
import { AddressInfo } from "node:net";

import express from "express";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ContaDoClaude, SituacaoDaConta } from "../contas-do-claude/ContaDoClaude";
import { ErroDeContaDoClaude } from "../contas-do-claude/ErroDeContaDoClaude";
import { ServicoDeContasDoClaude } from "../contas-do-claude/ServicoDeContasDoClaude";
import { criarContasDoClaudeRoutes } from "./contasDoClaudeRoutes";

describe("rotas das contas do Claude", () => {
  let servidor: Server;
  let base: string;
  let entradas: ContaDoClaude[];
  let falhaAoEntrar: boolean;

  const situacao = (id: ContaDoClaude, conectada: boolean): SituacaoDaConta => ({
    id,
    rotulo: id === "principal" ? "Principal" : "Secundária",
    conectada,
    email: conectada ? "eu@x.com" : null,
    plano: conectada ? "max" : null,
    esgotadaAte: null,
  });

  beforeEach(async () => {
    entradas = [];
    falhaAoEntrar = false;
    const servico: Pick<ServicoDeContasDoClaude, "contaDe" | "listar" | "entrar" | "sair"> = {
      contaDe: (id) => {
        if (id !== "principal" && id !== "secundaria") {
          throw new ErroDeContaDoClaude("invalida", 'A conta deve ser "principal" ou "secundaria".');
        }
        return id;
      },
      listar: async () => [situacao("principal", true), situacao("secundaria", false)],
      entrar: async (conta) => {
        if (falhaAoEntrar) {
          throw new ErroDeContaDoClaude("falhou", "Não foi possível abrir o login.");
        }
        entradas.push(conta);
      },
      sair: async (conta) => situacao(conta, false),
    };
    const aplicacao = express();
    aplicacao.use("/api", criarContasDoClaudeRoutes({ servico }));
    servidor = aplicacao.listen(0, "127.0.0.1");
    await once(servidor, "listening");
    base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/api`;
  });

  afterEach(async () => {
    servidor.closeAllConnections();
    servidor.close();
    await once(servidor, "close");
  });

  it("GET /contas-do-claude lista as duas contas", async () => {
    const resposta = await fetch(`${base}/contas-do-claude`);
    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual({ contas: [situacao("principal", true), situacao("secundaria", false)] });
  });

  it("POST /contas-do-claude/:conta/entrar dispara o login e responde 202", async () => {
    const resposta = await fetch(`${base}/contas-do-claude/secundaria/entrar`, { method: "POST" });
    expect(resposta.status).toBe(202);
    expect(await resposta.json()).toEqual({ conta: "secundaria", iniciado: true });
    expect(entradas).toEqual(["secundaria"]);
  });

  it("POST /contas-do-claude/:conta/sair devolve a situação da conta", async () => {
    const resposta = await fetch(`${base}/contas-do-claude/principal/sair`, { method: "POST" });
    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual({ conta: situacao("principal", false) });
  });

  it("conta desconhecida: 400; falha do CLI: 502, ambos com a mensagem pronta", async () => {
    const invalida = await fetch(`${base}/contas-do-claude/terciaria/entrar`, { method: "POST" });
    expect(invalida.status).toBe(400);
    expect(await invalida.json()).toEqual({ erro: 'A conta deve ser "principal" ou "secundaria".' });

    falhaAoEntrar = true;
    const falhou = await fetch(`${base}/contas-do-claude/principal/entrar`, { method: "POST" });
    expect(falhou.status).toBe(502);
    expect(await falhou.json()).toEqual({ erro: "Não foi possível abrir o login." });
  });
});
