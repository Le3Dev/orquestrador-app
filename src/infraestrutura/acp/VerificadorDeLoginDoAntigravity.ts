import { tmpdir } from "node:os";

import { ambienteSemSessaoPai } from "../claudecode/ArgumentosDoClaudeCode";
import { VerificadorDeLogin } from "../motores/CatalogoDeMotores";
import { ExecutorDeComandoCurto, executarComandoCurto } from "../motores/ExecucaoCurtaDeCli";

const LIMITE_DA_VERIFICACAO_MS = 15_000;

/**
 * O Antigravity CLI tem `agy login --status`: sai com 0 se há login e com 1 se não há.
 *
 * Verdadeiro: logado. Falso: não logado. Nulo: não deu para saber (tempo esgotado,
 * executável ausente, outro código de saída).
 */
export function criarVerificadorDeLoginDoAntigravity(executar: ExecutorDeComandoCurto = executarComandoCurto): VerificadorDeLogin {
  return async (executavel) => {
    try {
      const saida = await executar(executavel, ["login", "--status"], {
        pasta: tmpdir(),
        ambiente: { ...ambienteSemSessaoPai(process.env), NO_COLOR: "1" },
        limiteMs: LIMITE_DA_VERIFICACAO_MS,
      });
      if (saida.falhaAoIniciar !== null || saida.tempoEsgotado) {
        return null;
      }
      if (saida.codigoDeSaida === 0) {
        return true;
      }
      return saida.codigoDeSaida === 1 ? false : null;
    } catch {
      return null;
    }
  };
}

export const verificarLoginDoAntigravity: VerificadorDeLogin = criarVerificadorDeLoginDoAntigravity();
