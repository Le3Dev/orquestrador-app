import { Handle, Position, type ReactFlowState, useNodeId, useStore, useUpdateNodeInternals } from "@xyflow/react";
import { type CSSProperties, type KeyboardEvent as EventoDeTeclado, memo, useEffect, useId, useRef, useState } from "react";

import { mensagemDeErro } from "../../shared/api/cliente";
import { type TipoDoItemLigavel, useAcoesDoCanvas, useSeletorDoCanvas } from "../../shared/canvas/contexto";
import { ALCA_DE_LIGACAO, MAXIMO_DE_ITENS_LIGADOS, SAIDA_DA_LIGACAO_DO_TERMINAL } from "../../shared/canvas/nos";
import { candidatosAoVinculo, useVinculosSeHouver } from "../../shared/canvas/vinculos";

import "./bolinhaDeLigacao.css";

/** As janelas do canvas que têm a bolinha de ligação. */
export type TipoDoNoComBolinha = "terminal" | TipoDoItemLigavel;

/**
 * O id do Handle da bolinha nas janelas que não são terminal (o mesmo da alça antiga das notas, prévias e
 * artefatos, que o `resolverLigacao` já entende). No terminal, a bolinha segue com `SAIDA_DA_LIGACAO_DO_TERMINAL`,
 * para as ligações de hoje continuarem valendo.
 */
export const SAIDA_DA_BOLINHA = ALCA_DE_LIGACAO;

/** A escala muda em passos: o zoom contínuo não re-renderiza a bolinha a cada quadro. */
const PASSO_DA_ESCALA = 0.1;

type TipoDoDestino = "orquestrador" | TipoDoItemLigavel;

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
  shell: "terminal",
  previa: "prévia",
  navegador: "navegador",
};

/**
 * Quanto a porta cresce para não ficar menor na tela do que a 100%: 1 com o canvas perto, 1/zoom com ele afastado.
 * Arredondada para cima em passos, então só muda (e só re-renderiza a bolinha) quando o zoom cruza um passo.
 */
function escalaMinima(estado: ReactFlowState): number {
  const zoom = estado.transform[2];
  const escala = zoom > 0 ? 1 / zoom : 1;
  return escala <= 1 ? 1 : Math.round(Math.ceil(escala / PASSO_DA_ESCALA) * PASSO_DA_ESCALA * 100) / 100;
}

/** A linha está se recolhendo depois de desligada: já não conta. */
function saindo(aresta: { data?: Record<string, unknown> }): boolean {
  return aresta.data?.traco === "saindo";
}

/**
 * O clique simples na bolinha não entra no "ligar por clique" do React Flow (`connectOnClick`). Nele, toda alça passa
 * a valer só como ponta final, e as bolinhas (que não recebem linhas) perdem o ponteiro: o hover, o cursor e o
 * arraste somem de todas até um clique numa chegada. Ligar é arrastando ou pelo teclado. Passado como `onClick`, este
 * vence o do Handle (as props extras vêm depois do clique dele).
 */
const semLigarPorClique = (): void => undefined;

/** O selo: quantas linhas tocam o nó, sem as dos bixinhos e sem as que se recolhem. Lido do store, só o número. */
function useLigacoesDoNo(noId: string): number {
  return useStore((estado) => {
    let total = 0;
    for (const aresta of estado.edges) {
      if (aresta.type !== "bixinho" && (aresta.source === noId || aresta.target === noId) && !saindo(aresta)) {
        total++;
      }
    }
    return total;
  });
}

/** Quantas janelas estão ligadas ao terminal `noId` (as linhas de ligação que saem dele): o teto do pedido. */
function useItensLigadosAoTerminal(noId: string, ehTerminal: boolean): number {
  return useStore((estado) => {
    if (!ehTerminal) {
      return 0;
    }
    let total = 0;
    for (const aresta of estado.edges) {
      if (aresta.type === "ligacao" && aresta.source === noId && !saindo(aresta)) {
        total++;
      }
    }
    return total;
  });
}

/**
 * Como o número do selo acabou de mudar: subiu (um "pop"), desceu (assenta) ou nada (o valor de quando a
 * bolinha nasceu não anima). Sem efeitos: o estado anterior é ajustado durante a renderização.
 */
function useMudancaDoSelo(ligacoes: number): "subiu" | "desceu" | null {
  const [anterior, setAnterior] = useState(ligacoes);
  const [mudanca, setMudanca] = useState<"subiu" | "desceu" | null>(null);
  if (ligacoes !== anterior) {
    setAnterior(ligacoes);
    setMudanca(ligacoes > anterior ? "subiu" : "desceu");
  }
  return mudanca;
}

/** O elo (dois aros de corrente) desenhado dentro da porta. */
function IconeDoElo() {
  return (
    <svg className="bolinha-de-ligacao-elo" width={10} height={10} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1" />
    </svg>
  );
}

/**
 * A bolinha de ligação de toda janela do canvas: sempre à vista, uma porta (meia cápsula azul com o elo) colada
 * por fora no meio da borda direita (os quatro cantos ficam para redimensionar), com um selo do número de linhas
 * que tocam a janela. Arrastar dela até outra
 * janela liga (o `onConnect` do canvas decide). Pelo teclado, é um botão: Enter abre a escolha do destino, as
 * setas percorrem, Enter confirma e Esc cancela; o destino atual é anunciado (`aria-live`).
 *
 * No terminal, os destinos são os outros orquestradores (vínculo) e as janelas ligáveis (`listarItensLigaveis`);
 * nas outras janelas, só orquestradores (`listarOrquestradoresLigaveis`), e confirmar chama
 * `ligarItem(orquestradorId, noId)`.
 *
 * Memorizada e com props estáveis: o arraste do nó não a re-renderiza; o zoom e as linhas a re-renderizam só
 * quando a escala (em passos) ou o número do selo mudam, sem tocar no nó.
 */
export const BolinhaDeLigacao = memo(function BolinhaDeLigacao({
  noId,
  tipoDoNo,
}: {
  noId: string;
  tipoDoNo: TipoDoNoComBolinha;
}) {
  const ehTerminal = tipoDoNo === "terminal";
  const vinculos = useVinculosSeHouver();
  const orquestradores = useSeletorDoCanvas((canvas) => canvas.orquestradores);
  const { ligarItem, listarItensLigaveis, listarOrquestradoresLigaveis } = useAcoesDoCanvas();
  const escala = useStore(escalaMinima);
  const ligacoes = useLigacoesDoNo(noId);
  const mudancaDoSelo = useMudancaDoSelo(ligacoes);
  // Mais itens ligados do que vão no pedido: o selo avisa.
  const passouDoTeto = useItensLigadosAoTerminal(noId, ehTerminal) > MAXIMO_DE_ITENS_LIGADOS;
  // Uma comunicação de vínculo chegou a este orquestrador: a bolinha pisca (uma chave nova a cada chegada).
  const chegada = useSeletorDoCanvas((canvas) => canvas.chegadas?.get(noId));
  const idDaLista = useId();
  const lista = useRef<HTMLUListElement>(null);
  const [destinos, setDestinos] = useState<readonly Destino[] | null>(null);
  const [indice, setIndice] = useState(0);
  const [anuncio, setAnuncio] = useState("");
  const aberto = destinos !== null;
  const atual = destinos?.[indice];

  // A bolinha pode nascer depois da primeira medida do nó (o terminal ainda mostra "carregando"):
  // sem pedir a medida de novo, o React Flow não a conhece e o arraste não começa. Fora de um nó
  // de verdade (sem `useNodeId`), não há o que medir.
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
    if (!ehTerminal) {
      return (listarOrquestradoresLigaveis?.(noId) ?? []).map<Destino>((orquestrador) => ({
        id: orquestrador.id,
        tipo: "orquestrador",
        titulo: orquestrador.titulo,
      }));
    }
    const outros =
      vinculos === null
        ? []
        : candidatosAoVinculo([...orquestradores.values()], vinculos.vinculos, noId).map<Destino>((outro) => ({
            id: outro.id,
            tipo: "orquestrador",
            titulo: outro.nome,
            detalhe: outro.nomeDaPasta,
          }));
    const itens = (listarItensLigaveis?.(noId) ?? []).map<Destino>((item) => ({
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
    if (!ehTerminal) {
      // Daqui só se chega a orquestradores: liga esta janela a ele.
      ligarItem?.(atual.id, noId);
    } else if (atual.tipo === "orquestrador") {
      vinculos?.criar(noId, atual.id).catch((falha: unknown) => setAnuncio(`Não foi possível vincular: ${mensagemDeErro(falha)}`));
    } else {
      ligarItem?.(noId, atual.id);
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

  const rotulo = ehTerminal ? "Ligar a outro orquestrador, nota ou artefato" : "Ligar a um orquestrador";
  const contagem = ligacoes === 0 ? "" : ` (${ligacoes} ${ligacoes === 1 ? "ligação" : "ligações"})`;
  const avisoDoTeto = passouDoTeto ? `. Só os ${MAXIMO_DE_ITENS_LIGADOS} primeiros vão no pedido` : "";
  const estilo = { "--escala-da-bolinha": escala } as CSSProperties;

  return (
    <>
      <Handle
        id={ehTerminal ? SAIDA_DA_LIGACAO_DO_TERMINAL : SAIDA_DA_BOLINHA}
        type="source"
        position={Position.Right}
        className={`alca-de-ligacao bolinha-de-ligacao nodrag nopan${aberto ? " escolhendo" : ""}`}
        style={estilo}
        isConnectableEnd={false}
        role="button"
        tabIndex={0}
        aria-label={`${rotulo}${contagem}${avisoDoTeto}`}
        title={passouDoTeto ? `Só os ${MAXIMO_DE_ITENS_LIGADOS} primeiros vão no pedido` : undefined}
        aria-haspopup="listbox"
        aria-expanded={aberto}
        aria-controls={aberto ? idDaLista : undefined}
        aria-activedescendant={aberto && atual !== undefined ? `${idDaLista}-${indice}` : undefined}
        onClick={semLigarPorClique}
        onKeyDown={aoTeclar}
        onBlur={() => {
          if (aberto) {
            fechar("Ligação cancelada.");
          }
        }}
      >
        <IconeDoElo />
        {chegada !== undefined && <span key={chegada} className="bolinha-de-ligacao-anel" aria-hidden="true" />}
        {ligacoes > 0 && (
          <span
            className={`bolinha-de-ligacao-selo${mudancaDoSelo === null ? "" : ` ${mudancaDoSelo}`}${passouDoTeto ? " excedido" : ""}`}
            aria-hidden="true"
            data-testid="selo-da-bolinha"
          >
            {/* A chave nova a cada número reinicia a animação. */}
            <span key={ligacoes} className="bolinha-de-ligacao-numero">
              {ligacoes}
            </span>
          </span>
        )}
        <span className="bolinha-de-ligacao-dica" aria-hidden="true">
          {ehTerminal ? "Arraste até um orquestrador, nota ou artefato para ligar" : "Arraste até um orquestrador para ligar"}
        </span>
      </Handle>
      {aberto && (
        <ul
          ref={lista}
          id={idDaLista}
          role="listbox"
          aria-label="Destinos da ligação"
          className="bolinha-de-ligacao-escolha nodrag nopan nowheel"
        >
          {destinos.map((destino, posicao) => (
            <li
              key={destino.id}
              id={`${idDaLista}-${posicao}`}
              role="option"
              aria-selected={posicao === indice}
              className={`bolinha-de-ligacao-destino${posicao === indice ? " ativo" : ""}`}
            >
              <span className="bolinha-de-ligacao-tipo">{ROTULO_DO_DESTINO[destino.tipo]}</span>
              <strong className="truncate">{destino.titulo}</strong>
              {destino.detalhe !== undefined && <span className="text-support truncate">{destino.detalhe}</span>}
            </li>
          ))}
        </ul>
      )}
      {/* Região viva sem o papel "status": a janela em volta pode ter o dela (o navegador, a prévia). */}
      <span className="sr-only bolinha-de-ligacao-anuncio" aria-live="polite" aria-atomic="true">
        {anuncio}
      </span>
    </>
  );
});
