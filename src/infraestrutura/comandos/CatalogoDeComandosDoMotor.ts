import { readdir, realpath } from "node:fs/promises";
import path from "node:path";

import {
  ComandoDescoberto,
  ComandoDoPrompt,
  ComandosDoInit,
  listaDoClaude,
  listaDoCodex,
} from "../../orquestracao/ComandosDoMotor";
import { FonteDeComandos } from "../../orquestracao/ServicoDeComandos";
import {
  cortar,
  ehPastaReal,
  estaDentro,
  LeitorDeSkills,
  LIMITE_DE_SKILLS_POR_PASTA,
  lerComeco,
  lerFrontmatter,
} from "../../skills/LeitorDeSkills";

/** Uma skill do Codex como o `skills/list` a devolve (só o que a lista usa). */
export interface SkillListadaDoCodex {
  nome: string;
  descricao: string;
}

/** Quanto vale a lista de skills do Codex guardada por pasta, antes de abrir outro processo para relê-la. */
export const VALIDADE_DAS_SKILLS_DO_CODEX_MS = 10 * 60_000;
/** Depois de uma falha ao listar, quanto esperar antes de tentar de novo. */
export const ESPERA_APOS_FALHA_DAS_SKILLS_DO_CODEX_MS = 60_000;

export interface OpcoesDoCatalogoDeComandos {
  /** Pasta de configuração do Claude Code (`~/.claude`): os comandos personalizados do usuário. */
  pastaDoClaude: string;
  leitorDeSkills: Pick<LeitorDeSkills, "listar">;
  /** Abre um `codex app-server` e chama `skills/list` em `cwd`. Só é chamada quando o cache venceu. */
  listarSkillsDoCodex: (cwd: string) => Promise<readonly SkillListadaDoCodex[]>;
  /** A pasta do projeto de um Orquestrador, para o `init` dele valer para os outros da mesma pasta. */
  pastaDoOrquestrador?: ((orquestradorId: string) => string | null) | undefined;
  agora?: () => number;
}

interface SkillsEmCache {
  skills: readonly SkillListadaDoCodex[];
  validaAte: number;
}

function normalizarPasta(pasta: string): string {
  return path.resolve(pasta).replace(/\\/g, "/");
}

/**
 * Comandos personalizados do Claude Code numa pasta `commands`: `<nome>.md`
 * direto nela e um nível de subpasta. A descrição vem do frontmatter. Mesmas
 * cautelas do `LeitorDeSkills`: links que saem da pasta são ignorados e só o
 * começo de cada arquivo é lido.
 */
export async function lerComandosPersonalizados(raiz: string): Promise<ComandoDescoberto[]> {
  if (!(await ehPastaReal(raiz))) {
    return [];
  }
  let raizReal: string;
  try {
    raizReal = await realpath(raiz);
  } catch {
    return [];
  }
  const arquivos: string[] = [];
  const juntar = async (pasta: string, profundidade: number): Promise<void> => {
    let entradas;
    try {
      entradas = await readdir(pasta, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entrada of entradas) {
      if (arquivos.length >= LIMITE_DE_SKILLS_POR_PASTA) {
        return;
      }
      const caminho = path.join(pasta, entrada.name);
      if (entrada.isDirectory() && profundidade === 0 && !entrada.name.startsWith(".")) {
        await juntar(caminho, 1);
      } else if ((entrada.isFile() || entrada.isSymbolicLink()) && entrada.name.endsWith(".md")) {
        arquivos.push(caminho);
      }
    }
  };
  await juntar(raiz, 0);
  const lidos = await Promise.all(
    arquivos.map(async (arquivo): Promise<ComandoDescoberto | null> => {
      try {
        const real = await realpath(arquivo);
        if (!estaDentro(raizReal, real)) {
          return null;
        }
        const campos = lerFrontmatter(await lerComeco(real));
        return { nome: path.basename(arquivo, ".md"), descricao: cortar(campos["description"] ?? ""), tipo: "comando" };
      } catch {
        return null;
      }
    }),
  );
  return lidos.filter((lido): lido is ComandoDescoberto => lido !== null);
}

/**
 * A lista de comandos de barra de cada motor, para a tela (`FonteDeComandos`).
 *
 * Claude Code: o `init` do último turno do Orquestrador (ou de outro na mesma
 * pasta) diz o que o motor tem; as descrições vêm do disco. Antes do
 * primeiro turno, só o disco: skills do usuário, do projeto e dos plugins
 * habilitados (`LeitorDeSkills`) e os comandos personalizados
 * (`<projeto>/.claude/commands` e `~/.claude/commands`). O `init` fica só em
 * memória: depois de reiniciar, o disco vale até o próximo turno.
 *
 * Codex: os comandos montados pelo app e as skills do `skills/list`, com cache
 * por pasta (`VALIDADE_DAS_SKILLS_DO_CODEX_MS`): listar não abre um processo a
 * cada consulta, e consultas simultâneas dividem a mesma leitura.
 */
export class CatalogoDeComandosDoMotor implements FonteDeComandos {
  private readonly initPorOrquestrador = new Map<string, ComandosDoInit>();
  private readonly initPorPasta = new Map<string, ComandosDoInit>();
  private readonly skillsDoCodex = new Map<string, SkillsEmCache>();
  private readonly leiturasDoCodex = new Map<string, Promise<readonly SkillListadaDoCodex[]>>();

  constructor(private readonly opcoes: OpcoesDoCatalogoDeComandos) {}

  /** Guarda o que o `init` de um turno do Claude Code anunciou (`MotorClaudeCodeCli`). */
  registrarInit(orquestradorId: string, comandos: ComandosDoInit): void {
    this.initPorOrquestrador.set(orquestradorId, comandos);
    const pasta = this.opcoes.pastaDoOrquestrador?.(orquestradorId) ?? null;
    if (pasta !== null) {
      this.initPorPasta.set(normalizarPasta(pasta), comandos);
    }
  }

  async listar(consulta: Parameters<FonteDeComandos["listar"]>[0]): Promise<ComandoDoPrompt[]> {
    if (consulta.motor === "codex") {
      const skills = await this.skillsDoCodexEm(consulta.pastaDoProjeto);
      return listaDoCodex(skills.map((skill) => ({ nome: skill.nome, descricao: skill.descricao, tipo: "skill" })));
    }
    const init =
      this.initPorOrquestrador.get(consulta.orquestradorId) ??
      this.initPorPasta.get(normalizarPasta(consulta.pastaDoProjeto)) ??
      null;
    return listaDoClaude({
      init,
      descobertos: await this.descobertosDoClaude(consulta.pastaDoProjeto),
      modo: consulta.modo,
      nivelDePermissao: consulta.nivelDePermissao,
    });
  }

  private async descobertosDoClaude(pastaDoProjeto: string): Promise<ComandoDescoberto[]> {
    const [skills, doProjeto, doUsuario] = await Promise.all([
      this.opcoes.leitorDeSkills.listar(pastaDoProjeto).catch(() => []),
      lerComandosPersonalizados(path.join(pastaDoProjeto, ".claude", "commands")),
      lerComandosPersonalizados(path.join(this.opcoes.pastaDoClaude, "commands")),
    ]);
    // O do projeto vence o do usuário com o mesmo nome, como no Claude Code.
    return [
      ...doProjeto,
      ...doUsuario,
      ...skills.map((skill): ComandoDescoberto => ({ nome: skill.nome, descricao: skill.descricao, tipo: "skill" })),
    ];
  }

  private async skillsDoCodexEm(pasta: string): Promise<readonly SkillListadaDoCodex[]> {
    const chave = normalizarPasta(pasta);
    const agora = (this.opcoes.agora ?? Date.now)();
    const guardadas = this.skillsDoCodex.get(chave);
    if (guardadas !== undefined && guardadas.validaAte > agora) {
      return guardadas.skills;
    }
    const emLeitura = this.leiturasDoCodex.get(chave);
    if (emLeitura !== undefined) {
      return emLeitura;
    }
    const leitura = this.opcoes
      .listarSkillsDoCodex(pasta)
      .then((skills) => {
        this.skillsDoCodex.set(chave, { skills, validaAte: (this.opcoes.agora ?? Date.now)() + VALIDADE_DAS_SKILLS_DO_CODEX_MS });
        return skills;
      })
      .catch((erro: unknown) => {
        console.warn("[comandos] Não foi possível listar as skills do Codex:", erro instanceof Error ? erro.message : erro);
        // A lista anterior (se houver) segue valendo um pouco; sem ela, nenhuma skill.
        const anteriores = guardadas?.skills ?? [];
        this.skillsDoCodex.set(chave, {
          skills: anteriores,
          validaAte: (this.opcoes.agora ?? Date.now)() + ESPERA_APOS_FALHA_DAS_SKILLS_DO_CODEX_MS,
        });
        return anteriores;
      })
      .finally(() => this.leiturasDoCodex.delete(chave));
    this.leiturasDoCodex.set(chave, leitura);
    return leitura;
  }
}
