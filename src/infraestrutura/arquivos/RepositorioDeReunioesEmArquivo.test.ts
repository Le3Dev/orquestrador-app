import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Ata } from "../../reunioes/Ata";
import { Reuniao } from "../../reunioes/Reuniao";
import { PASTA_DAS_REUNIOES, PastaDeAtas, RepositorioDeReunioesEmArquivo } from "./RepositorioDeReunioesEmArquivo";

describe("RepositorioDeReunioesEmArquivo", () => {
  let pasta: string;

  beforeEach(async () => {
    pasta = await mkdtemp(path.join(os.tmpdir(), "reunioes-"));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(pasta, { recursive: true, force: true });
  });

  function reuniaoPronta(id: string, inicio: string): Reuniao {
    const reuniao = Reuniao.iniciar({ id, titulo: `Reunião ${id}`, inicio: new Date(inicio) });
    reuniao.acrescentarFalas([{ origem: "outras", texto: "Olá", inicioMs: 0, fimMs: 500 }]);
    reuniao.encerrar(new Date(Date.parse(inicio) + 60_000));
    reuniao.registrarAta(
      Ata.criar({ resumo: "R", decisoes: [], tarefas: [{ oque: "T" }], emailDeRetorno: { assunto: "A", corpo: "C" } }),
    );
    return reuniao;
  }

  it("grava um arquivo por reunião e reabre igual, mais recentes primeiro", async () => {
    const repositorio = await RepositorioDeReunioesEmArquivo.abrir(pasta);
    const antiga = reuniaoPronta("a1", "2026-12-01T10:00:00.000Z");
    await repositorio.salvar(antiga);
    await repositorio.salvar(Reuniao.iniciar({ id: "b2", inicio: new Date("2026-12-20T10:00:00.000Z") }));
    await repositorio.aguardarGravacoes();

    const reaberto = await RepositorioDeReunioesEmArquivo.abrir(pasta);
    expect(reaberto.todas().map((reuniao) => reuniao.id)).toEqual(["b2", "a1"]);
    expect(reaberto.buscar("a1")?.paraDados()).toEqual(antiga.paraDados());
    const arquivo = JSON.parse(await readFile(path.join(pasta, PASTA_DAS_REUNIOES, "a1.json"), "utf8")) as { situacao: string };
    expect(arquivo.situacao).toBe("pronta");
  });

  it("remove do disco e da memória", async () => {
    const repositorio = await RepositorioDeReunioesEmArquivo.abrir(pasta);
    await repositorio.salvar(reuniaoPronta("a1", "2026-12-01T10:00:00.000Z"));
    await repositorio.remover("a1");
    expect(repositorio.buscar("a1")).toBeNull();
    expect((await RepositorioDeReunioesEmArquivo.abrir(pasta)).todas()).toHaveLength(0);
  });

  it("pula arquivo ilegível sem impedir os outros", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const repositorio = await RepositorioDeReunioesEmArquivo.abrir(pasta);
    await repositorio.salvar(reuniaoPronta("a1", "2026-12-01T10:00:00.000Z"));
    await writeFile(path.join(pasta, PASTA_DAS_REUNIOES, "ruim.json"), "{ não é json", "utf8");
    expect((await RepositorioDeReunioesEmArquivo.abrir(pasta)).todas().map((reuniao) => reuniao.id)).toEqual(["a1"]);
  });

  it("recusa identidades que escapariam da pasta", async () => {
    const repositorio = await RepositorioDeReunioesEmArquivo.abrir(pasta);
    expect(() => repositorio.salvar(Reuniao.iniciar({ id: "../fora", inicio: new Date() }))).toThrow(/inválida/);
  });
});

describe("PastaDeAtas", () => {
  it("cria a pasta, grava o Markdown e recusa nomes com caminho", async () => {
    const pasta = await mkdtemp(path.join(os.tmpdir(), "atas-"));
    try {
      const guarda = new PastaDeAtas(path.join(pasta, "Reuniões"));
      const caminho = await guarda.salvar("2026-12-23 14h05 - Daily.md", "# Daily");
      expect(caminho).toBe(path.join(pasta, "Reuniões", "2026-12-23 14h05 - Daily.md"));
      expect(await readFile(caminho, "utf8")).toBe("# Daily");
      await expect(guarda.salvar("../fora.md", "x")).rejects.toThrow(/inválido/);
    } finally {
      await rm(pasta, { recursive: true, force: true });
    }
  });
});
