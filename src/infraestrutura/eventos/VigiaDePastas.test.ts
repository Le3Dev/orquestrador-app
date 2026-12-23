import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { EventoExterno } from "../../rotinas/EventoExterno";
import { DadosDoGatilho } from "../../rotinas/Gatilho";
import { Rotina } from "../../rotinas/Rotina";
import { DisparoPorEvento } from "../../rotinas/ServicoDeRotinas";
import { ArquivoDaPasta, arquivoIgnorado, LEITOR_DE_PASTAS_DO_SISTEMA, LeitorDePastas, VigiaDePastas } from "./VigiaDePastas";

const PASTA = "C:\\Users\\eu\\Downloads";

class PastaEmMemoria implements LeitorDePastas {
  readonly arquivosPorPasta = new Map<string, ArquivoDaPasta[]>();
  async arquivos(pasta: string): Promise<readonly ArquivoDaPasta[]> {
    const lista = this.arquivosPorPasta.get(pasta);
    if (lista === undefined) throw new Error("ENOENT");
    return lista.map((arquivo) => ({ ...arquivo }));
  }
  por(nome: string, tamanho = 100, modificadoEmMs = 1): void {
    const lista = this.arquivosPorPasta.get(PASTA) ?? [];
    this.arquivosPorPasta.set(PASTA, [...lista.filter((arquivo) => arquivo.nome !== nome), { nome, tamanho, modificadoEmMs }]);
  }
  tirar(nome: string): void {
    this.arquivosPorPasta.set(PASTA, (this.arquivosPorPasta.get(PASTA) ?? []).filter((arquivo) => arquivo.nome !== nome));
  }
}

class ServicoFalso {
  readonly recebidos: { evento: EventoExterno; rotinaId: string | undefined }[] = [];
  ativa: object | null = null;
  constructor(private readonly rotinas: Rotina[]) {}
  listar(): readonly Rotina[] {
    return this.rotinas;
  }
  execucaoAtivaDaRotina(): never | null {
    return this.ativa as never;
  }
  async receberEvento(evento: EventoExterno, rotinaId?: string): Promise<DisparoPorEvento[]> {
    this.recebidos.push({ evento, rotinaId });
    return [];
  }
}

function rotinaDePasta(filtro: Record<string, unknown> = {}): Rotina {
  const gatilho = { tipo: "evento", fonte: "pasta", evento: "arquivo-novo", filtro: { pasta: PASTA, ...filtro } } as DadosDoGatilho;
  return Rotina.criar({
    id: "rot-pasta",
    nome: "Organizar downloads",
    gatilho,
    etapas: [{ tipo: "pedido", orquestradorId: "o1", texto: "Mova para a pasta certa", modo: "execucao" }],
    agora: new Date("2026-12-23T12:00:00Z"),
  });
}

function montar(filtro: Record<string, unknown> = {}) {
  const pasta = new PastaEmMemoria();
  pasta.arquivosPorPasta.set(PASTA, []);
  const servico = new ServicoFalso([rotinaDePasta(filtro)]);
  const vigia = new VigiaDePastas({
    servico,
    temporizador: { agendar: () => () => undefined },
    leitor: pasta,
    agora: () => new Date("2026-12-23T12:00:00Z"),
  });
  const nomes = () => servico.recebidos.map((recebido) => recebido.evento.titulo);
  return { pasta, servico, vigia, nomes };
}

describe("VigiaDePastas", () => {
  it("os arquivos que já estavam na pasta não disparam", async () => {
    const { pasta, vigia, nomes } = montar();
    pasta.por("antigo.pdf");

    await vigia.iniciar();
    await vigia.olhar();
    await vigia.olhar();

    expect(nomes()).toEqual([]);
  });

  it("um arquivo novo dispara uma vez só, depois de parar de mudar, com o caminho no texto", async () => {
    const { pasta, servico, vigia, nomes } = montar();
    await vigia.iniciar();

    pasta.por("boleto.pdf", 10, 1);
    await vigia.olhar(); // visto pela 1ª vez: espera
    pasta.por("boleto.pdf", 20, 2);
    await vigia.olhar(); // ainda crescendo: espera
    expect(nomes()).toEqual([]);
    await vigia.olhar(); // parou: dispara
    await vigia.olhar();
    await vigia.olhar();

    expect(nomes()).toEqual(["boleto.pdf"]);
    expect(servico.recebidos[0]?.rotinaId).toBe("rot-pasta");
    expect(servico.recebidos[0]?.evento.paraDados()).toMatchObject({ fonte: "pasta", tipo: "arquivo-novo" });
    expect(servico.recebidos[0]?.evento.texto).toContain(`Caminho completo: ${path.join(PASTA, "boleto.pdf")}`);
  });

  it("downloads em andamento (.crdownload, .part) e temporários do Office não disparam", async () => {
    const { pasta, vigia, nomes } = montar();
    await vigia.iniciar();

    pasta.por("filme.mp4.crdownload");
    pasta.por("foto.jpg.part");
    pasta.por("~$planilha.xlsx");
    await vigia.olhar();
    await vigia.olhar();
    expect(nomes()).toEqual([]);

    // O navegador termina e renomeia: aí sim.
    pasta.tirar("filme.mp4.crdownload");
    pasta.por("filme.mp4");
    await vigia.olhar();
    await vigia.olhar();
    expect(nomes()).toEqual(["filme.mp4"]);
  });

  it("só as extensões pedidas disparam", async () => {
    const { pasta, vigia, nomes } = montar({ extensoes: ["pdf"] });
    await vigia.iniciar();

    pasta.por("nota.PDF");
    pasta.por("foto.jpg");
    await vigia.olhar();
    await vigia.olhar();

    expect(nomes()).toEqual(["nota.PDF"]);
  });

  it("enquanto a execução anterior roda, o arquivo seguinte espera a vez (não se perde)", async () => {
    const { pasta, servico, vigia, nomes } = montar();
    await vigia.iniciar();
    servico.ativa = {};

    pasta.por("a.pdf");
    await vigia.olhar();
    await vigia.olhar();
    expect(nomes()).toEqual([]);

    servico.ativa = null;
    await vigia.olhar();
    expect(nomes()).toEqual(["a.pdf"]);
  });

  it("pasta que sumiu não derruba a vigia", async () => {
    const { pasta, vigia, nomes } = montar();
    pasta.arquivosPorPasta.delete(PASTA);
    await vigia.iniciar();
    await expect(vigia.olhar()).resolves.toBeUndefined();
    expect(nomes()).toEqual([]);
  });

  it("reconhece os arquivos parciais e temporários pelo nome", () => {
    expect(arquivoIgnorado("x.crdownload")).toBe(true);
    expect(arquivoIgnorado("x.TMP")).toBe(true);
    expect(arquivoIgnorado(".DS_Store")).toBe(true);
    expect(arquivoIgnorado("boleto.pdf")).toBe(false);
  });
});

describe("LEITOR_DE_PASTAS_DO_SISTEMA", () => {
  let pasta: string | null = null;
  afterEach(async () => {
    if (pasta !== null) await rm(pasta, { recursive: true, force: true });
  });

  it("lista só os arquivos de verdade da pasta, sem os parciais", async () => {
    pasta = await mkdtemp(path.join(os.tmpdir(), "vigia-"));
    await writeFile(path.join(pasta, "a.pdf"), "x");
    await writeFile(path.join(pasta, "b.part"), "x");

    const arquivos = await LEITOR_DE_PASTAS_DO_SISTEMA.arquivos(pasta);

    expect(arquivos.map((arquivo) => arquivo.nome)).toEqual(["a.pdf"]);
  });
});
