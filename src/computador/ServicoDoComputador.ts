import { criarComandoDoComputador } from "./ComandoDoComputador";
import { ControleDoComputador } from "./ControleDoComputador";
import { ErroDoComputador } from "./ErroDoComputador";
import { ResultadoDoComputador } from "./ResultadoDoComputador";

const PADRAO_DO_ID_DO_ORQUESTRADOR = /^[A-Za-z0-9_-]{1,64}$/;

/** Casos de uso do controle do computador: valida o comando e o repassa ao controle. Sem estado. */
export class ServicoDoComputador {
  constructor(private readonly controle: ControleDoComputador) {}

  /**
   * @param comando o que o agente pediu, ainda sem validar.
   * @throws ErroDoComputador `falha` se o comando for inválido (antes de tocar o PC); os demais motivos vêm do controle.
   */
  async executar(orquestradorId: string, comando: unknown, sinal: AbortSignal): Promise<ResultadoDoComputador> {
    if (!PADRAO_DO_ID_DO_ORQUESTRADOR.test(orquestradorId)) {
      throw new ErroDoComputador("falha", "Orquestrador inválido para o controle do computador.");
    }
    return this.controle.executar(orquestradorId, criarComandoDoComputador(comando), sinal);
  }
}
