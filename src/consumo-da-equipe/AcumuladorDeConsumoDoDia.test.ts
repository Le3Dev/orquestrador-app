import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ConsumoDoTurno } from "../orquestracao/ConsumoDoTurno";
import type { MedidorDeConsumo, PeriodoDoTurno } from "../orquestracao/MedidorDeConsumo";
import { UsoDeTokens } from "../orquestracao/UsoDeTokens";
import { AcumuladorDeConsumoDoDia } from "./AcumuladorDeConsumoDoDia";
import { MedidorQueSomaOConsumoDoDia } from "./MedidorQueSomaOConsumoDoDia";

function turno(): ConsumoDoTurno {
  return ConsumoDoTurno.criar({
    principal: UsoDeTokens.criar({ entrada: 10, criacaoDeCache: 20, leituraDeCache: 30, saida: 5 }),
    subagentes: UsoDeTokens.criar({ entrada: 1, criacaoDeCache: 2, leituraDeCache: 3, saida: 4 }),
    subagentesMedidos: 2,
    parcial: false,
    modeloDoPrincipal: null,
  });
}

function periodo(fim: Date): PeriodoDoTurno {
  return { sessaoId: "s", pastaDeTrabalho: "p", inicio: fim, fim };
}

describe("AcumuladorDeConsumoDoDia e MedidorQueSomaOConsumoDoDia", () => {
  let pasta: string;
  let agora: Date;

  beforeEach(async () => {
    pasta = await mkdtemp(path.join(os.tmpdir(), "consumo-equipe-"));
    agora = new Date(2026, 11, 21, 12, 0, 0);
  });
  afterEach(async () => {
    await rm(pasta, { recursive: true, force: true });
  });

  it("soma dois turnos no mesmo dia e separa a virada de dia, persistindo no JSON", async () => {
    const acumulador = await AcumuladorDeConsumoDoDia.abrir(pasta, () => agora);
    const medidor = new MedidorQueSomaOConsumoDoDia({ medirTurno: async () => turno() }, acumulador);

    await medidor.medirTurno(periodo(new Date(2026, 11, 20, 23, 59)));
    await medidor.medirTurno(periodo(new Date(2026, 11, 21, 0, 1)));
    await medidor.medirTurno(periodo(new Date(2026, 11, 21, 10, 0)));

    expect(acumulador.ultimosDias(7).map((c) => c.paraDados())).toEqual([
      { dia: "2026-12-20", pedidos: 1, subagentes: 2, tokensDeEntrada: 66, tokensDeSaida: 9 },
      { dia: "2026-12-21", pedidos: 2, subagentes: 4, tokensDeEntrada: 132, tokensDeSaida: 18 },
    ]);
    const reaberto = await AcumuladorDeConsumoDoDia.abrir(pasta, () => agora);
    expect(reaberto.ultimosDias(7)).toHaveLength(2);
    const json = JSON.parse(await readFile(path.join(pasta, "consumo-da-equipe.json"), "utf8")) as { dias: unknown[] };
    expect(json.dias).toHaveLength(2);
  });

  it("repassa o null do medidor sem somar", async () => {
    const acumulador = await AcumuladorDeConsumoDoDia.abrir(pasta, () => agora);
    const medidor = new MedidorQueSomaOConsumoDoDia({ medirTurno: async () => null }, acumulador);
    await expect(medidor.medirTurno(periodo(agora))).resolves.toBeNull();
    expect(acumulador.ultimosDias(7)).toEqual([]);
  });

  it("repassa o erro do medidor interno como antes, sem somar", async () => {
    const acumulador = await AcumuladorDeConsumoDoDia.abrir(pasta, () => agora);
    const interno: MedidorDeConsumo = { medirTurno: () => Promise.reject(new Error("sem transcrição")) };
    await expect(new MedidorQueSomaOConsumoDoDia(interno, acumulador).medirTurno(periodo(agora))).rejects.toThrow(
      "sem transcrição",
    );
    expect(acumulador.ultimosDias(7)).toEqual([]);
  });

  it("uma falha ao somar não afeta o turno", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const consumo = turno();
    const medidor = new MedidorQueSomaOConsumoDoDia(
      { medirTurno: async () => consumo },
      { somar: () => Promise.reject(new Error("disco cheio")) },
    );
    await expect(medidor.medirTurno(periodo(agora))).resolves.toBe(consumo);
    expect(aviso).toHaveBeenCalled();
    aviso.mockRestore();
  });

  it("guarda só os últimos 40 dias", async () => {
    const acumulador = await AcumuladorDeConsumoDoDia.abrir(pasta, () => agora);
    for (let i = 0; i < 45; i++) {
      await acumulador.somar(new Date(2026, 11, 21 - i, 12), turno());
    }
    const json = JSON.parse(await readFile(path.join(pasta, "consumo-da-equipe.json"), "utf8")) as {
      dias: { dia: string }[];
    };
    expect(json.dias).toHaveLength(40);
    expect(json.dias[0]?.dia).toBe("2026-11-12");
    expect(acumulador.ultimosDias(7)).toHaveLength(7);
  });
});
