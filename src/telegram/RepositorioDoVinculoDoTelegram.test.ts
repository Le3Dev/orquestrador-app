import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { CofreDeTokens } from "../integracoes/cofre";
import { BOT, TOKEN } from "./falsosDoTelegram.test-utils";
import { ARQUIVO_DO_TELEGRAM, RepositorioDoVinculoEmArquivo } from "./RepositorioDoVinculoDoTelegram";
import { VinculoDoTelegram } from "./VinculoDoTelegram";

describe("RepositorioDoVinculoEmArquivo", () => {
  let pasta: string;
  const cofre = new CofreDeTokens(Buffer.alloc(32, 7));

  beforeEach(async () => {
    pasta = await mkdtemp(path.join(os.tmpdir(), "telegram-"));
  });
  afterEach(async () => {
    await rm(pasta, { recursive: true, force: true });
  });

  it("guarda o token cifrado (nunca em claro) e o devolve decifrado ao reabrir", async () => {
    const repositorio = await RepositorioDoVinculoEmArquivo.abrir(pasta, cofre);
    const vinculo = VinculoDoTelegram.novo(BOT, "codigo", new Date());
    vinculo.registrarAtualizacao(10);
    await repositorio.salvar(vinculo, TOKEN);

    const bruto = await readFile(path.join(pasta, ARQUIVO_DO_TELEGRAM), "utf8");
    expect(bruto).not.toContain(TOKEN);
    expect(bruto).not.toContain(TOKEN.split(":")[1] ?? "");
    expect(JSON.parse(bruto)).toMatchObject({ token: expect.stringMatching(/^v1\./) });

    const reaberto = await RepositorioDoVinculoEmArquivo.abrir(pasta, cofre);
    expect(reaberto.lerToken()).toBe(TOKEN);
    expect(reaberto.buscar()?.ultimaAtualizacao).toBe(10);
  });

  it("com outra chave do cofre, o token não é lido", async () => {
    const repositorio = await RepositorioDoVinculoEmArquivo.abrir(pasta, cofre);
    await repositorio.salvar(VinculoDoTelegram.novo(BOT, "codigo", new Date()), TOKEN);
    const outro = await RepositorioDoVinculoEmArquivo.abrir(pasta, new CofreDeTokens(Buffer.alloc(32, 9)));
    expect(outro.lerToken()).toBeNull();
  });

  it("salvar sem token mantém o anterior; remover apaga o arquivo", async () => {
    const repositorio = await RepositorioDoVinculoEmArquivo.abrir(pasta, cofre);
    const vinculo = VinculoDoTelegram.novo(BOT, "codigo", new Date());
    await repositorio.salvar(vinculo, TOKEN);
    vinculo.registrarAtualizacao(3);
    await repositorio.salvar(vinculo);
    expect(repositorio.lerToken()).toBe(TOKEN);
    await repositorio.remover();
    const reaberto = await RepositorioDoVinculoEmArquivo.abrir(pasta, cofre);
    expect(reaberto.buscar()).toBeNull();
    expect(reaberto.lerToken()).toBeNull();
  });
});
