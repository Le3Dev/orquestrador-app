import { describe, expect, it } from "vitest";

import { modoDoAppEfetivo, modoDoAppValido } from "./ModoDoApp";
import { PreferenciasGlobais } from "./PreferenciasGlobais";

describe("modoDoAppEfetivo", () => {
  it("o modo gravado vence o modo inicial do ambiente", () => {
    expect(modoDoAppEfetivo("avancado", "simples")).toBe("avancado");
    expect(modoDoAppEfetivo("simples", "avancado")).toBe("simples");
  });

  it("sem modo gravado, vale o inicial do ambiente (sem diferenciar maiúsculas nem espaços)", () => {
    expect(modoDoAppEfetivo(null, "simples")).toBe("simples");
    expect(modoDoAppEfetivo(null, " Simples ")).toBe("simples");
    expect(modoDoAppEfetivo(null, "avancado")).toBe("avancado");
  });

  it("sem gravado e sem inicial válido, vale o Avançado", () => {
    expect(modoDoAppEfetivo(null, undefined)).toBe("avancado");
    expect(modoDoAppEfetivo(null, "")).toBe("avancado");
    expect(modoDoAppEfetivo(null, "expert")).toBe("avancado");
  });
});

describe("Modo do app nas PreferenciasGlobais", () => {
  it("preferências antigas, sem o campo, não têm modo escolhido e não o gravam", () => {
    const antigas = PreferenciasGlobais.de({ instrucoesPadrao: "Curto." });
    expect(antigas.modoDoApp).toBeNull();
    expect(antigas.paraDados()).not.toHaveProperty("modoDoApp");
    expect(antigas.modoDoAppEfetivo(undefined)).toBe("avancado");
    expect(antigas.modoDoAppEfetivo("simples")).toBe("simples");
  });

  it("com() troca o modo sem mexer no resto, null desfaz a escolha e a ausência mantém", () => {
    const simples = PreferenciasGlobais.vazias().com({ modoDoApp: "simples" });
    expect(simples.paraDados()).toMatchObject({ modoDoApp: "simples", autorrecuperacao: true });
    expect(simples.com({ instrucoesPadrao: "Oi." }).modoDoApp).toBe("simples");
    expect(simples.com({ modoDoApp: null }).modoDoApp).toBeNull();
    expect(simples.modoDoAppEfetivo("avancado")).toBe("simples");
  });

  it("recusa modo desconhecido", () => {
    expect(() => modoDoAppValido("expert")).toThrow("Modo do app inválido");
    expect(() => PreferenciasGlobais.de({ modoDoApp: "expert" as never })).toThrow("Modo do app inválido");
  });
});
