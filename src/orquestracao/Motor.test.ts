import { describe, expect, it } from "vitest";

import { ehMotor, ehMotorEmbutido, MOTOR_PADRAO, motorGravado, MOTORES_EMBUTIDOS, nomeCurtoDoMotor, rotuloDoMotor } from "./Motor";

describe("Motor", () => {
  it("os embutidos são quatro: Claude Code, Codex, GitHub Copilot CLI e Antigravity CLI, e o Claude Code é o padrão", () => {
    expect(MOTORES_EMBUTIDOS).toEqual(["claude-code", "codex", "copilot", "antigravity"]);
    expect(MOTOR_PADRAO).toBe("claude-code");
  });

  it.each([
    ["claude-code", "Claude Code", "Claude"],
    ["codex", "Codex", "Codex"],
    ["copilot", "GitHub Copilot CLI", "Copilot"],
    ["antigravity", "Antigravity CLI", "Antigravity"],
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

  it("o motor gemini gravado (Gemini CLI, desligado em 18/06/2026) vira antigravity; os demais seguem como vieram", () => {
    expect(motorGravado("gemini")).toBe("antigravity");
    expect(motorGravado("codex")).toBe("codex");
    expect(motorGravado("qwen-code")).toBe("qwen-code");
    expect(motorGravado(null)).toBeNull();
  });

  it("só os quatro são embutidos", () => {
    expect(MOTORES_EMBUTIDOS.every((motor) => ehMotorEmbutido(motor))).toBe(true);
    expect(ehMotorEmbutido("qwen-code")).toBe(false);
    expect(ehMotorEmbutido(undefined)).toBe(false);
  });
});
