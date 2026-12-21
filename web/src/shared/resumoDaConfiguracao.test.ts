import { describe, expect, it } from "vitest";

import type { DadosDaConfiguracao } from "./api/tipos";
import { resumoDaConfiguracao } from "./resumoDaConfiguracao";
import { CONFIGURACAO_PADRAO_DO_ORQUESTRADOR } from "./modelos";

describe("resumoDaConfiguracao", () => {
  it("resume permissão, modelos e subagentes, sem falar de artefatos online com a opção desligada", () => {
    expect(resumoDaConfiguracao(CONFIGURACAO_PADRAO_DO_ORQUESTRADOR)).toBe(
      "Somente leitura, Sonnet (esforço médio) com até 3 subagentes Sonnet (esforço médio).",
    );
  });

  it("com a publicação de artefatos online ligada, avisa no fim", () => {
    expect(resumoDaConfiguracao({ ...CONFIGURACAO_PADRAO_DO_ORQUESTRADOR, permitirArtefatosOnline: true })).toBe(
      "Somente leitura, Sonnet (esforço médio) com até 3 subagentes Sonnet (esforço médio). Artefatos online ligados.",
    );
  });

  describe("motores", () => {
    it("a configuração sem os campos dos motores (servidor antigo) vale Claude Code, sem reserva", () => {
      const antiga: DadosDaConfiguracao = {
        modeloDoOrquestrador: "opus",
        esforcoDoOrquestrador: "padrao",
        modeloDosSubagentes: "opus",
        esforcoDosSubagentes: "padrao",
        quantidadeDeSubagentes: { modo: "automatica", limite: 3 },
        nivelDePermissao: "leitura",
        permitirCommitEPush: false,
        permitirArtefatosOnline: false,
        instrucoesPersonalizadas: "",
      };

      expect(resumoDaConfiguracao(antiga)).toBe("Somente leitura, Opus (esforço automático) com até 3 subagentes Opus.");
    });

    it("mostra o motor no lugar do modelo quando não é o Claude Code, com o esforço nos CLIs que o aceitam", () => {
      expect(
        resumoDaConfiguracao({
          ...CONFIGURACAO_PADRAO_DO_ORQUESTRADOR,
          motorDoOrquestrador: "codex",
          modeloDoOrquestrador: "padrao",
          motorDosSubagentes: "copilot",
          modeloDosSubagentes: "padrao",
        }),
      ).toBe("Somente leitura, Codex (esforço médio) com até 3 subagentes GitHub Copilot CLI (esforço médio).");
      // No padrão, sem esforço.
      expect(
        resumoDaConfiguracao({
          ...CONFIGURACAO_PADRAO_DO_ORQUESTRADOR,
          motorDoOrquestrador: "antigravity",
          modeloDoOrquestrador: "padrao",
          esforcoDoOrquestrador: "padrao",
          motorDosSubagentes: "antigravity",
          modeloDosSubagentes: "padrao",
          esforcoDosSubagentes: "maximo",
        }),
      ).toBe("Somente leitura, Antigravity CLI com até 3 subagentes Antigravity CLI (esforço máximo).");
    });

    it("num agente cadastrado, o esforço não entra: vale o do agente", () => {
      expect(
        resumoDaConfiguracao({
          ...CONFIGURACAO_PADRAO_DO_ORQUESTRADOR,
          motorDoOrquestrador: "qwen-code",
          modeloDoOrquestrador: "padrao",
          esforcoDoOrquestrador: "alto",
        }),
      ).toBe("Somente leitura, qwen-code com até 3 subagentes Sonnet (esforço médio).");
    });

    it("com um modelo escolhido, ele vem junto do motor", () => {
      expect(
        resumoDaConfiguracao({
          ...CONFIGURACAO_PADRAO_DO_ORQUESTRADOR,
          motorDoOrquestrador: "codex",
          modeloDoOrquestrador: "gpt-5",
        }),
      ).toBe("Somente leitura, Codex (gpt-5, esforço médio) com até 3 subagentes Sonnet (esforço médio).");
    });

    it("cada papel no seu motor, cada um com o esforço que vale nele", () => {
      expect(
        resumoDaConfiguracao({
          ...CONFIGURACAO_PADRAO_DO_ORQUESTRADOR,
          esforcoDoOrquestrador: "alto",
          motorDosSubagentes: "codex",
          modeloDosSubagentes: "padrao",
        }),
      ).toBe("Somente leitura, Sonnet (esforço alto) com até 3 subagentes Codex (esforço médio).");
    });

    it("lista a reserva na ordem, e o navegador do agente, no fim", () => {
      expect(
        resumoDaConfiguracao({
          ...CONFIGURACAO_PADRAO_DO_ORQUESTRADOR,
          ordemDeReserva: ["codex", "copilot"],
          permitirArtefatosOnline: true,
          navegadorDoAgente: true,
        }),
      ).toBe(
        "Somente leitura, Sonnet (esforço médio) com até 3 subagentes Sonnet (esforço médio). Reserva: Codex, GitHub Copilot CLI. Artefatos online ligados. Navegador do agente ligado.",
      );
    });
  });
});
