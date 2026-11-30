import { once } from "node:events";
import { Server } from "node:http";
import { AddressInfo } from "node:net";

import express from "express";
import { afterEach, beforeEach, describe, expect, it, Mock, vi } from "vitest";

import { SituacaoDoMotor } from "../infraestrutura/motores/CatalogoDeMotores";
import { criarMotoresRoutes } from "./motoresRoutes";

const SITUACOES: SituacaoDoMotor[] = [
  {
    motor: "claude-code",
    rotulo: "Claude Code",
    nomeCurto: "Claude",
    tipo: "embutido",
    instalado: true,
    versao: "2.1.322",
    caminho: "/bin/claude",
    logado: true,
    mensagem: null,
    comandoDeLogin: "claude",
    aceitaModelosClaude: true,
  },
  {
    motor: "codex",
    rotulo: "Codex",
    nomeCurto: "Codex",
    tipo: "embutido",
    instalado: false,
    versao: null,
    caminho: null,
    logado: null,
    mensagem: "Instale o Codex (npm install -g @openai/codex) e rode `codex login` para entrar.",
    comandoDeLogin: "codex login",
    aceitaModelosClaude: false,
  },
  {
    motor: "qwen-code",
    rotulo: "Qwen Code",
    nomeCurto: "Qwen Code",
    tipo: "acp",
    instalado: true,
    versao: "0.26.9",
    caminho: "/bin/qwen",
    logado: false,
    mensagem: "Entre no Qwen Code: rode `qwen` no terminal.",
    comandoDeLogin: "qwen",
    aceitaModelosClaude: false,
  },
];

const CAMPOS = [
  "aceitaModelosClaude",
  "caminho",
  "comandoDeLogin",
  "instalado",
  "logado",
  "mensagem",
  "motor",
  "nomeCurto",
  "rotulo",
  "tipo",
  "versao",
];

describe("rotas dos motores", () => {
  let servidor: Server;
  let base: string;
  let listar: Mock<(renovar?: boolean) => Promise<SituacaoDoMotor[]>>;
  let testar: Mock<(motor: string) => Promise<SituacaoDoMotor | null>>;

  beforeEach(async () => {
    listar = vi.fn(async () => SITUACOES);
    testar = vi.fn(async (motor: string) => SITUACOES.find((situacao) => situacao.motor === motor) ?? null);
    const aplicacao = express();
    aplicacao.use("/api", criarMotoresRoutes({ catalogo: { listar, testar } }));
    servidor = aplicacao.listen(0, "127.0.0.1");
    await once(servidor, "listening");
    base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/api`;
  });

  afterEach(async () => {
    servidor.closeAllConnections();
    servidor.close();
    await once(servidor, "close");
  });

  it("GET /motores devolve um item por motor, no formato que a tela espera", async () => {
    const resposta = await fetch(`${base}/motores`);

    expect(resposta.status).toBe(200);
    const motores = (await resposta.json()) as SituacaoDoMotor[];
    expect(motores).toEqual(SITUACOES);
    for (const motor of motores) {
      expect(Object.keys(motor).sort()).toEqual(CAMPOS);
    }
    expect(listar).toHaveBeenCalledWith(false);
  });

  it("?atualizar=1 ignora a resposta guardada", async () => {
    await fetch(`${base}/motores?atualizar=1`);

    expect(listar).toHaveBeenCalledWith(true);
  });

  it("responde 500 com a mensagem quando a consulta falha", async () => {
    listar.mockRejectedValueOnce(new Error("o catálogo quebrou"));
    const erro = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const resposta = await fetch(`${base}/motores`);

    expect(resposta.status).toBe(500);
    expect(((await resposta.json()) as { erro: string }).erro).toContain("o catálogo quebrou");
    erro.mockRestore();
  });

  it("POST /motores/:motor/testar consulta só aquele motor e devolve a situação dele", async () => {
    const resposta = await fetch(`${base}/motores/qwen-code/testar`, { method: "POST" });

    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual(SITUACOES[2]);
    expect(testar).toHaveBeenCalledWith("qwen-code");
    expect(listar).not.toHaveBeenCalled();
  });

  it("POST /motores/:motor/testar responde 404 a um motor que não existe", async () => {
    const resposta = await fetch(`${base}/motores/grok/testar`, { method: "POST" });

    expect(resposta.status).toBe(404);
    expect(await resposta.json()).toEqual({ erro: "Motor não encontrado: grok." });
  });
});
