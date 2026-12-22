import { mkdir, readFile, rename } from "node:fs/promises";
import path from "node:path";

import {
  ConfiguracaoDoComandoPorVoz,
  RepositorioDaConfiguracaoDoComandoPorVoz,
} from "../../voz/ConfiguracaoDoComandoPorVoz";
import { gravarAtomicamente } from "./RepositorioDeNotasEmArquivo";

const ARQUIVO = "comando-por-voz.json";
/** Para onde vai um arquivo ilegível, para não ser sobrescrito no próximo salvar. */
const ARQUIVO_ILEGIVEL = "comando-por-voz.ilegivel.json";

/**
 * Repositório em arquivo único: dados/comando-por-voz.json. Carregado na
 * abertura e mantido em memória; sem o arquivo vale a configuração padrão. As
 * gravações vão numa fila, na ordem pedida.
 */
export class RepositorioDaConfiguracaoDoComandoPorVozEmArquivo implements RepositorioDaConfiguracaoDoComandoPorVoz {
  private configuracao = ConfiguracaoDoComandoPorVoz.padrao();
  private filaDeGravacao: Promise<void> = Promise.resolve();

  private constructor(private readonly pasta: string) {}

  static async abrir(pastaDeDados: string): Promise<RepositorioDaConfiguracaoDoComandoPorVozEmArquivo> {
    const repositorio = new RepositorioDaConfiguracaoDoComandoPorVozEmArquivo(pastaDeDados);
    await mkdir(pastaDeDados, { recursive: true });
    await repositorio.carregar();
    return repositorio;
  }

  atual(): ConfiguracaoDoComandoPorVoz {
    return this.configuracao;
  }

  salvar(configuracao: ConfiguracaoDoComandoPorVoz): Promise<void> {
    this.configuracao = configuracao;
    const conteudo = JSON.stringify(configuracao.paraDados(), null, 2);
    const gravacao = this.filaDeGravacao.then(async () => {
      await mkdir(this.pasta, { recursive: true });
      await gravarAtomicamente(path.join(this.pasta, ARQUIVO), conteudo);
    });
    this.filaDeGravacao = gravacao.catch((erro: unknown) => {
      console.error("[voz] Falha ao gravar a configuração do comando por voz:", erro);
    });
    return gravacao;
  }

  private async carregar(): Promise<void> {
    const caminho = path.join(this.pasta, ARQUIVO);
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
      const dados: unknown = JSON.parse(conteudo);
      this.configuracao = ConfiguracaoDoComandoPorVoz.de(dados !== null && typeof dados === "object" ? dados : {});
    } catch (erro) {
      const detalhe = erro instanceof Error ? erro.message : String(erro);
      await rename(caminho, path.join(this.pasta, ARQUIVO_ILEGIVEL)).catch(() => undefined);
      console.warn(`[voz] "${ARQUIVO}" ilegível (${detalhe}); guardado como "${ARQUIVO_ILEGIVEL}" e substituído pelo padrão.`);
    }
  }
}
