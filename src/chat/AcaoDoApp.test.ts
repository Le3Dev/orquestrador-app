import { describe, expect, it } from "vitest";

import { criarSubagente, editarSubagente } from "./AcaoDoApp";

describe("AcaoDoApp: subagente pronto", () => {
  it("cria com motor próprio e um modelo válido para ele", () => {
    expect(criarSubagente("revisor", "Revisa.", "Revise.", "gpt-5.5", "codex")).toEqual({
      tipo: "criar_subagente",
      nome: "revisor",
      descricao: "Revisa.",
      prompt: "Revise.",
      motor: "codex",
      modelo: "gpt-5.5",
    });
    expect(criarSubagente("revisor", "Revisa.", "Revise.")).toMatchObject({ motor: null, modelo: "herdar" });
  });

  it("recusa um modelo que não serve ao motor", () => {
    // Sem motor (herda), só apelidos do Claude; num agente cadastrado, só herdar.
    expect(() => criarSubagente("revisor", "Revisa.", "Revise.", "gpt-5.5")).toThrow(/Modelo do subagente "revisor" inválido/);
    expect(() => criarSubagente("revisor", "Revisa.", "Revise.", "opus", "meu-agente")).toThrow(/deve ser "herdar"/);
    expect(() => criarSubagente("revisor", "Revisa.", "Revise.", "opus", "Codex!")).toThrow(/Motor do subagente "revisor" inválido/);
  });

  it("edita o motor conferindo o modelo; sem motor, o modelo fica para o servidor conferir", () => {
    expect(editarSubagente("revisor", { motor: "codex", modelo: "padrao" })).toMatchObject({ motor: "codex", modelo: "padrao" });
    expect(editarSubagente("revisor", { motor: "copilot" })).toMatchObject({ motor: "copilot", modelo: null });
    expect(editarSubagente("revisor", { modelo: "gpt-5.5" })).toMatchObject({ motor: null, modelo: "gpt-5.5" });
    expect(() => editarSubagente("revisor", { motor: "claude-code", modelo: "gpt-5.5" })).toThrow(/inválido no Claude Code/);
  });
});
