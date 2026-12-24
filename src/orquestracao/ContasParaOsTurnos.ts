import { ContaDoClaude, ContaEscolhida } from "../contas-do-claude/ContaDoClaude";

/**
 * Porta da orquestração para as contas do Claude (principal e secundária): o
 * que ela precisa saber para escolher a conta de cada turno e trocar de conta
 * quando uma bate o limite de uso. Quem implementa é o `ServicoDeContasDoClaude`.
 * Sem esta porta, ou sem conta conectada, o Claude Code roda com o login padrão da máquina.
 */
export interface ContasParaOsTurnos {
  /** A conta de um pedido novo; `null` sem nenhuma conta conectada. */
  escolherParaPedidoNovo(instante: Date): Promise<ContaEscolhida | null>;
  /** A conta com esta pasta de configuração (para continuar a sessão de um turno que já rodou nela). */
  pastaDe(conta: ContaDoClaude): ContaEscolhida;
  /** Até quando a conta está esgotada, se ainda está. */
  esgotadaAte(conta: ContaDoClaude, instante?: Date): string | null;
  /** A conta bateu o limite de uso; sem horário, nada é guardado. */
  registrarEsgotada(conta: ContaDoClaude, liberaEm: string | null): Promise<void>;
  /** A conta respondeu bem: o limite guardado dela já não vale. */
  registrarRespostaBoa(conta: ContaDoClaude): Promise<void>;
  /** Outra conta conectada, livre e ainda não tentada neste pedido. */
  alternativaA(conta: ContaDoClaude, jaTentadas: readonly ContaDoClaude[], instante: Date): Promise<ContaEscolhida | null>;
  /** Quando a primeira conta conectada libera, se todas estão esgotadas com horário conhecido. */
  primeiraLiberacao(instante: Date): Promise<string | null>;
}
