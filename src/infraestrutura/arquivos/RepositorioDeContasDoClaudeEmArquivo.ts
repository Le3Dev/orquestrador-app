import { mkdir, readFile, rename } from "node:fs/promises";
import path from "node:path";

import { CONTAS_DO_CLAUDE, ContaDoClaude } from "../../contas-do-claude/ContaDoClaude";
import { RepositorioDeContasDoClaude } from "../../contas-do-claude/ServicoDeContasDoClaude";
import { gravarAtomicamente } from "./RepositorioDeNotasEmArquivo";

export const PASTA_DAS_CONTAS_DO_CLAUDE = "contas-do-claude";
const ARQUIVO = "estado.json";
const ARQUIVO_ILEGIVEL = "estado.ilegivel.json";

type EstadoGravado = Partial<Record<ContaDoClaude, { esgotadaAte: string }>>;

/**
 * Repositório das contas do Claude em disco:
 *
 * dados/contas-do-claude/principal/   (CLAUDE_CONFIG_DIR da conta principal)
 * dados/contas-do-claude/secundaria/  (CLAUDE_CONFIG_DIR da conta secundária)
 * dados/contas-do-claude/estado.json  (até quando cada conta está esgotada)
 *
 * O login em si fica dentro da pasta de cada conta, escrito pelo próprio
 * `claude`: este arquivo nunca guarda token, só horários de renovação do limite.
 * O estado é carregado na abertura e mantido em memória; as gravações seguem numa fila.
 */
export class RepositorioDeContasDoClaudeEmArquivo implements RepositorioDeContasDoClaude {
  private estado: EstadoGravado = {};
  private filaDeGravacao: Promise<void> = Promise.resolve();

  private constructor(private readonly pastaDasContas: string) {}

  static async abrir(pastaDeDados: string): Promise<RepositorioDeContasDoClaudeEmArquivo> {
    const repositorio = new RepositorioDeContasDoClaudeEmArquivo(path.join(pastaDeDados, PASTA_DAS_CONTAS_DO_CLAUDE));
    await mkdir(repositorio.pastaDasContas, { recursive: true });
    await repositorio.carregar();
    return repositorio;
  }

  pastaDeConfiguracao(conta: ContaDoClaude): string {
    return path.join(this.pastaDasContas, conta);
  }

  esgotadaAte(conta: ContaDoClaude): string | null {
    return this.estado[conta]?.esgotadaAte ?? null;
  }

  registrarEsgotada(conta: ContaDoClaude, ate: string): Promise<void> {
    this.estado = { ...this.estado, [conta]: { esgotadaAte: ate } };
    return this.gravar();
  }

  limparEsgotada(conta: ContaDoClaude): Promise<void> {
    const { [conta]: _removida, ...restante } = this.estado;
    this.estado = restante;
    return this.gravar();
  }

  private gravar(): Promise<void> {
    const conteudo = JSON.stringify(this.estado, null, 2);
    const gravacao = this.filaDeGravacao.then(async () => {
      await mkdir(this.pastaDasContas, { recursive: true });
      await gravarAtomicamente(path.join(this.pastaDasContas, ARQUIVO), conteudo);
    });
    this.filaDeGravacao = gravacao.catch((erro: unknown) => {
      console.error("[contas-do-claude] Falha ao gravar o estado das contas:", erro);
    });
    return gravacao;
  }

  private async carregar(): Promise<void> {
    const caminho = path.join(this.pastaDasContas, ARQUIVO);
    let conteudo: string;
    try {
      conteudo = await readFile(caminho, "utf8");
    } catch (erro) {
      if ((erro as NodeJS.ErrnoException).code === "ENOENT") {
        return;
      }
      throw erro;
    }
    try {
      const lido: unknown = JSON.parse(conteudo);
      if (typeof lido !== "object" || lido === null) {
        throw new Error("o conteúdo não é um objeto");
      }
      const estado: EstadoGravado = {};
      for (const conta of CONTAS_DO_CLAUDE) {
        const ate = (lido as Record<string, { esgotadaAte?: unknown } | undefined>)[conta]?.esgotadaAte;
        if (typeof ate === "string" && !Number.isNaN(Date.parse(ate))) {
          estado[conta] = { esgotadaAte: ate };
        }
      }
      this.estado = estado;
    } catch (erro) {
      const detalhe = erro instanceof Error ? erro.message : String(erro);
      await rename(caminho, path.join(this.pastaDasContas, ARQUIVO_ILEGIVEL)).catch(() => undefined);
      console.warn(
        `[contas-do-claude] "${ARQUIVO}" ilegível (${detalhe}); guardado como "${ARQUIVO_ILEGIVEL}" e substituído por um estado vazio.`,
      );
    }
  }
}
