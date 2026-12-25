import { ErroDoCelular } from "./ErroDoCelular";

/**
 * Se a pessoa está no computador, como o Electron informou por último. Objeto
 * de valor (imutável): cada informe gera um novo.
 */
export interface PresencaDoUsuario {
  /** A janela principal do app está visível e focada. */
  readonly emFoco: boolean;
  /** Segundos sem mouse nem teclado no sistema (`powerMonitor.getSystemIdleTime`). */
  readonly ociosoHaSegundos: number;
  /** Instante (ms) em que o informe chegou. */
  readonly informadaEm: number;
}

/** Sem notícia do Electron há mais que isto, a pessoa conta como longe (o app pode ter travado ou fechado a tela). */
export const VALIDADE_DA_PRESENCA_MS = 2 * 60_000;

const MAXIMO_DE_SEGUNDOS_OCIOSO = 365 * 24 * 60 * 60;

/**
 * Lê o corpo de `PUT /api/celular/presenca`: `{ emFoco: boolean, ociosoHaSegundos: number >= 0 }`.
 * @throws ErroDoCelular 400 `dados-invalidos`.
 */
export function presencaInformada(corpo: unknown, agora: Date): PresencaDoUsuario {
  const dados = typeof corpo === "object" && corpo !== null ? (corpo as Record<string, unknown>) : {};
  if (typeof dados.emFoco !== "boolean") {
    throw new ErroDoCelular(400, "dados-invalidos", '"emFoco" deve ser verdadeiro ou falso.');
  }
  const ocioso = dados.ociosoHaSegundos;
  if (typeof ocioso !== "number" || !Number.isFinite(ocioso) || ocioso < 0 || ocioso > MAXIMO_DE_SEGUNDOS_OCIOSO) {
    throw new ErroDoCelular(400, "dados-invalidos", '"ociosoHaSegundos" deve ser um número de segundos maior ou igual a zero.');
  }
  return Object.freeze({ emFoco: dados.emFoco, ociosoHaSegundos: Math.floor(ocioso), informadaEm: agora.getTime() });
}

/**
 * A pessoa está longe do computador: sem informe recente, com o app sem foco ou
 * com o computador parado há `longeAposMinutos` ou mais.
 */
export function usuarioEstaLonge(presenca: PresencaDoUsuario | null, agora: Date, longeAposMinutos: number): boolean {
  if (presenca === null || agora.getTime() - presenca.informadaEm > VALIDADE_DA_PRESENCA_MS) {
    return true;
  }
  return !presenca.emFoco || presenca.ociosoHaSegundos >= longeAposMinutos * 60;
}
