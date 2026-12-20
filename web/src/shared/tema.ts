import { assinar, lerPreferencias, type PreferenciaDeTema } from "./hooks/usePreferenciasDaTela";

export type TemaEfetivo = "claro" | "escuro";

/** Evento da janela disparado depois que o tema aplicado muda (os terminais reaplicam as cores). */
export const EVENTO_DE_TEMA = "orquestrador:tema";

const CONSULTA_ESCURO = "(prefers-color-scheme: dark)";

function sistemaEhEscuro(): boolean {
  return typeof matchMedia === "function" ? matchMedia(CONSULTA_ESCURO).matches : true;
}

/** O tema que a preferência pede agora: Automático segue o sistema. */
export function temaDaPreferencia(preferencia: PreferenciaDeTema, sistemaEscuro: boolean): TemaEfetivo {
  if (preferencia === "automatico") {
    return sistemaEscuro ? "escuro" : "claro";
  }
  return preferencia;
}

/** O tema que vale de fato na tela: o modo invisível é sempre escuro. */
export function temaEfetivoDaTela(): TemaEfetivo {
  if (document.documentElement.classList.contains("modo-invisivel")) {
    return "escuro";
  }
  return temaDaPreferencia(lerPreferencias().tema, sistemaEhEscuro());
}

let ultimoAvisado: TemaEfetivo | null = null;

/** Aplica `data-tema` no <html> e avisa o Electron e os terminais quando o tema efetivo muda. */
export function aplicarTema(): void {
  const raiz = document.documentElement;
  const escolhido = temaDaPreferencia(lerPreferencias().tema, sistemaEhEscuro());
  if (raiz.dataset.tema !== escolhido) {
    raiz.dataset.tema = escolhido;
  }
  const efetivo = temaEfetivoDaTela();
  if (efetivo === ultimoAvisado) {
    return;
  }
  ultimoAvisado = efetivo;
  const ponte = (globalThis as { electron?: { definirTema?: (tema: TemaEfetivo) => void } }).electron;
  try {
    ponte?.definirTema?.(efetivo);
  } catch {
    // Sem a ponte do Electron: só a tela muda.
  }
  window.dispatchEvent(new CustomEvent(EVENTO_DE_TEMA, { detail: efetivo }));
}

/**
 * Liga o tema: aplica já (antes do primeiro render, sem piscar) e reaplica quando a preferência muda,
 * quando o sistema troca de claro para escuro e quando o modo invisível entra ou sai.
 */
export function iniciarTema(): () => void {
  ultimoAvisado = null;
  aplicarTema();
  const desassinar = assinar(aplicarTema);
  const consulta = typeof matchMedia === "function" ? matchMedia(CONSULTA_ESCURO) : null;
  consulta?.addEventListener?.("change", aplicarTema);
  const observador =
    typeof MutationObserver === "undefined"
      ? null
      : new MutationObserver(aplicarTema);
  observador?.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => {
    desassinar();
    consulta?.removeEventListener?.("change", aplicarTema);
    observador?.disconnect();
  };
}
