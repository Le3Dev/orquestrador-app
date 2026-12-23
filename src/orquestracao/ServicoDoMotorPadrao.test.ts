import { describe, expect, it, vi } from "vitest";

import { PreferenciasGlobais } from "./PreferenciasGlobais";
import { RepositorioDePreferencias } from "./RepositorioDePreferencias";
import {
  comMotorPadrao,
  motorAutomatico,
  motorInicialDoAmbiente,
  motorPadraoEfetivo,
  ProntidaoDoMotor,
  ServicoDoMotorPadrao,
} from "./ServicoDoMotorPadrao";

const pronto = (motor: string): ProntidaoDoMotor => ({ motor, instalado: true, logado: true });
const semLogin = (motor: string): ProntidaoDoMotor => ({ motor, instalado: true, logado: false });
const loginDesconhecido = (motor: string): ProntidaoDoMotor => ({ motor, instalado: true, logado: null });
const ausente = (motor: string): ProntidaoDoMotor => ({ motor, instalado: false, logado: null });

function preferenciasCom(motorPadrao: string | null): RepositorioDePreferencias {
  const atuais = PreferenciasGlobais.de({ motorPadrao });
  return { atuais: () => atuais, salvar: async () => undefined };
}

describe("motor padrão dos novos Orquestradores", () => {
  describe("Automático", () => {
    it("é o primeiro motor instalado e logado, na ordem do catálogo", () => {
      expect(motorAutomatico([pronto("claude-code"), pronto("codex")])).toBe("claude-code");
      expect(motorAutomatico([ausente("claude-code"), semLogin("codex"), pronto("copilot"), pronto("antigravity")])).toBe("copilot");
    });

    it("aceita o login desconhecido (o CLI não diz sem gastar cota)", () => {
      expect(motorAutomatico([ausente("claude-code"), ausente("codex"), loginDesconhecido("antigravity")])).toBe("antigravity");
    });

    it("chega a um agente cadastrado, depois dos embutidos", () => {
      expect(motorAutomatico([ausente("claude-code"), ausente("codex"), ausente("copilot"), ausente("antigravity"), pronto("qwen-code")])).toBe(
        "qwen-code",
      );
    });

    it("sem nenhum pronto, ou sem saber, é o Claude Code", () => {
      expect(motorAutomatico([ausente("claude-code"), semLogin("codex")])).toBe("claude-code");
      expect(motorAutomatico([])).toBe("claude-code");
      expect(motorAutomatico(null)).toBe("claude-code");
    });
  });

  describe("efetivo", () => {
    const catalogo = [ausente("claude-code"), pronto("codex"), semLogin("copilot"), ausente("antigravity")];

    it("vale a preferência quando o motor está instalado, mesmo sem login", () => {
      expect(motorPadraoEfetivo("codex", catalogo)).toBe("codex");
      expect(motorPadraoEfetivo("copilot", catalogo)).toBe("copilot");
    });

    it("uma preferência não instalada (ou que não existe mais) cai no Automático", () => {
      expect(motorPadraoEfetivo("antigravity", catalogo)).toBe("codex");
      expect(motorPadraoEfetivo("agente-removido", catalogo)).toBe("codex");
    });

    it("sem preferência, é o Automático", () => {
      expect(motorPadraoEfetivo(null, catalogo)).toBe("codex");
      expect(motorPadraoEfetivo(null, [ausente("claude-code")])).toBe("claude-code");
    });

    it("sem saber a situação, vale a preferência, se houver; senão o Claude Code", () => {
      expect(motorPadraoEfetivo("antigravity", null)).toBe("antigravity");
      expect(motorPadraoEfetivo(null, null)).toBe("claude-code");
    });
  });

  describe("ServicoDoMotorPadrao", () => {
    it("lê a preferência e a situação a cada pergunta (não guarda estado)", async () => {
      let situacao = [pronto("claude-code"), pronto("codex")];
      let preferencias = preferenciasCom(null);
      const listar = vi.fn(async () => situacao);
      const servico = new ServicoDoMotorPadrao({ situacao: { listar }, preferencias: { atuais: () => preferencias.atuais(), salvar: async () => undefined } });

      expect(await servico.efetivo()).toBe("claude-code");
      preferencias = preferenciasCom("codex");
      expect(await servico.efetivo()).toBe("codex");
      situacao = [pronto("claude-code"), ausente("codex")];
      expect(await servico.efetivo()).toBe("claude-code");
      expect(listar).toHaveBeenCalledTimes(3);
    });

    it("se a consulta dos motores falhar, vale a preferência ou o Claude Code", async () => {
      const listar = vi.fn(async (): Promise<readonly ProntidaoDoMotor[]> => {
        throw new Error("CLI travou");
      });

      expect(await new ServicoDoMotorPadrao({ situacao: { listar }, preferencias: preferenciasCom("antigravity") }).efetivo()).toBe("antigravity");
      expect(await new ServicoDoMotorPadrao({ situacao: { listar }, preferencias: preferenciasCom(null) }).efetivo()).toBe(
        "claude-code",
      );
    });

    it("sem preferência gravada, vale o motor inicial (da primeira abertura); a preferência gravada vence", async () => {
      const listar = vi.fn(async () => [pronto("claude-code"), pronto("codex")]);
      const motorInicial = () => "codex";

      expect(await new ServicoDoMotorPadrao({ situacao: { listar }, preferencias: preferenciasCom(null), motorInicial }).efetivo()).toBe("codex");
      expect(
        await new ServicoDoMotorPadrao({ situacao: { listar }, preferencias: preferenciasCom("claude-code"), motorInicial }).efetivo(),
      ).toBe("claude-code");
    });
  });

  describe("motorInicialDoAmbiente", () => {
    it("lê ORQUESTRADOR_MOTOR_PADRAO_INICIAL; ausente ou mal formado vale null; o gemini antigo vira antigravity", () => {
      expect(motorInicialDoAmbiente({ ORQUESTRADOR_MOTOR_PADRAO_INICIAL: "codex" })).toBe("codex");
      expect(motorInicialDoAmbiente({ ORQUESTRADOR_MOTOR_PADRAO_INICIAL: " claude-code " })).toBe("claude-code");
      expect(motorInicialDoAmbiente({ ORQUESTRADOR_MOTOR_PADRAO_INICIAL: "gemini" })).toBe("antigravity");
      expect(motorInicialDoAmbiente({})).toBeNull();
      expect(motorInicialDoAmbiente({ ORQUESTRADOR_MOTOR_PADRAO_INICIAL: "" })).toBeNull();
      expect(motorInicialDoAmbiente({ ORQUESTRADOR_MOTOR_PADRAO_INICIAL: "Não É Id" })).toBeNull();
    });
  });

  describe("comMotorPadrao", () => {
    it("preenche só os papéis sem motor e troca o modelo do Claude pelo padrão do CLI", () => {
      expect(comMotorPadrao({ modeloDoOrquestrador: "opus", modeloDosSubagentes: "sonnet" }, "codex")).toEqual({
        motorDoOrquestrador: "codex",
        modeloDoOrquestrador: "padrao",
        motorDosSubagentes: "codex",
        modeloDosSubagentes: "padrao",
      });
      expect(
        comMotorPadrao(
          { motorDoOrquestrador: "claude-code", modeloDoOrquestrador: "opus", modeloDosSubagentes: "gpt-5", pasta: "/p" },
          "copilot",
        ),
      ).toEqual({
        motorDoOrquestrador: "claude-code",
        modeloDoOrquestrador: "opus",
        motorDosSubagentes: "copilot",
        // Um id que não é do Claude passa como veio.
        modeloDosSubagentes: "gpt-5",
        pasta: "/p",
      });
    });

    it("no Claude Code, os modelos ficam como vieram", () => {
      expect(comMotorPadrao({ modeloDoOrquestrador: "opus", modeloDosSubagentes: "haiku" }, "claude-code")).toEqual({
        motorDoOrquestrador: "claude-code",
        modeloDoOrquestrador: "opus",
        motorDosSubagentes: "claude-code",
        modeloDosSubagentes: "haiku",
      });
    });
  });
});
