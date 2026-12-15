import { EventoExterno } from "./EventoExterno";
import { DadosDoGatilhoDeEventoDa, FonteDoEvento } from "./Gatilho";

/**
 * Porta: de onde vêm os eventos externos que disparam Rotinas. Uma
 * implementação por fonte (GitHub, Slack), na infraestrutura, usando o login
 * que o usuário fez nas Integrações.
 *
 * Quem implementa uma fonte só declara a dela: `FonteDeEventos<"github">`
 * recebe o gatilho já com `repositorio`; `FonteDeEventos<"slack">`, com `canal`.
 */
export interface FonteDeEventos<F extends FonteDoEvento = FonteDoEvento> {
  readonly fonte: F;
  /**
   * Os eventos do tipo, repositório ou canal do gatilho ocorridos
   * estritamente depois de `desde`, em ordem crescente de `ocorridoEm`. A
   * palavra-chave do gatilho não precisa ser aplicada aqui: quem filtra é a Rotina.
   *
   * Erro da fonte (integração não conectada, limite de uso, rede) é exceção
   * com mensagem clara: o vigia registra e segue para a próxima Rotina. A
   * consulta deve ter prazo próprio: o vigia não corta uma chamada que não volta.
   */
  buscarDesde(gatilho: DadosDoGatilhoDeEventoDa<F>, desde: Date): Promise<EventoExterno[]>;
}
