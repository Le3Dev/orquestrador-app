import { mkdir, readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";

import { z } from "zod";

import { ORIGENS_DA_FALA } from "../../reunioes/Fala";
import type { GuardaDeAtas } from "../../reunioes/RedatorDaAta";
import type { RepositorioDeReunioes } from "../../reunioes/RepositorioDeReunioes";
import { DadosDaReuniao, Reuniao, SITUACOES_DA_REUNIAO } from "../../reunioes/Reuniao";
import { gravarAtomicamente } from "./RepositorioDeNotasEmArquivo";

export const PASTA_DAS_REUNIOES = "reunioes";
const EXTENSAO = ".json";

/** Só identidades geradas por nós: nada de "..\" escapando da pasta. */
const IDENTIDADE_VALIDA = /^[A-Za-z0-9_-]{1,100}$/;

const instante = z.iso.datetime({ offset: true });

/** Aqui só se confere a forma do arquivo; as regras são do domínio, ao reconstituir. */
const esquemaDaReuniao = z.object({
  id: z.string().regex(IDENTIDADE_VALIDA),
  titulo: z.string(),
  inicio: instante,
  fim: instante.optional(),
  situacao: z.enum(SITUACOES_DA_REUNIAO),
  falas: z.array(z.object({ origem: z.enum(ORIGENS_DA_FALA), texto: z.string(), inicioMs: z.number(), fimMs: z.number() })),
  ata: z
    .object({
      resumo: z.string(),
      decisoes: z.array(z.string()),
      tarefas: z.array(z.object({ oque: z.string(), quem: z.string().optional(), quando: z.string().optional() })),
      emailDeRetorno: z.object({ assunto: z.string(), corpo: z.string() }),
    })
    .optional(),
  erro: z.string().optional(),
});

function detalheDe(erro: unknown): string {
  return erro instanceof Error ? erro.message : String(erro);
}

/** Tira as chaves com `undefined` que o zod deixa nos opcionais (exactOptionalPropertyTypes). */
function semIndefinidos<T extends object>(objeto: T): T {
  return JSON.parse(JSON.stringify(objeto)) as T;
}

/**
 * Repositório em arquivos, um por reunião, na pasta de dados do app (nunca
 * na nuvem): dados/reunioes/<id>.json. Tudo é carregado na abertura e mantido
 * em memória como cópia dos dados; o disco recebe as gravações numa fila por
 * reunião, na ordem pedida.
 */
export class RepositorioDeReunioesEmArquivo implements RepositorioDeReunioes {
  private readonly reunioes = new Map<string, DadosDaReuniao>();
  private readonly filasDeGravacao = new Map<string, Promise<void>>();

  private constructor(private readonly pasta: string) {}

  static async abrir(pastaDeDados: string): Promise<RepositorioDeReunioesEmArquivo> {
    const repositorio = new RepositorioDeReunioesEmArquivo(path.join(pastaDeDados, PASTA_DAS_REUNIOES));
    await mkdir(repositorio.pasta, { recursive: true });
    const entradas = await readdir(repositorio.pasta, { withFileTypes: true });
    for (const entrada of entradas) {
      if (entrada.isFile() && entrada.name.endsWith(EXTENSAO)) {
        await repositorio.carregar(entrada.name);
      }
    }
    return repositorio;
  }

  todas(): readonly Reuniao[] {
    return [...this.reunioes.values()]
      .sort((a, b) => Date.parse(b.inicio) - Date.parse(a.inicio) || b.id.localeCompare(a.id))
      .map((dados) => Reuniao.reconstituir(dados));
  }

  buscar(id: string): Reuniao | null {
    const dados = this.reunioes.get(id);
    return dados === undefined ? null : Reuniao.reconstituir(dados);
  }

  salvar(reuniao: Reuniao): Promise<void> {
    const dados = reuniao.paraDados();
    const caminho = this.caminhoDa(dados.id);
    this.reunioes.set(dados.id, dados);
    const conteudo = JSON.stringify(dados, null, 2);
    return this.enfileirar(dados.id, async () => {
      await mkdir(this.pasta, { recursive: true });
      await gravarAtomicamente(caminho, conteudo);
    });
  }

  remover(id: string): Promise<void> {
    const caminho = this.caminhoDa(id);
    this.reunioes.delete(id);
    return this.enfileirar(id, async () => {
      await rm(caminho, { force: true });
    });
  }

  async aguardarGravacoes(): Promise<void> {
    await Promise.all(this.filasDeGravacao.values());
  }

  private enfileirar(id: string, tarefa: () => Promise<void>): Promise<void> {
    const anterior = this.filasDeGravacao.get(id) ?? Promise.resolve();
    const gravacao = anterior.then(tarefa);
    const cauda = gravacao.catch((erro: unknown) => {
      console.error(`[reunioes] Falha ao gravar a reunião "${id}" no disco:`, erro);
    });
    this.filasDeGravacao.set(id, cauda);
    void cauda.then(() => {
      if (this.filasDeGravacao.get(id) === cauda) {
        this.filasDeGravacao.delete(id);
      }
    });
    return gravacao;
  }

  private caminhoDa(id: string): string {
    if (!IDENTIDADE_VALIDA.test(id)) {
      throw new Error(`Identidade de reunião inválida: "${id}".`);
    }
    return path.join(this.pasta, `${id}${EXTENSAO}`);
  }

  /** Um arquivo ilegível é pulado (e mantido), para não impedir que as outras reuniões abram. */
  private async carregar(arquivo: string): Promise<void> {
    try {
      const conteudo = await readFile(path.join(this.pasta, arquivo), "utf8");
      const dados = semIndefinidos(esquemaDaReuniao.parse(JSON.parse(conteudo)) as DadosDaReuniao);
      if (`${dados.id}${EXTENSAO}` !== arquivo) {
        throw new Error(`o arquivo guarda a reunião "${dados.id}".`);
      }
      this.reunioes.set(dados.id, Reuniao.reconstituir(dados).paraDados());
    } catch (erro) {
      console.warn(`[reunioes] Arquivo "${arquivo}" ignorado: não foi possível ler a reunião (${detalheDe(erro)}).`);
    }
  }
}

/** Grava as atas legíveis numa pasta da pessoa (por padrão, Documentos/Reuniões). */
export class PastaDeAtas implements GuardaDeAtas {
  constructor(private readonly pasta: string) {}

  async salvar(nomeDoArquivo: string, conteudo: string): Promise<string> {
    if (nomeDoArquivo !== path.basename(nomeDoArquivo) || nomeDoArquivo.startsWith(".")) {
      throw new Error(`Nome de arquivo inválido: "${nomeDoArquivo}".`);
    }
    await mkdir(this.pasta, { recursive: true });
    const caminho = path.join(this.pasta, nomeDoArquivo);
    await gravarAtomicamente(caminho, conteudo);
    return caminho;
  }
}
