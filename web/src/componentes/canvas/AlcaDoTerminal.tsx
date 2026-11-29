import { Handle, Position, useNodeId, useUpdateNodeInternals } from "@xyflow/react";
import { type KeyboardEvent as EventoDeTeclado, memo, useEffect, useId, useRef, useState } from "react";

import { mensagemDeErro } from "../../shared/api/cliente";
import { useAcoesDoCanvas, useSeletorDoCanvas } from "../../shared/canvas/contexto";
import { SAIDA_DA_LIGACAO_DO_TERMINAL } from "../../shared/canvas/nos";
import { candidatosAoVinculo, useVinculosSeHouver } from "../../shared/canvas/vinculos";

import "./alcaDoTerminal.css";

type TipoDoDestino = "orquestrador" | "nota" | "artefato";

interface Destino {
  id: string;
  tipo: TipoDoDestino;
  titulo: string;
  /** O projeto do orquestrador, quando o destino é um. */
  detalhe?: string;
}

const ROTULO_DO_DESTINO: Readonly<Record<TipoDoDestino, string>> = {
  orquestrador: "orquestrador",
  nota: "nota",
  artefato: "artefato",
};

/**
 * A bolinha única de ligação do terminal, na borda direita, na altura da barra
 * de título: arrastar dela até outro orquestrador cria o vínculo; até uma nota
 * ou artefato, liga o item (o `onConnect` do canvas decide). Pelo teclado, é um
 * botão: Enter abre a escolha do destino, as setas percorrem, Enter confirma e
 * Esc cancela; o destino atual é anunciado (`aria-live`).
 *
 * As âncoras invisíveis do terminal seguem desenhando as linhas; daqui é que
 * o usuário começa uma ligação. Memorizada: o arraste não a re-renderiza.
 */
export const AlcaDoTerminal = memo(function AlcaDoTerminal({ orquestradorId }: { orquestradorId: string }) {
  const vinculos = useVinculosSeHouver();
  const orquestradores = useSeletorDoCanvas((canvas) => canvas.orquestradores);
  const { ligarItem, listarItensLigaveis } = useAcoesDoCanvas();
  const idDaLista = useId();
  const lista = useRef<HTMLUListElement>(null);
  const [destinos, setDestinos] = useState<readonly Destino[] | null>(null);
  const [indice, setIndice] = useState(0);
  const [anuncio, setAnuncio] = useState("");
  const aberto = destinos !== null;
  const atual = destinos?.[indice];

  // A bolinha nasce depois da primeira medida do nó (que ainda mostra "carregando"):
  // sem pedir a medida de novo, o React Flow não a conhece e o arraste não começa.
  const idDoNo = useNodeId();
  const atualizarMedidas = useUpdateNodeInternals();
  useEffect(() => {
    if (idDoNo !== null) {
      atualizarMedidas(idDoNo);
    }
  }, [idDoNo, atualizarMedidas]);

  // O destino em destaque sempre à vista na lista.
  useEffect(() => {
    const opcao = lista.current?.children.item(indice);
    if (opcao !== null && opcao !== undefined && typeof opcao.scrollIntoView === "function") {
      opcao.scrollIntoView({ block: "nearest" });
    }
  }, [indice, aberto]);

  const destinosPossiveis = (): Destino[] => {
    const outros =
      vinculos === null
        ? []
        : candidatosAoVinculo([...orquestradores.values()], vinculos.vinculos, orquestradorId).map<Destino>((outro) => ({
            id: outro.id,
            tipo: "orquestrador",
            titulo: outro.nome,
            detalhe: outro.nomeDaPasta,
          }));
    const itens = (listarItensLigaveis?.(orquestradorId) ?? []).map<Destino>((item) => ({
      id: item.id,
      tipo: item.tipo,
      titulo: item.titulo,
    }));
    return [...outros, ...itens];
  };

  const descrever = (destino: Destino, posicao: number, total: number): string =>
    `Destino ${posicao} de ${total}: ${ROTULO_DO_DESTINO[destino.tipo]} ${destino.titulo}. Enter liga, Esc cancela.`;

  const abrir = (): void => {
    const possiveis = destinosPossiveis();
    if (possiveis.length === 0) {
      setAnuncio("Nenhum destino disponível para ligar.");
      return;
    }
    setDestinos(possiveis);
    setIndice(0);
    setAnuncio(`Escolha o destino da ligação. ${descrever(possiveis[0] as Destino, 1, possiveis.length)}`);
  };

  const fechar = (aviso: string): void => {
    setDestinos(null);
    setAnuncio(aviso);
  };

  const mover = (passo: 1 | -1): void => {
    if (destinos === null) {
      return;
    }
    const proximo = (indice + passo + destinos.length) % destinos.length;
    setIndice(proximo);
    setAnuncio(descrever(destinos[proximo] as Destino, proximo + 1, destinos.length));
  };

  const confirmar = (): void => {
    if (atual === undefined) {
      return;
    }
    if (atual.tipo === "orquestrador") {
      vinculos?.criar(orquestradorId, atual.id).catch((falha: unknown) => setAnuncio(`Não foi possível vincular: ${mensagemDeErro(falha)}`));
    } else {
      ligarItem?.(orquestradorId, atual.id);
    }
    fechar(`Ligado a ${ROTULO_DO_DESTINO[atual.tipo]} ${atual.titulo}.`);
  };

  const aoTeclar = (evento: EventoDeTeclado<HTMLDivElement>): void => {
    // O React Flow não move nem apaga o nó por uma tecla apertada aqui.
    evento.stopPropagation();
    if (!aberto) {
      if (evento.key === "Enter" || evento.key === " ") {
        evento.preventDefault();
        abrir();
      }
      return;
    }
    switch (evento.key) {
      case "ArrowDown":
      case "ArrowRight":
        evento.preventDefault();
        mover(1);
        break;
      case "ArrowUp":
      case "ArrowLeft":
        evento.preventDefault();
        mover(-1);
        break;
      case "Enter":
        evento.preventDefault();
        confirmar();
        break;
      case "Escape":
        evento.preventDefault();
        fechar("Ligação cancelada.");
        break;
      default:
    }
  };

  return (
    <>
      <Handle
        id={SAIDA_DA_LIGACAO_DO_TERMINAL}
        type="source"
        position={Position.Right}
        className={`alca-de-ligacao alca-do-terminal-ligacao nodrag nopan${aberto ? " escolhendo" : ""}`}
        isConnectableEnd={false}
        role="button"
        tabIndex={0}
        aria-label="Ligar a outro orquestrador, nota ou artefato"
        aria-haspopup="listbox"
        aria-expanded={aberto}
        aria-controls={aberto ? idDaLista : undefined}
        aria-activedescendant={aberto && atual !== undefined ? `${idDaLista}-${indice}` : undefined}
        onKeyDown={aoTeclar}
        onBlur={() => {
          if (aberto) {
            fechar("Ligação cancelada.");
          }
        }}
      >
        <span className="alca-do-terminal-dica" aria-hidden="true">
          Arraste até um orquestrador, nota ou artefato para ligar
        </span>
      </Handle>
      {aberto && (
        <ul
          ref={lista}
          id={idDaLista}
          role="listbox"
          aria-label="Destinos da ligação"
          className="alca-do-terminal-escolha nodrag nopan nowheel"
        >
          {destinos.map((destino, posicao) => (
            <li
              key={destino.id}
              id={`${idDaLista}-${posicao}`}
              role="option"
              aria-selected={posicao === indice}
              className={`alca-do-terminal-destino${posicao === indice ? " ativo" : ""}`}
            >
              <span className="alca-do-terminal-tipo">{ROTULO_DO_DESTINO[destino.tipo]}</span>
              <strong className="truncate">{destino.titulo}</strong>
              {destino.detalhe !== undefined && <span className="text-support truncate">{destino.detalhe}</span>}
            </li>
          ))}
        </ul>
      )}
      <span className="sr-only" role="status" aria-live="polite">
        {anuncio}
      </span>
    </>
  );
});
