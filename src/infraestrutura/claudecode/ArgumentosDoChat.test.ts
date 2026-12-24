import { describe, expect, it } from "vitest";

import { HISTORICO_VAZIO } from "../../chat/HistoricoDoChat";
import type { AnexoDaPergunta, PerguntaAoMotorDeChat } from "../../chat/MotorDeChat";
import {
  caminhoParaRegraDePermissao,
  configuracoesDaSessaoDoChat,
  FERRAMENTAS_DO_CHAT,
  montarAmbienteDoChat,
  montarArgumentosDoChat,
  regrasDeNegacaoDoChat,
} from "./ArgumentosDoChat";
import { COMANDOS_DE_PUSH_FORCADO } from "./ArgumentosDoClaudeCode";

const arquivos = { instrucoes: "instrucoes.txt", configuracoes: "configuracoes.json" };

/** Pasta de artefatos do chat, com espaço no caminho como a pasta de dados real. */
const PASTA_DE_ARTEFATOS = "C:\\Users\\ana\\Orquestrador de Agentes\\dados\\artefatos\\entrada\\chat";
const REGRAS_DE_ARTEFATO = [
  "Write(//c/Users/ana/Orquestrador de Agentes/dados/artefatos/entrada/chat/**)",
  "Edit(//c/Users/ana/Orquestrador de Agentes/dados/artefatos/entrada/chat/**)",
];

function anexoDoPedido(caminho: string, categoria: AnexoDaPergunta["categoria"], tipoDeMidia: string): AnexoDaPergunta {
  return {
    caminho,
    nome: caminho.split("\\").pop() ?? caminho,
    categoria,
    tipoDeMidia,
    rotulo: categoria === "imagem" ? "Imagem" : "PDF",
    tamanhoEmBytes: 1024,
    caminhoDoTexto: null,
    legado: false,
  };
}

function pergunta(alteracoes: Partial<PerguntaAoMotorDeChat> = {}): PerguntaAoMotorDeChat {
  return {
    motor: "claude-code",
    sessaoDoMotor: null,
    historico: HISTORICO_VAZIO,
    sessaoId: "sessao-1",
    sessaoIniciada: false,
    mensagem: "oi",
    instrucoes: "seja breve",
    anexos: [],
    pastaDosAnexos: null,
    pastaDaSessao: "C:\\dados\\chat\\sessao-1",
    pastaDosProjetos: "C:\\Users\\ana\\projetos",
    pastaDeArtefatos: PASTA_DE_ARTEFATOS,
    modelo: "haiku",
    esforco: "padrao",
    permitirArtefatosOnline: false,
    alteracoesAutorizadas: false,
    ...alteracoes,
  };
}

const LEITURA = ["WebSearch", "WebFetch", "Read", "Glob", "Grep"];
const TODAS = [...LEITURA, "Edit", "Write", "NotebookEdit", "PowerShell", "Bash"];
/** O que o chat tem com as alterações autorizadas: as dez mais a `Skill` e o `Agent`. */
const TODAS_E_SKILL = [...TODAS, "Skill", "Agent"];

/** Valores de uma opção variádica: tudo entre ela e a próxima opção. */
function valoresDe(argumentos: string[], opcao: string): string[] {
  const inicio = argumentos.indexOf(opcao) + 1;
  const fim = argumentos.findIndex((argumento, indice) => indice >= inicio && argumento.startsWith("--"));
  return argumentos.slice(inicio, fim === -1 ? undefined : fim);
}

/** Todas as pastas passadas em `--add-dir`, na ordem. */
function pastasLiberadas(argumentos: string[]): string[] {
  return argumentos.flatMap((argumento, indice) => (argumento === "--add-dir" ? [argumentos[indice + 1] ?? ""] : []));
}

describe("montarArgumentosDoChat", () => {
  it("pede saída em stream-json com mensagens parciais", () => {
    const argumentos = montarArgumentosDoChat(pergunta(), arquivos);

    expect(argumentos.slice(0, 7)).toEqual([
      "-p",
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      "--verbose",
      "--include-partial-messages",
    ]);
    expect(argumentos).toContain("--strict-mcp-config");
    expect(valoresDe(argumentos, "--permission-mode")).toEqual(["dontAsk"]);
    expect(valoresDe(argumentos, "--append-system-prompt-file")).toEqual(["instrucoes.txt"]);
    expect(valoresDe(argumentos, "--model")).toEqual(["haiku"]);
  });

  it("--tools traz sempre as dez ferramentas, e a Skill e o Agent só com autorização", () => {
    for (const alteracoesAutorizadas of [false, true]) {
      const argumentos = montarArgumentosDoChat(pergunta({ alteracoesAutorizadas }), arquivos);

      expect(valoresDe(argumentos, "--tools")).toEqual(alteracoesAutorizadas ? TODAS_E_SKILL : TODAS);
      expect(argumentos.includes("Agent")).toBe(alteracoesAutorizadas);
      // O chat não tem o executor dos orquestradores: nunca define agentes por conta própria.
      expect(argumentos).not.toContain("--agents");
    }
    expect([...FERRAMENTAS_DO_CHAT]).toEqual(TODAS);
  });

  it("sem autorização, --allowedTools libera só pesquisa, leitura e a gravação na pasta de artefatos", () => {
    const argumentos = montarArgumentosDoChat(pergunta({ alteracoesAutorizadas: false }), arquivos);
    const liberadas = valoresDe(argumentos, "--allowedTools");

    expect(liberadas).toEqual([...LEITURA, ...REGRAS_DE_ARTEFATO]);
    // Editar projetos e rodar comandos continuam negados (e pedem autorização).
    for (const ferramenta of ["Edit", "Write", "NotebookEdit", "PowerShell", "Bash"]) {
      expect(liberadas).not.toContain(ferramenta);
    }
  });

  it("libera a pasta de artefatos em --add-dir, com ou sem autorização", () => {
    for (const alteracoesAutorizadas of [false, true]) {
      const argumentos = montarArgumentosDoChat(pergunta({ alteracoesAutorizadas }), arquivos);

      expect(pastasLiberadas(argumentos)).toEqual(["C:\\Users\\ana\\projetos", PASTA_DE_ARTEFATOS]);
      expect(valoresDe(argumentos, "--tools")).toEqual(expect.arrayContaining(["Write", "Edit"]));
    }
  });

  it("com autorização, --allowedTools libera as dez ferramentas, a Skill e o Agent", () => {
    const argumentos = montarArgumentosDoChat(pergunta({ alteracoesAutorizadas: true }), arquivos);

    expect(valoresDe(argumentos, "--allowedTools")).toEqual(TODAS_E_SKILL);
  });

  it("sem autorização, a Skill e o Agent não entram em --tools nem em --allowedTools", () => {
    const argumentos = montarArgumentosDoChat(pergunta({ alteracoesAutorizadas: false }), arquivos);

    expect(argumentos).not.toContain("Skill");
    expect(argumentos).not.toContain("Agent");
    expect(valoresDe(argumentos, "--tools")).not.toContain("Agent");
    expect(valoresDe(argumentos, "--allowedTools")).not.toContain("Agent");
  });

  it("com autorização, o Agent entra nas duas listas e o chat continua sem --agents", () => {
    const argumentos = montarArgumentosDoChat(pergunta({ alteracoesAutorizadas: true }), arquivos);

    expect(valoresDe(argumentos, "--tools")).toContain("Agent");
    expect(valoresDe(argumentos, "--allowedTools")).toContain("Agent");
    expect(argumentos).not.toContain("--agents");
  });

  it("nega sempre .env* e o push forçado, com --disallowedTools por último", () => {
    for (const alteracoesAutorizadas of [false, true]) {
      const argumentos = montarArgumentosDoChat(pergunta({ alteracoesAutorizadas }), arquivos);
      const negados = valoresDe(argumentos, "--disallowedTools");

      expect(negados).toEqual(["Read(//c/Users/ana/projetos/**/.env*)", "Read(.env*)", ...COMANDOS_DE_PUSH_FORCADO]);
      expect(negados).toContain("PowerShell(git push *--force*)");
      expect(negados).toContain("Bash(git push * +*)");
      expect(argumentos.lastIndexOf("--disallowedTools")).toBe(argumentos.length - negados.length - 1);
      expect(argumentos.at(-1)).toBe(COMANDOS_DE_PUSH_FORCADO.at(-1));
      // Commit e push comuns não são bloqueados: dependem do pedido explícito do usuário.
      expect(negados).not.toContain("PowerShell(git commit:*)");
    }
  });

  it("passa --settings sempre, com o arquivo da configuração da sessão", () => {
    for (const alteracoesAutorizadas of [false, true]) {
      const argumentos = montarArgumentosDoChat(pergunta({ alteracoesAutorizadas }), arquivos);

      expect(valoresDe(argumentos, "--settings")).toEqual(["configuracoes.json"]);
    }
  });

  it("continua com --permission-mode dontAsk e a raiz dos projetos em --add-dir, com ou sem autorização", () => {
    const argumentos = montarArgumentosDoChat(pergunta({ alteracoesAutorizadas: true }), arquivos);

    expect(valoresDe(argumentos, "--permission-mode")).toEqual(["dontAsk"]);
    expect(valoresDe(argumentos, "--add-dir")).toEqual(["C:\\Users\\ana\\projetos"]);
  });

  it("adiciona a raiz dos projetos e, só com anexos, a pasta dos anexos", () => {
    const semAnexos = montarArgumentosDoChat(pergunta({ pastaDosAnexos: "C:\\anexos" }), arquivos);
    expect(valoresDe(semAnexos, "--add-dir")).toEqual(["C:\\Users\\ana\\projetos"]);
    expect(semAnexos).not.toContain("C:\\anexos");

    const comImagem = montarArgumentosDoChat(
      pergunta({ pastaDosAnexos: "C:\\anexos", anexos: [anexoDoPedido("C:\\anexos\\a.png", "imagem", "image/png")] }),
      arquivos,
    );
    expect(pastasLiberadas(comImagem)).toEqual(["C:\\Users\\ana\\projetos", PASTA_DE_ARTEFATOS, "C:\\anexos"]);
  });

  it("libera a pasta dos anexos também quando só há documentos", () => {
    const comDocumento = montarArgumentosDoChat(
      pergunta({
        pastaDosAnexos: "C:\\anexos",
        anexos: [anexoDoPedido("C:\\anexos\\relatorio.pdf", "documento", "application/pdf")],
      }),
      arquivos,
    );

    expect(pastasLiberadas(comDocumento)).toEqual(["C:\\Users\\ana\\projetos", PASTA_DE_ARTEFATOS, "C:\\anexos"]);
  });

  it("cria a sessão na primeira pergunta e retoma nas seguintes", () => {
    const primeira = montarArgumentosDoChat(pergunta(), arquivos);
    expect(valoresDe(primeira, "--session-id")).toEqual(["sessao-1"]);
    expect(primeira).not.toContain("--resume");

    const seguinte = montarArgumentosDoChat(pergunta({ sessaoIniciada: true }), arquivos);
    expect(valoresDe(seguinte, "--resume")).toEqual(["sessao-1"]);
    expect(seguinte).not.toContain("--session-id");
  });

  it("manda --effort só com esforço escolhido", () => {
    expect(montarArgumentosDoChat(pergunta(), arquivos)).not.toContain("--effort");
    expect(valoresDe(montarArgumentosDoChat(pergunta({ esforco: "baixo" }), arquivos), "--effort")).toEqual(["low"]);
    expect(valoresDe(montarArgumentosDoChat(pergunta({ esforco: "maximo" }), arquivos), "--effort")).toEqual(["max"]);
  });

  describe("artefatos online no claude.ai", () => {
    const ONLINE = ["Artifact", "ArtifactCheck", "ArtifactData"];

    it("desligada, nenhuma ferramenta online entra", () => {
      for (const alteracoesAutorizadas of [false, true]) {
        expect(montarArgumentosDoChat(pergunta({ alteracoesAutorizadas }), arquivos).join(" ")).not.toContain("Artifact");
      }
    });

    it("ligada, entram em --tools e em --allowedTools, com ou sem autorização", () => {
      const sem = montarArgumentosDoChat(pergunta({ permitirArtefatosOnline: true }), arquivos);
      const com = montarArgumentosDoChat(pergunta({ permitirArtefatosOnline: true, alteracoesAutorizadas: true }), arquivos);

      expect(valoresDe(sem, "--tools")).toEqual([...TODAS, ...ONLINE]);
      expect(valoresDe(sem, "--allowedTools")).toEqual([...LEITURA, ...REGRAS_DE_ARTEFATO, ...ONLINE]);
      expect(valoresDe(com, "--allowedTools")).toEqual([...TODAS_E_SKILL, ...ONLINE]);
    });

    it("o ambiente leva as variáveis que habilitam os artefatos em claude -p só com a opção ligada", () => {
      const ligado = montarAmbienteDoChat({ PATH: "x" }, "padrao", true);
      const desligado = montarAmbienteDoChat({ PATH: "x" }, "padrao");

      expect(ligado.CLAUDE_CODE_ARTIFACT).toBe("1");
      expect(ligado.CLAUDE_CODE_ARTIFACT_AUTO_OPEN).toBe("0");
      expect(desligado).not.toHaveProperty("CLAUDE_CODE_ARTIFACT");
      expect(desligado).not.toHaveProperty("CLAUDE_CODE_ARTIFACT_AUTO_OPEN");
    });

    it("desligado apaga a CLAUDE_CODE_ARTIFACT herdada; ligado força o AUTO_OPEN em 0", () => {
      const herdado = { PATH: "x", CLAUDE_CODE_ARTIFACT: "1", CLAUDE_CODE_ARTIFACT_AUTO_OPEN: "1" };

      expect(montarAmbienteDoChat(herdado, "padrao")).not.toHaveProperty("CLAUDE_CODE_ARTIFACT");
      expect(montarAmbienteDoChat(herdado, "padrao", true).CLAUDE_CODE_ARTIFACT_AUTO_OPEN).toBe("0");
    });

    it("com ultracode, o Workflow vem antes das ferramentas online", () => {
      const argumentos = montarArgumentosDoChat(pergunta({ esforco: "ultracode", permitirArtefatosOnline: true }), arquivos);

      expect(valoresDe(argumentos, "--tools")).toEqual([...TODAS, "Workflow", ...ONLINE]);
    });
  });

  describe("com esforço ultracode", () => {
    it("manda --effort ultracode e acrescenta o Workflow às ferramentas da sessão", () => {
      const argumentos = montarArgumentosDoChat(pergunta({ esforco: "ultracode" }), arquivos);

      expect(valoresDe(argumentos, "--effort")).toEqual(["ultracode"]);
      expect(valoresDe(argumentos, "--tools")).toEqual([...TODAS, "Workflow"]);
    });

    it("libera o Workflow sem autorização, junto da leitura e da pasta de artefatos", () => {
      const argumentos = montarArgumentosDoChat(pergunta({ esforco: "ultracode" }), arquivos);

      expect(valoresDe(argumentos, "--allowedTools")).toEqual([...LEITURA, ...REGRAS_DE_ARTEFATO, "Workflow"]);
    });

    it("com alterações autorizadas, libera tudo mais o Workflow", () => {
      const argumentos = montarArgumentosDoChat(
        pergunta({ esforco: "ultracode", alteracoesAutorizadas: true }),
        arquivos,
      );

      expect(valoresDe(argumentos, "--allowedTools")).toEqual([...TODAS, "Workflow", "Skill", "Agent"]);
    });

    it("nos outros esforços, o Workflow não aparece", () => {
      for (const esforco of ["padrao", "extra_alto", "maximo"] as const) {
        expect(montarArgumentosDoChat(pergunta({ esforco }), arquivos)).not.toContain("Workflow");
      }
    });

    it("tira CLAUDE_CODE_EFFORT_LEVEL do ambiente", () => {
      expect(montarAmbienteDoChat({ CLAUDE_CODE_EFFORT_LEVEL: "high" }, "ultracode").CLAUDE_CODE_EFFORT_LEVEL).toBeUndefined();
    });
  });
});

describe("configuracoesDaSessaoDoChat", () => {
  it("desliga a atribuição Co-authored-by com textos vazios", () => {
    expect(configuracoesDaSessaoDoChat()).toEqual({ attribution: { commit: "", pr: "" } });
    expect(JSON.stringify(configuracoesDaSessaoDoChat())).toBe('{"attribution":{"commit":"","pr":""}}');
  });
});

describe("caminhoParaRegraDePermissao", () => {
  it("converte caminho do Windows para o formato POSIX absoluto das regras", () => {
    expect(caminhoParaRegraDePermissao("C:\\Users\\ana\\projetos\\")).toBe("//c/Users/ana/projetos");
    expect(caminhoParaRegraDePermissao("D:/trabalho")).toBe("//d/trabalho");
  });

  it("mantém caminho POSIX e escapa caracteres de padrão do gitignore", () => {
    expect(caminhoParaRegraDePermissao("/home/ana/projetos")).toBe("//home/ana/projetos");
    expect(caminhoParaRegraDePermissao("C:\\x\\[novo]")).toBe("//c/x/\\[novo\\]");
  });

  it("a regra cobre .env, .env.local e .env.production em qualquer subpasta", () => {
    expect(regrasDeNegacaoDoChat("C:\\p")[0]).toBe("Read(//c/p/**/.env*)");
  });
});

describe("montarAmbienteDoChat", () => {
  it("limita a saída do Bash a 15 mil e não mexe na janela de contexto", () => {
    const ambiente = montarAmbienteDoChat({ PATH: "x" }, "padrao");

    expect(ambiente.CLAUDE_CODE_AUTO_COMPACT_WINDOW).toBeUndefined();
    expect(ambiente.BASH_MAX_OUTPUT_LENGTH).toBe("15000");
    expect(montarAmbienteDoChat({ BASH_MAX_OUTPUT_LENGTH: "40000" }, "padrao").BASH_MAX_OUTPUT_LENGTH).toBe("40000");
  });

  const base = {
    PATH: "x",
    CLAUDECODE: "1",
    CLAUDE_CODE_ENTRYPOINT: "cli",
    CLAUDE_CODE_SESSION_ID: "pai",
    CLAUDE_CODE_EFFORT_LEVEL: "high",
  };

  it("remove as variáveis da sessão pai", () => {
    const ambiente = montarAmbienteDoChat(base, "padrao");

    expect(ambiente.CLAUDECODE).toBeUndefined();
    expect(ambiente.CLAUDE_CODE_ENTRYPOINT).toBeUndefined();
    expect(ambiente.CLAUDE_CODE_SESSION_ID).toBeUndefined();
    expect(ambiente.PATH).toBe("x");
  });

  it("não repassa a chave de acesso do app, a porta nem a pasta de dados", () => {
    const ambiente = montarAmbienteDoChat(
      {
        ...base,
        ORQUESTRADOR_CHAVE_DE_ACESSO: "a".repeat(64),
        ORQUESTRADOR_URL_DE_DOWNLOAD: "https://x",
        PORTA: "3200",
        PASTA_DADOS: "/dados",
      },
      "padrao",
    );

    expect(ambiente.ORQUESTRADOR_CHAVE_DE_ACESSO).toBeUndefined();
    expect(ambiente.ORQUESTRADOR_URL_DE_DOWNLOAD).toBeUndefined();
    expect(ambiente.PORTA).toBeUndefined();
    expect(ambiente.PASTA_DADOS).toBeUndefined();
    expect(ambiente.PATH).toBe("x");
  });

  it("tira CLAUDE_CODE_EFFORT_LEVEL só com esforço escolhido", () => {
    expect(montarAmbienteDoChat(base, "padrao").CLAUDE_CODE_EFFORT_LEVEL).toBe("high");
    expect(montarAmbienteDoChat(base, "baixo").CLAUDE_CODE_EFFORT_LEVEL).toBeUndefined();
  });

  it("não altera o ambiente recebido", () => {
    montarAmbienteDoChat(base, "baixo");
    expect(base.CLAUDECODE).toBe("1");
  });
});
