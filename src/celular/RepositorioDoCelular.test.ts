import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { PREFERENCIAS_PADRAO } from "./PreferenciasDoCelular";
import { gerarParDeChaves } from "./protocolo";
import { CifraDoCofre, RepositorioDoCelularEmArquivo } from "./RepositorioDoCelular";

/** Cofre de teste: "cifra" com um prefixo e só decifra com o mesmo prefixo. */
function cofre(prefixo: string): CifraDoCofre {
  return {
    cifrar: (texto) => `${prefixo}:${Buffer.from(texto).toString("base64")}`,
    decifrar: (texto) => (texto.startsWith(`${prefixo}:`) ? Buffer.from(texto.slice(prefixo.length + 1), "base64").toString() : null),
  };
}

describe("RepositorioDoCelularEmArquivo", () => {
  let pasta: string;

  afterEach(async () => {
    await rm(pasta, { recursive: true, force: true });
  });

  it("começa vazio, grava a chave secreta cifrada e lê de volta", async () => {
    pasta = await mkdtemp(path.join(os.tmpdir(), "celular-"));
    const repositorio = await RepositorioDoCelularEmArquivo.abrir(pasta, cofre("k1"));
    expect(repositorio.ler()).toEqual({ chaves: null, celulares: [], preferencias: PREFERENCIAS_PADRAO });

    const chaves = gerarParDeChaves();
    const celular = {
      id: "cel-1",
      nomeDoAparelho: "Pixel",
      plataforma: "android" as const,
      chavePublica: gerarParDeChaves().chavePublica,
      criadoEm: "2026-12-23T12:00:00.000Z",
      ultimoAcessoEm: null,
    };
    await repositorio.salvar({ chaves, celulares: [celular], preferencias: { ...PREFERENCIAS_PADRAO, avisarSempre: true } });

    const noDisco = await readFile(path.join(pasta, "celular.json"), "utf8");
    expect(noDisco).not.toContain(chaves.chaveSecreta);
    const reaberto = await RepositorioDoCelularEmArquivo.abrir(pasta, cofre("k1"));
    expect(reaberto.ler()).toEqual({ chaves, celulares: [celular], preferencias: { ...PREFERENCIAS_PADRAO, avisarSempre: true } });
  });

  it("com o cofre trocado, descarta as chaves e os celulares (precisam parear de novo) e mantém as preferências", async () => {
    pasta = await mkdtemp(path.join(os.tmpdir(), "celular-"));
    const repositorio = await RepositorioDoCelularEmArquivo.abrir(pasta, cofre("k1"));
    await repositorio.salvar({
      chaves: gerarParDeChaves(),
      celulares: [
        { id: "cel-1", nomeDoAparelho: "Pixel", plataforma: "android", chavePublica: gerarParDeChaves().chavePublica, criadoEm: "x", ultimoAcessoEm: null },
      ],
      preferencias: { ...PREFERENCIAS_PADRAO, longeAposMinutos: 15 },
    });
    const outro = await RepositorioDoCelularEmArquivo.abrir(pasta, cofre("k2"));
    expect(outro.ler()).toEqual({ chaves: null, celulares: [], preferencias: { ...PREFERENCIAS_PADRAO, longeAposMinutos: 15 } });
  });
});
