import { ErroDeOrquestracao } from "./ErroDeOrquestracao";

/**
 * Como o app se apresenta: `simples` para quem não programa (mesmo motor,
 * outra linguagem e padrões automáticos) ou `avancado` (o app de sempre).
 */
export type ModoDoApp = "simples" | "avancado";

export const MODOS_DO_APP: readonly ModoDoApp[] = ["simples", "avancado"];

/** Quem já usava o app antes do Modo Simples continua no Avançado. */
export const MODO_DO_APP_PADRAO: ModoDoApp = "avancado";

/** Variável que o Electron define a partir da primeira abertura do app. */
export const VARIAVEL_DO_MODO_INICIAL = "ORQUESTRADOR_MODO_INICIAL";

export function ehModoDoApp(valor: unknown): valor is ModoDoApp {
  return valor === "simples" || valor === "avancado";
}

/** O modo gravado nas preferências, ou `null` (ainda não escolhido). */
export function modoDoAppValido(valor: unknown): ModoDoApp | null {
  if (valor === undefined || valor === null) {
    return null;
  }
  if (!ehModoDoApp(valor)) {
    throw new ErroDeOrquestracao("dados_invalidos", "Modo do app inválido: use simples ou avançado.");
  }
  return valor;
}

/**
 * O modo que vale: o gravado; sem ele, o inicial (da variável de ambiente,
 * ignorado se não for um modo); sem nenhum, o Avançado.
 */
export function modoDoAppEfetivo(gravado: ModoDoApp | null, inicial: string | undefined): ModoDoApp {
  if (gravado !== null) {
    return gravado;
  }
  const inicialNormalizado = inicial?.trim().toLowerCase();
  return ehModoDoApp(inicialNormalizado) ? inicialNormalizado : MODO_DO_APP_PADRAO;
}

/** O modo inicial definido pelo Electron, lido do ambiente do processo. */
export function modoInicialDoAmbiente(): string | undefined {
  return process.env[VARIAVEL_DO_MODO_INICIAL];
}
