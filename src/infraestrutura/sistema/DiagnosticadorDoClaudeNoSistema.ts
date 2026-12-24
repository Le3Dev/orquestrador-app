import { stat } from "node:fs/promises";
import path from "node:path";

import {
  AlvoDoDiagnostico,
  DiagnosticadorDoClaude,
  DiagnosticoDoClaude,
  ProcessoFilho,
} from "../../orquestracao/DiagnosticoDoClaude";
import { MOTOR_PADRAO } from "../../orquestracao/Motor";
import { localizarTranscricoes, pastaDoClaude } from "../claudecode/TranscricoesDoClaudeCode";
import { listarProcessos, ProcessoListado } from "./Processos";
import { RegistroDeProcessos } from "./RegistroDeProcessos";

/** No primeiro diagnóstico de um alvo, sem tamanhos anteriores: "crescendo" se alguém escreveu há menos disto. */
const ESCRITA_RECENTE_MS = 60_000;

const TAMANHO_DO_COMANDO = 80;

export interface OpcoesDoDiagnosticador {
  /** Todos os processos da máquina (padrão: `ps`); `null` onde o sistema não deixa ver. */
  listarProcessos?: () => Promise<ProcessoListado[] | null>;
  /** Pasta de configuração do Claude Code, onde ficam as transcrições (padrão: `~/.claude`). */
  pastaDoClaude?: string;
  /** Se o pid existe (padrão: `process.kill(pid, 0)`). */
  processoExiste?: (pid: number) => boolean;
  agora?: () => number;
}

function existePeloSinal(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (erro) {
    // EPERM: existe, mas é de outro usuário.
    return (erro as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Um trecho da linha de comando que é caminho absoluto ou passa por `node_modules`. */
function ehCaminhoLongo(trecho: string): boolean {
  return /node_modules/.test(trecho) || /^(?:\/|[A-Za-z]:\\)/.test(trecho);
}

/**
 * Linha de comando curta para a tela: caminhos absolutos e de `node_modules`
 * viram só o nome do arquivo (`/…/node_modules/.bin/vitest run` → `vitest
 * run`), e o todo é cortado em ~80 caracteres.
 */
export function encurtarComando(comando: string): string {
  const curto = comando
    .trim()
    .split(/\s+/)
    .map((trecho) => (ehCaminhoLongo(trecho) ? path.basename(trecho.replace(/\\/g, "/")) || trecho : trecho))
    .join(" ");
  return curto.length <= TAMANHO_DO_COMANDO ? curto : `${curto.slice(0, TAMANHO_DO_COMANDO - 1)}…`;
}

/** Os argumentos de uma linha de comando, sem o programa. */
function argumentosDe(comando: string): string[] {
  return comando.trim().split(/\s+/).slice(1);
}

/**
 * Se o descendente é o próprio CLI do motor, e não um comando dele: o
 * lançador de alguns CLIs (o `codex` do npm, um script Node) abre o binário de
 * verdade repassando os mesmos argumentos (`node …/codex.js app-server` →
 * `…/codex app-server`). Os argumentos do descendente são o fim dos da raiz.
 */
function ehOProprioMotor(raiz: ProcessoListado, descendente: ProcessoListado): boolean {
  const deles = argumentosDe(descendente.comando);
  const daRaiz = argumentosDe(raiz.comando);
  if (deles.length === 0 || deles.length > daRaiz.length) {
    return false;
  }
  const inicio = daRaiz.length - deles.length;
  return deles.every((argumento, indice) => argumento === daRaiz[inicio + indice]);
}

/** Descendentes de `pid` (filhos, netos…), na ordem em que aparecem. */
function descendentes(pid: number, processos: readonly ProcessoListado[]): ProcessoListado[] {
  const porPai = new Map<number, ProcessoListado[]>();
  for (const processo of processos) {
    porPai.set(processo.ppid, [...(porPai.get(processo.ppid) ?? []), processo]);
  }
  const encontrados: ProcessoListado[] = [];
  const vistos = new Set<number>([pid]);
  const fila = [pid];
  while (fila.length > 0) {
    for (const filho of porPai.get(fila.shift() as number) ?? []) {
      if (!vistos.has(filho.pid)) {
        vistos.add(filho.pid);
        encontrados.push(filho);
        fila.push(filho.pid);
      }
    }
  }
  return encontrados;
}

/** Caminho → "tamanho:mtime" de cada transcrição, e a escrita mais recente. */
interface RetratoDasTranscricoes {
  marcas: Map<string, string>;
  ultimaEscritaMs: number | null;
}

/**
 * `DiagnosticadorDoClaude` sobre o sistema operacional, para o motor de
 * qualquer turno (Claude Code, Codex, Copilot, Antigravity ou agente ACP
 * cadastrado): acha o processo dele no registro pela sessão do motor, lê a
 * árvore e a CPU com um único `ps` e, só no Claude Code, compara o tamanho e a
 * data das transcrições com o diagnóstico anterior.
 *
 * - CPU do motor: a do processo registrado e a do binário que o lançador dele
 *   abriu com os mesmos argumentos (`ehOProprioMotor`);
 * - comandos: os outros descendentes e as subtarefas que o app delegou a outro
 *   motor neste Orquestrador (outros processos dele no registro, com os
 *   descendentes de cada uma): não são filhos do motor, mas são trabalho do turno.
 *
 * Nunca lança: o que falhar vira valor neutro. O nome vem de quando só o
 * Claude Code era vigiado; o construtor segue o mesmo (`new
 * DiagnosticadorDoClaudeNoSistema(registro)`).
 */
export class DiagnosticadorDoClaudeNoSistema implements DiagnosticadorDoClaude {
  private readonly anteriores = new Map<string, Map<string, string>>();
  private readonly listar: () => Promise<ProcessoListado[] | null>;
  private readonly pastaDeConfiguracao: string;
  private readonly processoExiste: (pid: number) => boolean;
  private readonly agora: () => number;

  constructor(
    private readonly registro: RegistroDeProcessos,
    opcoes: OpcoesDoDiagnosticador = {},
  ) {
    this.listar = opcoes.listarProcessos ?? listarProcessos;
    this.pastaDeConfiguracao = opcoes.pastaDoClaude ?? pastaDoClaude();
    this.processoExiste = opcoes.processoExiste ?? existePeloSinal;
    this.agora = opcoes.agora ?? Date.now;
  }

  async diagnosticar(alvo: AlvoDoDiagnostico): Promise<DiagnosticoDoClaude> {
    try {
      const [processo, transcricoes] = await Promise.all([this.examinarProcesso(alvo), this.examinarTranscricoes(alvo)]);
      return { ...processo, ...transcricoes };
    } catch (erro) {
      console.warn("[diagnostico] Diagnóstico falhou:", erro instanceof Error ? erro.message : erro);
      return {
        processoVivo: false,
        processosConhecidos: true,
        cpuDoClaude: 0,
        filhos: [],
        transcricoesCrescendo: false,
        ultimaEscritaEm: null,
      };
    }
  }

  esquecer(orquestradorId: string): void {
    this.anteriores.delete(orquestradorId);
  }

  /**
   * O pid do motor do alvo: o da mesma sessão (a do motor, com que o processo
   * entrou no registro) ou, sem ele, o mais recente do Orquestrador.
   */
  private pidDoMotor(alvo: AlvoDoDiagnostico): number | null {
    const doOrquestrador = this.registro.emExecucao().filter((processo) => processo.orquestradorId === alvo.orquestradorId);
    const daSessao = doOrquestrador.filter((processo) => processo.sessaoId === alvo.sessaoId);
    const candidatos = daSessao.length > 0 ? daSessao : doOrquestrador;
    const maisRecente = [...candidatos].sort((a, b) => b.iniciadoEm.localeCompare(a.iniciadoEm))[0];
    return maisRecente?.pid ?? null;
  }

  /** Os outros processos do Orquestrador no registro: as subtarefas que o app delegou a outro motor. */
  private delegados(alvo: AlvoDoDiagnostico, pid: number): number[] {
    return this.registro
      .emExecucao()
      .filter((processo) => processo.orquestradorId === alvo.orquestradorId && processo.pid !== pid)
      .map((processo) => processo.pid);
  }

  private async examinarProcesso(
    alvo: AlvoDoDiagnostico,
  ): Promise<Pick<DiagnosticoDoClaude, "processoVivo" | "processosConhecidos" | "cpuDoClaude" | "filhos">> {
    const pid = this.pidDoMotor(alvo);
    if (pid === null) {
      return { processoVivo: false, processosConhecidos: true, cpuDoClaude: 0, filhos: [] };
    }
    let processos: ProcessoListado[] = [];
    let processosConhecidos = true;
    try {
      const listados = await this.listar();
      processosConhecidos = listados !== null;
      processos = listados ?? [];
    } catch (erro) {
      console.warn("[diagnostico] Não foi possível listar os processos:", erro instanceof Error ? erro.message : erro);
    }
    const doMotor = processos.find((processo) => processo.pid === pid);
    let processoVivo = doMotor !== undefined;
    if (!processoVivo) {
      try {
        processoVivo = this.processoExiste(pid);
      } catch {
        processoVivo = false;
      }
    }
    const daArvore = doMotor === undefined ? [] : descendentes(pid, processos);
    const proprios = daArvore.filter((processo) => doMotor !== undefined && ehOProprioMotor(doMotor, processo));
    const cpuDoMotor = (doMotor?.cpu ?? 0) + proprios.reduce((soma, processo) => soma + processo.cpu, 0);

    const comandos = new Map<number, ProcessoListado>();
    for (const processo of daArvore) {
      if (!proprios.includes(processo)) {
        comandos.set(processo.pid, processo);
      }
    }
    for (const delegado of this.delegados(alvo, pid)) {
      const raiz = processos.find((processo) => processo.pid === delegado);
      if (raiz === undefined) {
        continue;
      }
      for (const processo of [raiz, ...descendentes(delegado, processos)]) {
        if (processo.pid !== pid && !proprios.includes(processo)) {
          comandos.set(processo.pid, processo);
        }
      }
    }
    const filhos: ProcessoFilho[] = [...comandos.values()]
      .sort((a, b) => b.cpu - a.cpu)
      .map((filho) => ({ pid: filho.pid, comando: encurtarComando(filho.comando), cpu: filho.cpu, haMs: filho.haMs }));
    return { processoVivo, processosConhecidos, cpuDoClaude: cpuDoMotor, filhos };
  }

  private async examinarTranscricoes(
    alvo: AlvoDoDiagnostico,
  ): Promise<Pick<DiagnosticoDoClaude, "transcricoesCrescendo" | "ultimaEscritaEm">> {
    // Só o Claude Code tem transcrições lidas pelo app: nos outros motores, valores neutros.
    if ((alvo.motor ?? MOTOR_PADRAO) !== MOTOR_PADRAO) {
      return { transcricoesCrescendo: false, ultimaEscritaEm: null };
    }
    const retrato = await this.retratar(alvo);
    const anterior = this.anteriores.get(alvo.orquestradorId);
    this.anteriores.set(alvo.orquestradorId, retrato.marcas);

    let transcricoesCrescendo: boolean;
    if (anterior === undefined) {
      transcricoesCrescendo =
        retrato.ultimaEscritaMs !== null && this.agora() - retrato.ultimaEscritaMs <= ESCRITA_RECENTE_MS;
    } else {
      transcricoesCrescendo = [...retrato.marcas].some(([caminho, marca]) => anterior.get(caminho) !== marca);
    }
    return {
      transcricoesCrescendo,
      ultimaEscritaEm: retrato.ultimaEscritaMs === null ? null : new Date(retrato.ultimaEscritaMs).toISOString(),
    };
  }

  private async retratar(alvo: AlvoDoDiagnostico): Promise<RetratoDasTranscricoes> {
    const marcas = new Map<string, string>();
    let ultimaEscritaMs: number | null = null;
    try {
      const arquivos = await localizarTranscricoes(alvo.pastaDoTurno, [alvo.sessaoId], alvo.pastaDeConfiguracao ?? this.pastaDeConfiguracao);
      const dados = await Promise.all(
        arquivos.map(async (arquivo) => {
          try {
            return { caminho: arquivo.caminho, info: await stat(arquivo.caminho) };
          } catch {
            return null;
          }
        }),
      );
      for (const dado of dados) {
        if (dado === null) {
          continue;
        }
        marcas.set(dado.caminho, `${dado.info.size}:${dado.info.mtimeMs}`);
        ultimaEscritaMs = Math.max(ultimaEscritaMs ?? 0, dado.info.mtimeMs);
      }
    } catch (erro) {
      console.warn("[diagnostico] Não foi possível ler as transcrições:", erro instanceof Error ? erro.message : erro);
    }
    return { marcas, ultimaEscritaMs };
  }
}
