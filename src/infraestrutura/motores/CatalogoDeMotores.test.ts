import { describe, expect, it, vi } from "vitest";

import { CatalogoDeMotores, DependenciasDoCatalogo, versaoNaSaida } from "./CatalogoDeMotores";
import { ExecutorDeComandoCurto, SaidaCurta } from "./ExecucaoCurtaDeCli";

const CAMINHOS = { "claude-code": "claude", codex: "codex", copilot: "copilot", antigravity: "agy" } as const;

function saida(parcial: Partial<SaidaCurta>): SaidaCurta {
  return { codigoDeSaida: 0, saida: "", erro: "", tempoEsgotado: false, falhaAoIniciar: null, ...parcial };
}

/** O que cada CLI responde, por "executável argumento1 argumento2". */
function comandosFalsos(respostas: Record<string, Partial<SaidaCurta>>): ExecutorDeComandoCurto & ReturnType<typeof vi.fn> {
  return vi.fn(async (executavel: string, argumentos: readonly string[]) => {
    const chave = `${executavel} ${argumentos.join(" ")}`;
    const resposta = respostas[chave];
    if (resposta === undefined) throw new Error(`Comando inesperado: ${chave}`);
    return saida(resposta);
  });
}

function catalogo(
  instalados: Record<string, string>,
  respostas: Record<string, Partial<SaidaCurta>>,
  extras: Partial<DependenciasDoCatalogo> = {},
): { catalogo: CatalogoDeMotores; executar: ReturnType<typeof comandosFalsos> } {
  const executar = comandosFalsos(respostas);
  return {
    executar,
    catalogo: new CatalogoDeMotores({
      caminhos: CAMINHOS,
      executar,
      procurar: (nome) => instalados[nome] ?? null,
      verificarLoginDoCopilot: async () => true,
      verificarLoginDoAntigravity: async () => true,
      ...extras,
    }),
  };
}

const TUDO_INSTALADO = { claude: "/bin/claude", codex: "/bin/codex", copilot: "/bin/copilot", agy: "/bin/agy" };
const RESPOSTAS_COMPLETAS: Record<string, Partial<SaidaCurta>> = {
  "/bin/claude --version": { saida: "2.1.322 (Claude Code)" },
  '/bin/claude auth status': { saida: JSON.stringify({ loggedIn: true, authMethod: "claude.ai", email: "alguem@exemplo.com" }) },
  "/bin/codex --version": { saida: "codex-cli 0.169.0" },
  "/bin/codex login status": { saida: "Logged in using ChatGPT" },
  "/bin/copilot --version": { saida: "GitHub Copilot CLI 1.0.83.\nRun 'copilot update' to check for updates." },
  "/bin/agy --version": { saida: "0.21.0" },
};

describe("CatalogoDeMotores", () => {
  it("lista os quatro motores na ordem, com caminho, versão e login", async () => {
    const { catalogo: motores } = catalogo(TUDO_INSTALADO, RESPOSTAS_COMPLETAS);

    const comuns = { tipo: "embutido", instalado: true, logado: true, mensagem: null };
    expect(await motores.listar()).toEqual([
      { ...comuns, motor: "claude-code", rotulo: "Claude Code", nomeCurto: "Claude", versao: "2.1.322", caminho: "/bin/claude", comandoDeLogin: "claude", aceitaModelosClaude: true },
      { ...comuns, motor: "codex", rotulo: "Codex", nomeCurto: "Codex", versao: "0.169.0", caminho: "/bin/codex", comandoDeLogin: "codex login", aceitaModelosClaude: false },
      { ...comuns, motor: "copilot", rotulo: "GitHub Copilot CLI", nomeCurto: "Copilot", versao: "1.0.83", caminho: "/bin/copilot", comandoDeLogin: "copilot login", aceitaModelosClaude: false },
      { ...comuns, motor: "antigravity", rotulo: "Antigravity CLI", nomeCurto: "Antigravity", versao: "0.21.0", caminho: "/bin/agy", comandoDeLogin: "agy", aceitaModelosClaude: false },
    ]);
  });

  it("não devolve dados pessoais do login (o e-mail do Claude fica de fora)", async () => {
    const { catalogo: motores } = catalogo(TUDO_INSTALADO, RESPOSTAS_COMPLETAS);

    expect(JSON.stringify(await motores.listar())).not.toContain("alguem@exemplo.com");
  });

  it("diz como instalar o que não está instalado, sem consultar nada dele", async () => {
    const { catalogo: motores, executar } = catalogo(
      { claude: "/bin/claude" },
      { "/bin/claude --version": { saida: "2.1.322" }, "/bin/claude auth status": { saida: '{"loggedIn":true}' } },
    );

    const [, codex, copilot, antigravity] = await motores.listar();

    expect(codex).toMatchObject({ motor: "codex", instalado: false, versao: null, caminho: null, logado: null });
    expect(codex?.mensagem).toContain("irm https://chatgpt.com/codex/install.ps1 | iex");
    expect(codex?.mensagem).toContain("curl -fsSL https://chatgpt.com/codex/install.sh | sh");
    expect(copilot?.mensagem).toContain("npm install -g @github/copilot");
    expect(antigravity?.mensagem).toContain("https://antigravity.google/cli/install.ps1");
    expect(executar).toHaveBeenCalledTimes(2);
  });

  it("marca como não logado e diz como entrar", async () => {
    const { catalogo: motores } = catalogo(TUDO_INSTALADO, {
      ...RESPOSTAS_COMPLETAS,
      "/bin/claude auth status": { codigoDeSaida: 1, saida: '{"loggedIn":false}' },
      "/bin/codex login status": { codigoDeSaida: 1, saida: "Not logged in" },
    }, { verificarLoginDoCopilot: async () => false, verificarLoginDoAntigravity: async () => false });

    const [claude, codex, copilot, antigravity] = await motores.listar();

    expect(claude).toMatchObject({ logado: false, mensagem: expect.stringContaining("/login") });
    expect(codex).toMatchObject({ logado: false, mensagem: expect.stringContaining("codex login") });
    expect(copilot).toMatchObject({ logado: false, mensagem: expect.stringContaining("copilot login") });
    expect(antigravity).toMatchObject({ logado: false, mensagem: expect.stringContaining("GEMINI_API_KEY") });
  });

  it("deixa o login como nulo quando não dá para saber, sem tratar como erro", async () => {
    const { catalogo: motores } = catalogo(TUDO_INSTALADO, {
      ...RESPOSTAS_COMPLETAS,
      "/bin/codex login status": { codigoDeSaida: 2, erro: "erro estranho" },
      "/bin/claude auth status": { tempoEsgotado: true, codigoDeSaida: null },
    }, { verificarLoginDoCopilot: async () => null, verificarLoginDoAntigravity: async () => null });

    const [claude, codex, copilot, antigravity] = await motores.listar();

    expect(claude).toMatchObject({ instalado: true, logado: null, mensagem: null });
    expect(codex).toMatchObject({ instalado: true, logado: null, mensagem: null });
    expect(copilot).toMatchObject({ instalado: true, logado: null, mensagem: null });
    expect(antigravity).toMatchObject({ instalado: true, logado: null, mensagem: null });
  });

  it("trata um executável que não roda como não instalado, com o motivo", async () => {
    const { catalogo: motores } = catalogo(TUDO_INSTALADO, {
      ...RESPOSTAS_COMPLETAS,
      "/bin/codex --version": { codigoDeSaida: null, falhaAoIniciar: "EACCES" },
    });

    const codex = (await motores.listar())[1];

    expect(codex).toMatchObject({ instalado: false, caminho: "/bin/codex" });
    expect(codex?.mensagem).toContain("EACCES");
  });

  it("guarda a resposta por um tempo, divide a consulta entre chamadas simultâneas e refaz ao renovar", async () => {
    let agora = 1_000;
    const { catalogo: motores, executar } = catalogo(TUDO_INSTALADO, RESPOSTAS_COMPLETAS, { validadeMs: 60_000, agora: () => agora });

    await Promise.all([motores.listar(), motores.listar()]);
    const chamadas = executar.mock.calls.length;
    await motores.listar();
    expect(executar.mock.calls.length).toBe(chamadas);

    agora += 30_000;
    await motores.listar();
    expect(executar.mock.calls.length).toBe(chamadas);

    await motores.listar(true);
    expect(executar.mock.calls.length).toBe(chamadas * 2);

    agora += 61_000;
    await motores.listar();
    expect(executar.mock.calls.length).toBe(chamadas * 3);
  });

  it("devolve a situação de um motor só", async () => {
    const { catalogo: motores } = catalogo(TUDO_INSTALADO, RESPOSTAS_COMPLETAS);

    expect(await motores.situacaoDe("codex")).toMatchObject({ motor: "codex", versao: "0.169.0" });
    expect(await motores.situacaoDe("grok")).toBeNull();
  });

  it("testar consulta só aquele embutido, sem a resposta guardada, e a guarda no lugar da antiga", async () => {
    const { catalogo: motores, executar } = catalogo(TUDO_INSTALADO, RESPOSTAS_COMPLETAS);
    await motores.listar();
    const antes = executar.mock.calls.length;

    const situacao = await motores.testar("codex");

    expect(situacao).toMatchObject({ motor: "codex", versao: "0.169.0", logado: true });
    expect(executar.mock.calls.slice(antes).map(([executavel]) => executavel)).toEqual(["/bin/codex", "/bin/codex"]);
    expect(await motores.testar("grok")).toBeNull();
  });
});

describe("CatalogoDeMotores com agentes ACP cadastrados", () => {
  const QWEN = {
    id: "qwen-code",
    nome: "Qwen Code",
    comando: "qwen",
    argumentos: ["--acp"],
    comoInstalar: "npm install -g @qwen-code/qwen-code",
    comoEntrar: "qwen",
  };
  const GOOSE = { id: "goose", nome: "Goose", comando: "goose", argumentos: ["acp"], comoInstalar: null, comoEntrar: null };

  it("lista os cadastrados depois dos embutidos, com versão e login pela conversa ACP", async () => {
    const verificarAgenteAcp = vi.fn(async (_executavel: string, agente: { id: string }) =>
      agente.id === "qwen-code" ? { versao: "0.26.9", logado: false, erro: null } : { versao: null, logado: true, erro: null },
    );
    const { catalogo: motores } = catalogo({ ...TUDO_INSTALADO, qwen: "/bin/qwen", goose: "/bin/goose" }, RESPOSTAS_COMPLETAS, {
      agentesCadastrados: () => [GOOSE, QWEN],
      verificarAgenteAcp,
    });

    const lista = await motores.listar();

    expect(lista.map((situacao) => situacao.motor)).toEqual(["claude-code", "codex", "copilot", "antigravity", "goose", "qwen-code"]);
    expect(lista[5]).toEqual({
      motor: "qwen-code",
      rotulo: "Qwen Code",
      nomeCurto: "Qwen Code",
      tipo: "acp",
      instalado: true,
      versao: "0.26.9",
      caminho: "/bin/qwen",
      logado: false,
      mensagem: "Entre no Qwen Code: rode `qwen` no terminal.",
      comandoDeLogin: "qwen",
      aceitaModelosClaude: false,
    });
    expect(lista[4]).toMatchObject({ motor: "goose", logado: true, mensagem: null, comandoDeLogin: null });
    expect(verificarAgenteAcp).toHaveBeenCalledWith("/bin/qwen", QWEN);
  });

  it("um agente cujo comando não existe aparece como não instalado, com o como instalar", async () => {
    const verificarAgenteAcp = vi.fn();
    const { catalogo: motores } = catalogo(TUDO_INSTALADO, RESPOSTAS_COMPLETAS, {
      agentesCadastrados: () => [QWEN, GOOSE],
      verificarAgenteAcp,
    });

    const [qwen, goose] = (await motores.listar()).slice(4);

    expect(qwen).toMatchObject({ instalado: false, caminho: null, logado: null, mensagem: "Instale o Qwen Code (npm install -g @qwen-code/qwen-code) e teste de novo." });
    expect(goose?.mensagem).toContain('O comando "goose" não foi encontrado');
    expect(verificarAgenteAcp).not.toHaveBeenCalled();
  });

  it("um erro na conversa ACP vira a mensagem, com o login desconhecido", async () => {
    const { catalogo: motores } = catalogo({ ...TUDO_INSTALADO, qwen: "/bin/qwen" }, RESPOSTAS_COMPLETAS, {
      agentesCadastrados: () => [QWEN],
      verificarAgenteAcp: async () => ({ versao: null, logado: null, erro: "o processo terminou" }),
    });

    const qwen = (await motores.listar())[4];

    expect(qwen).toMatchObject({ instalado: true, logado: null });
    expect(qwen?.mensagem).toContain("o processo terminou");
  });

  it("guarda a consulta do agente enquanto o comando não muda; testar refaz só a dele", async () => {
    let agentes = [QWEN];
    const verificarAgenteAcp = vi.fn(async () => ({ versao: "1.0.0", logado: true, erro: null }));
    const { catalogo: motores } = catalogo({ ...TUDO_INSTALADO, qwen: "/bin/qwen", "/opt/qwen": "/opt/qwen" }, RESPOSTAS_COMPLETAS, {
      agentesCadastrados: () => agentes,
      verificarAgenteAcp,
    });

    await motores.listar();
    await motores.listar();
    expect(verificarAgenteAcp).toHaveBeenCalledTimes(1);

    // Renomear não refaz a consulta, mas o nome novo aparece na hora.
    agentes = [{ ...QWEN, nome: "Qwen" }];
    expect((await motores.listar())[4]?.rotulo).toBe("Qwen");
    expect(verificarAgenteAcp).toHaveBeenCalledTimes(1);

    // Trocar o comando refaz.
    agentes = [{ ...QWEN, comando: "/opt/qwen" }];
    expect((await motores.listar())[4]?.caminho).toBe("/opt/qwen");
    expect(verificarAgenteAcp).toHaveBeenCalledTimes(2);

    expect(await motores.testar("qwen-code")).toMatchObject({ motor: "qwen-code", tipo: "acp", versao: "1.0.0" });
    expect(verificarAgenteAcp).toHaveBeenCalledTimes(3);

    // Removido do cadastro, some da lista e não se testa mais.
    agentes = [];
    expect((await motores.listar()).map((situacao) => situacao.motor)).toHaveLength(4);
    expect(await motores.testar("qwen-code")).toBeNull();
  });
});

describe("versaoNaSaida", () => {
  it("acha o número da versão no que cada CLI escreve", () => {
    expect(versaoNaSaida("codex-cli 0.169.0")).toBe("0.169.0");
    expect(versaoNaSaida("GitHub Copilot CLI 1.0.83.")).toBe("1.0.83");
    expect(versaoNaSaida("2.1.322 (Claude Code)")).toBe("2.1.322");
    expect(versaoNaSaida("1.2.3-beta.4")).toBe("1.2.3-beta.4");
    expect(versaoNaSaida("sem versão")).toBeNull();
  });
});
