import { api } from "../../shared/api/cliente";
import type { ResolucaoDaAcao } from "../../shared/api/tipos";

/** O que os cartões de ação do chat recebem para guardar (e reler) como o usuário os resolveu. */
export interface PropsDeResolucaoDaAcao {
  /** Mensagem e posição do cartão; sem eles (testes, usos avulsos) a resolução fica só na tela. */
  mensagemId?: string;
  indice?: number;
  /** Como o servidor diz que o cartão já foi resolvido; vale também depois de recarregar a tela. */
  resolvida?: ResolucaoDaAcao;
}

/**
 * Grava no servidor que o cartão foi executado ou descartado, para o estado
 * sobreviver a recarregar a página. A ação em si já aconteceu: se a gravação
 * falhar, o cartão continua certo na tela e o erro é ignorado.
 */
export function registrarResolucaoDaAcao(
  { mensagemId, indice }: PropsDeResolucaoDaAcao,
  resolucao: ResolucaoDaAcao,
): void {
  if (mensagemId === undefined || indice === undefined) {
    return;
  }
  api.resolverAcaoDoChat(mensagemId, indice, resolucao).catch(() => undefined);
}
