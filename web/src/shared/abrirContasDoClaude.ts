/** O evento que pede à página para abrir as Configurações na seção das contas do Claude. */
export const EVENTO_PARA_ABRIR_AS_CONTAS = "orquestrador:abrir-contas-do-claude";

/**
 * Pede a tela das contas do Claude (o atalho do aviso de troca de conta). O aviso está dentro de um nó do canvas,
 * então o pedido vai por um evento da janela, como o do foco do chat.
 */
export function pedirTelaDasContasDoClaude(): void {
  window.dispatchEvent(new Event(EVENTO_PARA_ABRIR_AS_CONTAS));
}
