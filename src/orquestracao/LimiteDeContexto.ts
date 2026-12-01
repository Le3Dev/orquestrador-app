import { ErroDeOrquestracao } from "./ErroDeOrquestracao";

/** Contexto, em tokens, a partir do qual uma sessão longa é compactada (escolha do usuário). */
export const LIMITE_DE_CONTEXTO_PADRAO = 1_000_000;

/**
 * Tamanho de contexto (em tokens) de uma sessão a partir do qual o Orquestrador
 * a compacta antes do próximo pedido. Objeto de valor imutável.
 *
 * Cada turno relê todo o contexto da sessão; sem compactar, sessões longas
 * ficam cada vez mais caras.
 */
export class LimiteDeContexto {
  private constructor(public readonly tokens: number) {}

  static padrao(): LimiteDeContexto {
    return new LimiteDeContexto(LIMITE_DE_CONTEXTO_PADRAO);
  }

  static de(tokens: number): LimiteDeContexto {
    if (!Number.isInteger(tokens) || tokens < 1) {
      throw new ErroDeOrquestracao("dados_invalidos", "O limite de contexto deve ser um número inteiro positivo de tokens.");
    }
    return new LimiteDeContexto(tokens);
  }

  /** O contexto já chegou ao limite (igual conta como atingido)? */
  atingidoPor(contextoEmTokens: number): boolean {
    return contextoEmTokens >= this.tokens;
  }
}
