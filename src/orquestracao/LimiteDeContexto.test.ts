import { describe, expect, it } from "vitest";

import { LIMITE_DE_CONTEXTO_PADRAO, LimiteDeContexto } from "./LimiteDeContexto";

describe("LimiteDeContexto", () => {
  it("o padrão é de 1.000.000 de tokens", () => {
    expect(LimiteDeContexto.padrao().tokens).toBe(1_000_000);
    expect(LIMITE_DE_CONTEXTO_PADRAO).toBe(1_000_000);
  });

  it("considera atingido no limite e acima dele, não abaixo", () => {
    const limite = LimiteDeContexto.de(100);
    expect(limite.atingidoPor(99)).toBe(false);
    expect(limite.atingidoPor(100)).toBe(true);
    expect(limite.atingidoPor(101)).toBe(true);
  });

  it.each([0, -5, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("recusa %s", (valor) => {
    expect(() => LimiteDeContexto.de(valor)).toThrow(/inteiro positivo/);
  });
});
