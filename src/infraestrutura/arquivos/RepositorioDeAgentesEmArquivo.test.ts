import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AgenteAcp } from "../../agentes/AgenteAcp";
import { RepositorioDeAgentesEmArquivo } from "./RepositorioDeAgentesEmArquivo";

const QWEN = AgenteAcp.cadastrar({
  nome: "Qwen Code",
  comando: "qwen",
  argumentos: ["--acp"],
  comoInstalar: "npm install -g @qwen-code/qwen-code",
  comoEntrar: "qwen",
  modeloPronto: "qwen-code",
});
const OPENCODE = AgenteAcp.cadastrar({ nome: "OpenCode", comando: "opencode", argumentos: ["acp"] });

describe("RepositorioDeAgentesEmArquivo", () => {
  let pasta: string;

  beforeEach(async () => {
    pasta = await mkdtemp(path.join(tmpdir(), "agentes-"));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(pasta, { recursive: true, force: true });
  });

  it("sem o arquivo, não há agentes", async () => {
    const repositorio = await RepositorioDeAgentesEmArquivo.abrir(pasta);

    expect(repositorio.todos()).toEqual([]);
    expect(repositorio.buscar("qwen-code")).toBeNull();
  });

  it("grava em dados/agentes.json e reabre igual, por nome", async () => {
    const repositorio = await RepositorioDeAgentesEmArquivo.abrir(pasta);
    await repositorio.salvar(QWEN);
    await repositorio.salvar(OPENCODE);
    await repositorio.aguardarGravacoes();

    const gravado = JSON.parse(await readFile(path.join(pasta, "agentes.json"), "utf8")) as { agentes: unknown[] };
    const reaberto = await RepositorioDeAgentesEmArquivo.abrir(pasta);

    expect(gravado.agentes).toEqual([OPENCODE.paraDados(), QWEN.paraDados()]);
    expect(reaberto.todos().map((agente) => agente.paraDados())).toEqual([OPENCODE.paraDados(), QWEN.paraDados()]);
    expect(reaberto.buscar("qwen-code")?.paraDados()).toEqual(QWEN.paraDados());
  });

  it("guarda cópias: mexer no que foi devolvido não muda o repositório", async () => {
    const repositorio = await RepositorioDeAgentesEmArquivo.abrir(pasta);
    await repositorio.salvar(QWEN);

    repositorio.buscar("qwen-code")?.paraDados().argumentos.push("--yolo");

    expect(repositorio.buscar("qwen-code")?.argumentos).toEqual(["--acp"]);
  });

  it("edita e remove, e o disco acompanha", async () => {
    const repositorio = await RepositorioDeAgentesEmArquivo.abrir(pasta);
    await repositorio.salvar(QWEN);
    await repositorio.salvar(OPENCODE);
    await repositorio.salvar(QWEN.editar({ nome: "Qwen", comando: "/opt/qwen", argumentos: ["--acp"] }));
    await repositorio.remover("opencode");
    await repositorio.remover("nao-existe");
    await repositorio.aguardarGravacoes();

    const reaberto = await RepositorioDeAgentesEmArquivo.abrir(pasta);

    expect(reaberto.todos().map((agente) => [agente.id, agente.nome, agente.comando])).toEqual([["qwen-code", "Qwen", "/opt/qwen"]]);
  });

  it("um arquivo ilegível é guardado à parte e o app segue sem agentes", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await writeFile(path.join(pasta, "agentes.json"), "{ não é json", "utf8");

    const repositorio = await RepositorioDeAgentesEmArquivo.abrir(pasta);

    expect(repositorio.todos()).toEqual([]);
    expect(existsSync(path.join(pasta, "agentes.ilegivel.json"))).toBe(true);
  });

  it("pula o agente ilegível, repetido ou com o id de um embutido, e guarda o original à parte", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await writeFile(
      path.join(pasta, "agentes.json"),
      JSON.stringify({
        agentes: [
          QWEN.paraDados(),
          { ...QWEN.paraDados(), nome: "Repetido" },
          { ...OPENCODE.paraDados(), id: "codex" },
          { ...OPENCODE.paraDados(), id: "Id Inválido" },
          { id: "sem-comando", nome: "Sem comando" },
          // Campos opcionais ausentes valem os padrões.
          { id: "minimo", nome: "Mínimo", comando: "minimo" },
        ],
      }),
      "utf8",
    );

    const repositorio = await RepositorioDeAgentesEmArquivo.abrir(pasta);

    expect(repositorio.todos().map((agente) => agente.paraDados())).toEqual([
      { id: "minimo", nome: "Mínimo", comando: "minimo", argumentos: [], comoInstalar: null, comoEntrar: null, modeloPronto: null },
      QWEN.paraDados(),
    ]);
    expect(existsSync(path.join(pasta, "agentes.ilegivel.json"))).toBe(true);
  });
});
