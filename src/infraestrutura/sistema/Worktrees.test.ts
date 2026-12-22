import { describe, expect, it, vi } from "vitest";

import { criarExecutorDeGit, ehPastaDeLixo, ExecutorDeGit, OperacoesDeArquivo, Worktrees } from "./Worktrees";

/** Executor de git falso: responde por padrão de argumentos, guardando o que foi chamado. */
function executorFalso(
  respostas: (argumentos: readonly string[]) => { codigo?: number; saida?: string; erro?: string },
): { executar: ExecutorDeGit; chamadas: string[][] } {
  const chamadas: string[][] = [];
  const executar: ExecutorDeGit = async (argumentos) => {
    chamadas.push([...argumentos]);
    const resposta = respostas(argumentos);
    return { codigo: resposta.codigo ?? 0, saida: resposta.saida ?? "", erro: resposta.erro ?? "" };
  };
  return { executar, chamadas };
}

describe("Worktrees", () => {
  it("ehRepoGit só é verdadeiro quando git confirma a árvore de trabalho", async () => {
    const dentro = new Worktrees(executorFalso(() => ({ saida: "true\n" })).executar);
    const fora = new Worktrees(executorFalso(() => ({ codigo: 128, erro: "not a git repository" })).executar);

    expect(await dentro.ehRepoGit("/x")).toBe(true);
    expect(await fora.ehRepoGit("/x")).toBe(false);
  });

  it("temHead é falso num repo recém-criado sem commit", async () => {
    const semCommit = new Worktrees(executorFalso(() => ({ codigo: 128 })).executar);
    const comCommit = new Worktrees(executorFalso(() => ({ codigo: 0 })).executar);

    expect(await semCommit.temHead("/x")).toBe(false);
    expect(await comCommit.temHead("/x")).toBe(true);
  });

  it("criar usa -b e longpaths quando a branch ainda não existe", async () => {
    const { executar, chamadas } = executorFalso((args) => {
      if (args.includes("list")) {
        return { saida: "" }; // nenhum worktree ainda
      }
      if (args.includes("--verify")) {
        return { codigo: 128 }; // branch não existe
      }
      return { codigo: 0 };
    });

    await new Worktrees(executar).criar("/repo", "/repo/../wt/abc", "orquestrador/id1");

    const add = chamadas.find((c) => c.includes("add"));
    expect(add).toContain("-c");
    expect(add).toContain("core.longpaths=true");
    expect(add).toContain("-b");
    expect(add).toContain("orquestrador/id1");
  });

  it("criar reaproveita a branch existente sem -b", async () => {
    const { executar, chamadas } = executorFalso((args) => {
      if (args.includes("list")) {
        return { saida: "" };
      }
      if (args.includes("--verify")) {
        return { codigo: 0 }; // branch existe
      }
      return { codigo: 0 };
    });

    await new Worktrees(executar).criar("/repo", "/wt/abc", "orquestrador/id1");

    const add = chamadas.find((c) => c.includes("add"));
    expect(add).not.toContain("-b");
  });

  it("criar não refaz nada quando o worktree já existe no caminho pedido", async () => {
    const { executar, chamadas } = executorFalso((args) => {
      if (args.includes("list")) {
        return { saida: "worktree /wt/abc\nHEAD deadbeef\nbranch refs/heads/orquestrador/id1\n" };
      }
      return { codigo: 0 };
    });

    await new Worktrees(executar).criar("/repo", "/wt/abc", "orquestrador/id1");

    expect(chamadas.some((c) => c.includes("add"))).toBe(false);
  });

  it("criar lança quando git worktree add falha", async () => {
    const { executar } = executorFalso((args) => {
      if (args.includes("list")) {
        return { saida: "" };
      }
      if (args.includes("--verify")) {
        return { codigo: 128 };
      }
      if (args.includes("add")) {
        return { codigo: 1, erro: "fatal: already exists" };
      }
      return { codigo: 0 };
    });

    await expect(new Worktrees(executar).criar("/repo", "/wt/abc", "b")).rejects.toThrow(/worktree add falhou/);
  });

  it("semAlteracoes reflete o git status --porcelain", async () => {
    const limpo = new Worktrees(executorFalso(() => ({ saida: "" })).executar);
    const sujo = new Worktrees(executorFalso(() => ({ saida: " M arquivo.ts\n" })).executar);

    expect(await limpo.semAlteracoes("/wt")).toBe(true);
    expect(await sujo.semAlteracoes("/wt")).toBe(false);
  });

  it("listar extrai os caminhos do porcelain", async () => {
    const saida = "worktree /repo\nHEAD a\nbranch refs/heads/main\n\nworktree /wt/abc\nHEAD b\n";
    const worktrees = new Worktrees(executorFalso(() => ({ saida })).executar);

    expect(await worktrees.listar("/repo")).toEqual(["/repo", "/wt/abc"]);
  });

  it("remover tenta de novo e só desiste depois das tentativas", async () => {
    let tentativas = 0;
    const { executar } = executorFalso((args) => {
      if (args.includes("remove")) {
        tentativas += 1;
        return { codigo: 1, erro: "locked" };
      }
      return { codigo: 0 };
    });

    await new Worktrees(executar).remover("/repo", "/wt/abc");

    expect(tentativas).toBe(3);
  });
});

describe("Worktrees: remoção rápida e pasta órfã", () => {
  /** Disco falso: `existentes` são as pastas presentes; anota renomeações e apagamentos. */
  function arquivosFalsos(opcoes: { existentes?: string[]; renomearFalha?: boolean } = {}): {
    arquivos: OperacoesDeArquivo;
    renomeacoes: [string, string][];
    apagados: string[];
    liberarApagamento: () => void;
  } {
    const renomeacoes: [string, string][] = [];
    const apagados: string[] = [];
    let liberar: () => void = () => undefined;
    const trava = new Promise<void>((resolver) => {
      liberar = resolver;
    });
    const arquivos: OperacoesDeArquivo = {
      renomear: async (origem, destino) => {
        if (opcoes.renomearFalha === true) {
          throw new Error("EBUSY");
        }
        renomeacoes.push([origem, destino]);
      },
      apagar: async (caminho) => {
        await trava;
        apagados.push(caminho);
      },
      existe: async (caminho) => opcoes.existentes?.includes(caminho) ?? false,
    };
    return { arquivos, renomeacoes, apagados, liberarApagamento: liberar };
  }

  it("remover renomeia para lixo, roda o prune e apaga em segundo plano sem esperar", async () => {
    const { executar, chamadas } = executorFalso(() => ({ codigo: 0 }));
    const { arquivos, renomeacoes, apagados, liberarApagamento } = arquivosFalsos();
    const worktrees = new Worktrees(executar, arquivos);

    await worktrees.remover("/repo", "/wt/abc"); // retorna mesmo com o apagamento travado

    expect(renomeacoes).toHaveLength(1);
    const [origem, lixo] = renomeacoes[0] ?? ["", ""];
    expect(origem).toBe("/wt/abc");
    expect(ehPastaDeLixo(lixo)).toBe(true);
    expect(lixo.startsWith("/wt/abc")).toBe(true);
    expect(chamadas).toEqual([["worktree", "prune"]]);
    expect(apagados).toEqual([]);

    liberarApagamento();
    await worktrees.aguardarApagamentos();
    expect(apagados).toEqual([lixo]);
  });

  it("remover cai no git worktree remove quando o rename falha", async () => {
    const { executar, chamadas } = executorFalso(() => ({ codigo: 0 }));
    const { arquivos, apagados } = arquivosFalsos({ renomearFalha: true });

    await new Worktrees(executar, arquivos).remover("/repo", "/wt/abc");

    expect(chamadas.some((c) => c.includes("remove") && c.includes("--force"))).toBe(true);
    expect(apagados).toEqual([]);
  });

  it("falha ao apagar em segundo plano vira só aviso", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { executar } = executorFalso(() => ({ codigo: 0 }));
    const arquivos: OperacoesDeArquivo = {
      renomear: async () => undefined,
      apagar: async () => {
        throw new Error("EPERM");
      },
      existe: async () => false,
    };
    const worktrees = new Worktrees(executar, arquivos);

    await worktrees.remover("/repo", "/wt/abc");
    await worktrees.aguardarApagamentos();

    expect(aviso).toHaveBeenCalled();
    aviso.mockRestore();
  });

  it("criar afasta a pasta órfã do destino (não registrada) e segue com o add", async () => {
    const { executar, chamadas } = executorFalso((args) => (args.includes("--verify") ? { codigo: 128 } : {}));
    const { arquivos, renomeacoes, liberarApagamento } = arquivosFalsos({ existentes: ["/wt/abc"] });
    const worktrees = new Worktrees(executar, arquivos);

    await worktrees.criar("/repo", "/wt/abc", "b");
    liberarApagamento();
    await worktrees.aguardarApagamentos();

    expect(renomeacoes.map(([origem]) => origem)).toEqual(["/wt/abc"]);
    expect(chamadas.some((c) => c.includes("add"))).toBe(true);
  });

  it("criar não mexe na pasta quando o git não consegue listar os worktrees", async () => {
    const { executar } = executorFalso((args) => (args.includes("list") ? { codigo: 128 } : { codigo: 0 }));
    const { arquivos, renomeacoes } = arquivosFalsos({ existentes: ["/wt/abc"] });

    await new Worktrees(executar, arquivos).criar("/repo", "/wt/abc", "b").catch(() => undefined);

    expect(renomeacoes).toEqual([]);
  });

  it("criar não afasta a pasta de um worktree registrado", async () => {
    const { executar } = executorFalso((args) =>
      args.includes("list") ? { saida: "worktree /wt/abc\nHEAD a\n" } : { codigo: 0 },
    );
    const { arquivos, renomeacoes } = arquivosFalsos({ existentes: ["/wt/abc"] });

    await new Worktrees(executar, arquivos).criar("/repo", "/wt/abc", "b");

    expect(renomeacoes).toEqual([]);
  });
});

describe("criarExecutorDeGit", () => {
  it("devolve a saída do git com código zero", async () => {
    const executar = criarExecutorDeGit({ maxBuffer: 1024 * 1024, tempoLimiteMs: 15_000 });

    const { codigo, saida } = await executar(["--version"]);

    expect(codigo).toBe(0);
    expect(saida).toMatch(/^git version/);
  });

  it("saída acima do limite vira código diferente de zero, sem rejeitar", async () => {
    const executar = criarExecutorDeGit({ maxBuffer: 4 });

    const { codigo } = await executar(["--version"]);

    expect(codigo).not.toBe(0);
  });
});
