import { type ReactNode, useEffect, useId, useRef } from "react";

import { IconeFechar } from "../Icones";
import { ts } from "./textos";

interface Props {
  titulo: string;
  subtitulo?: ReactNode;
  aoFechar: () => void;
  children: ReactNode;
}

/**
 * Painel grande do Modo Simples sobre o canvas (Automações, Reuniões, Telegram,
 * Ajustes), com a pele das Configurações. Esc e o X fecham; o foco entra no painel
 * ao abrir e volta para quem abriu ao fechar.
 */
export function PainelDoModoSimples({ titulo, subtitulo, aoFechar, children }: Props) {
  const id = useId();
  const painel = useRef<HTMLElement>(null);

  useEffect(() => {
    const quemAbriu = document.activeElement;
    painel.current?.focus({ preventScroll: true });
    return () => {
      if (quemAbriu instanceof HTMLElement && quemAbriu !== document.body && quemAbriu.isConnected) {
        quemAbriu.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    function aoTeclar(evento: KeyboardEvent) {
      const alvo = evento.target;
      const noPainel = alvo === document.body || (alvo instanceof Node && painel.current?.contains(alvo) === true);
      if (evento.key === "Escape" && !evento.defaultPrevented && noPainel) {
        aoFechar();
      }
    }
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [aoFechar]);

  return (
    <section
      ref={painel}
      tabIndex={-1}
      role="dialog"
      aria-labelledby={`${id}-titulo`}
      className="ms-painel painel-flutuante vidro-modal surgir no-drag"
    >
      <header className="ms-painel-cabecalho">
        <div className="min-w-0">
          <h1 id={`${id}-titulo`} className="ms-titulo">
            {titulo}
          </h1>
          {subtitulo !== undefined && <p className="ms-subtitulo">{subtitulo}</p>}
        </div>
        <button type="button" className="botao-icone shrink-0" aria-label={ts("comum.fechar")} title={ts("comum.fecharEsc")} onClick={aoFechar}>
          <IconeFechar tamanho={18} />
        </button>
      </header>
      <div className="ms-painel-corpo custom-scrollbar">{children}</div>
    </section>
  );
}
