import { copyFile, mkdir, readFile, rename } from "node:fs/promises";
import path from "node:path";

import { z } from "zod";

import { AgenteAcp, DadosDoAgenteAcp } from "../../agentes/AgenteAcp";
import { RepositorioDeAgentes } from "../../agentes/RepositorioDeAgentes";
import { ehMotor, ehMotorEmbutido } from "../../orquestracao/Motor";
import { gravarAtomicamente } from "./RepositorioDeNotasEmArquivo";

const ARQUIVO = "agentes.json";
/** Para onde vai um arquivo ilegível (ou com agentes ilegíveis), para não se perder no próximo salvar. */
const ARQUIVO_ILEGIVEL = "agentes.ilegivel.json";

const esquemaDoAgente = z.object({
  id: z.string().refine((id) => ehMotor(id) && !ehMotorEmbutido(id)),
  nome: z.string().trim().min(1),
  comando: z.string().trim().min(1),
  argumentos: z.array(z.string()).default([]),
  comoInstalar: z.string().nullable().default(null),
  comoEntrar: z.string().nullable().default(null),
  modeloPronto: z.string().nullable().default(null),
});

const esquemaDoArquivo = z.object({ agentes: z.array(z.unknown()) });

function compararPorNome(a: DadosDoAgenteAcp, b: DadosDoAgenteAcp): number {
  return a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" }) || a.id.localeCompare(b.id);
}

/**
 * Repositório em arquivo único:
 *
 * dados/agentes.json   { "agentes": [ { id, nome, comando, argumentos, comoInstalar, comoEntrar, modeloPronto } ] }
 *
 * Mesmo molde das Preferências: carregado na abertura e mantido em memória
 * (cópias dos dados), com as gravações numa fila. Sem o arquivo, nenhum agente.
 * Um arquivo ilegível é guardado como `agentes.ilegivel.json` e o app segue sem
 * agentes; um agente ilegível (editado à mão) é pulado, com o arquivo original
 * guardado do mesmo jeito, para nada se perder no próximo salvar.
 */
export class RepositorioDeAgentesEmArquivo implements RepositorioDeAgentes {
  private readonly agentes = new Map<string, DadosDoAgenteAcp>();
  private filaDeGravacao: Promise<void> = Promise.resolve();

  private constructor(private readonly pasta: string) {}

  static async abrir(pastaDeDados: string): Promise<RepositorioDeAgentesEmArquivo> {
    const repositorio = new RepositorioDeAgentesEmArquivo(pastaDeDados);
    await mkdir(pastaDeDados, { recursive: true });
    await repositorio.carregar();
    return repositorio;
  }

  todos(): readonly AgenteAcp[] {
    return [...this.agentes.values()].sort(compararPorNome).map((dados) => AgenteAcp.reconstituir(dados));
  }

  buscar(id: string): AgenteAcp | null {
    const dados = this.agentes.get(id);
    return dados === undefined ? null : AgenteAcp.reconstituir(dados);
  }

  salvar(agente: AgenteAcp): Promise<void> {
    const dados = agente.paraDados();
    this.agentes.set(dados.id, dados);
    return this.gravar();
  }

  remover(id: string): Promise<void> {
    if (!this.agentes.delete(id)) {
      return Promise.resolve();
    }
    return this.gravar();
  }

  /** Resolve quando tudo o que foi pedido até agora estiver no disco. */
  async aguardarGravacoes(): Promise<void> {
    await this.filaDeGravacao;
  }

  private gravar(): Promise<void> {
    const conteudo = JSON.stringify({ agentes: [...this.agentes.values()].sort(compararPorNome) }, null, 2);
    const gravacao = this.filaDeGravacao.then(async () => {
      await mkdir(this.pasta, { recursive: true });
      await gravarAtomicamente(path.join(this.pasta, ARQUIVO), conteudo);
    });
    this.filaDeGravacao = gravacao.catch((erro: unknown) => {
      console.error("[agentes] Falha ao gravar os agentes cadastrados no disco:", erro);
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
    let itens: unknown[];
    try {
      itens = esquemaDoArquivo.parse(JSON.parse(conteudo)).agentes;
    } catch (erro) {
      const detalhe = erro instanceof Error ? erro.message : String(erro);
      await rename(caminho, path.join(this.pasta, ARQUIVO_ILEGIVEL)).catch(() => undefined);
      console.warn(`[agentes] "${ARQUIVO}" ilegível (${detalhe}); guardado como "${ARQUIVO_ILEGIVEL}" e substituído por nenhum agente.`);
      return;
    }
    let pulados = 0;
    for (const item of itens) {
      const lido = esquemaDoAgente.safeParse(item);
      if (!lido.success || this.agentes.has(lido.data.id)) {
        pulados += 1;
        continue;
      }
      this.agentes.set(lido.data.id, lido.data);
    }
    if (pulados > 0) {
      await copyFile(caminho, path.join(this.pasta, ARQUIVO_ILEGIVEL)).catch(() => undefined);
      console.warn(`[agentes] ${pulados} agente(s) ilegível(is) ou repetido(s) em "${ARQUIVO}" foram ignorados; o arquivo original ficou em "${ARQUIVO_ILEGIVEL}".`);
    }
  }
}
