import { useSyncExternalStore } from "react";

/**
 * Janela inativa: oculta (minimizada, em outra aba) ou sem foco. Com ela assim ninguém vê o que
 * anima, então tudo o que é puramente visual para:
 *  - o CSS pausa as animações pelo atributo `data-janela-inativa` no <html> (ver index.css);
 *  - o SMIL (<animate>, <animateMotion>), que ignora `animation-play-state`, para pelo
 *    `pauseAnimations()` de cada <svg>;
 *  - quem tem laço visual próprio (cronômetros, por exemplo) assina por `aoMudarJanelaInativa`
 *    ou `useJanelaInativa`.
 * Temporizadores de dados (consulta ao servidor, histórico) não entram aqui.
 */

export const ATRIBUTO_DA_JANELA_INATIVA = "data-janela-inativa";

type Ouvinte = (inativa: boolean) => void;

const ouvintes = new Set<Ouvinte>();
let inativaAgora = false;

/** A janela está oculta ou sem foco agora? (Valor do último `iniciarJanelaInativa`.) */
export function janelaEstaInativa(): boolean {
  return inativaAgora;
}

/** Avisa a cada mudança entre ativa e inativa. Devolve a função que cancela a assinatura. */
export function aoMudarJanelaInativa(ouvinte: Ouvinte): () => void {
  ouvintes.add(ouvinte);
  return () => {
    ouvintes.delete(ouvinte);
  };
}

/** Para componentes: re-renderiza só quando a janela vira inativa ou volta a ficar ativa. */
export function useJanelaInativa(): boolean {
  return useSyncExternalStore(
    (avisar) => aoMudarJanelaInativa(avisar),
    janelaEstaInativa,
    janelaEstaInativa,
  );
}

function ehElemento(no: Node): no is Element {
  return no.nodeType === 1;
}

/** Pausa (ou retoma) as animações SMIL dos <svg> dentro de `raiz` (e a dela, se for um <svg>). */
export function pausarAnimacoesSvg(raiz: Element | Document, pausar: boolean): void {
  const alterar = (svg: Element): void => {
    const alvo = svg as Partial<SVGSVGElement>;
    // No jsdom (testes) não há a API.
    if (pausar && typeof alvo.pauseAnimations === "function") {
      alvo.pauseAnimations();
    } else if (!pausar && typeof alvo.unpauseAnimations === "function") {
      alvo.unpauseAnimations();
    }
  };
  if (ehElemento(raiz) && raiz.localName === "svg") {
    alterar(raiz);
  }
  raiz.querySelectorAll("svg").forEach(alterar);
}

/**
 * Liga a vigilância da janela: a cada mudança grava o atributo no <html>, pausa ou retoma o SMIL
 * e avisa os assinantes. Chame uma vez, na partida. Devolve a função que desliga tudo.
 */
export function iniciarJanelaInativa(documento: Document = document, janela: Window = window): () => void {
  // Enquanto inativa, um <svg> que entra na página (aresta nova) também nasce pausado.
  const vigia = new MutationObserver((mudancas) => {
    for (const mudanca of mudancas) {
      mudanca.addedNodes.forEach((no) => {
        if (ehElemento(no)) {
          pausarAnimacoesSvg(no, true);
        }
      });
    }
  });

  const atualizar = (): void => {
    const inativa = documento.hidden || !documento.hasFocus();
    if (inativa === inativaAgora && documento.documentElement.hasAttribute(ATRIBUTO_DA_JANELA_INATIVA) === inativa) {
      return;
    }
    inativaAgora = inativa;
    documento.documentElement.toggleAttribute(ATRIBUTO_DA_JANELA_INATIVA, inativa);
    pausarAnimacoesSvg(documento, inativa);
    if (inativa) {
      vigia.observe(documento.documentElement, { childList: true, subtree: true });
    } else {
      vigia.disconnect();
    }
    for (const ouvinte of [...ouvintes]) {
      ouvinte(inativa);
    }
  };

  documento.addEventListener("visibilitychange", atualizar);
  janela.addEventListener("focus", atualizar);
  janela.addEventListener("blur", atualizar);
  atualizar();

  return () => {
    documento.removeEventListener("visibilitychange", atualizar);
    janela.removeEventListener("focus", atualizar);
    janela.removeEventListener("blur", atualizar);
    vigia.disconnect();
    // Ao desligar, a janela volta ao estado "ativa" para não deixar nada pausado.
    if (inativaAgora) {
      inativaAgora = false;
      documento.documentElement.removeAttribute(ATRIBUTO_DA_JANELA_INATIVA);
      pausarAnimacoesSvg(documento, false);
      for (const ouvinte of [...ouvintes]) {
        ouvinte(false);
      }
    }
  };
}
