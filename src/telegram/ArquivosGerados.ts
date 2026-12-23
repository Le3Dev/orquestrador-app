import { readdir, stat } from "node:fs/promises";
import path from "node:path";

/** O instante a partir do qual um arquivo conta como "gerado pelo pedido". */
export interface MarcaDosArquivos {
  orquestradorId: string;
  inicioEmMs: number;
}

/** Porta: os arquivos que o Assistente criou ou alterou durante um pedido. */
export interface ArquivosGerados {
  marcar(orquestradorId: string): Promise<MarcaDosArquivos>;
  /** Caminhos absolutos, do mais recente ao mais antigo. */
  novosDesde(marca: MarcaDosArquivos): Promise<readonly string[]>;
}

export interface PastaObservada {
  caminho: string;
  /** Quantos níveis de subpasta olhar (0: só a própria pasta). */
  profundidade: number;
}

/** No celular, mais que isso é ruído: o resto fica na pasta. */
export const ARQUIVOS_MAXIMOS_POR_PEDIDO = 10;

/** Temporários do Office, do sistema e pastas que nunca são "entregas". */
const IGNORADOS = /^(~\$|\.|desktop\.ini$|thumbs\.db$)|\.(tmp|lock|crdownload|part)$/i;
const PASTAS_IGNORADAS = new Set(["node_modules", ".git"]);

/** Procura, nas pastas do Assistente (artefatos e pasta de trabalho), os arquivos modificados desde a marca. */
export class ArquivosGeradosEmPastas implements ArquivosGerados {
  constructor(
    private readonly pastasDo: (orquestradorId: string) => Promise<readonly PastaObservada[]>,
    private readonly agora: () => number = () => Date.now(),
  ) {}

  async marcar(orquestradorId: string): Promise<MarcaDosArquivos> {
    return { orquestradorId, inicioEmMs: this.agora() };
  }

  async novosDesde(marca: MarcaDosArquivos): Promise<readonly string[]> {
    const achados = new Map<string, number>();
    for (const pasta of await this.pastasDo(marca.orquestradorId)) {
      await this.varrer(pasta.caminho, pasta.profundidade, marca.inicioEmMs, achados);
    }
    return [...achados.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, ARQUIVOS_MAXIMOS_POR_PEDIDO)
      .map(([caminho]) => caminho);
  }

  private async varrer(pasta: string, profundidade: number, desde: number, achados: Map<string, number>): Promise<void> {
    let entradas;
    try {
      entradas = await readdir(pasta, { withFileTypes: true });
    } catch {
      return; // A pasta ainda não existe (nenhum artefato) ou não dá para ler: nada a entregar dali.
    }
    for (const entrada of entradas) {
      if (IGNORADOS.test(entrada.name)) continue;
      const caminho = path.join(pasta, entrada.name);
      if (entrada.isDirectory()) {
        if (profundidade > 0 && !PASTAS_IGNORADAS.has(entrada.name)) {
          await this.varrer(caminho, profundidade - 1, desde, achados);
        }
        continue;
      }
      if (!entrada.isFile()) continue;
      try {
        const info = await stat(caminho);
        if (info.mtimeMs >= desde) achados.set(path.resolve(caminho), info.mtimeMs);
      } catch {
        // Apagado entre a listagem e o stat.
      }
    }
  }
}
