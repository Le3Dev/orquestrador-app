import { describe, expect, it } from "vitest";

import { AVISO_DE_RESPOSTA_CORTADA, dividirMensagem } from "./MensagensDoTelegram";

describe("dividirMensagem", () => {
  it("texto curto fica numa parte só", () => {
    expect(dividirMensagem("  oi  ")).toEqual(["oi"]);
    expect(dividirMensagem("   ")).toEqual([]);
  });

  it("corta de preferência entre parágrafos e respeita o limite", () => {
    const texto = `${"a".repeat(60)}\n\n${"b".repeat(60)}`;
    expect(dividirMensagem(texto, 100)).toEqual(["a".repeat(60), "b".repeat(60)]);
  });

  it("sem quebras, corta entre palavras; sem espaços, corta no limite", () => {
    const palavras = Array.from({ length: 30 }, () => "palavra").join(" ");
    const partes = dividirMensagem(palavras, 50, 100);
    expect(partes.every((parte) => parte.length <= 50 && !parte.startsWith(" "))).toBe(true);
    expect(partes.join(" ")).toBe(palavras);
    expect(dividirMensagem("x".repeat(120), 50, 100)).toEqual(["x".repeat(50), "x".repeat(50), "x".repeat(20)]);
  });

  it("acima do máximo de partes, corta com aviso sem passar do limite", () => {
    const partes = dividirMensagem("y".repeat(1_000), 100, 3);
    expect(partes).toHaveLength(3);
    expect(partes[2]?.endsWith(AVISO_DE_RESPOSTA_CORTADA)).toBe(true);
    expect(partes.every((parte) => parte.length <= 100)).toBe(true);
  });
});
