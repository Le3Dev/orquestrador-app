import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { configuracaoDeTeste, criarPastasDeTeste, pedidoDeTeste, PastasDeTeste } from "./fixtures/pedidoDeTeste";
import { limparCacheDasInstrucoesDoUsuario } from "./InstrucoesDoUsuarioParaMotores";
import { mensagemDoTurno, promptComRegras, promptDaSubtarefa, regrasDoOrquestrador, regrasDoSubagente } from "./PromptDoTurno";

describe("PromptDoTurno e as instruções do usuário", () => {
  let pastas: PastasDeTeste;

  beforeEach(() => {
    limparCacheDasInstrucoesDoUsuario();
    pastas = criarPastasDeTeste();
    const claude = path.join(pastas.raiz, "claude");
    mkdirSync(path.join(claude, "skills", "revisar"), { recursive: true });
    writeFileSync(path.join(claude, "CLAUDE.md"), "Regra global do usuário.", "utf8");
    writeFileSync(path.join(claude, "skills", "revisar", "SKILL.md"), "---\nname: revisar\ndescription: Revisa\n---\n", "utf8");
    writeFileSync(path.join(pastas.trabalho, "CLAUDE.md"), "Regra do projeto.", "utf8");
    vi.stubEnv("CLAUDE_CONFIG_DIR", claude);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(pastas.raiz, { recursive: true, force: true });
  });

  it("vão nas regras do Orquestrador fora do Claude Code, e não no Claude Code", () => {
    for (const motor of ["codex", "copilot", "antigravity"] as const) {
      const regras = regrasDoOrquestrador(pedidoDeTeste(pastas, motor));
      expect(regras).toContain("<instrucoes-do-usuario>");
      expect(regras).toContain("Regra global do usuário.");
      expect(regras).toContain("Regra do projeto.");
      expect(regras).toContain("- revisar (do usuário): Revisa");
      expect(promptComRegras(pedidoDeTeste(pastas, motor), "unix")).toContain("Regra global do usuário.");
    }
    expect(regrasDoOrquestrador(pedidoDeTeste(pastas, "claude-code"))).not.toContain("<instrucoes-do-usuario>");
  });

  it("vão nas regras do subagente só quando os subagentes não estão no Claude Code", () => {
    const subtarefa = { descricao: "Ajustar", prompt: "Ajuste o teste." };
    const noCodex = pedidoDeTeste(pastas, "claude-code", {
      configuracao: configuracaoDeTeste({ motorDoOrquestrador: "claude-code", motorDosSubagentes: "codex" }),
    });
    expect(regrasDoSubagente(noCodex, null, "unix")).toContain("Regra global do usuário.");
    expect(promptDaSubtarefa(noCodex, subtarefa, null, "unix")).toContain("<instrucoes-do-usuario>");

    const noClaude = pedidoDeTeste(pastas, "codex", {
      configuracao: configuracaoDeTeste({ motorDoOrquestrador: "codex", motorDosSubagentes: "claude-code" }),
    });
    expect(regrasDoSubagente(noClaude, null, "unix")).not.toContain("<instrucoes-do-usuario>");
  });
});

describe("PromptDoTurno e os vínculos", () => {
  let pastas: PastasDeTeste;

  beforeEach(() => {
    pastas = criarPastasDeTeste();
  });

  afterEach(() => {
    rmSync(pastas.raiz, { recursive: true, force: true });
  });

  it("sem vínculos nem origem, a mensagem é o pedido e mais nada", () => {
    const mensagem = mensagemDoTurno(pedidoDeTeste(pastas, "codex"), "unix");

    expect(mensagem).not.toContain("<vinculos>");
    expect(mensagem.endsWith("\n\nFaça o trabalho.")).toBe(true);
  });

  it("leva ao Codex e ao Copilot os vinculados, as notas e a linha de quem enviou a mensagem", () => {
    for (const motor of ["codex", "copilot"] as const) {
      const pedido = pedidoDeTeste(pastas, motor, {
        vinculados: [{ id: "o2", nome: "Front", pasta: "C:\\projetos\\front", notas: "API em /v1" }],
        origemDaMensagem: { orquestradorId: "o2", nome: "Front", saltos: 2 },
      });

      const mensagem = mensagemDoTurno(pedido, "unix");

      expect(mensagem).toContain("<vinculos>");
      expect(mensagem).toContain("API em /v1");
      expect(mensagem).toContain("```mensagem-para-vinculado");
      expect(mensagem.endsWith("\n\nMensagem do orquestrador Front (salto 2):\nFaça o trabalho.")).toBe(true);
      // O Copilot não tem prompt de sistema: as regras vão junto, e os vínculos também.
      expect(promptComRegras(pedido, "unix")).toContain("<vinculos>");
    }
  });
});
