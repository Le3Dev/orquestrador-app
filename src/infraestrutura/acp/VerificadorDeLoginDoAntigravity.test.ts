import { describe, expect, it } from "vitest";

import { ExecutorDeComandoCurto, SaidaCurta } from "../motores/ExecucaoCurtaDeCli";
import { criarVerificadorDeLoginDoAntigravity } from "./VerificadorDeLoginDoAntigravity";

const saida = (parcial: Partial<SaidaCurta>): SaidaCurta => ({
  codigoDeSaida: 0,
  saida: "",
  erro: "",
  tempoEsgotado: false,
  falhaAoIniciar: null,
  ...parcial,
});

describe("verificarLoginDoAntigravity", () => {
  it("roda `login --status` e traduz o código de saída", async () => {
    const chamadas: string[][] = [];
    const executar = (resposta: Partial<SaidaCurta>): ExecutorDeComandoCurto => async (_executavel, argumentos) => {
      chamadas.push([...argumentos]);
      return saida(resposta);
    };

    expect(await criarVerificadorDeLoginDoAntigravity(executar({ codigoDeSaida: 0 }))("agy")).toBe(true);
    expect(await criarVerificadorDeLoginDoAntigravity(executar({ codigoDeSaida: 1 }))("agy")).toBe(false);
    expect(await criarVerificadorDeLoginDoAntigravity(executar({ codigoDeSaida: 2 }))("agy")).toBeNull();
    expect(chamadas[0]).toEqual(["login", "--status"]);
  });

  it("devolve nulo quando o executável não inicia, o tempo esgota ou o executor falha", async () => {
    expect(await criarVerificadorDeLoginDoAntigravity(async () => saida({ codigoDeSaida: null, falhaAoIniciar: "ENOENT" }))("agy")).toBeNull();
    expect(await criarVerificadorDeLoginDoAntigravity(async () => saida({ codigoDeSaida: null, tempoEsgotado: true }))("agy")).toBeNull();
    expect(
      await criarVerificadorDeLoginDoAntigravity(async () => {
        throw new Error("falha");
      })("agy"),
    ).toBeNull();
  });
});
