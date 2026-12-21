import {
  type MouseEvent as EventoDeMouseDoReact,
  type ReactNode,
  type Ref,
  type SyntheticEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { recuoDoTopoDaTelaCheia } from "../../shared/canvas/telaCheia";
import { ControlesDoNo } from "./ControlesDoNo";
import { t } from "../../i18n";

/** Eventos do modal não sobem até o nó: o React Flow não arrasta nem seleciona por baixo. */
function naoPropagar(evento: SyntheticEvent): void {
  evento.stopPropagation();
}

/**
 * A janela em tela cheia de um artefato, de uma prévia, do navegador do agente, de um shell ou de uma nota:
 * um modal no `document.body`, fora do viewport do React Flow (não escala com o
 * zoom). O fundo escurece a janela inteira, por cima das ilhas do topo, e o painel
 * começa abaixo da faixa de arraste. Esc, o fechar da barra e um clique no fundo
 * (inclusive no topo escurecido) fecham (o Esc antes passa por `aoApertarEsc`; o de dentro de
 * `escDoConteudo` fica com o conteúdo).
 *
 * A barra leva o ícone, o título, o selo (ex.: "v2"), a navegação (voltar e
 * avançar, quando existe) e, nos dois cantos, os controles de janela com só o
 * fechar (o Mac desenha no início, os demais no fim). O corpo é o `children`;
 * `corpoRef` dá o elemento dele (a vista nativa da prévia o mede para se encaixar).
 */
export function JanelaEmTelaCheia({
  titulo,
  icone,
  selo,
  navegacao,
  acoes,
  aoApertarEsc,
  escDoConteudo,
  aoFechar,
  corpoRef,
  children,
}: {
  titulo: string;
  icone: ReactNode;
  selo?: ReactNode;
  /** Os botões de voltar e avançar, quando a página os tem. */
  navegacao?: ReactNode;
  /** Botões extras da barra, entre a navegação e o fechar (ex.: a caneta do artefato). */
  acoes?: ReactNode;
  /**
   * Quem tem algo para desfazer com o Esc (ex.: o modo de desenho) o trata aqui e devolve `true`:
   * a tela cheia então não fecha. Devolvendo `false`, o Esc fecha como sempre.
   */
  aoApertarEsc?: () => boolean;
  /**
   * Onde o Esc é do conteúdo (um seletor, ex.: o quadro do xterm do shell): apertado lá dentro, ele segue para
   * quem tem o foco (o vim, o less) e a tela cheia não fecha.
   */
  escDoConteudo?: string;
  aoFechar: () => void;
  corpoRef?: Ref<HTMLDivElement>;
  children: ReactNode;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  const idDoTitulo = useId();
  const [recuoDoTopo] = useState(recuoDoTopoDaTelaCheia);

  useEffect(() => {
    caixa.current?.focus({ preventScroll: true });
  }, []);

  // Esc de qualquer lugar da janela (menos de dentro da página, que é outro documento).
  useEffect(() => {
    const aoTeclar = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") {
        if (escDoConteudo !== undefined && evento.target instanceof Element && evento.target.closest(escDoConteudo) !== null) {
          return;
        }
        evento.preventDefault();
        evento.stopPropagation();
        if (aoApertarEsc?.() !== true) {
          aoFechar();
        }
      }
    };
    window.addEventListener("keydown", aoTeclar, true);
    return () => window.removeEventListener("keydown", aoTeclar, true);
  }, [aoFechar, aoApertarEsc, escDoConteudo]);

  const aoPressionarOFundo = (evento: EventoDeMouseDoReact<HTMLDivElement>) => {
    evento.stopPropagation();
    if (evento.target === evento.currentTarget) {
      aoFechar();
    }
  };

  return createPortal(
    <div
      data-testid="fundo-da-tela-cheia"
      className="nokey no-drag fundo-que-esmaece fixed inset-0 z-50 flex items-stretch justify-center bg-screen-bg/70 p-4"
      style={{ paddingTop: recuoDoTopo }}
      onMouseDown={aoPressionarOFundo}
      onClick={naoPropagar}
      onDoubleClick={naoPropagar}
      onPointerDown={naoPropagar}
      onContextMenu={naoPropagar}
      onWheel={naoPropagar}
      onKeyDown={naoPropagar}
      onKeyUp={naoPropagar}
    >
      <div
        ref={caixa}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idDoTitulo}
        tabIndex={-1}
        className="painel-flutuante vidro-modal surgir janela-em-tela-cheia outline-none"
      >
        <div className="barra-da-tela-cheia">
          <ControlesDoNo lado="inicio" objeto={t("canvasNos.telaCheia.objeto")} aoFechar={aoFechar} dicaDoFechar={t("canvasNos.telaCheia.fecharDica")} />
          {icone}
          <h2 id={idDoTitulo} className="titulo-do-artefato" title={titulo}>
            {titulo}
          </h2>
          {selo}
          <span className="flex-1" />
          {navegacao}
          {acoes}
          <ControlesDoNo lado="fim" objeto={t("canvasNos.telaCheia.objeto")} aoFechar={aoFechar} dicaDoFechar={t("canvasNos.telaCheia.fecharDica")} />
        </div>
        <div ref={corpoRef} className="corpo-da-tela-cheia">
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
