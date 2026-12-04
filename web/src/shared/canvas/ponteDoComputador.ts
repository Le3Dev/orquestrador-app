/**
 * Ponte com o controle do computador do app desktop (`window.electron.computadorDoAgente`, electron/preload.js): a
 * lista dos apps em que o agente já pode digitar e clicar sem pedir aprovação (escolha "Sempre neste app"). Fora do
 * app desktop, e no app antigo que não a expõe, não existe.
 */
export interface ApiDoComputadorDoAgente {
  /** Os apps liberados (nomes em minúsculas). */
  appsLiberados: () => Promise<string[]>;
  /** Tira um app da lista; resolve com a lista atual. */
  removerApp: (app: string) => Promise<string[]>;
}

interface PonteDoDesktop {
  desktop?: boolean;
  computadorDoAgente?: ApiDoComputadorDoAgente;
}

/** A ponte do controle do computador, ou nulo fora do app desktop (e no app desktop antigo). */
export function apiDoComputadorDoAgente(): ApiDoComputadorDoAgente | null {
  if (typeof window === "undefined") {
    return null;
  }
  const ponte = (window as unknown as { electron?: PonteDoDesktop }).electron;
  return ponte?.desktop === true && ponte.computadorDoAgente !== undefined ? ponte.computadorDoAgente : null;
}