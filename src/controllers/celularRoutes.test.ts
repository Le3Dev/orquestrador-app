import { once } from "node:events";
import { Server } from "node:http";
import { AddressInfo } from "node:net";

import express from "express";
import { afterEach, describe, expect, it } from "vitest";

import { CelularSimulado, Montagem, montarServico } from "../celular/duplasDeTeste";
import { criarCelularRoutes } from "./celularRoutes";

describe("rotas do celular", () => {
  let servidor: Server;
  let m: Montagem;

  async function iniciar(): Promise<string> {
    m = montarServico();
    const aplicacao = express();
    aplicacao.use(express.json());
    aplicacao.use("/api", criarCelularRoutes({ servico: m.servico }));
    servidor = aplicacao.listen(0, "127.0.0.1");
    await once(servidor, "listening");
    return `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/api`;
  }

  afterEach(async () => {
    servidor.closeAllConnections();
    servidor.close();
    await once(servidor, "close");
  });

  const enviar = (url: string, metodo: string, corpo?: unknown) =>
    fetch(url, {
      method: metodo,
      ...(corpo === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) }),
    });

  it("faz o pareamento completo pelo contrato da tela", async () => {
    const base = await iniciar();
    const celular = new CelularSimulado();

    const vazio = await (await fetch(`${base}/celular`)).json();
    expect(vazio).toEqual({
      disponivel: true,
      conectado: false,
      dispositivos: [],
      preferencias: { acoesRapidas: true, longeAposMinutos: 5, avisarSempre: false },
    });

    const criado = await enviar(`${base}/celular/pareamentos`, "POST");
    expect(criado.status).toBe(201);
    const { pareamentoId, qrSvg, expiraEm } = (await criado.json()) as { pareamentoId: string; qrSvg: string; expiraEm: string };
    expect(qrSvg).toContain("<svg");
    expect(expiraEm).toBe("2026-12-23T12:10:00.000Z");

    expect(await (await fetch(`${base}/celular/pareamentos/${pareamentoId}`)).json()).toEqual({ situacao: "aguardando" });
    m.ponte.situacaoDoPareamento = {
      situacao: "lido",
      celular: { nomeDoAparelho: "Pixel", plataforma: "android", chavePublica: celular.chaves.chavePublica },
    };
    const lido = (await (await fetch(`${base}/celular/pareamentos/${pareamentoId}`)).json()) as Record<string, unknown>;
    expect(lido).toMatchObject({ situacao: "lido", celular: { nomeDoAparelho: "Pixel", plataforma: "android" } });
    expect(lido.codigoDeConferencia).toMatch(/^\d{3} \d{3}$/);

    const confirmado = await enviar(`${base}/celular/pareamentos/${pareamentoId}/confirmacao`, "POST");
    expect(await confirmado.json()).toEqual({ dispositivoId: "cel-1" });

    m.ponte.dispositivos = [
      { id: "cel-1", nomeDoAparelho: "Pixel", plataforma: "android", chavePublica: celular.chaves.chavePublica, criadoEm: "x", ultimoAcessoEm: "2026-12-23T12:05:00.000Z" },
    ];
    const situacao = await (await fetch(`${base}/celular`)).json();
    expect(situacao).toMatchObject({
      disponivel: true,
      conectado: true,
      dispositivos: [
        { id: "cel-1", nomeDoAparelho: "Pixel", plataforma: "android", criadoEm: "2026-12-23T12:00:00.000Z", ultimoAcessoEm: "2026-12-23T12:05:00.000Z", conectadoAgora: false },
      ],
    });

    const removido = await enviar(`${base}/celular/dispositivos/cel-1`, "DELETE");
    expect(removido.status).toBe(204);
    expect(m.ponte.revogados).toEqual(["cel-1"]);
  });

  it("erros vêm como { erro, motivo } com o status certo", async () => {
    const base = await iniciar();
    const naoExiste = await fetch(`${base}/celular/pareamentos/nada`);
    expect(naoExiste.status).toBe(404);
    expect(await naoExiste.json()).toEqual({ erro: expect.any(String), motivo: "pareamento-nao-encontrado" });

    const semDispositivo = await enviar(`${base}/celular/dispositivos/cel-9`, "DELETE");
    expect(semDispositivo.status).toBe(404);

    m.ponte.disponivel = "sem-servico";
    const semServico = await enviar(`${base}/celular/pareamentos`, "POST");
    expect(semServico.status).toBe(503);
    expect(await semServico.json()).toMatchObject({ motivo: "sem-servico" });
    expect(await (await fetch(`${base}/celular`)).json()).toMatchObject({ disponivel: false, motivoIndisponivel: "sem-servico" });
  });

  it("PUT /celular/preferencias aceita corpo parcial e valida", async () => {
    const base = await iniciar();
    const ok = await enviar(`${base}/celular/preferencias`, "PUT", { avisarSempre: true });
    expect(await ok.json()).toEqual({ acoesRapidas: true, longeAposMinutos: 5, avisarSempre: true });
    const invalido = await enviar(`${base}/celular/preferencias`, "PUT", { longeAposMinutos: "5" });
    expect(invalido.status).toBe(400);
    expect(await invalido.json()).toMatchObject({ motivo: "dados-invalidos" });
  });

  it("PUT /celular/presenca responde 204 e recusa corpo inválido", async () => {
    const base = await iniciar();
    expect((await enviar(`${base}/celular/presenca`, "PUT", { emFoco: false, ociosoHaSegundos: 42 })).status).toBe(204);
    expect(m.servico.usuarioLonge()).toBe(true);
    expect((await enviar(`${base}/celular/presenca`, "PUT", { emFoco: true, ociosoHaSegundos: 0 })).status).toBe(204);
    expect(m.servico.usuarioLonge()).toBe(false);
    expect((await enviar(`${base}/celular/presenca`, "PUT", { emFoco: true })).status).toBe(400);
  });
});
