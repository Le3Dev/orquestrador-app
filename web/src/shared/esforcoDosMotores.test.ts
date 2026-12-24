import { describe, expect, it } from "vitest";

import { aceitaEsforco, esforcoQueValeNoMotor, esforcosDoMotor } from "./esforcoDosMotores";

describe("esforcoDosMotores", () => {
  it("o Claude Code e os CLIs embutidos aceitam esforço; um agente cadastrado, não", () => {
    for (const motor of ["claude-code", "codex", "copilot", "antigravity"]) {
      expect(aceitaEsforco(motor)).toBe(true);
    }
    expect(aceitaEsforco("qwen-code")).toBe(false);
    // Uma propriedade de todo objeto não é motor.
    expect(aceitaEsforco("constructor")).toBe(false);
  });

  it("cada motor tem os níveis do CLI dele, e o ultracode é só do Orquestrador no Claude Code", () => {
    expect(esforcosDoMotor("claude-code", "orquestrador")).toEqual([
      "padrao",
      "baixo",
      "medio",
      "alto",
      "extra_alto",
      "maximo",
      "ultracode",
    ]);
    expect(esforcosDoMotor("claude-code", "subagentes")).not.toContain("ultracode");
    expect(esforcosDoMotor("codex", "orquestrador")).toEqual(["padrao", "baixo", "medio", "alto", "extra_alto"]);
    expect(esforcosDoMotor("copilot", "orquestrador")).toEqual(["padrao", "baixo", "medio", "alto", "extra_alto", "maximo"]);
    expect(esforcosDoMotor("antigravity", "subagentes")).toEqual(["padrao", "baixo", "medio", "alto", "extra_alto", "maximo"]);
    expect(esforcosDoMotor("qwen-code", "orquestrador")).toEqual([]);
  });

  it("um nível que o CLI não tem vale o mais alto dele abaixo do escolhido (como o servidor manda)", () => {
    expect(esforcoQueValeNoMotor("codex", "maximo")).toBe("extra_alto");
    expect(esforcoQueValeNoMotor("codex", "ultracode")).toBe("extra_alto");
    // Fora do Claude Code, o ultracode é o raciocínio dele (extra alto), sem os workflows.
    expect(esforcoQueValeNoMotor("copilot", "ultracode")).toBe("extra_alto");
    expect(esforcoQueValeNoMotor("copilot", "maximo")).toBe("maximo");
    expect(esforcoQueValeNoMotor("antigravity", "extra_alto")).toBe("extra_alto");
    expect(esforcoQueValeNoMotor("antigravity", "ultracode")).toBe("maximo");
    expect(esforcoQueValeNoMotor("antigravity", "medio")).toBe("medio");
    expect(esforcoQueValeNoMotor("claude-code", "ultracode")).toBe("ultracode");
    expect(esforcoQueValeNoMotor("qwen-code", "alto")).toBe("padrao");
    expect(esforcoQueValeNoMotor("codex", "padrao")).toBe("padrao");
  });
});
