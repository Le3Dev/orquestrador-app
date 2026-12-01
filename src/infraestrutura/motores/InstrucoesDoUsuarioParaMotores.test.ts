import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  FRASE_DAS_INSTRUCOES_DO_USUARIO,
  FRASE_DAS_REGRAS_DO_APP,
  instrucoesDoUsuarioParaMotores,
  limparCacheDasInstrucoesDoUsuario,
} from "./InstrucoesDoUsuarioParaMotores";

function gravar(caminho: string, conteudo: string): void {
  mkdirSync(path.dirname(caminho), { recursive: true });
  writeFileSync(caminho, conteudo, "utf8");
}

function skill(pasta: string, nome: string, frontmatter: string): string {
  const arquivo = path.join(pasta, nome, "SKILL.md");
  gravar(arquivo, `---\n${frontmatter}\n---\n\nCorpo da skill.`);
  return arquivo;
}

describe("instrucoesDoUsuarioParaMotores", () => {
  let raiz: string;
  let claude: string;
  let trabalho: string;

  beforeEach(() => {
    limparCacheDasInstrucoesDoUsuario();
    raiz = mkdtempSync(path.join(tmpdir(), "instrucoes-do-usuario-"));
    claude = path.join(raiz, "claude");
    trabalho = path.join(raiz, "trabalho");
    mkdirSync(claude, { recursive: true });
    mkdirSync(trabalho, { recursive: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(raiz, { recursive: true, force: true });
  });

  it("sem regras nem skills, não há bloco", () => {
    expect(instrucoesDoUsuarioParaMotores(trabalho, { pastaDoClaude: claude })).toBe("");
  });

  it("junta as regras globais, as do projeto e a lista das skills, nessa ordem", () => {
    gravar(path.join(claude, "CLAUDE.md"), "﻿Use DDD.\n");
    gravar(path.join(trabalho, "CLAUDE.md"), "Atualize o README.");
    gravar(path.join(trabalho, ".claude", "CLAUDE.md"), "Commits em português.");
    gravar(path.join(trabalho, "CLAUDE.local.md"), "Banco local na porta 5433.");
    const doUsuario = skill(path.join(claude, "skills"), "revisao", 'name: revisar\ndescription: "Revisa o diff"');
    const doProjeto = skill(path.join(trabalho, ".claude", "skills"), "deploy", "description: Publica a versão");
    // As sincronizadas da conta entram (synced/<conta>/<skill>); um SKILL.md solto em synced e uma pasta sem SKILL.md, não.
    const sincronizada = skill(path.join(claude, "skills", "synced", "conta-1"), "docx", "name: docx\ndescription: Documentos Word");
    skill(path.join(claude, "skills", "synced"), "solta", "name: solta");
    mkdirSync(path.join(claude, "skills", "vazia"), { recursive: true });

    const bloco = instrucoesDoUsuarioParaMotores(trabalho, { pastaDoClaude: claude });

    expect(bloco.startsWith("<instrucoes-do-usuario>\n")).toBe(true);
    expect(bloco.endsWith(`${FRASE_DAS_INSTRUCOES_DO_USUARIO}\n</instrucoes-do-usuario>`)).toBe(true);
    expect(bloco).toContain(`<regras-globais arquivo="${path.join(claude, "CLAUDE.md")}">\nUse DDD.\n</regras-globais>`);
    expect(bloco).toContain(`<regras-do-projeto arquivo="${path.join(trabalho, "CLAUDE.md")}">\nAtualize o README.\n</regras-do-projeto>`);
    expect(bloco).toContain("Commits em português.");
    expect(bloco).toContain("Banco local na porta 5433.");
    expect(bloco).toContain(`- revisar (do usuário): Revisa o diff\n  ${doUsuario}`);
    expect(bloco).toContain(`- deploy (do projeto): Publica a versão\n  ${doProjeto}`);
    expect(bloco).toContain(`- docx (sincronizada): Documentos Word\n  ${sincronizada}`);
    expect(bloco).not.toContain("solta");
    expect(bloco).not.toContain("- synced");
    expect(bloco).not.toContain("vazia");
    expect(bloco).not.toContain("Corpo da skill.");
    const ordem = ["Use DDD.", "Atualize o README.", "Commits em português.", "Banco local na porta 5433.", "<skills>"].map(
      (trecho) => bloco.indexOf(trecho),
    );
    expect([...ordem].sort((a, b) => a - b)).toEqual(ordem);
  });

  it("só com as skills sincronizadas, elas aparecem; sem nenhuma skill, a frase das skills não vai", () => {
    const arquivo = skill(path.join(claude, "skills", "synced", "conta-1"), "pdf", "description: PDFs");

    const comSkill = instrucoesDoUsuarioParaMotores(trabalho, { pastaDoClaude: claude });
    expect(comSkill).toContain(`- pdf (sincronizada): PDFs\n  ${arquivo}`);
    expect(comSkill.endsWith(`${FRASE_DAS_INSTRUCOES_DO_USUARIO}\n</instrucoes-do-usuario>`)).toBe(true);

    limparCacheDasInstrucoesDoUsuario();
    rmSync(path.join(claude, "skills"), { recursive: true, force: true });
    gravar(path.join(claude, "CLAUDE.md"), "Só regras.");
    const semSkill = instrucoesDoUsuarioParaMotores(trabalho, { pastaDoClaude: claude });
    expect(semSkill).toContain("Só regras.");
    expect(semSkill).not.toContain("Quando a tarefa combinar com uma skill");
    expect(semSkill.endsWith(`${FRASE_DAS_REGRAS_DO_APP}\n</instrucoes-do-usuario>`)).toBe(true);
  });

  it("as sincronizadas respeitam o limite do bloco", () => {
    for (let indice = 0; indice < 40; indice += 1) {
      skill(path.join(claude, "skills", "synced", "conta-1"), `skill-${indice}`, `description: ${"Descrição longa. ".repeat(30)}`);
    }

    const bloco = instrucoesDoUsuarioParaMotores(trabalho, { pastaDoClaude: claude, limite: 5_000 });

    expect(bloco.length).toBeLessThanOrEqual(5_000);
    expect(bloco).toContain("(sincronizada)");
    expect(bloco).toContain(path.join(claude, "skills", "synced", "<conta>", "<skill>", "SKILL.md"));
  });

  it("o mesmo arquivo por dois caminhos entra uma vez só", () => {
    const pastaDoClaude = path.join(raiz, ".claude");
    gravar(path.join(pastaDoClaude, "CLAUDE.md"), "Regra única.");

    // A pasta de trabalho é a que contém a do Claude: `<trabalho>/.claude/CLAUDE.md` é o global.
    const bloco = instrucoesDoUsuarioParaMotores(raiz, { pastaDoClaude });

    expect(bloco.split("Regra única.")).toHaveLength(2);
    expect(bloco).not.toContain("<regras-do-projeto");
  });

  it("respeita o limite e avisa onde ler o que foi cortado", () => {
    const global = path.join(claude, "CLAUDE.md");
    gravar(global, Array.from({ length: 2_000 }, (_, i) => `Linha ${i} das regras do usuário.`).join("\n"));
    gravar(path.join(trabalho, "CLAUDE.md"), "Regra do projeto.");
    skill(path.join(claude, "skills"), "revisar", "description: Revisa");

    const bloco = instrucoesDoUsuarioParaMotores(trabalho, { pastaDoClaude: claude, limite: 5_000 });

    expect(bloco.length).toBeLessThanOrEqual(5_000);
    expect(bloco).toContain("Linha 0 das regras");
    expect(bloco).not.toContain("Linha 1999");
    expect(bloco).toContain(`leia o restante em ${global}`);
    expect(bloco).toContain(`para ${path.join(trabalho, "CLAUDE.md")}`);
    expect(bloco.endsWith("</instrucoes-do-usuario>")).toBe(true);
  });

  it("usa o cache enquanto a data de modificação não muda", () => {
    const arquivo = path.join(claude, "CLAUDE.md");
    // Uma data em segundos inteiros, que o `utimesSync` reproduz sem perder precisão.
    const data = new Date("2026-01-01T00:00:00Z");
    gravar(arquivo, "Versão A.");
    utimesSync(arquivo, data, data);
    expect(instrucoesDoUsuarioParaMotores(trabalho, { pastaDoClaude: claude })).toContain("Versão A.");

    // Mesmo tamanho e mesma data: vale o que estava no cache.
    gravar(arquivo, "Versão B.");
    utimesSync(arquivo, data, data);
    expect(instrucoesDoUsuarioParaMotores(trabalho, { pastaDoClaude: claude })).toContain("Versão A.");

    utimesSync(arquivo, data, new Date(data.getTime() + 5_000));
    expect(instrucoesDoUsuarioParaMotores(trabalho, { pastaDoClaude: claude })).toContain("Versão B.");
  });

  it("um caminho ilegível é ignorado com aviso, sem derrubar o resto", () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    gravar(path.join(claude, "CLAUDE.md"), "Regra global.");
    // Uma pasta no lugar do arquivo é só ignorada.
    mkdirSync(path.join(trabalho, "CLAUDE.md"));

    expect(instrucoesDoUsuarioParaMotores(trabalho, { pastaDoClaude: claude })).toContain("Regra global.");
    expect(aviso).not.toHaveBeenCalled();

    // Um caminho inválido é um erro real: avisa e segue com o que leu.
    const bloco = instrucoesDoUsuarioParaMotores(`${trabalho}\0inválido`, { pastaDoClaude: claude });
    expect(bloco).toContain("Regra global.");
    expect(aviso).toHaveBeenCalled();
  });

  it("sem pasta informada, respeita CLAUDE_CONFIG_DIR", () => {
    vi.stubEnv("CLAUDE_CONFIG_DIR", claude);
    gravar(path.join(claude, "CLAUDE.md"), "Regra pela variável.");
    try {
      expect(instrucoesDoUsuarioParaMotores(trabalho)).toContain("Regra pela variável.");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
