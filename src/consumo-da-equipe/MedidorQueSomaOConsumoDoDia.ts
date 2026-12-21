import type { ConsumoDoTurno } from "../orquestracao/ConsumoDoTurno";
import type { MedidorDeConsumo, PeriodoDoTurno } from "../orquestracao/MedidorDeConsumo";

/** O que o decorador precisa do acumulador. */
export interface SomaDoConsumoDoDia {
  somar(fimDoTurno: Date, turno: ConsumoDoTurno): Promise<void>;
}

/**
 * Decorador do medidor: repassa a medição sem alterar e soma o turno no
 * consumo do dia. Falhas na soma nunca afetam o turno (só log).
 */
export class MedidorQueSomaOConsumoDoDia implements MedidorDeConsumo {
  constructor(
    private readonly medidor: MedidorDeConsumo,
    private readonly acumulador: SomaDoConsumoDoDia,
  ) {}

  async medirTurno(periodo: PeriodoDoTurno): Promise<ConsumoDoTurno | null> {
    const consumo = await this.medidor.medirTurno(periodo);
    if (consumo !== null) {
      try {
        await this.acumulador.somar(periodo.fim, consumo);
      } catch (erro) {
        console.warn("[consumo-da-equipe] Falha ao somar o consumo do dia:", erro);
      }
    }
    return consumo;
  }
}
