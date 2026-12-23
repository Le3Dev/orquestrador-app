import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { Server } from "node:http";
import { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";

import express from "express";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { montarReunioes, MontagemDasReunioes } from "../infraestrutura/montarReunioes";
import type { MotorDeMelhoriaDePrompt, PedidoAoMotorDeMelhoria, ResultadoDoMotorDeMelhoria } from "../prompts/MotorDeMelhoriaDePrompt";

const USO = { entrada: 1, criacaoDeCache: 0, leituraDeCache: 0, saida: 1 };

class ChamadaCurtaFalsa implements MotorDeMelhoriaDePrompt {
  pedidos: PedidoAoMotorDeMelhoria[] = [];
  async melhorar(pedido: PedidoAoMotorDeMelhoria): Promise<ResultadoDoMotorDeMelhoria> {
    this.pedidos.push(pedido);
    return {
      sucesso: true,
      texto: '{"resumo":"R","decisoes":["D"],"tarefas":[{"oque":"T"}],"emailDeRetorno":{"assunto":"A","corpo":"C"}}',
      uso: USO,
    };
  }
}

class ExecucoesFalsas {
  iniciar(): AbortSignal {
    return new AbortController().signal;
  }
  cancelar(): boolean {
    return false;
  }
  encerrar(): void {}
}

describe("rotas das reuniões", () => {
  let pasta: string;
  let servidor: Server;
  let base: string;
  let montagem: MontagemDasReunioes;
  let chamada: ChamadaCurtaFalsa;

  beforeEach(async () => {
    pasta = await mkdtemp(path.join(os.tmpdir(), "rotas-reunioes-"));
    chamada = new ChamadaCurtaFalsa();
    montagem = await montarReunioes({
      pastaDeDados: path.join(pasta, "dados"),
      pastaDeDocumentos: path.join(pasta, "Documentos"),
      chamadaCurta: chamada,
      execucoes: new ExecucoesFalsas(),
    });
    await montagem.iniciar();
    const aplicacao = express();
    aplicacao.use(express.json());
    aplicacao.use("/api", montagem.rotas);
    servidor = aplicacao.listen(0, "127.0.0.1");
    await once(servidor, "listening");
    base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/api`;
  });

  afterEach(async () => {
    servidor.close();
    await montagem.encerrar();
    await rm(pasta, { recursive: true, force: true });
  });

  function chamar(caminho: string, metodo = "GET", corpo?: unknown): Promise<Response> {
    return fetch(`${base}${caminho}`, {
      method: metodo,
      headers: { "Content-Type": "application/json" },
      ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
    });
  }

  it("faz o ciclo completo: iniciar, falas, encerrar, ata, salvar e apagar", async () => {
    const criada = await chamar("/reunioes", "POST", { titulo: "Daily" });
    expect(criada.status).toBe(201);
    const { id, situacao } = (await criada.json()) as { id: string; situacao: string };
    expect(situacao).toBe("gravando");

    const falas = await chamar(`/reunioes/${id}/falas`, "POST", {
      falas: [
        { origem: "outras", texto: "Bom dia", inicioMs: 0, fimMs: 800 },
        { origem: "voce", texto: "Bom dia, vamos lá", inicioMs: 900, fimMs: 2000 },
      ],
    });
    expect(await falas.json()).toEqual({ quantidadeDeFalas: 2 });

    const encerrada = await chamar(`/reunioes/${id}/encerrar`, "POST");
    expect(encerrada.status).toBe(202);
    expect(((await encerrada.json()) as { situacao: string }).situacao).toBe("organizando");
    await montagem.servico.aguardarOrganizacoes();
    expect(chamada.pedidos[0]?.texto).toContain("[00:00] Outras pessoas: Bom dia");

    const lida = (await (await chamar(`/reunioes/${id}`)).json()) as { situacao: string; ata: { resumo: string } };
    expect(lida.situacao).toBe("pronta");
    expect(lida.ata.resumo).toBe("R");

    const lista = (await (await chamar("/reunioes")).json()) as { id: string; temAta: boolean }[];
    expect(lista).toEqual([expect.objectContaining({ id, temAta: true, quantidadeDeFalas: 2 })]);

    const salva = (await (await chamar(`/reunioes/${id}/salvar-ata`, "POST")).json()) as { caminho: string };
    expect(path.dirname(salva.caminho)).toBe(path.join(pasta, "Documentos", "Reuniões"));
    expect(await readFile(salva.caminho, "utf8")).toContain("# Daily");

    expect((await chamar(`/reunioes/${id}`, "DELETE")).status).toBe(204);
    expect((await chamar(`/reunioes/${id}`)).status).toBe(404);
  });

  it("responde 400 para corpo inválido, 404 sem reunião e 409 fora da situação", async () => {
    const { id } = (await (await chamar("/reunioes", "POST", {})).json()) as { id: string };
    const invalida = await chamar(`/reunioes/${id}/falas`, "POST", { falas: [{ origem: "eu", texto: "x", inicioMs: 0, fimMs: 1 }] });
    expect(invalida.status).toBe(400);
    expect(((await invalida.json()) as { erro: string }).erro).toMatch(/origem/);
    expect((await chamar("/reunioes/nao-existe/encerrar", "POST")).status).toBe(404);
    expect((await chamar(`/reunioes/${id}/salvar-ata`, "POST")).status).toBe(409);
    const semFalas = (await (await chamar(`/reunioes/${id}/encerrar`, "POST")).json()) as { situacao: string; erro: string };
    expect(semFalas.situacao).toBe("erro");
    expect((await chamar(`/reunioes/${id}/encerrar`, "POST")).status).toBe(409);
  });
});
