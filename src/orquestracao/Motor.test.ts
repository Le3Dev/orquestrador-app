import { describe, expect, it } from "vitest";

import { ehMotor, ehMotorEmbutido, MOTOR_PADRAO, MOTORES_EMBUTIDOS, nomeCurtoDoMotor, rotuloDoMotor } from "./Motor";

describe("Motor", () => {
  it("os embutidos são quatro: Claude Code, Codex, GitHub Copilot CLI e Gemini CLI, e o Claude Code é o padrão", () => {
    expect(MOTORES_EMBUTIDOS).toEqual(["claude-code", "codex", "copilot", "gemini"]);
    expect(MOTOR_PADRAO).toBe("claude-code");
  });

  it.each([
    ["claude-code", "Claude Code", "Claude"],
    ["codex", "Codex", "Codex"],
    ["copilot", "GitHub Copilot CLI", "Copilot"],
    ["gemini", "Gemini CLI", "Gemini"],
  ] as const)("o rótulo de %s é %s e o nome curto, %s", (motor, rotulo, nomeCurto) => {
    expect(rotuloDoMotor(motor)).toBe(rotulo);
    expect(nomeCurtoDoMotor(motor)).toBe(nomeCurto);
  });

  it("num agente cadastrado, o rótulo e o nome curto são o próprio id", () => {
    expect(rotuloDoMotor("qwen-code")).toBe("qwen-code");
    expect(nomeCurtoDoMotor("qwen-code")).toBe("qwen-code");
  });

  it.each([...MOTORES_EMBUTIDOS, "qwen-code", "opencode", "a1", "goose-2"])("reconhece o id %s", (motor) => {
    expect(ehMotor(motor)).toBe(true);
  });

  it.each(["", "a", "Codex", "-qwen", "qwen code", "qwen_code", "a".repeat(33), "constructor", "__proto__", null, undefined, 3, {}])(
    "não reconhece %j",
    (valor) => {
      expect(ehMotor(valor)).toBe(false);
    },
  );

  it("só os quatro são embutidos", () => {
    expect(MOTORES_EMBUTIDOS.every((motor) => ehMotorEmbutido(motor))).toBe(true);
    expect(ehMotorEmbutido("qwen-code")).toBe(false);
    expect(ehMotorEmbutido(undefined)).toBe(false);
  });
});
