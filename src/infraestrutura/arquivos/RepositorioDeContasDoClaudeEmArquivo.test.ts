import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RepositorioDeContasDoClaudeEmArquivo } from "./RepositorioDeContasDoClaudeEmArquivo";

describe("RepositorioDeContasDoClaudeEmArquivo", () => {
  let dados: string;

  beforeEach(async () => {
    dados = await mkdtemp(path.join(tmpdir(), "repo-contas-"));
  });

  afterEach(async () => {
    await rm(dados, { recursive: true, force: true });
  });

  it("dá a cada conta a própria pasta de configuração sob a pasta de dados", async () => {
    const repositorio = await RepositorioDeContasDoClaudeEmArquivo.abrir(dados);
    expect(repositorio.pastaDeConfiguracao("principal")).toBe(path.join(dados, "contas-do-claude", "principal"));
    expect(repositorio.pastaDeConfiguracao("secundaria")).toBe(path.join(dados, "contas-do-claude", "secundaria"));
  });

  it("guarda até quando a conta está esgotada e sobrevive a um reinício", async () => {
    const repositorio = await RepositorioDeContasDoClaudeEmArquivo.abrir(dados);
    await repositorio.registrarEsgotada("principal", "2026-12-04T18:00:00.000Z");
    expect(repositorio.esgotadaAte("principal")).toBe("2026-12-04T18:00:00.000Z");
    expect(repositorio.esgotadaAte("secundaria")).toBeNull();

    const reaberto = await RepositorioDeContasDoClaudeEmArquivo.abrir(dados);
    expect(reaberto.esgotadaAte("principal")).toBe("2026-12-04T18:00:00.000Z");

    await reaberto.limparEsgotada("principal");
    expect(reaberto.esgotadaAte("principal")).toBeNull();
    const gravado = await readFile(path.join(dados, "contas-do-claude", "estado.json"), "utf8");
    expect(JSON.parse(gravado)).toEqual({});
  });

  it("arquivo ilegível é guardado à parte e o estado começa vazio", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await RepositorioDeContasDoClaudeEmArquivo.abrir(dados);
    await writeFile(path.join(dados, "contas-do-claude", "estado.json"), "{ não é json", "utf8");

    const repositorio = await RepositorioDeContasDoClaudeEmArquivo.abrir(dados);
    expect(repositorio.esgotadaAte("principal")).toBeNull();
    expect(await readFile(path.join(dados, "contas-do-claude", "estado.ilegivel.json"), "utf8")).toBe("{ não é json");
  });
});
