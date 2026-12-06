import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  curvaEntre,
  ladoMaisPerto,
  linhaAteOMouse,
  linhaEntre,
  meioDoLado,
  passosDoFluxo,
  regrasDoDestaque,
  TRECHOS_DO_FLUXO,
} from "./linhaFlutuante";

const terminal = { x: 0, y: 0, largura: 600, altura: 500 };

describe("linha flutuante pelo menor caminho", () => {
  it.each([
    ["à direita", { x: 900, y: 50, largura: 300, altura: 200 }, "direita", "esquerda"],
    ["à esquerda", { x: -700, y: 100, largura: 300, altura: 200 }, "esquerda", "direita"],
    ["abaixo", { x: 100, y: 800, largura: 300, altura: 200 }, "baixo", "cima"],
    ["acima", { x: 150, y: -500, largura: 300, altura: 200 }, "cima", "baixo"],
  ] as const)("com a janela %s, sai e chega pelos lados voltados um para o outro", (_caso, janela, ladoDoTerminal, ladoDaJanela) => {
    const linha = linhaEntre(terminal, janela);

    expect(linha.ladoDaOrigem).toBe(ladoDoTerminal);
    expect(linha.ladoDoDestino).toBe(ladoDaJanela);
    const inicio = meioDoLado(terminal, ladoDoTerminal);
    const fim = meioDoLado(janela, ladoDaJanela);
    expect(linha.caminho.startsWith(`M${inicio.x},${inicio.y} `)).toBe(true);
    expect(linha.caminho.endsWith(` ${fim.x},${fim.y}`)).toBe(true);
  });

  it("se reajusta ao mover: a mesma janela, levada para baixo, passa a ligar por baixo", () => {
    const aoLado = { x: 700, y: 100, largura: 300, altura: 200 };
    expect(linhaEntre(terminal, aoLado).ladoDaOrigem).toBe("direita");
    expect(linhaEntre(terminal, { ...aoLado, x: 200, y: 900 }).ladoDaOrigem).toBe("baixo");
  });

  it("uma janela alta ao lado liga pelos lados, mesmo com o centro mais abaixo", () => {
    // O afastamento conta em relação ao tamanho das duas: lado a lado, sem sobrepor na horizontal.
    expect(ladoMaisPerto(terminal, { x: 700, y: 200, largura: 200, altura: 900 })).toBe("direita");
  });

  it("o meio da curva fica entre as pontas (onde vai o elo do vínculo)", () => {
    const { meio } = curvaEntre({ x: 0, y: 0 }, "direita", { x: 400, y: 0 }, "esquerda");
    expect(meio).toEqual({ x: 200, y: 0 });
  });

  it("a linha do arraste chega pelo lado oposto ao movimento", () => {
    expect(linhaAteOMouse({ x: 0, y: 0 }, { x: 300, y: 20 }).caminho.endsWith(" 300,20")).toBe(true);
    // Indo para a esquerda, a alça do fim aponta para a direita (chega pela direita do mouse).
    expect(linhaAteOMouse({ x: 0, y: 0 }, { x: -300, y: 0 }).caminho).toContain("-200,0 -300,0");
  });
});

describe("passosDoFluxo (o caminho das faíscas da linha acesa)", () => {
  it("numa reta, divide o comprimento em trechos iguais, de ponta a ponta, apontando para a frente", () => {
    const { passos, comprimento } = passosDoFluxo(curvaEntre({ x: 0, y: 0 }, "direita", { x: 400, y: 0 }, "esquerda").cubica);

    expect(comprimento).toBeCloseTo(400, 3);
    expect(passos).toHaveLength(TRECHOS_DO_FLUXO + 1);
    passos.forEach((passo, i) => {
      expect(passo.x).toBeCloseTo((400 * i) / TRECHOS_DO_FLUXO, 0);
      expect(passo.y).toBeCloseTo(0, 6);
      expect(passo.angulo).toBeCloseTo(0, 6);
    });
  });

  it("numa curva que dá a volta, os passos ficam igualmente espaçados e o giro não salta 360°", () => {
    const { passos } = passosDoFluxo(curvaEntre({ x: 0, y: 0 }, "direita", { x: 0, y: 300 }, "direita").cubica);
    const cordas = passos.slice(1).map((passo, i) => Math.hypot(passo.x - (passos[i]?.x ?? 0), passo.y - (passos[i]?.y ?? 0)));
    const media = cordas.reduce((a, b) => a + b, 0) / cordas.length;

    expect(passos[0]).toMatchObject({ x: 0, y: 0 });
    expect(passos.at(-1)?.x).toBeCloseTo(0, 6);
    expect(passos.at(-1)?.y).toBeCloseTo(300, 6);
    cordas.forEach((corda) => expect(Math.abs(corda - media) / media).toBeLessThan(0.05));
    // Sai para a direita (0°) e chega vindo da direita (180°), girando aos poucos.
    expect(passos[0]?.angulo).toBeCloseTo(0, 3);
    expect(passos.at(-1)?.angulo).toBeCloseTo(180, 3);
    passos.slice(1).forEach((passo, i) => expect(Math.abs(passo.angulo - (passos[i]?.angulo ?? 0))).toBeLessThan(45));
  });

  it("o @keyframes do CSS tem um quadro para cada ponta de trecho", () => {
    const css = readFileSync(resolve(__dirname, "../../theme/index.css"), "utf8");
    const quadros = /@keyframes fluxo-do-vinculo \{([^}]*\}\s*)*?\}/.exec(css)?.[0] ?? "";

    expect(quadros.match(/rotate\(var\(--a\d+\)\)/g)).toHaveLength(TRECHOS_DO_FLUXO + 1);
    expect(quadros).toContain(`translate(var(--x${TRECHOS_DO_FLUXO}), var(--y${TRECHOS_DO_FLUXO}))`);
  });
});

describe("regrasDoDestaque", () => {
  it("acende de leve as candidatas e forte o alvo, pelo id do nó (escapado)", () => {
    const css = regrasDoDestaque(["o1", "nota:n1", 'x"y'], "o1");

    expect(css).toContain('.react-flow__handle.chegada-da-ligacao[data-nodeid="nota:n1"]');
    expect(css).toContain('[data-nodeid="x\\"y"]');
    expect(css).toMatch(/\[data-nodeid="o1"\]\{box-shadow:var\(--sombra-do-alvo\)\}$/);
    expect(css.split("--sombra-da-candidata")[0]).not.toContain('"o1"');
    expect(regrasDoDestaque([], null)).toBe("");
  });
});
