import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const { coresDoTema, interpretarTema } = createRequire(import.meta.url)("./tema");

describe("tema do Electron", () => {
  it("aceita só claro e escuro", () => {
    expect(interpretarTema("claro")).toBe("claro");
    expect(interpretarTema("escuro")).toBe("escuro");
    expect(interpretarTema("automatico")).toBeNull();
    expect(interpretarTema(undefined)).toBeNull();
  });

  it("usa as cores combinadas para cada tema", () => {
    expect(coresDoTema("escuro")).toEqual({ barra: "#141413", simbolos: "#faf9f5" });
    expect(coresDoTema("claro")).toEqual({ barra: "#f0eee6", simbolos: "#141413" });
    expect(coresDoTema("xyz").barra).toBe("#141413");
  });
});
