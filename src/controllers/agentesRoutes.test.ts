import { once } from "node:events";
import { Server } from "node:http";
import { AddressInfo } from "node:net";

import express from "express";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { RepositorioDeAgentesEmMemoria } from "../agentes/duplasDeTeste";
import { MODELOS_PRONTOS_DE_AGENTES } from "../agentes/ModelosProntosDeAgentes";
import { ServicoDeAgentes } from "../agentes/ServicoDeAgentes";
import { criarAgentesRoutes } from "./agentesRoutes";

const QWEN = {
  nome: "Qwen Code",
  comando: "qwen",
  argumentos: ["--acp"],
  comoInstalar: "npm install -g @qwen-code/qwen-code",
  comoEntrar: "qwen",
  modeloPronto: "qwen-code",
};

describe("rotas dos agentes ACP", () => {
  let servidor: Server;
  let base: string;
  let repositorio: RepositorioDeAgentesEmMemoria;
  let usos: Record<string, string[]>;

  beforeEach(async () => {
    repositorio = new RepositorioDeAgentesEmMemoria();
    usos = {};
    const servico = new ServicoDeAgentes({ repositorio, uso: { orquestradoresQueUsam: (motor) => usos[motor] ?? [] } });
    const aplicacao = express();
    aplicacao.use(express.json());
    aplicacao.use("/api", criarAgentesRoutes({ servico }));
    servidor = aplicacao.listen(0, "127.0.0.1");
    await once(servidor, "listening");
    base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/api`;
  });

  afterEach(async () => {
    servidor.closeAllConnections();
    servidor.close();
    await once(servidor, "close");
  });

  const requisitar = (metodo: string, caminho: string, corpo?: unknown): Promise<Response> =>
    fetch(`${base}${caminho}`, {
      method: metodo,
      headers: { "Content-Type": "application/json" },
      ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
    });

  it("GET /agentes devolve os agentes por nome e os modelos prontos", async () => {
    await requisitar("POST", "/agentes", { nome: "OpenCode", comando: "opencode", argumentos: ["acp"] });
    await requisitar("POST", "/agentes", QWEN);

    const resposta = await fetch(`${base}/agentes`);

    expect(resposta.status).toBe(200);
    const corpo = (await resposta.json()) as { agentes: Array<{ id: string }>; modelosProntos: unknown[] };
    expect(corpo.agentes.map((agente) => agente.id)).toEqual(["opencode", "qwen-code"]);
    expect(corpo.modelosProntos).toEqual(MODELOS_PRONTOS_DE_AGENTES.map((modelo) => ({ ...modelo, argumentos: [...modelo.argumentos] })));
    for (const modelo of corpo.modelosProntos) {
      expect(Object.keys(modelo as object).sort()).toEqual(["argumentos", "chave", "comando", "comoEntrar", "comoInstalar", "nome", "site"]);
    }
  });

  it("POST /agentes cadastra e responde 201 com o agente (o id é o slug do nome)", async () => {
    const resposta = await requisitar("POST", "/agentes", QWEN);

    expect(resposta.status).toBe(201);
    expect(await resposta.json()).toEqual({ id: "qwen-code", ...QWEN });
    expect(repositorio.dados.has("qwen-code")).toBe(true);
  });

  it("POST /agentes só com nome e comando preenche o resto com o vazio", async () => {
    const resposta = await requisitar("POST", "/agentes", { nome: "Meu Agente", comando: "agente" });

    expect(resposta.status).toBe(201);
    expect(await resposta.json()).toEqual({
      id: "meu-agente",
      nome: "Meu Agente",
      comando: "agente",
      argumentos: [],
      comoInstalar: null,
      comoEntrar: null,
      modeloPronto: null,
    });
  });

  it.each<[string, unknown, number, string]>([
    ["sem corpo", undefined, 400, "Dê um nome ao agente."],
    ["sem comando", { nome: "Qwen" }, 400, "Informe o comando que inicia o agente."],
    ["argumentos que não são lista", { ...QWEN, argumentos: "--acp" }, 400, "Os argumentos do agente devem ser uma lista de textos."],
    ["nome de um embutido", { ...QWEN, nome: "Antigravity" }, 400, '"Antigravity" é o nome de um motor que já vem com o app (Antigravity CLI). Escolha outro nome.'],
    ["modelo pronto desconhecido", { ...QWEN, modeloPronto: "grok" }, 400, "Modelo pronto desconhecido: grok."],
    ["o nome curto de um embutido", { ...QWEN, nome: "Claude" }, 400, '"Claude" é o nome de um motor que já vem com o app (Claude Code). Escolha outro nome.'],
    ["id de volta que não é texto", { ...QWEN, id: 7 }, 400, "O id do agente deve ser um texto."],
    ["id de volta de um embutido", { ...QWEN, id: "copilot" }, 400, "O id copilot é de um motor que já vem com o app (GitHub Copilot CLI)."],
  ])("POST /agentes recusa %s", async (_caso, corpo, status, mensagem) => {
    const resposta = await requisitar("POST", "/agentes", corpo);

    expect(resposta.status).toBe(status);
    expect(await resposta.json()).toEqual({ erro: mensagem });
  });

  it("POST /agentes com o id de volta (o Desfazer) recadastra com o mesmo id; um id já usado dá 409", async () => {
    await requisitar("POST", "/agentes", QWEN);
    await requisitar("PUT", "/agentes/qwen-code", { ...QWEN, nome: "Qwen Renomeado" });
    await requisitar("DELETE", "/agentes/qwen-code");

    const resposta = await requisitar("POST", "/agentes", { ...QWEN, nome: "Qwen Renomeado", id: "qwen-code" });

    expect(resposta.status).toBe(201);
    expect(await resposta.json()).toEqual({ ...QWEN, id: "qwen-code", nome: "Qwen Renomeado" });
    const repetido = await requisitar("POST", "/agentes", { ...QWEN, nome: "Outro", id: "qwen-code" });
    expect(repetido.status).toBe(409);
    expect(await repetido.json()).toEqual({ erro: "O id qwen-code já é do agente Qwen Renomeado." });
  });

  it("POST /agentes recusa nome repetido com 409", async () => {
    await requisitar("POST", "/agentes", QWEN);

    const resposta = await requisitar("POST", "/agentes", { ...QWEN, nome: "QWEN code" });

    expect(resposta.status).toBe(409);
    expect(await resposta.json()).toEqual({ erro: "Já existe um agente com esse nome (Qwen Code)." });
  });

  it("PUT /agentes/:id edita com o corpo inteiro e mantém o id; 404 se não existe", async () => {
    await requisitar("POST", "/agentes", QWEN);

    const editado = await requisitar("PUT", "/agentes/qwen-code", { nome: "Qwen", comando: "/opt/qwen", argumentos: ["--acp"] });
    const inexistente = await requisitar("PUT", "/agentes/nada", QWEN);

    expect(editado.status).toBe(200);
    expect(await editado.json()).toEqual({
      id: "qwen-code",
      nome: "Qwen",
      comando: "/opt/qwen",
      argumentos: ["--acp"],
      comoInstalar: null,
      comoEntrar: null,
      modeloPronto: null,
    });
    expect(inexistente.status).toBe(404);
    expect(await inexistente.json()).toEqual({ erro: "Agente não encontrado." });
  });

  it("DELETE /agentes/:id remove (204); 404 se não existe; 409 com a lista se algum Orquestrador o usa", async () => {
    await requisitar("POST", "/agentes", QWEN);
    await requisitar("POST", "/agentes", { nome: "OpenCode", comando: "opencode" });
    usos["qwen-code"] = ["Painel"];

    const emUso = await requisitar("DELETE", "/agentes/qwen-code");
    const removido = await requisitar("DELETE", "/agentes/opencode");
    const inexistente = await requisitar("DELETE", "/agentes/opencode");

    expect(emUso.status).toBe(409);
    expect(((await emUso.json()) as { erro: string }).erro).toBe(
      'O agente Qwen Code está em uso pelo orquestrador "Painel". Troque o motor deles (Orquestrador, Subagentes ou reserva) antes de remover.',
    );
    expect(removido.status).toBe(204);
    expect(inexistente.status).toBe(404);
    expect([...repositorio.dados.keys()]).toEqual(["qwen-code"]);
  });
});
