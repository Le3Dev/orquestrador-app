import { describe, expect, it } from "vitest";

import { ErroDeOrquestracao } from "./ErroDeOrquestracao";
import { TetoDoSubagente } from "./TetoDoSubagente";

describe("TetoDoSubagente", () => {
  it("o padrão é US$ 4 e 80 turnos", () => {
    const teto = TetoDoSubagente.padrao();
    expect(teto.custoMaximoUsd).toBe(4);
    expect(teto.turnosMaximos).toBe(80);
  });

  it("aceita valores positivos", () => {
    const teto = TetoDoSubagente.criar(1.5, 10);
    expect(teto.custoMaximoUsd).toBe(1.5);
    expect(teto.turnosMaximos).toBe(10);
  });

  it.each([
    [0, 10],
    [-1, 10],
    [Number.NaN, 10],
    [4, 0],
    [4, -3],
    [4, 2.5],
  ])("rejeita custo %s e turnos %s", (custo, turnos) => {
    expect(() => TetoDoSubagente.criar(custo, turnos)).toThrow(ErroDeOrquestracao);
  });
});
