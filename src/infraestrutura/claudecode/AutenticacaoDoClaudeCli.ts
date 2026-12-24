import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";

import { AutenticacaoDoClaude, StatusDeAutenticacao } from "../../contas-do-claude/ServicoDeContasDoClaude";
import { ExecutorDeComandoCurto, executarComandoCurto } from "../motores/ExecucaoCurtaDeCli";
import { comandoParaProcesso } from "../motores/ExecutavelDoCli";

const LIMITE_DO_COMANDO_MS = 20_000;

/** Dispara um processo solto (o login): sem esperar o fim, sem prender o servidor. */
export type DisparadorDeProcesso = (comando: string, argumentos: readonly string[], ambiente: NodeJS.ProcessEnv) => Promise<void>;

const dispararDesacoplado: DisparadorDeProcesso = (comando, argumentos, ambiente) =>
  new Promise<void>((resolver, rejeitar) => {
    const alvo = comandoParaProcesso(comando, argumentos);
    const filho = spawn(alvo.comando, alvo.argumentos, {
      env: ambiente,
      stdio: "ignore",
      detached: true,
      windowsHide: true,
      windowsVerbatimArguments: alvo.verbatim,
    });
    filho.once("error", rejeitar);
    filho.once("spawn", () => {
      filho.unref();
      resolver();
    });
  });

function ambienteDaConta(base: NodeJS.ProcessEnv, pastaDeConfiguracao: string): NodeJS.ProcessEnv {
  return { ...base, CLAUDE_CONFIG_DIR: pastaDeConfiguracao };
}

function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() !== "" ? valor.trim() : null;
}

/**
 * `AutenticacaoDoClaude` sobre o CLI: `claude auth status --json`, `claude auth
 * login --claudeai` e `claude auth logout`, sempre com `CLAUDE_CONFIG_DIR`
 * apontando para a pasta da conta. O app só lê o que o status diz (conectada,
 * e-mail, plano); o token fica onde o `claude` o guarda e nunca é lido.
 */
export class AutenticacaoDoClaudeCli implements AutenticacaoDoClaude {
  constructor(
    private readonly caminhoDoClaudeCode: string,
    private readonly ambiente: NodeJS.ProcessEnv = process.env,
    private readonly executar: ExecutorDeComandoCurto = executarComandoCurto,
    private readonly disparar: DisparadorDeProcesso = dispararDesacoplado,
  ) {}

  async status(pastaDeConfiguracao: string): Promise<StatusDeAutenticacao> {
    await mkdir(pastaDeConfiguracao, { recursive: true });
    const saida = await this.executar(this.caminhoDoClaudeCode, ["auth", "status", "--json"], {
      ambiente: ambienteDaConta(this.ambiente, pastaDeConfiguracao),
      limiteMs: LIMITE_DO_COMANDO_MS,
    });
    if (saida.falhaAoIniciar !== null) {
      throw new Error(`não foi possível iniciar o Claude Code (${saida.falhaAoIniciar})`);
    }
    if (saida.tempoEsgotado) {
      throw new Error("o Claude Code demorou demais para responder");
    }
    try {
      const lido: unknown = JSON.parse(saida.saida);
      if (typeof lido === "object" && lido !== null) {
        const dados = lido as Record<string, unknown>;
        // Só a assinatura (claude.ai) vale: login por chave de API ou console não entra nas contas.
        const assinatura = dados["loggedIn"] === true && (dados["authMethod"] === undefined || dados["authMethod"] === "claude.ai");
        return assinatura
          ? { conectada: true, email: texto(dados["email"]), plano: texto(dados["subscriptionType"]) }
          : { conectada: false, email: null, plano: null };
      }
    } catch {
      // Sem JSON: cai no erro abaixo.
    }
    throw new Error("resposta inesperada de `claude auth status --json`");
  }

  async iniciarLogin(pastaDeConfiguracao: string): Promise<void> {
    await mkdir(pastaDeConfiguracao, { recursive: true });
    await this.disparar(this.caminhoDoClaudeCode, ["auth", "login", "--claudeai"], ambienteDaConta(this.ambiente, pastaDeConfiguracao));
  }

  async sair(pastaDeConfiguracao: string): Promise<void> {
    await mkdir(pastaDeConfiguracao, { recursive: true });
    const saida = await this.executar(this.caminhoDoClaudeCode, ["auth", "logout"], {
      ambiente: ambienteDaConta(this.ambiente, pastaDeConfiguracao),
      limiteMs: LIMITE_DO_COMANDO_MS,
    });
    if (saida.falhaAoIniciar !== null) {
      throw new Error(`não foi possível iniciar o Claude Code (${saida.falhaAoIniciar})`);
    }
    if (saida.tempoEsgotado) {
      throw new Error("o Claude Code demorou demais para responder");
    }
    if (saida.codigoDeSaida !== 0) {
      throw new Error(saida.erro !== "" ? saida.erro : `o Claude Code saiu com código ${String(saida.codigoDeSaida)}`);
    }
  }
}
