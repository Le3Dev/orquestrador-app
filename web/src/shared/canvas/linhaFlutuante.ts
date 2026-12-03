import { type InternalNode, useInternalNode } from "@xyflow/react";
import { useMemo } from "react";

/**
 * Linhas flutuantes pelo menor caminho: cada ponta sai (e entra) pelo meio do
 * lado da janela mais voltado para a outra, e se reajusta quando uma delas se
 * move. Vale para os vínculos, as ligações e as linhas de dono (prévia, shell e
 * navegador até o terminal); as dos bixinhos seguem pelas âncoras.
 */

/** Um retângulo no canvas: a posição absoluta e o tamanho medido da janela. */
export interface CaixaNoCanvas {
  x: number;
  y: number;
  largura: number;
  altura: number;
}

export interface PontoNoCanvas {
  x: number;
  y: number;
}

export type LadoDaJanela = "cima" | "baixo" | "esquerda" | "direita";

/** Para onde a curva sai de cada lado (a normal do lado). */
const NORMAL: Readonly<Record<LadoDaJanela, PontoNoCanvas>> = {
  direita: { x: 1, y: 0 },
  esquerda: { x: -1, y: 0 },
  cima: { x: 0, y: -1 },
  baixo: { x: 0, y: 1 },
};

/**
 * O lado de `de` voltado para `para`: compara o afastamento dos centros em cada
 * eixo com a soma das meias medidas, então duas janelas lado a lado (mesmo que
 * uma bem mais alta) se ligam pelos lados, e uma acima da outra, por cima e por baixo.
 */
export function ladoMaisPerto(de: CaixaNoCanvas, para: CaixaNoCanvas): LadoDaJanela {
  const dx = para.x + para.largura / 2 - (de.x + de.largura / 2);
  const dy = para.y + para.altura / 2 - (de.y + de.altura / 2);
  const somaX = de.largura / 2 + para.largura / 2 || 1;
  const somaY = de.altura / 2 + para.altura / 2 || 1;
  if (Math.abs(dx) / somaX > Math.abs(dy) / somaY) {
    return dx > 0 ? "direita" : "esquerda";
  }
  return dy > 0 ? "baixo" : "cima";
}

/** O meio de um lado da janela. */
export function meioDoLado(caixa: CaixaNoCanvas, lado: LadoDaJanela): PontoNoCanvas {
  switch (lado) {
    case "direita":
      return { x: caixa.x + caixa.largura, y: caixa.y + caixa.altura / 2 };
    case "esquerda":
      return { x: caixa.x, y: caixa.y + caixa.altura / 2 };
    case "cima":
      return { x: caixa.x + caixa.largura / 2, y: caixa.y };
    case "baixo":
      return { x: caixa.x + caixa.largura / 2, y: caixa.y + caixa.altura };
  }
}

/** Os quatro pontos de uma cúbica: a saída, as duas alças e a chegada. */
export type CubicaNoCanvas = readonly [PontoNoCanvas, PontoNoCanvas, PontoNoCanvas, PontoNoCanvas];

export interface CurvaNoCanvas {
  /** O `d` do caminho SVG (uma cúbica). */
  caminho: string;
  /** O ponto do meio da curva (onde fica o elo do vínculo). */
  meio: PontoNoCanvas;
  /** Os pontos da cúbica do `caminho` (para o fluxo da linha acesa). */
  cubica: CubicaNoCanvas;
}

/**
 * A cúbica de `de` (saindo pelo lado `ladoDe`) até `para` (chegando pelo lado
 * `ladoPara`): as alças seguem a normal de cada lado, com um terço da distância
 * (no mínimo 30), como no simulador aprovado.
 */
export function curvaEntre(de: PontoNoCanvas, ladoDe: LadoDaJanela, para: PontoNoCanvas, ladoPara: LadoDaJanela): CurvaNoCanvas {
  const distancia = Math.hypot(para.x - de.x, para.y - de.y);
  const alca = Math.max(30, distancia / 3);
  const c1 = { x: de.x + NORMAL[ladoDe].x * alca, y: de.y + NORMAL[ladoDe].y * alca };
  const c2 = { x: para.x + NORMAL[ladoPara].x * alca, y: para.y + NORMAL[ladoPara].y * alca };
  return {
    caminho: `M${de.x},${de.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${para.x},${para.y}`,
    // A cúbica em t = 0,5.
    meio: { x: (de.x + 3 * c1.x + 3 * c2.x + para.x) / 8, y: (de.y + 3 * c1.y + 3 * c2.y + para.y) / 8 },
    cubica: [de, c1, c2, para],
  };
}

/**
 * Em quantos trechos iguais o fluxo da linha acesa divide a curva. O `@keyframes fluxo-do-vinculo` do CSS tem
 * um quadro para cada ponta de trecho (de `--x0` a `--x16`): mudando aqui, muda lá.
 */
export const TRECHOS_DO_FLUXO = 16;

/** Um ponto do caminho do fluxo e para onde a curva aponta ali, em graus. */
export interface PassoDoFluxo extends PontoNoCanvas {
  angulo: number;
}

/** Quantas amostras medem o comprimento da cúbica. */
const AMOSTRAS_DA_CUBICA = 64;

function pontoDaCubica([p0, p1, p2, p3]: CubicaNoCanvas, t: number): PontoNoCanvas {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  };
}

function direcaoDaCubica([p0, p1, p2, p3]: CubicaNoCanvas, t: number): PontoNoCanvas {
  const u = 1 - t;
  return {
    x: 3 * u * u * (p1.x - p0.x) + 6 * u * t * (p2.x - p1.x) + 3 * t * t * (p3.x - p2.x),
    y: 3 * u * u * (p1.y - p0.y) + 6 * u * t * (p2.y - p1.y) + 3 * t * t * (p3.y - p2.y),
  };
}

/**
 * O caminho do fluxo da linha acesa: `trechos + 1` pontos da cúbica igualmente espaçados pelo comprimento (as
 * faíscas andam em velocidade constante), cada um com o ângulo da curva, sem saltos de 360° entre um e o
 * seguinte (o CSS interpola o giro em linha reta). Também devolve o comprimento da curva.
 */
export function passosDoFluxo(cubica: CubicaNoCanvas, trechos = TRECHOS_DO_FLUXO): { passos: PassoDoFluxo[]; comprimento: number } {
  // O comprimento da curva até cada amostra.
  const acumulado = [0];
  const ate = (i: number) => acumulado[i] ?? 0;
  let anterior = cubica[0];
  for (let i = 1; i <= AMOSTRAS_DA_CUBICA; i++) {
    const ponto = pontoDaCubica(cubica, i / AMOSTRAS_DA_CUBICA);
    acumulado.push(ate(i - 1) + Math.hypot(ponto.x - anterior.x, ponto.y - anterior.y));
    anterior = ponto;
  }
  const comprimento = ate(AMOSTRAS_DA_CUBICA);
  const passos: PassoDoFluxo[] = [];
  let amostra = 0;
  for (let j = 0; j <= trechos; j++) {
    const alvo = (comprimento * j) / trechos;
    while (amostra < AMOSTRAS_DA_CUBICA - 1 && ate(amostra + 1) < alvo) {
      amostra++;
    }
    const trecho = ate(amostra + 1) - ate(amostra);
    const t = (amostra + (trecho > 0 ? Math.min(1, (alvo - ate(amostra)) / trecho) : 0)) / AMOSTRAS_DA_CUBICA;
    const direcao = direcaoDaCubica(cubica, t);
    let angulo = (Math.atan2(direcao.y, direcao.x) * 180) / Math.PI;
    const antes = passos[j - 1]?.angulo;
    if (antes !== undefined) {
      angulo += Math.round((antes - angulo) / 360) * 360;
    }
    passos.push({ ...pontoDaCubica(cubica, t), angulo });
  }
  return { passos, comprimento };
}

export interface LinhaFlutuante extends CurvaNoCanvas {
  ladoDaOrigem: LadoDaJanela;
  ladoDoDestino: LadoDaJanela;
}

/** A linha entre duas janelas pelo menor caminho: cada ponta no meio do lado voltado para a outra. */
export function linhaEntre(origem: CaixaNoCanvas, destino: CaixaNoCanvas): LinhaFlutuante {
  const ladoDaOrigem = ladoMaisPerto(origem, destino);
  const ladoDoDestino = ladoMaisPerto(destino, origem);
  return {
    ...curvaEntre(meioDoLado(origem, ladoDaOrigem), ladoDaOrigem, meioDoLado(destino, ladoDoDestino), ladoDoDestino),
    ladoDaOrigem,
    ladoDoDestino,
  };
}

/**
 * A linha do arraste, da bolinha (sempre no meio da direita) até o mouse: chega
 * pelo lado oposto ao do movimento, para a curva não dar a volta na ponta.
 */
export function linhaAteOMouse(de: PontoNoCanvas, mouse: PontoNoCanvas): CurvaNoCanvas {
  const dx = mouse.x - de.x;
  const dy = mouse.y - de.y;
  const chegada: LadoDaJanela = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "esquerda" : "direita") : dy > 0 ? "cima" : "baixo";
  return curvaEntre(de, "direita", mouse, chegada);
}

/** O seletor da chegada de um nó (a alça que cobre a janela durante a ligação), com o id escapado. */
function chegadaDoNo(noId: string): string {
  return `.react-flow__handle.chegada-da-ligacao[data-nodeid="${noId.replace(/["\\]/g, "\\$&")}"]`;
}

/**
 * As regras que acendem as janelas durante o arraste: as que aceitam a linha, de leve (`candidatos`), e a de
 * baixo do mouse, forte (`alvo`). Vão num `<style>` da própria linha: nascem e somem com o arraste, sem
 * re-renderizar nenhum nó.
 */
export function regrasDoDestaque(candidatos: readonly string[], alvo: string | null): string {
  const leves = candidatos.filter((id) => id !== alvo).map(chegadaDoNo);
  return [
    leves.length > 0 ? `${leves.join(",")}{box-shadow:var(--sombra-da-candidata)}` : "",
    alvo !== null ? `${chegadaDoNo(alvo)}{box-shadow:var(--sombra-do-alvo)}` : "",
  ].join("");
}

/** A caixa da janela no canvas, como o React Flow a mediu; sem medida ainda, nula. */
export function caixaDoNo(no: InternalNode | undefined): CaixaNoCanvas | null {
  if (no === undefined) {
    return null;
  }
  const largura = no.measured.width ?? no.width ?? 0;
  const altura = no.measured.height ?? no.height ?? 0;
  if (largura === 0 || altura === 0) {
    return null;
  }
  return { x: no.internals.positionAbsolute.x, y: no.internals.positionAbsolute.y, largura, altura };
}

/**
 * A linha flutuante entre dois nós, pelo menor caminho (`linhaEntre`). Lê só os dois nós do store: mover outra
 * janela, ou o canvas, não a recalcula; mover uma das pontas, sim (o React Flow já redesenha essa linha).
 */
export function useLinhaFlutuante(origemId: string, destinoId: string): LinhaFlutuante | null {
  const origem = useInternalNode(origemId);
  const destino = useInternalNode(destinoId);
  return useMemo(() => {
    const de = caixaDoNo(origem);
    const para = caixaDoNo(destino);
    return de === null || para === null ? null : linhaEntre(de, para);
  }, [origem, destino]);
}
