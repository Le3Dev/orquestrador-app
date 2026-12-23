import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Credencial } from "../integracoes/tipos";
import { DadosDoVinculo, VinculoDoTelegram } from "./VinculoDoTelegram";

/** Repositório do agregado `VinculoDoTelegram` (há no máximo um) e do token do bot, sempre cifrado. */
export interface RepositorioDoVinculoDoTelegram {
  buscar(): VinculoDoTelegram | null;
  /** O token decifrado; null se não há ou se não deu para decifrar (chave do cofre mudou). */
  lerToken(): string | null;
  /** Sem `token`, mantém o já gravado. */
  salvar(vinculo: VinculoDoTelegram, token?: string): Promise<void>;
  remover(): Promise<void>;
}

/** O que o repositório precisa do cofre (`src/integracoes/cofre.ts`, AES-256-GCM). */
export interface CofreDoToken {
  cifrar(credencial: Credencial): string;
  decifrar(texto: string): Credencial | null;
}

interface ConteudoDoArquivo {
  vinculo: DadosDoVinculo;
  /** `v1.<iv>.<tag>.<dados>`: o token cifrado pelo cofre. */
  token: string;
}

export const ARQUIVO_DO_TELEGRAM = "telegram.json";

/** Grava `telegram.json` na pasta de dados; o token vai cifrado e nunca em claro. */
export class RepositorioDoVinculoEmArquivo implements RepositorioDoVinculoDoTelegram {
  private conteudo: ConteudoDoArquivo | null;
  private gravacoes: Promise<void> = Promise.resolve();

  private constructor(
    private readonly caminho: string,
    private readonly cofre: CofreDoToken,
    conteudo: ConteudoDoArquivo | null,
  ) {
    this.conteudo = conteudo;
  }

  static async abrir(pastaDeDados: string, cofre: CofreDoToken): Promise<RepositorioDoVinculoEmArquivo> {
    const caminho = path.join(pastaDeDados, ARQUIVO_DO_TELEGRAM);
    let conteudo: ConteudoDoArquivo | null = null;
    try {
      const lido = JSON.parse(await readFile(caminho, "utf8")) as Partial<ConteudoDoArquivo>;
      if (typeof lido.token === "string" && typeof lido.vinculo === "object" && lido.vinculo !== null) {
        conteudo = { token: lido.token, vinculo: lido.vinculo };
      }
    } catch (erro) {
      if ((erro as NodeJS.ErrnoException).code !== "ENOENT") {
        console.warn("[telegram] Não foi possível ler o vínculo do Telegram; ele começa vazio:", (erro as Error).message);
      }
    }
    return new RepositorioDoVinculoEmArquivo(caminho, cofre, conteudo);
  }

  buscar(): VinculoDoTelegram | null {
    return this.conteudo === null ? null : VinculoDoTelegram.reconstituir(this.conteudo.vinculo);
  }

  lerToken(): string | null {
    if (this.conteudo === null) return null;
    return this.cofre.decifrar(this.conteudo.token)?.accessToken ?? null;
  }

  async salvar(vinculo: VinculoDoTelegram, token?: string): Promise<void> {
    const cifrado =
      token !== undefined ? this.cofre.cifrar({ accessToken: token, refreshToken: null, expiraEm: null }) : this.conteudo?.token;
    if (cifrado === undefined) {
      throw new Error("O vínculo do Telegram precisa do token do bot na primeira gravação.");
    }
    this.conteudo = { vinculo: structuredClone(vinculo.dados), token: cifrado };
    const texto = JSON.stringify(this.conteudo, null, 2);
    await this.gravar(async () => {
      await mkdir(path.dirname(this.caminho), { recursive: true });
      const temporario = `${this.caminho}.tmp`;
      await writeFile(temporario, texto, { mode: 0o600 });
      await rename(temporario, this.caminho);
    });
  }

  async remover(): Promise<void> {
    this.conteudo = null;
    await this.gravar(() => rm(this.caminho, { force: true }));
  }

  /** Uma gravação por vez, na ordem pedida. */
  private gravar(acao: () => Promise<void>): Promise<void> {
    const proxima = this.gravacoes.then(acao, acao);
    this.gravacoes = proxima.catch(() => undefined);
    return proxima;
  }
}
