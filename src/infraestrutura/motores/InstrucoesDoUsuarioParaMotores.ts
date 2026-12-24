import { closeSync, lstatSync, openSync, readdirSync, readSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

import {
  ARQUIVO_DA_SKILL,
  cortar,
  estaDentro,
  lerFrontmatter,
  LIMITE_DE_SKILLS_POR_PASTA,
  LIMITE_DO_NOME,
} from "../../skills/LeitorDeSkills";
import { pastaDoClaude } from "../claudecode/TranscricoesDoClaudeCode";

/**
 * As instruções que o usuário deixou para o Claude Code (os `CLAUDE.md` e as
 * skills), num bloco para os motores que não as leem sozinhos (Codex, Copilot,
 * Antigravity, agentes ACP). O Claude Code já as lê: para ele, o bloco não vai.
 */

/** Marca que envolve as instruções do usuário nas regras de um motor fora do Claude Code. */
export const MARCA_DAS_INSTRUCOES_DO_USUARIO = "instrucoes-do-usuario";

/** Teto do bloco inteiro, em caracteres: vai a cada turno, junto das regras. */
export const LIMITE_DAS_INSTRUCOES_DO_USUARIO = 40_000;

/** O fim do bloco sem skills listadas. */
export const FRASE_DAS_REGRAS_DO_APP =
  "As regras do app (bloco de configuração do pedido) prevalecem sobre estas instruções.";

/** O fim do bloco com skills listadas. */
export const FRASE_DAS_INSTRUCOES_DO_USUARIO = `Quando a tarefa combinar com uma skill, leia o SKILL.md dela antes de agir. ${FRASE_DAS_REGRAS_DO_APP}`;

const INTRODUCAO =
  "Instruções que o usuário deixou para os agentes nos arquivos do Claude Code (CLAUDE.md e skills). Este motor não os lê sozinho, por isso elas vêm aqui: siga-as.";

/**
 * As skills sincronizadas da conta, que o Claude Code também lê:
 * `<claude>/skills/synced/<conta>/<skill>/SKILL.md`. Listadas à parte, com a
 * origem "sincronizada", e não como uma skill do usuário chamada `synced`.
 */
const PASTA_DAS_SKILLS_SINCRONIZADAS = "synced";

/** Só o começo de um `SKILL.md` é lido: o frontmatter fica no topo. */
const BYTES_DO_FRONTMATTER = 64 * 1024;

/** Uma seção que não couber com ao menos isto de conteúdo é omitida (com aviso), em vez de virar um toco. */
const MINIMO_DE_UMA_SECAO = 300;

export interface OpcoesDasInstrucoesDoUsuario {
  /** Pasta de configuração do Claude Code; padrão: `CLAUDE_CONFIG_DIR` ou `~/.claude`. */
  pastaDoClaude?: string | undefined;
  /** Teto do bloco, em caracteres; padrão: `LIMITE_DAS_INSTRUCOES_DO_USUARIO`. */
  limite?: number | undefined;
}

type OrigemDaSkill = "usuario" | "projeto" | "sincronizada";

const ROTULO_DA_ORIGEM: Readonly<Record<OrigemDaSkill, string>> = {
  usuario: "do usuário",
  projeto: "do projeto",
  sincronizada: "sincronizada",
};

interface SkillListada {
  nome: string;
  descricao: string;
  origem: OrigemDaSkill;
  /** Caminho absoluto do `SKILL.md`. */
  arquivo: string;
}

/** Um trecho do bloco: uma marca com o conteúdo e onde ler o resto se ele for cortado. */
interface Secao {
  marca: string;
  atributo: string | null;
  conteudo: string;
  ondeLerORestante: string;
}

interface EntradaDoCache<T> {
  mtimeMs: number;
  tamanho: number;
  valor: T;
}

/** Cache por caminho, válido enquanto a data de modificação e o tamanho do arquivo não mudam. */
const cacheDosArquivos = new Map<string, EntradaDoCache<string>>();
const cacheDasSkills = new Map<string, EntradaDoCache<{ nome: string; descricao: string }>>();
/** Cada erro é avisado uma vez por caminho, e não a cada turno. */
const avisosDados = new Set<string>();

/** Esvazia o cache e os avisos já dados (para os testes). */
export function limparCacheDasInstrucoesDoUsuario(): void {
  cacheDosArquivos.clear();
  cacheDasSkills.clear();
  avisosDados.clear();
}

function codigoDoErro(erro: unknown): string | null {
  if (typeof erro === "object" && erro !== null && "code" in erro) {
    return String((erro as { code: unknown }).code);
  }
  return null;
}

/** Arquivo ou pasta ausente não é erro: só o que existe e não pôde ser lido vira aviso. */
function avisar(caminho: string, erro: unknown): void {
  const codigo = codigoDoErro(erro);
  if (codigo === "ENOENT" || codigo === "ENOTDIR") {
    return;
  }
  const mensagem = erro instanceof Error ? erro.message : String(erro);
  const chave = `${caminho}|${codigo ?? mensagem}`;
  if (avisosDados.has(chave)) {
    return;
  }
  avisosDados.add(chave);
  console.warn(`[instrucoes-do-usuario] ${caminho} ignorado: ${mensagem}`);
}

function lerComecoDoArquivo(caminho: string, bytes: number): string {
  if (bytes <= 0) {
    return "";
  }
  const descritor = openSync(caminho, "r");
  try {
    const buffer = Buffer.alloc(bytes);
    const lidos = readSync(descritor, buffer, 0, bytes, 0);
    return buffer.subarray(0, lidos).toString("utf8").replace(/^﻿/, "");
  } finally {
    closeSync(descritor);
  }
}

/** Lê (até `bytes`) e interpreta um arquivo, com cache; ausente, não arquivo ou ilegível vira `null`. */
function lerComCache<T>(
  cache: Map<string, EntradaDoCache<T>>,
  caminho: string,
  bytes: number,
  interpretar: (texto: string) => T,
): T | null {
  try {
    const info = statSync(caminho, { throwIfNoEntry: false });
    if (info === undefined || !info.isFile()) {
      cache.delete(caminho);
      return null;
    }
    const guardado = cache.get(caminho);
    if (guardado !== undefined && guardado.mtimeMs === info.mtimeMs && guardado.tamanho === info.size) {
      return guardado.valor;
    }
    const valor = interpretar(lerComecoDoArquivo(caminho, Math.min(bytes, info.size)));
    cache.set(caminho, { mtimeMs: info.mtimeMs, tamanho: info.size, valor });
    return valor;
  } catch (erro) {
    cache.delete(caminho);
    avisar(caminho, erro);
    return null;
  }
}

/** O mesmo arquivo por dois caminhos (a pasta de trabalho é a pessoal, por exemplo) entra uma vez só. */
function identidade(caminho: string): string {
  const resolvido = path.resolve(caminho);
  return process.platform === "win32" ? resolvido.toLowerCase() : resolvido;
}

function skillsDaPasta(raiz: string, origem: OrigemDaSkill): SkillListada[] {
  let raizReal: string;
  let nomes: string[];
  try {
    // Como o `LeitorDeSkills`: a raiz fixa não pode ser um link simbólico.
    if (lstatSync(raiz, { throwIfNoEntry: false })?.isDirectory() !== true) {
      return [];
    }
    raizReal = realpathSync(raiz);
    nomes = readdirSync(raiz, { withFileTypes: true })
      .filter((entrada) => !entrada.name.startsWith(".") && (entrada.isDirectory() || entrada.isSymbolicLink()))
      .map((entrada) => entrada.name)
      .filter((nome) => !(origem === "usuario" && nome === PASTA_DAS_SKILLS_SINCRONIZADAS))
      .sort();
  } catch (erro) {
    avisar(raiz, erro);
    return [];
  }

  const skills: SkillListada[] = [];
  for (const pastaDaSkill of nomes.slice(0, LIMITE_DE_SKILLS_POR_PASTA)) {
    const caminho = path.join(raiz, pastaDaSkill, ARQUIVO_DA_SKILL);
    let real: string;
    try {
      real = realpathSync(caminho);
    } catch (erro) {
      avisar(caminho, erro);
      continue;
    }
    // Um link que sai da pasta da skill é ignorado.
    if (!estaDentro(raizReal, real)) {
      continue;
    }
    const lida = lerComCache(cacheDasSkills, real, BYTES_DO_FRONTMATTER, (texto) => {
      const campos = lerFrontmatter(texto);
      const declarado = (campos["name"] ?? "").trim();
      return {
        nome: declarado !== "" && declarado.length <= LIMITE_DO_NOME ? declarado : pastaDaSkill,
        descricao: cortar((campos["description"] ?? "").trim()),
      };
    });
    if (lida !== null) {
      skills.push({ ...lida, origem, arquivo: real });
    }
  }
  return skills;
}

/** As skills sincronizadas: cada pasta de `<skills>/synced` é uma conta, com as skills dentro. */
function skillsSincronizadas(raizDasSkillsDoUsuario: string): SkillListada[] {
  const pasta = path.join(raizDasSkillsDoUsuario, PASTA_DAS_SKILLS_SINCRONIZADAS);
  let contas: string[];
  try {
    if (lstatSync(pasta, { throwIfNoEntry: false })?.isDirectory() !== true) {
      return [];
    }
    contas = readdirSync(pasta, { withFileTypes: true })
      .filter((entrada) => !entrada.name.startsWith(".") && entrada.isDirectory())
      .map((entrada) => entrada.name)
      .sort();
  } catch (erro) {
    avisar(pasta, erro);
    return [];
  }
  return contas.flatMap((conta) => skillsDaPasta(path.join(pasta, conta), "sincronizada"));
}

function linhaDaSkill(skill: SkillListada): string {
  const descricao = skill.descricao === "" ? "" : `: ${skill.descricao}`;
  return `- ${skill.nome} (${ROTULO_DA_ORIGEM[skill.origem]})${descricao}\n  ${skill.arquivo}`;
}

function renderizar(secao: Secao, conteudo: string): string {
  const atributo = secao.atributo === null ? "" : ` arquivo="${secao.atributo}"`;
  return `<${secao.marca}${atributo}>\n${conteudo}\n</${secao.marca}>`;
}

/** Corta `texto` em até `maximo` caracteres, de preferência no fim de uma linha. */
function cortarNaLinha(texto: string, maximo: number): string {
  if (texto.length <= maximo) {
    return texto;
  }
  const corte = texto.slice(0, Math.max(0, maximo));
  const fimDaLinha = corte.lastIndexOf("\n");
  return (fimDaLinha > maximo / 2 ? corte.slice(0, fimDaLinha) : corte).trimEnd();
}

/** As seções na ordem de importância: regras globais, regras do projeto e a lista das skills. */
function secoes(pastaDeTrabalho: string | null, pastaDaConfiguracao: string, limite: number): Secao[] {
  const lidas: Secao[] = [];
  const vistos = new Set<string>();
  const regras: ReadonlyArray<{ marca: string; arquivo: string }> = [
    { marca: "regras-globais", arquivo: path.join(pastaDaConfiguracao, "CLAUDE.md") },
    ...(pastaDeTrabalho === null
      ? []
      : [
          { marca: "regras-do-projeto", arquivo: path.join(pastaDeTrabalho, "CLAUDE.md") },
          { marca: "regras-do-projeto", arquivo: path.join(pastaDeTrabalho, ".claude", "CLAUDE.md") },
          { marca: "regras-do-projeto", arquivo: path.join(pastaDeTrabalho, "CLAUDE.local.md") },
        ]),
  ];
  for (const { marca, arquivo } of regras) {
    const chave = identidade(arquivo);
    if (vistos.has(chave)) {
      continue;
    }
    vistos.add(chave);
    // Lido até 4 bytes por caractere do teto: o que passar dele seria cortado de qualquer forma.
    const conteudo = lerComCache(cacheDosArquivos, arquivo, limite * 4, (texto) => texto.trim());
    if (conteudo !== null && conteudo !== "") {
      lidas.push({ marca, atributo: path.resolve(arquivo), conteudo, ondeLerORestante: path.resolve(arquivo) });
    }
  }

  const raizDasSkillsDoUsuario = path.join(pastaDaConfiguracao, "skills");
  const pastasDeSkills = [
    { raiz: raizDasSkillsDoUsuario, origem: "usuario" as const },
    ...(pastaDeTrabalho === null ? [] : [{ raiz: path.join(pastaDeTrabalho, ".claude", "skills"), origem: "projeto" as const }]),
  ].filter((pasta, indice, todas) => todas.findIndex((outra) => identidade(outra.raiz) === identidade(pasta.raiz)) === indice);
  const sincronizadas = skillsSincronizadas(raizDasSkillsDoUsuario);
  const skills = [...pastasDeSkills.flatMap((pasta) => skillsDaPasta(pasta.raiz, pasta.origem)), ...sincronizadas];
  if (skills.length > 0) {
    const ondeLer = pastasDeSkills.map((pasta) => path.join(path.resolve(pasta.raiz), "<skill>", ARQUIVO_DA_SKILL));
    if (sincronizadas.length > 0) {
      ondeLer.push(path.join(path.resolve(raizDasSkillsDoUsuario), PASTA_DAS_SKILLS_SINCRONIZADAS, "<conta>", "<skill>", ARQUIVO_DA_SKILL));
    }
    lidas.push({
      marca: "skills",
      atributo: null,
      conteudo: skills.map(linhaDaSkill).join("\n"),
      ondeLerORestante: ondeLer.join(" e "),
    });
  }
  return lidas;
}

/**
 * O bloco `<instrucoes-do-usuario>` com as regras globais (`<claude>/CLAUDE.md`),
 * as do projeto (`CLAUDE.md`, `.claude/CLAUDE.md` e `CLAUDE.local.md` da pasta
 * de trabalho) e a lista das skills do usuário, do projeto e das sincronizadas
 * da conta (nome, descrição e caminho do `SKILL.md`); a frase das skills só vai
 * quando há skills. Com `pastaDeTrabalho` nula, só as globais (sem projeto). Leitura síncrona com cache por caminho e data de
 * modificação; até `limite` caracteres, com aviso do que foi cortado. Sem nada
 * para mostrar, `""`. Nunca lança: um arquivo ilegível é ignorado com aviso.
 */
export function instrucoesDoUsuarioParaMotores(
  pastaDeTrabalho: string | null,
  opcoes: OpcoesDasInstrucoesDoUsuario = {},
): string {
  try {
    const limite = Math.max(1_000, opcoes.limite ?? LIMITE_DAS_INSTRUCOES_DO_USUARIO);
    const lidas = secoes(pastaDeTrabalho, opcoes.pastaDoClaude ?? pastaDoClaude(), limite);
    if (lidas.length === 0) {
      return "";
    }

    const abertura = `<${MARCA_DAS_INSTRUCOES_DO_USUARIO}>\n${INTRODUCAO}`;
    // A frase das skills só vai quando há skills listadas.
    const comSkills = lidas.some((secao) => secao.marca === "skills");
    const fechamento = `${comSkills ? FRASE_DAS_INSTRUCOES_DO_USUARIO : FRASE_DAS_REGRAS_DO_APP}\n</${MARCA_DAS_INSTRUCOES_DO_USUARIO}>`;
    const separador = "\n\n";
    // Espaço guardado para o aviso das seções omitidas, se alguma não couber.
    const reserva = Math.min(1_000, Math.floor(limite / 10));
    let restante = limite - abertura.length - fechamento.length - separador.length - reserva;

    const partes: string[] = [];
    const omitidas: string[] = [];
    for (const secao of lidas) {
      const inteira = renderizar(secao, secao.conteudo);
      if (inteira.length + separador.length <= restante) {
        partes.push(inteira);
        restante -= inteira.length + separador.length;
        continue;
      }
      const aviso = `[… truncado: as instruções do usuário passam de ${limite} caracteres; leia o restante em ${secao.ondeLerORestante}]`;
      const espaco = restante - separador.length - renderizar(secao, "").length - aviso.length - 1;
      if (espaco < MINIMO_DE_UMA_SECAO) {
        omitidas.push(secao.ondeLerORestante);
        restante = 0;
        continue;
      }
      partes.push(renderizar(secao, `${cortarNaLinha(secao.conteudo, espaco)}\n${aviso}`));
      restante = 0;
    }
    if (omitidas.length > 0) {
      const aviso = `[… truncado: sem espaço no limite de ${limite} caracteres para ${omitidas.join("; ")}. Leia direto, se precisar.]`;
      partes.push(cortarNaLinha(aviso, reserva - separador.length));
    }

    return [abertura, ...partes, fechamento].join(separador);
  } catch (erro) {
    console.warn(
      `[instrucoes-do-usuario] instruções do usuário ignoradas neste turno: ${erro instanceof Error ? erro.message : String(erro)}`,
    );
    return "";
  }
}
