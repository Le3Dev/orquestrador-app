import { once } from "node:events";
import { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";
import { WebSocket, WebSocketServer } from "ws";

import { ConexaoComAPonte } from "./ConexaoComAPonte";

function esperar(condicao: () => boolean, limiteMs = 3_000): Promise<void> {
  const inicio = Date.now();
  return new Promise((resolver, rejeitar) => {
    const conferir = (): void => {
      if (condicao()) resolver();
      else if (Date.now() - inicio > limiteMs) rejeitar(new Error("Tempo esgotado esperando a condição."));
      else setTimeout(conferir, 10);
    };
    conferir();
  });
}

describe("ConexaoComAPonte", () => {
  let servidor: WebSocketServer;
  let conexao: ConexaoComAPonte | null = null;

  afterEach(async () => {
    conexao?.desligar();
    for (const cliente of servidor.clients) cliente.terminate();
    servidor.close();
    await once(servidor, "close");
  });

  async function montar(opcoes: { falharTickets?: number } = {}) {
    servidor = new WebSocketServer({ port: 0, host: "127.0.0.1" });
    await once(servidor, "listening");
    const porta = (servidor.address() as AddressInfo).port;
    const tickets: string[] = [];
    const urls: string[] = [];
    const recebidos: string[] = [];
    const situacoes: boolean[] = [];
    const sockets: WebSocket[] = [];
    servidor.on("connection", (socket, requisicao) => {
      urls.push(requisicao.url ?? "");
      sockets.push(socket);
    });
    let falhas = opcoes.falharTickets ?? 0;
    conexao = new ConexaoComAPonte({
      pedirTicket: async () => {
        if (falhas > 0) {
          falhas -= 1;
          throw new Error("sem rede");
        }
        const ticket = `t${tickets.length + 1}`;
        tickets.push(ticket);
        return ticket;
      },
      urlDaConexao: (ticket) => `ws://127.0.0.1:${porta}/v1/celular/conexao?ticket=${ticket}`,
      ouvinte: { aoReceber: (texto) => recebidos.push(texto), aoMudarSituacao: (conectada) => situacoes.push(conectada) },
      esperaInicialMs: 20,
      esperaMaximaMs: 80,
      registrar: () => undefined,
    });
    return { conexao, tickets, urls, recebidos, situacoes, sockets };
  }

  it("pede o ticket, conecta com ?ticket=, recebe e envia frames de texto", async () => {
    const { conexao: c, urls, recebidos, sockets } = await montar();
    c.ligar();
    await esperar(() => c.conectada && sockets.length === 1);
    expect(urls).toEqual(["/v1/celular/conexao?ticket=t1"]);
    sockets[0]?.send(JSON.stringify({ tipo: "controle", evento: "celular-conectado", dispositivoId: "cel-1" }));
    await esperar(() => recebidos.length === 1);
    const chegou = once(sockets[0] as WebSocket, "message");
    expect(c.enviar("ola")).toBe(true);
    expect(String((await chegou)[0])).toBe("ola");
  });

  it("reconecta com um ticket novo quando a conexão cai, e tenta de novo se o ticket falhar", async () => {
    const { conexao: c, tickets, situacoes, sockets } = await montar({ falharTickets: 2 });
    c.ligar();
    await esperar(() => c.conectada);
    expect(tickets).toEqual(["t1"]);
    sockets[0]?.close();
    await esperar(() => tickets.length === 2 && c.conectada);
    expect(situacoes).toEqual([true, false, true]);
  });

  it("espera exponencial até o máximo", async () => {
    const { conexao: c } = await montar();
    expect([0, 1, 2, 3, 10].map((n) => c.esperaDaTentativa(n))).toEqual([20, 40, 80, 80, 80]);
    const padrao = new ConexaoComAPonte({
      pedirTicket: async () => "t",
      urlDaConexao: () => "ws://127.0.0.1:1",
      ouvinte: { aoReceber: () => undefined, aoMudarSituacao: () => undefined },
    });
    expect([0, 5, 6, 20].map((n) => padrao.esperaDaTentativa(n))).toEqual([1_000, 32_000, 60_000, 60_000]);
  });

  it("desligar fecha e não reconecta", async () => {
    const { conexao: c, tickets } = await montar();
    c.ligar();
    await esperar(() => c.conectada);
    c.desligar();
    await new Promise((resolver) => setTimeout(resolver, 150));
    expect(c.conectada).toBe(false);
    expect(c.enviar("x")).toBe(false);
    expect(tickets).toEqual(["t1"]);
  });
});
