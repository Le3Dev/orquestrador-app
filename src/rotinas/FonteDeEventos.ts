import { EventoExterno, TipoDeEvento } from "./EventoExterno";
import { FiltroDoEvento } from "./Gatilho";

export interface ConsultaDeEventos {
  evento: TipoDeEvento;
  filtro: FiltroDoEvento;
  /**
   * O marcador devolvido pela consulta anterior (um instante ISO 8601): só
   * contam os eventos posteriores a ele. `null` só inicializa: a fonte devolve
   * o marcador de agora e nenhum evento.
   */
  desde: string | null;
}

export interface ResultadoDaConsultaDeEventos {
  /** Do mais antigo para o mais novo. */
  eventos: readonly EventoExterno[];
  /** Guardar e passar como `desde` na próxima consulta. */
  marcador: string;
}

/**
 * Porta: de onde vêm os eventos externos. Cada fonte (GitHub, Slack) traduz o
 * que o provedor devolve para `EventoExterno`; a Rotina não conhece a API de
 * nenhuma. Lança `Error` se a fonte não estiver disponível (por exemplo, a
 * integração não está conectada): quem consulta registra e tenta de novo depois.
 */
export interface FonteDeEventos {
  buscar(consulta: ConsultaDeEventos, sinal?: AbortSignal): Promise<ResultadoDaConsultaDeEventos>;
}

export type FontesDeEventos = Partial<Record<EventoExterno["fonte"], FonteDeEventos>>;
