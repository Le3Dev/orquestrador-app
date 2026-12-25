import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import { PreferenciasDoCelular, PREFERENCIAS_PADRAO, preferenciasGravadas } from "./PreferenciasDoCelular";
import {
  chaveValida,
  ParDeChaves,
  parDeChavesDaChaveSecreta,
  PLATAFORMAS_DO_CELULAR,
  PlataformaDoCelular,
} from "./protocolo";

/** Um celular pareado com este computador. A chave pública decifra o que ele manda. */
export interface CelularPareado {
  readonly id: string;
  readonly nomeDoAparelho: string;
  readonly plataforma: PlataformaDoCelular;
  /** 32 bytes em base64. */
  readonly chavePublica: string;
  readonly criadoEm: string;
  readonly ultimoAcessoEm: string | null;
}

/** Tudo o que o controle pelo celular guarda no computador. */
export interface DadosDoCelular {
  /** O par de chaves do computador, gerado uma única vez; `null` antes do primeiro pareamento. */
  readonly chaves: ParDeChaves | null;
  readonly celulares: readonly CelularPareado[];
  readonly preferencias: PreferenciasDoCelular;
}

export const DADOS_INICIAIS_DO_CELULAR: DadosDoCelular = Object.freeze({
  chaves: null,
  celulares: [],
  preferencias: PREFERENCIAS_PADRAO,
});

/** Porta do repositório: os dados ficam em memória e cada `salvar` os grava. */
export interface RepositorioDoCelular {
  ler(): DadosDoCelular;
  salvar(dados: DadosDoCelular): Promise<void>;
}

/** Cifra simétrica do cofre do app (a chave secreta do computador nunca vai ao disco em claro). */
export interface CifraDoCofre {
  cifrar(texto: string): string;
  /** `null` se o texto foi adulterado ou a chave do cofre mudou. */
  decifrar(texto: string): string | null;
}

/** Repositório em memória, para os testes. */
export class RepositorioDoCelularEmMemoria implements RepositorioDoCelular {
  constructor(private dados: DadosDoCelular = DADOS_INICIAIS_DO_CELULAR) {}

  ler(): DadosDoCelular {
    return this.dados;
  }

  async salvar(dados: DadosDoCelular): Promise<void> {
    this.dados = dados;
  }
}

const NOME_DO_ARQUIVO = "celular.json";
const VERSAO_DO_ARQUIVO = 1;

interface ArquivoDoCelular {
  versao: number;
  chavePublica: string | null;
  chaveSecretaCifrada: string | null;
  celulares: CelularPareado[];
  preferencias: PreferenciasDoCelular;
}

function texto(valor: unknown): valor is string {
  return typeof valor === "string" && valor !== "";
}

function celularGravado(valor: unknown): CelularPareado | null {
  if (typeof valor !== "object" || valor === null) return null;
  const c = valor as Record<string, unknown>;
  if (
    !texto(c.id) ||
    !texto(c.nomeDoAparelho) ||
    !PLATAFORMAS_DO_CELULAR.includes(c.plataforma as PlataformaDoCelular) ||
    !texto(c.chavePublica) ||
    !chaveValida(c.chavePublica) ||
    !texto(c.criadoEm)
  ) {
    return null;
  }
  return Object.freeze({
    id: c.id,
    nomeDoAparelho: c.nomeDoAparelho,
    plataforma: c.plataforma as PlataformaDoCelular,
    chavePublica: c.chavePublica,
    criadoEm: c.criadoEm,
    ultimoAcessoEm: texto(c.ultimoAcessoEm) ? c.ultimoAcessoEm : null,
  });
}

/**
 * Grava `celular.json` na pasta de dados: o par de chaves do computador (a
 * secreta cifrada pelo cofre do app), os celulares pareados e as preferências.
 * Se a chave secreta não decifrar (o cofre mudou), as chaves e os celulares são
 * descartados: os celulares precisam parear de novo, pois não teriam como ler
 * o que um par novo cifrasse.
 */
export class RepositorioDoCelularEmArquivo implements RepositorioDoCelular {
  private constructor(
    private readonly caminho: string,
    private readonly cofre: CifraDoCofre,
    private dados: DadosDoCelular,
  ) {}

  static async abrir(pastaDeDados: string, cofre: CifraDoCofre): Promise<RepositorioDoCelularEmArquivo> {
    const caminho = path.join(pastaDeDados, NOME_DO_ARQUIVO);
    let bruto: unknown;
    try {
      bruto = JSON.parse(await readFile(caminho, "utf8"));
    } catch (erro) {
      if ((erro as NodeJS.ErrnoException).code !== "ENOENT") {
        console.warn("[celular] Não foi possível ler celular.json; o controle pelo celular começa do zero:", erro);
      }
      return new RepositorioDoCelularEmArquivo(caminho, cofre, DADOS_INICIAIS_DO_CELULAR);
    }
    return new RepositorioDoCelularEmArquivo(caminho, cofre, RepositorioDoCelularEmArquivo.lerArquivo(bruto, cofre));
  }

  private static lerArquivo(bruto: unknown, cofre: CifraDoCofre): DadosDoCelular {
    const arquivo = (typeof bruto === "object" && bruto !== null ? bruto : {}) as Partial<Record<keyof ArquivoDoCelular, unknown>>;
    const preferencias = preferenciasGravadas(arquivo.preferencias);
    const secreta = texto(arquivo.chaveSecretaCifrada) ? cofre.decifrar(arquivo.chaveSecretaCifrada) : null;
    const chaves = secreta === null ? null : parDeChavesDaChaveSecreta(secreta);
    if (chaves === null || chaves.chavePublica !== arquivo.chavePublica) {
      if (texto(arquivo.chaveSecretaCifrada)) {
        console.warn("[celular] A chave do computador não pôde ser lida (o cofre mudou): pareie os celulares de novo.");
      }
      return Object.freeze({ chaves: null, celulares: [], preferencias });
    }
    const lista = Array.isArray(arquivo.celulares) ? arquivo.celulares : [];
    const celulares = lista.map(celularGravado).filter((c): c is CelularPareado => c !== null);
    return Object.freeze({ chaves, celulares, preferencias });
  }

  ler(): DadosDoCelular {
    return this.dados;
  }

  async salvar(dados: DadosDoCelular): Promise<void> {
    const arquivo: ArquivoDoCelular = {
      versao: VERSAO_DO_ARQUIVO,
      chavePublica: dados.chaves?.chavePublica ?? null,
      chaveSecretaCifrada: dados.chaves === null ? null : this.cofre.cifrar(dados.chaves.chaveSecreta),
      celulares: [...dados.celulares],
      preferencias: dados.preferencias,
    };
    // Grava num temporário e troca: uma queda no meio não deixa o arquivo pela metade.
    const temporario = `${this.caminho}.tmp`;
    await mkdir(path.dirname(this.caminho), { recursive: true });
    await writeFile(temporario, JSON.stringify(arquivo, null, 2), { mode: 0o600 });
    await rename(temporario, this.caminho);
    await chmod(this.caminho, 0o600).catch(() => undefined);
    this.dados = dados;
  }
}
