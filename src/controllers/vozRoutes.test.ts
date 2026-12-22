import { once } from "node:events";
import { Server } from "node:http";
import { AddressInfo } from "node:net";

import express from "express";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { DadosDaConfiguracaoDoComandoPorVoz } from "../voz/ConfiguracaoDoComandoPorVoz";
import { ErroDeComandoPorVoz } from "../voz/ErroDeComandoPorVoz";
import { MENSAGEM_DE_OCUPADO, ServicoDeComandoPorVoz } from "../voz/ServicoDeComandoPorVoz";
import { criarVozRoutes } from "./vozRoutes";

describe("rotas do comando por voz", () => {
  let servidor: Server;
  let base: string;
  let pedidos: string[];
  let ocupado: boolean;
  let configuracao: DadosDaConfiguracaoDoComandoPorVoz;

  beforeEach(async () => {
    pedidos = [];
    ocupado = false;
    configuracao = { respostaFalada: true, modelo: "sonnet", orquestradorId: null };
    const servico: Pick<ServicoDeComandoPorVoz, "enviarPedido" | "configuracao" | "alterarConfiguracao"> = {
      enviarPedido: async (texto) => {
        if (texto.trim() === "") throw new ErroDeComandoPorVoz("texto-vazio", "Não entendi o pedido: nada foi falado.");
        if (ocupado) throw new ErroDeComandoPorVoz("ocupado", MENSAGEM_DE_OCUPADO);
        pedidos.push(texto);
        configuracao = { ...configuracao, orquestradorId: "o1" };
        return { orquestradorId: "o1" };
      },
      configuracao: () => configuracao,
      alterarConfiguracao: async (alteracoes) => {
        if (alteracoes.modelo !== undefined && alteracoes.modelo !== "opus" && alteracoes.modelo !== "sonnet") {
          throw new ErroDeComandoPorVoz("dados-invalidos", "Modelo inválido. Use opus, sonnet ou haiku.");
        }
        configuracao = { ...configuracao, ...alteracoes };
        return configuracao;
      },
    };
    const aplicacao = express();
    aplicacao.use(express.json());
    aplicacao.use("/api", criarVozRoutes({ servico }));
    servidor = aplicacao.listen(0, "127.0.0.1");
    await once(servidor, "listening");
    base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/api`;
  });

  afterEach(async () => {
    servidor.closeAllConnections();
    servidor.close();
    await once(servidor, "close");
  });

  const postar = (texto: unknown) =>
    fetch(`${base}/voz/pedido`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ texto }) });

  it("POST /voz/pedido envia e devolve o id do assistente", async () => {
    const resposta = await postar("abra o bloco de notas");
    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual({ orquestradorId: "o1" });
    expect(pedidos).toEqual(["abra o bloco de notas"]);
  });

  it("texto vazio: 400; ocupado: 409 com a mensagem pronta", async () => {
    const vazio = await postar(42);
    expect(vazio.status).toBe(400);
    expect(await vazio.json()).toEqual({ erro: "Não entendi o pedido: nada foi falado.", motivo: "texto-vazio" });

    ocupado = true;
    const resposta = await postar("outro");
    expect(resposta.status).toBe(409);
    expect(await resposta.json()).toEqual({ erro: MENSAGEM_DE_OCUPADO, motivo: "ocupado" });
  });

  it("GET e PUT /voz/configuracao", async () => {
    expect(await (await fetch(`${base}/voz/configuracao`)).json()).toEqual({
      respostaFalada: true,
      modelo: "sonnet",
      orquestradorId: null,
    });
    const alterada = await fetch(`${base}/voz/configuracao`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ respostaFalada: false, modelo: "opus" }),
    });
    expect(alterada.status).toBe(200);
    expect(await alterada.json()).toEqual({ respostaFalada: false, modelo: "opus", orquestradorId: null });

    const invalida = await fetch(`${base}/voz/configuracao`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ modelo: "gpt" }),
    });
    expect(invalida.status).toBe(400);
    expect((await invalida.json()) as unknown).toMatchObject({ motivo: "dados-invalidos" });
  });
});
