import { once } from "node:events";
import { Server } from "node:http";
import { AddressInfo } from "node:net";

import express from "express";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ErroDeOrquestracao } from "../orquestracao/ErroDeOrquestracao";
import { ModoDoTurno } from "../orquestracao/ModoDoTurno";
import { ErroDeComando, ServicoDeComandos } from "../orquestracao/ServicoDeComandos";
import { criarComandosRoutes } from "./comandosRoutes";

type Comandos = Pick<ServicoDeComandos, "executar" | "perguntarDeLado">;

/** Serviço falso: guarda as chamadas e responde o que o teste mandar. */
class ComandosFalsos implements Comandos {
  execucoes: [string, string, ModoDoTurno][] = [];
  perguntas: [string, string][] = [];
  erro: unknown = null;

  executar(id: string, texto: string, modo: ModoDoTurno): ReturnType<Comandos["executar"]> {
    this.execucoes.push([id, texto, modo]);
    if (this.erro !== null) {
      return Promise.reject(this.erro);
    }
    return Promise.resolve({ turnoId: "t1" } as Awaited<ReturnType<Comandos["executar"]>>);
  }

  perguntarDeLado(id: string, pergunta: string): ReturnType<Comandos["perguntarDeLado"]> {
    this.perguntas.push([id, pergunta]);
    if (this.erro !== null) {
      throw this.erro;
    }
    return { btwId: "b1", conclusao: Promise.resolve() };
  }
}

describe("rotas dos comandos de barra", () => {
  let servidor: Server;
  let base: string;
  let comandos: ComandosFalsos;

  beforeEach(async () => {
    comandos = new ComandosFalsos();
    const aplicacao = express();
    aplicacao.use(express.json());
    aplicacao.use("/api", criarComandosRoutes({ comandos }));
    servidor = aplicacao.listen(0, "127.0.0.1");
    await once(servidor, "listening");
    base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/api`;
  });

  afterEach(async () => {
    servidor.closeAllConnections();
    servidor.close();
    await once(servidor, "close");
  });

  async function postar(caminho: string, corpo: unknown): Promise<Response> {
    return fetch(`${base}${caminho}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
  }

  it("POST /comando aceito: 202, modo padrão execução", async () => {
    const resposta = await postar("/orquestradores/o1/comando", { texto: "  /compact  " });

    expect(resposta.status).toBe(202);
    expect(await resposta.json()).toEqual({ aceito: true, turnoId: "t1" });
    expect(comandos.execucoes).toEqual([["o1", "/compact", "execucao"]]);
  });

  it("POST /comando bloqueado: 400 com erro e motivo", async () => {
    comandos.erro = new ErroDeComando("comando_bloqueado", 400, "Só funciona no terminal.", "O comando /config não roda pelo app.");

    const resposta = await postar("/orquestradores/o1/comando", { texto: "/config" });

    expect(resposta.status).toBe(400);
    expect(await resposta.json()).toEqual({
      erro: "O comando /config não roda pelo app.",
      motivo: "Só funciona no terminal.",
      codigo: "comando_bloqueado",
    });
  });

  it("POST /comando com o Orquestrador ocupado: 409; sem texto ou modo inválido: 400; desconhecido: 404", async () => {
    comandos.erro = new ErroDeOrquestracao("turno_em_andamento", "Já há um turno em andamento.");
    const ocupado = await postar("/orquestradores/o1/comando", { texto: "/compact" });
    expect(ocupado.status).toBe(409);
    expect(await ocupado.json()).toEqual({ erro: "Já há um turno em andamento.", motivo: "Já há um turno em andamento." });

    comandos.erro = new ErroDeOrquestracao("nao_encontrado", "Orquestrador não encontrado.");
    expect((await postar("/orquestradores/x/comando", { texto: "/compact" })).status).toBe(404);

    comandos.erro = null;
    expect((await postar("/orquestradores/o1/comando", { texto: "   " })).status).toBe(400);
    expect((await postar("/orquestradores/o1/comando", { texto: "/compact", modo: "turbo" })).status).toBe(400);
  });

  it("POST /btw: 202 com o id; sem conversa: 409; sem pergunta: 400", async () => {
    const aceita = await postar("/orquestradores/o1/btw", { pergunta: " o que falta? " });
    expect(aceita.status).toBe(202);
    expect(await aceita.json()).toEqual({ btwId: "b1" });
    expect(comandos.perguntas).toEqual([["o1", "o que falta?"]]);

    expect((await postar("/orquestradores/o1/btw", {})).status).toBe(400);

    comandos.erro = new ErroDeComando("btw_sem_conversa", 409, "Mande um pedido antes.", "A conversa ainda não começou.");
    const semConversa = await postar("/orquestradores/o1/btw", { pergunta: "oi" });
    expect(semConversa.status).toBe(409);
    expect(await semConversa.json()).toMatchObject({ codigo: "btw_sem_conversa" });
  });
});
