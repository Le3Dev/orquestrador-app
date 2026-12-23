/** Como um pedido ao Assistente terminou. */
export type ResultadoDoAssistente =
  | { situacao: "concluido"; resposta: string }
  /** O Assistente propôs um plano e espera a decisão da pessoa. */
  | { situacao: "plano_para_aprovacao"; plano: string }
  | { situacao: "falhou" | "cancelado"; motivo: string };

/**
 * Porta: o Orquestrador que atende os pedidos do celular ("Assistente do
 * Telegram"). Quem implementa é a composição (`montarTelegram`), ligando aos
 * serviços da orquestração; este contexto não conhece turnos, filas nem motores.
 */
export interface AssistenteDoTelegram {
  /** Devolve o id do Assistente: o atual, se ainda existe, ou um criado agora. */
  garantir(idAtual: string | null): Promise<string>;
  /** Manda o pedido e resolve quando o turno termina (o pedido espera na fila se o Assistente estiver ocupado). */
  pedir(orquestradorId: string, texto: string, sinal: AbortSignal): Promise<ResultadoDoAssistente>;
  aprovarPlano(orquestradorId: string, sinal: AbortSignal): Promise<ResultadoDoAssistente>;
  descartarPlano(orquestradorId: string): Promise<void>;
}
