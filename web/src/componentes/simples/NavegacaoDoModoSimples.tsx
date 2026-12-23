import { type KeyboardEvent, useRef } from "react";

import { ABAS_DO_MODO_SIMPLES, type AbaDoModoSimples } from "./navegacao";
import { ts } from "./textos";

interface Props {
  /** null vale Início. */
  aba: AbaDoModoSimples | null;
  aoEscolher: (aba: AbaDoModoSimples) => void;
}

const ROTULOS: Readonly<Record<AbaDoModoSimples, () => string>> = {
  inicio: () => ts("navegacao.inicio"),
  automacoes: () => ts("navegacao.automacoes"),
  reunioes: () => ts("navegacao.reunioes"),
  telegram: () => ts("navegacao.telegram"),
  ajustes: () => ts("navegacao.ajustes"),
};

/** As abas do Modo Simples no topo do canvas: Início, Automações, Reuniões, Telegram e Ajustes. ← e → andam entre elas. */
export function NavegacaoDoModoSimples({ aba, aoEscolher }: Props) {
  const atual = aba ?? "inicio";
  const botoes = useRef(new Map<AbaDoModoSimples, HTMLButtonElement>());

  const aoTeclar = (evento: KeyboardEvent<HTMLButtonElement>, indice: number) => {
    const total = ABAS_DO_MODO_SIMPLES.length;
    const destino =
      evento.key === "ArrowRight" ? (indice + 1) % total : evento.key === "ArrowLeft" ? (indice - 1 + total) % total : null;
    if (destino === null) {
      return;
    }
    evento.preventDefault();
    const proxima = ABAS_DO_MODO_SIMPLES[destino];
    if (proxima !== undefined) {
      botoes.current.get(proxima)?.focus();
    }
  };

  return (
    <nav className="ms-navegacao no-drag" aria-label={ts("navegacao.rotulo")}>
      <span className="ms-selo-do-modo" aria-hidden="true">
        {ts("navegacao.selo")}
      </span>
      {ABAS_DO_MODO_SIMPLES.map((item, indice) => (
        <button
          key={item}
          ref={(elemento) => {
            if (elemento === null) {
              botoes.current.delete(item);
            } else {
              botoes.current.set(item, elemento);
            }
          }}
          type="button"
          className="ms-aba"
          aria-current={atual === item ? "page" : undefined}
          onClick={() => aoEscolher(item)}
          onKeyDown={(evento) => aoTeclar(evento, indice)}
        >
          {ROTULOS[item]()}
        </button>
      ))}
    </nav>
  );
}
