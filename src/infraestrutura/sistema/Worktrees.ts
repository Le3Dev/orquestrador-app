import { execFile } from "node:child_process";
import { rename, rm, stat } from "node:fs/promises";

/**
 * Resultado cru de um comando git: o código de saída e as saídas, sem lançar.
 * Diferente do `executar` de `Processos.ts`, aqui o código de saída importa —
 * um `git rev-parse` com saída diferente de zero é a resposta "não é repo",
 * não um erro a propagar.
 */
export interface SaidaDoGit {
  codigo: number;
  saida: string;
  erro: string;
}

export type ExecutorDeGit = (argumentos: readonly string[], cwd?: string) => Promise<SaidaDoGit>;

export interface OpcoesDoExecutorDeGit {
  /** Limite da saída; acima dele o processo é encerrado e o código vem diferente de zero. */
  maxBuffer: number;
  /** Tempo máximo do comando; estourado, o processo é encerrado e o código vem diferente de zero. */
  tempoLimiteMs?: number;
}

/**
 * Chama `git` direto pelo execFile, sem shell, no mesmo espírito de
 * `Processos.ts`. Nunca rejeita por código de saída — devolve o código para
 * quem chamou decidir o que fazer. Saída grande demais, tempo estourado ou git
 * ausente também viram código diferente de zero.
 */
export function criarExecutorDeGit({ maxBuffer, tempoLimiteMs }: OpcoesDoExecutorDeGit): ExecutorDeGit {
  return (argumentos, cwd) =>
    new Promise((resolver) => {
      execFile(
        "git",
        [...argumentos],
        { cwd, windowsHide: true, maxBuffer, ...(tempoLimiteMs === undefined ? {} : { timeout: tempoLimiteMs }) },
        (erro, saida, erroPadrao) => {
          const codigo =
            erro === null ? 0 : typeof erro.code === "number" ? erro.code : erro.code === undefined ? 1 : 1;
          resolver({ codigo, saida: saida.toString(), erro: erroPadrao.toString() });
        },
      );
    });
}

/** Executor padrão do ciclo de vida dos worktrees. */
export const executarGit: ExecutorDeGit = criarExecutorDeGit({ maxBuffer: 4 * 1024 * 1024 });

/**
 * `git -c core.longpaths=true` nas operações que criam/apagam arquivos:
 * worktrees têm caminhos longos e, sem isso, o Windows estoura o MAX_PATH ao
 * materializar a árvore.
 */
const LONGPATHS: readonly string[] = ["-c", "core.longpaths=true"];

/** Espera entre tentativas de remoção quando o Windows ainda segura um lock. */
const ESPERA_RETRY_MS = 300;
const TENTATIVAS_DE_REMOCAO = 3;

function esperar(ms: number): Promise<void> {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

/**
 * Marca do nome de uma pasta de lixo: um worktree (ou pasta órfã) renomeado
 * para sair do caminho na hora, à espera de ser apagado em segundo plano.
 */
export const MARCA_DE_LIXO = ".lixo-";

/** Se o nome da pasta é de lixo (`<nome>.lixo-<sufixo>`), nunca um worktree. */
export function ehPastaDeLixo(nome: string): boolean {
  return nome.includes(MARCA_DE_LIXO);
}

/** Operações de arquivo usadas aqui; injetáveis para testar sem depender do disco. */
export interface OperacoesDeArquivo {
  renomear(origem: string, destino: string): Promise<void>;
  apagar(caminho: string): Promise<void>;
  existe(caminho: string): Promise<boolean>;
}

const OPERACOES_REAIS: OperacoesDeArquivo = {
  renomear: (origem, destino) => rename(origem, destino),
  apagar: (caminho) => rm(caminho, { recursive: true, force: true }),
  existe: (caminho) =>
    stat(caminho).then(
      () => true,
      () => false,
    ),
};

/**
 * Encapsula o `git worktree` para dar a cada Orquestrador uma árvore isolada,
 * no espírito do recurso de worktree do CLI do Claude Code. Sem shell, sem
 * dependências externas — só o `git` do usuário.
 */
export class Worktrees {
  private contadorDeLixo = 0;
  private readonly apagamentosEmCurso = new Set<Promise<void>>();

  constructor(
    private readonly executar: ExecutorDeGit = executarGit,
    private readonly arquivos: OperacoesDeArquivo = OPERACOES_REAIS,
  ) {}

  /** Espera os apagamentos em segundo plano em curso (para testes e para o encerramento). */
  async aguardarApagamentos(): Promise<void> {
    await Promise.all([...this.apagamentosEmCurso]);
  }

  /**
   * Apaga a pasta em segundo plano, sem bloquear quem chamou: um worktree com
   * `node_modules` leva segundos ou minutos para sumir no Windows. Falha só
   * vira aviso — o que sobrar é varrido na próxima limpeza de órfãos.
   */
  apagarEmSegundoPlano(caminho: string): void {
    const apagamento: Promise<void> = this.arquivos
      .apagar(caminho)
      .catch((erro: unknown) => {
        console.warn(`[worktrees] Não foi possível apagar "${caminho}" em segundo plano.`, erro);
      })
      .finally(() => {
        this.apagamentosEmCurso.delete(apagamento);
      });
    this.apagamentosEmCurso.add(apagamento);
  }

  /**
   * Tira a pasta do caminho num instante, renomeando-a para `<nome>.lixo-<id>`
   * ao lado (mesmo volume: renomear não copia nada). Devolve o novo caminho, ou
   * `null` se o rename falhou (pasta em uso, lock do Windows) ou ela não existe.
   */
  async afastar(caminho: string): Promise<string | null> {
    const base = caminho.replace(/[\\/]+$/, "");
    this.contadorDeLixo += 1;
    const destino = `${base}${MARCA_DE_LIXO}${Date.now().toString(36)}${this.contadorDeLixo}`;
    try {
      await this.arquivos.renomear(caminho, destino);
      return destino;
    } catch {
      return null;
    }
  }

  /** Se a pasta está dentro de uma árvore de trabalho git. */
  async ehRepoGit(pasta: string): Promise<boolean> {
    const { codigo, saida } = await this.executar(["rev-parse", "--is-inside-work-tree"], pasta);
    return codigo === 0 && saida.trim() === "true";
  }

  /**
   * Se o repositório já tem um HEAD com commit. Sem commit, `git worktree add`
   * falha — repositório recém-criado por `git init` ainda não serve.
   */
  async temHead(pasta: string): Promise<boolean> {
    const { codigo } = await this.executar(["rev-parse", "--verify", "HEAD"], pasta);
    return codigo === 0;
  }

  /**
   * Onde a pasta fica dentro do repositório, com "/" e sem a barra final
   * ("" na raiz). Lança se o git não responder: sem o prefixo, o turno rodaria
   * na raiz do repositório e não na pasta escolhida.
   */
  async prefixo(pasta: string): Promise<string> {
    const { codigo, saida, erro } = await this.executar(["rev-parse", "--show-prefix"], pasta);
    if (codigo !== 0) {
      throw new Error(`git rev-parse --show-prefix falhou (código ${codigo}): ${erro.trim()}`);
    }
    return saida.trim().replace(/\/+$/, "");
  }

  /** Se a pasta `prefixo` existe no HEAD; uma pasta não versionada não aparece no worktree. */
  async existeNoHead(pastaRepo: string, prefixo: string): Promise<boolean> {
    const { codigo } = await this.executar(["cat-file", "-e", `HEAD:${prefixo}`], pastaRepo);
    return codigo === 0;
  }

  /**
   * Cria um worktree em `caminhoWorktree` ligado a `branch` (criada do HEAD
   * atual). Se o worktree já existe no caminho pedido, não refaz nada.
   */
  async criar(pastaRepo: string, caminhoWorktree: string, branch: string): Promise<void> {
    const registrados = await this.listarOuNulo(pastaRepo);
    if (registrados?.some((caminho) => normalizar(caminho) === normalizar(caminhoWorktree))) {
      return;
    }
    // Pasta órfã no destino (sobra de um turno anterior, não registrada): o
    // `worktree add` falharia com "already exists". Só mexe quando o git
    // respondeu a lista — sem ela, não dá para saber se a pasta é um worktree
    // registrado com trabalho dentro.
    if (registrados !== null && (await this.arquivos.existe(caminhoWorktree))) {
      const lixo = await this.afastar(caminhoWorktree);
      if (lixo !== null) {
        this.apagarEmSegundoPlano(lixo);
      }
    }
    const branchExiste = await this.branchExiste(pastaRepo, branch);
    const argumentos = branchExiste
      ? ["worktree", "add", caminhoWorktree, branch]
      : ["worktree", "add", "-b", branch, caminhoWorktree, "HEAD"];
    const { codigo, erro } = await this.executar([...LONGPATHS, ...argumentos], pastaRepo);
    if (codigo !== 0) {
      throw new Error(`git worktree add falhou (código ${codigo}): ${erro.trim()}`);
    }
  }

  /** Sem alterações pendentes: `git status --porcelain` vazio. */
  async semAlteracoes(caminhoWorktree: string): Promise<boolean> {
    const { codigo, saida } = await this.executar(["status", "--porcelain"], caminhoWorktree);
    return codigo === 0 && saida.trim() === "";
  }

  /**
   * Remove o worktree. Caminho rápido: renomeia a pasta para lixo (instantâneo),
   * roda o `prune` para tirar o registro e apaga o lixo em segundo plano — o
   * `git worktree remove` levaria segundos ou minutos com `node_modules`.
   *
   * Se o rename falhar (lock do Windows), cai no `git worktree remove --force`
   * com retry: um antivírus ou um processo que acabou de sair ainda pode segurar
   * a pasta por alguns instantes. Em último caso, apaga a pasta e deixa o
   * `prune` limpar o registro.
   */
  async remover(pastaRepo: string, caminhoWorktree: string): Promise<void> {
    const lixo = await this.afastar(caminhoWorktree);
    if (lixo !== null) {
      await this.prune(pastaRepo);
      this.apagarEmSegundoPlano(lixo);
      return;
    }
    for (let tentativa = 1; tentativa <= TENTATIVAS_DE_REMOCAO; tentativa++) {
      const { codigo, erro } = await this.executar(
        [...LONGPATHS, "worktree", "remove", "--force", caminhoWorktree],
        pastaRepo,
      );
      if (codigo === 0) {
        return;
      }
      if (tentativa === TENTATIVAS_DE_REMOCAO) {
        console.warn(`[worktrees] git worktree remove falhou após ${tentativa} tentativas: ${erro.trim()}`);
        // Fallback: apaga a pasta na marra; o prune em seguida limpa o registro.
        await rm(caminhoWorktree, { recursive: true, force: true }).catch(() => undefined);
        return;
      }
      await esperar(ESPERA_RETRY_MS);
    }
  }

  /** Limpa do registro worktrees cujas pastas já não existem. */
  async prune(pastaRepo: string): Promise<void> {
    await this.executar(["worktree", "prune"], pastaRepo);
  }

  /** Caminhos de todos os worktrees do repositório. */
  async listar(pastaRepo: string): Promise<string[]> {
    return (await this.listarOuNulo(pastaRepo)) ?? [];
  }

  /**
   * Se a branch tem commits que nenhuma outra referência alcança (outras
   * branches, tags, remotas, stash e os HEADs): apagá-la os perderia. Chame
   * depois de remover o worktree e rodar o `prune` — o HEAD de um worktree
   * ainda registrado na própria branch esconderia os commits dela.
   *
   * Na dúvida (o git falhou ou respondeu algo inesperado), diz que sim:
   * manter uma branch sobrando é melhor que perder trabalho.
   */
  async temCommitsSoDela(pastaRepo: string, branch: string): Promise<boolean> {
    const referencia = `refs/heads/${branch}`;
    const { codigo, saida } = await this.executar(
      ["rev-list", "--count", referencia, "--not", `--exclude=${referencia}`, "--all"],
      pastaRepo,
    );
    return codigo !== 0 || saida.trim() !== "0";
  }

  /** Apaga a branch local; `-D` porque ela pode não estar mesclada. */
  async apagarBranch(pastaRepo: string, branch: string): Promise<void> {
    const { codigo, erro } = await this.executar(["branch", "-D", branch], pastaRepo);
    if (codigo !== 0 && !erro.includes("not found")) {
      console.warn(`[worktrees] não foi possível apagar a branch "${branch}": ${erro.trim()}`);
    }
  }

  private async branchExiste(pastaRepo: string, branch: string): Promise<boolean> {
    const { codigo } = await this.executar(["rev-parse", "--verify", `refs/heads/${branch}`], pastaRepo);
    return codigo === 0;
  }

  /** Como `listar`, mas `null` quando o git falhou (para não confundir com "nenhum worktree"). */
  private async listarOuNulo(pastaRepo: string): Promise<string[] | null> {
    const { codigo, saida } = await this.executar(["worktree", "list", "--porcelain"], pastaRepo);
    if (codigo !== 0) {
      return null;
    }
    const caminhos: string[] = [];
    for (const linha of saida.split(/\r?\n/)) {
      if (linha.startsWith("worktree ")) {
        caminhos.push(linha.slice("worktree ".length).trim());
      }
    }
    return caminhos;
  }
}

/** No Windows os caminhos do git vêm com barra normal; comparação à prova de separador e caixa. */
function normalizar(caminho: string): string {
  return caminho.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}
