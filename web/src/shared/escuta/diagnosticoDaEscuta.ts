/**
 * Log de diagnóstico da latência da escuta (desligado por padrão): marca, com
 * o relógio de parede, cada etapa entre o fim da fala e o envio da pergunta
 * (fim da fala no VAD, passadas do motor, avaliação, detecção, print, envio).
 * Liga com `localStorage.setItem("orquestrador:diagnostico-da-escuta", "1")`
 * na tela (DevTools) e sai no console como `[escuta:diag] <ms> <etapa> {...}`.
 * Só tempos e tamanhos e, no máximo, o texto já transcrito: nenhum áudio.
 */

export const CHAVE_DO_DIAGNOSTICO_DA_ESCUTA = "orquestrador:diagnostico-da-escuta";

export type DetalhesDoDiagnostico = Readonly<Record<string, string | number | boolean | null>>;

/** true quando a pessoa ligou o diagnóstico nesta tela (nunca lança). */
export function diagnosticoDaEscutaLigado(): boolean {
  try {
    return globalThis.localStorage?.getItem(CHAVE_DO_DIAGNOSTICO_DA_ESCUTA) === "1";
  } catch {
    return false;
  }
}

/** Registra uma etapa no console, se o diagnóstico estiver ligado. */
export function marcarEtapaDaEscuta(etapa: string, detalhes: DetalhesDoDiagnostico = {}): void {
  if (!diagnosticoDaEscutaLigado()) return;
  console.info(`[escuta:diag] ${Date.now()} ${etapa} ${JSON.stringify(detalhes)}`);
}
