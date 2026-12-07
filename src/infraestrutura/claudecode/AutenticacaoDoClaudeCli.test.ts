import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ExecutorDeComandoCurto, SaidaCurta } from "../motores/ExecucaoCurtaDeCli";
import { AutenticacaoDoClaudeCli } from "./AutenticacaoDoClaudeCli";

function saida(parcial: Partial<SaidaCurta>): SaidaCurta {
  return { codigoDeSaida: 0, saida: "", erro: "", tempoEsgotado: false, falhaAoIniciar: null, ...parcial };
}

describe("AutenticacaoDoClaudeCli", () => {
  let base: string;
  let pasta: string;
  let chamadas: Array<{ executavel: string; argumentos: readonly string[]; ambiente: NodeJS.ProcessEnv | undefined }>;
  let resposta: SaidaCurta;
  let disparos: Array<{ comando: string; argumentos: readonly string[]; ambiente: NodeJS.ProcessEnv }>;
  let auth: AutenticacaoDoClaudeCli;

  beforeEach(async () => {
    base = await mkdtemp(path.join(tmpdir(), "contas-claude-"));
    pasta = path.join(base, "principal");
    chamadas = [];
    disparos = [];
    resposta = saida({});
    const executar: ExecutorDeComandoCurto = async (executavel, argumentos, opcoes) => {
      chamadas.push({ executavel, argumentos, ambiente: opcoes.ambiente });
      return resposta;
    };
    auth = new AutenticacaoDoClaudeCli(
      "claude",
      { PATH: "x", ANTHROPIC_API_KEY: "outra" },
      executar,
      async (comando, argumentos, ambiente) => {
        disparos.push({ comando, argumentos, ambiente });
      },
    );
  });

  afterEach(async () => {
    await rm(base, { recursive: true, force: true });
  });

  it("status: roda `claude auth status --json` com CLAUDE_CONFIG_DIR da conta e lê conectada, e-mail e plano", async () => {
    resposta = saida({
      saida: JSON.stringify({ loggedIn: true, authMethod: "claude.ai", email: "eu@x.com", subscriptionType: "max", orgId: "segredo" }),
    });

    expect(await auth.status(pasta)).toEqual({ conectada: true, email: "eu@x.com", plano: "max" });
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]).toMatchObject({ executavel: "claude", argumentos: ["auth", "status", "--json"] });
    expect(chamadas[0]?.ambiente?.CLAUDE_CONFIG_DIR).toBe(pasta);
  });

  it("status: conta sem login, ou com login por chave de API, vale como desconectada", async () => {
    resposta = saida({ codigoDeSaida: 1, saida: JSON.stringify({ loggedIn: false }) });
    expect(await auth.status(pasta)).toEqual({ conectada: false, email: null, plano: null });

    resposta = saida({ saida: JSON.stringify({ loggedIn: true, authMethod: "api_key" }) });
    expect(await auth.status(pasta)).toEqual({ conectada: false, email: null, plano: null });
  });

  it("status: falha ao iniciar, tempo esgotado e saída ilegível viram erro claro", async () => {
    resposta = saida({ falhaAoIniciar: "ENOENT", codigoDeSaida: null });
    await expect(auth.status(pasta)).rejects.toThrow(/não foi possível iniciar o Claude Code \(ENOENT\)/);
    resposta = saida({ tempoEsgotado: true, codigoDeSaida: null });
    await expect(auth.status(pasta)).rejects.toThrow(/demorou demais/);
    resposta = saida({ saida: "isto não é json" });
    await expect(auth.status(pasta)).rejects.toThrow(/resposta inesperada/);
  });

  it("iniciarLogin: dispara `claude auth login --claudeai` desacoplado com CLAUDE_CONFIG_DIR da conta", async () => {
    await auth.iniciarLogin(pasta);

    expect(disparos).toHaveLength(1);
    expect(disparos[0]).toMatchObject({ comando: "claude", argumentos: ["auth", "login", "--claudeai"] });
    expect(disparos[0]?.ambiente.CLAUDE_CONFIG_DIR).toBe(pasta);
    // O resto do ambiente segue; nada de token é lido ou gravado pelo app.
    expect(disparos[0]?.ambiente.PATH).toBe("x");
  });

  it("sair: roda `claude auth logout` na pasta da conta e falha com a mensagem do CLI", async () => {
    await auth.sair(pasta);
    expect(chamadas[0]).toMatchObject({ argumentos: ["auth", "logout"] });
    expect(chamadas[0]?.ambiente?.CLAUDE_CONFIG_DIR).toBe(pasta);

    resposta = saida({ codigoDeSaida: 1, erro: "não há login" });
    await expect(auth.sair(pasta)).rejects.toThrow("não há login");
  });
});
