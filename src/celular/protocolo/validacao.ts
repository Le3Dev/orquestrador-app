/**
 * Ajudantes internos dos decodificadores do protocolo. Nenhum deles lança:
 * recebem `unknown` vindo da rede e só respondem se o valor tem a forma esperada.
 */

/** Objeto JSON comum (não nulo e não lista). */
export type Registro = Record<string, unknown>;

/** Tamanho máximo de um identificador (ids de pedido, turno, Orquestrador, dispositivo). */
export const TAMANHO_MAXIMO_DO_ID = 200;

export function ehRegistro(x: unknown): x is Registro {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

export function ehTexto(x: unknown): x is string {
  return typeof x === "string";
}

/** Identificador: texto não vazio de até {@link TAMANHO_MAXIMO_DO_ID} caracteres. */
export function ehId(x: unknown): x is string {
  return typeof x === "string" && x.length > 0 && x.length <= TAMANHO_MAXIMO_DO_ID;
}

export function ehTextoOuNulo(x: unknown): x is string | null {
  return x === null || typeof x === "string";
}

export function ehBooleano(x: unknown): x is boolean {
  return typeof x === "boolean";
}

export function ehInteiroNaoNegativo(x: unknown): x is number {
  return typeof x === "number" && Number.isInteger(x) && x >= 0;
}

export function ehInteiroPositivo(x: unknown): x is number {
  return ehInteiroNaoNegativo(x) && x > 0;
}

export function ehListaDe<T>(x: unknown, eh: (item: unknown) => item is T): x is T[] {
  return Array.isArray(x) && x.every((item) => eh(item));
}

export function ehUmDe<T extends string>(x: unknown, opcoes: readonly T[]): x is T {
  return typeof x === "string" && (opcoes as readonly string[]).includes(x);
}

/** Campo opcional: ausente ou válido. */
export function opcional<T>(x: unknown, eh: (valor: unknown) => valor is T): x is T | undefined {
  return x === undefined || eh(x);
}

/** `JSON.parse` que devolve `undefined` em vez de lançar. */
export function lerJson(texto: string): unknown {
  try {
    return JSON.parse(texto) as unknown;
  } catch {
    return undefined;
  }
}

/** Roda uma verificação e devolve `false` se ela lançar (ex.: getter hostil num objeto arbitrário). */
export function semLancar(verificar: () => boolean): boolean {
  try {
    return verificar();
  } catch {
    return false;
  }
}
