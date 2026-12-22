/**
 * Quais nós e arestas do canvas estão fora da área visível. O que está fora não precisa animar:
 * o CSS pausa as animações infinitas de quem leva `data-fora-da-tela` (ver index.css).
 *
 * É só uma marca no elemento do React Flow: o nó segue montado, medido e com o estado de sempre
 * (o terminal, o xterm e a medição do corpo não sabem dela).
 */

export const ATRIBUTO_FORA_DA_TELA = "data-fora-da-tela";

/** Folga, em pixels de tela, em volta da área visível: o que entra no quadro já chega animando. */
export const MARGEM_DA_TELA_PX = 160;

/** Um nó na posição absoluta do fluxo; `largura`/`altura` 0 é "ainda não medido". */
export interface RetanguloDoNo {
  id: string;
  x: number;
  y: number;
  largura: number;
  altura: number;
}

export interface LigacaoDoCanvas {
  id: string;
  source: string;
  target: string;
}

export interface CameraDoCanvas {
  x: number;
  y: number;
  zoom: number;
}

export interface AreaDoCanvas {
  largura: number;
  altura: number;
}

export interface ForaDaTela {
  nos: ReadonlySet<string>;
  arestas: ReadonlySet<string>;
}

interface Caixa {
  esquerda: number;
  topo: number;
  direita: number;
  base: number;
}

function caixaNaTela(no: RetanguloDoNo, camera: CameraDoCanvas): Caixa {
  const esquerda = no.x * camera.zoom + camera.x;
  const topo = no.y * camera.zoom + camera.y;
  return { esquerda, topo, direita: esquerda + no.largura * camera.zoom, base: topo + no.altura * camera.zoom };
}

function cruza(caixa: Caixa, area: AreaDoCanvas, margem: number): boolean {
  return (
    caixa.direita >= -margem &&
    caixa.esquerda <= area.largura + margem &&
    caixa.base >= -margem &&
    caixa.topo <= area.altura + margem
  );
}

/**
 * Os ids dos nós e das arestas que ficam inteiros fora da área (mais a folga). Sem medida (nó novo,
 * área 0) tudo conta como visível: na dúvida, anima. A aresta é a caixa que cobre os dois nós dela.
 */
export function calcularForaDaTela(
  nos: readonly RetanguloDoNo[],
  ligacoes: readonly LigacaoDoCanvas[],
  camera: CameraDoCanvas,
  area: AreaDoCanvas,
  margem: number = MARGEM_DA_TELA_PX,
): ForaDaTela {
  const foraNos = new Set<string>();
  const foraArestas = new Set<string>();
  if (area.largura <= 0 || area.altura <= 0) {
    return { nos: foraNos, arestas: foraArestas };
  }
  const caixas = new Map<string, Caixa>();
  for (const no of nos) {
    if (no.largura <= 0 && no.altura <= 0) {
      continue;
    }
    const caixa = caixaNaTela(no, camera);
    caixas.set(no.id, caixa);
    if (!cruza(caixa, area, margem)) {
      foraNos.add(no.id);
    }
  }
  for (const ligacao of ligacoes) {
    const origem = caixas.get(ligacao.source);
    const destino = caixas.get(ligacao.target);
    if (origem === undefined || destino === undefined) {
      continue;
    }
    const cobertura: Caixa = {
      esquerda: Math.min(origem.esquerda, destino.esquerda),
      topo: Math.min(origem.topo, destino.topo),
      direita: Math.max(origem.direita, destino.direita),
      base: Math.max(origem.base, destino.base),
    };
    if (!cruza(cobertura, area, margem)) {
      foraArestas.add(ligacao.id);
    }
  }
  return { nos: foraNos, arestas: foraArestas };
}

/**
 * Grava (ou tira) `data-fora-da-tela` nos elementos `.react-flow__node` e `.react-flow__edge` de
 * `raiz`, pelo `data-id`. Só escreve no DOM o que mudou. Atributo, e não classe: o React Flow
 * reescreve a `class` do nó a cada seleção ou arraste e apagaria a marca.
 */
export function marcarForaDaTela(raiz: ParentNode, fora: ForaDaTela): void {
  const marcar = (elementos: NodeListOf<Element>, ids: ReadonlySet<string>): void => {
    elementos.forEach((elemento) => {
      const id = elemento.getAttribute("data-id");
      const deveMarcar = id !== null && ids.has(id);
      if (deveMarcar !== elemento.hasAttribute(ATRIBUTO_FORA_DA_TELA)) {
        elemento.toggleAttribute(ATRIBUTO_FORA_DA_TELA, deveMarcar);
      }
    });
  };
  marcar(raiz.querySelectorAll(".react-flow__node"), fora.nos);
  marcar(raiz.querySelectorAll(".react-flow__edge"), fora.arestas);
}
