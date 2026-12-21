import { describe, expect, it } from "vitest";

import { motorDaPergunta, motorDasChamadasCurtas } from "./MotorDoChat";
import { PreferenciasDoChat } from "./PreferenciasDoChat";

describe("PreferenciasDoChat com o motor", () => {
  it("nasce no Automático e preferências antigas, sem motor, valem o Automático com o modelo delas no Claude", () => {
    expect(PreferenciasDoChat.padrao().motor).toBeNull();
    const antigas = PreferenciasDoChat.de({ modelo: "opus", esforco: "alto" });
    expect(antigas.paraDados()).toEqual({ motor: null, modelo: "opus", esforco: "alto", permitirArtefatosOnline: false });
    expect(antigas.modeloPara("claude-code")).toBe("opus");
    expect(antigas.modeloPara("codex")).toBe("padrao");
  });

  it("no Claude Code e no Automático, o modelo é um apelido do Claude", () => {
    expect(() => PreferenciasDoChat.de({ motor: "claude-code", modelo: "gpt-5", esforco: "medio" })).toThrow(
      "Modelo inválido. Use fable, opus, sonnet ou haiku.",
    );
    expect(() => PreferenciasDoChat.de({ motor: null, modelo: "padrao", esforco: "medio" })).toThrow("Modelo inválido.");
    expect(PreferenciasDoChat.de({ motor: "claude-code", modelo: "haiku", esforco: "medio" }).modelo).toBe("haiku");
  });

  it("nos outros motores, o modelo é `padrao` ou um id, nunca um do Claude", () => {
    expect(PreferenciasDoChat.de({ motor: "codex", modelo: "padrao", esforco: "medio" }).modelo).toBe("padrao");
    expect(PreferenciasDoChat.de({ motor: "qwen-code", modelo: "qwen3-coder:plus", esforco: "medio" }).modelo).toBe("qwen3-coder:plus");
    expect(() => PreferenciasDoChat.de({ motor: "codex", modelo: "opus", esforco: "medio" })).toThrow(
      /^Modelo inválido para o Codex\. Use "padrao"/,
    );
    expect(() => PreferenciasDoChat.de({ motor: "antigravity", modelo: "com espaço", esforco: "medio" })).toThrow(
      /^Modelo inválido para o Antigravity CLI/,
    );
  });

  it("preferências gravadas com o motor gemini passam para o antigravity", () => {
    expect(PreferenciasDoChat.de({ motor: "gemini", modelo: "padrao", esforco: "medio" }).motor).toBe("antigravity");
  });

  it("recusa o motor mal formado", () => {
    expect(() => PreferenciasDoChat.de({ motor: "Codex!", modelo: "padrao", esforco: "medio" })).toThrow("Motor inválido.");
    expect(() => PreferenciasDoChat.de({ motor: 42, modelo: "padrao", esforco: "medio" })).toThrow("Motor inválido.");
  });

  it("trocar o motor sem o modelo leva o modelo para o motor novo", () => {
    const noClaude = PreferenciasDoChat.padrao().com({ modelo: "opus" });
    const noCodex = noClaude.com({ motor: "codex" });
    expect(noCodex.paraDados()).toMatchObject({ motor: "codex", modelo: "padrao" });

    const comId = noCodex.com({ modelo: "gpt-5-codex" });
    expect(comId.modeloPara("codex")).toBe("gpt-5-codex");
    // Outro motor que não o escolhido usa o modelo do próprio CLI.
    expect(comId.modeloPara("antigravity")).toBe("padrao");
    // E no Claude Code, sem um modelo do Claude, o Sonnet.
    expect(comId.modeloPara("claude-code")).toBe("sonnet");

    expect(comId.com({ motor: null }).paraDados()).toMatchObject({ motor: null, modelo: "sonnet" });
    expect(noClaude.com({ motor: "claude-code" }).paraDados()).toMatchObject({ motor: "claude-code", modelo: "opus" });
    expect(noClaude.com({ motor: "codex", modelo: "o4-mini" }).modelo).toBe("o4-mini");
  });

  it("é imutável", () => {
    const original = PreferenciasDoChat.padrao();
    original.com({ motor: "codex" });
    expect(original.motor).toBeNull();
    expect(Object.isFrozen(original)).toBe(true);
  });
});

describe("motor do chat", () => {
  const codex = PreferenciasDoChat.padrao().com({ motor: "codex", modelo: "gpt-5-codex" });

  it("a pergunta vai ao motor escolhido; no Automático, ao padrão efetivo (falha na consulta: o Claude Code)", async () => {
    expect(await motorDaPergunta(codex, async () => "antigravity")).toEqual({ motor: "codex", modelo: "gpt-5-codex" });
    expect(await motorDaPergunta(PreferenciasDoChat.padrao(), async () => "antigravity")).toEqual({ motor: "antigravity", modelo: "padrao" });
    expect(
      await motorDaPergunta(PreferenciasDoChat.padrao(), async () => {
        throw new Error("fora do ar");
      }),
    ).toEqual({ motor: "claude-code", modelo: "sonnet" });
  });

  it("as chamadas curtas usam o motor do chat se instalado (ou sem saber); senão, o padrão efetivo", async () => {
    const dependencias = (instalado: boolean | null) => ({ instalado: async () => instalado, motorPadrao: async () => "copilot" });
    expect(await motorDasChamadasCurtas(codex, dependencias(true))).toEqual({ motor: "codex", modelo: "gpt-5-codex" });
    expect(await motorDasChamadasCurtas(codex, dependencias(null))).toEqual({ motor: "codex", modelo: "gpt-5-codex" });
    expect(await motorDasChamadasCurtas(codex, dependencias(false))).toEqual({ motor: "copilot", modelo: "padrao" });
    expect(await motorDasChamadasCurtas(PreferenciasDoChat.padrao(), dependencias(true))).toEqual({ motor: "copilot", modelo: "padrao" });
    expect(
      await motorDasChamadasCurtas(codex, {
        instalado: async () => {
          throw new Error("catálogo fora do ar");
        },
        motorPadrao: async () => "copilot",
      }),
    ).toEqual({ motor: "codex", modelo: "gpt-5-codex" });
  });
});
