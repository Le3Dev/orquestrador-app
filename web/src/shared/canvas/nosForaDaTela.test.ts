import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  ATRIBUTO_FORA_DA_TELA,
  calcularForaDaTela,
  marcarForaDaTela,
  type RetanguloDoNo,
} from "./nosForaDaTela";

const AREA = { largura: 1000, altura: 800 };
const SEM_CAMERA = { x: 0, y: 0, zoom: 1 };

function no(id: string, x: number, y: number, largura = 300, altura = 200): RetanguloDoNo {
  return { id, x, y, largura, altura };
}

describe("calcularForaDaTela", () => {
  it("nó dentro da área não é marcado", () => {
    const { nos } = calcularForaDaTela([no("a", 100, 100)], [], SEM_CAMERA, AREA, 0);
    expect(nos.size).toBe(0);
  });

  it("nó inteiro além de cada borda é marcado; encostando na área, não", () => {
    const { nos } = calcularForaDaTela(
      [no("direita", 1200, 100), no("esquerda", -500, 100), no("abaixo", 100, 1000), no("acima", 100, -400), no("borda", 900, 100)],
      [],
      SEM_CAMERA,
      AREA,
      0,
    );
    expect([...nos].sort()).toEqual(["abaixo", "acima", "direita", "esquerda"]);
  });

  it("a folga mantém como visível quem está logo ali fora", () => {
    const proximo = no("proximo", 1050, 100);
    expect(calcularForaDaTela([proximo], [], SEM_CAMERA, AREA, 0).nos.has("proximo")).toBe(true);
    expect(calcularForaDaTela([proximo], [], SEM_CAMERA, AREA, 100).nos.has("proximo")).toBe(false);
  });

  it("usa a câmera (deslocamento e zoom)", () => {
    const longe = no("longe", 3000, 0);
    expect(calcularForaDaTela([longe], [], SEM_CAMERA, AREA, 0).nos.has("longe")).toBe(true);
    // Deslocando o canvas para a esquerda, o nó entra na área.
    expect(calcularForaDaTela([longe], [], { x: -2800, y: 0, zoom: 1 }, AREA, 0).nos.has("longe")).toBe(false);
    // Com zoom 0.25 ele passa a ficar em 750px.
    expect(calcularForaDaTela([longe], [], { x: 0, y: 0, zoom: 0.25 }, AREA, 0).nos.has("longe")).toBe(false);
  });

  it("nó sem medida e área sem tamanho contam como visíveis", () => {
    expect(calcularForaDaTela([no("novo", 5000, 5000, 0, 0)], [], SEM_CAMERA, AREA, 0).nos.size).toBe(0);
    expect(calcularForaDaTela([no("a", 5000, 5000)], [], SEM_CAMERA, { largura: 0, altura: 0 }, 0).nos.size).toBe(0);
  });

  it("aresta só é marcada se a caixa dos dois nós está fora; atravessando a área, não", () => {
    const nos = [no("a", -900, 100), no("b", 1500, 100), no("c", 1600, 100), no("d", 1800, 100)];
    const ligacoes = [
      { id: "a-b", source: "a", target: "b" }, // os dois estão fora, mas a linha cruza a área
      { id: "c-d", source: "c", target: "d" }, // tudo fora, do mesmo lado
      { id: "x-y", source: "x", target: "y" }, // nós desconhecidos: na dúvida, visível
    ];
    const fora = calcularForaDaTela(nos, ligacoes, SEM_CAMERA, AREA, 0);
    expect([...fora.nos].sort()).toEqual(["a", "b", "c", "d"]);
    expect([...fora.arestas]).toEqual(["c-d"]);
  });
});

describe("marcarForaDaTela", () => {
  function montar(): HTMLElement {
    const raiz = document.createElement("div");
    raiz.innerHTML = `
      <div class="react-flow__node" data-id="a"></div>
      <div class="react-flow__node" data-id="b"></div>
      <svg><g class="react-flow__edge" data-id="a-b"></g></svg>`;
    return raiz;
  }

  it("grava e tira o atributo conforme o conjunto, e só mexe no que mudou", () => {
    const raiz = montar();
    const a = raiz.querySelector('[data-id="a"]') as HTMLElement;
    const b = raiz.querySelector('[data-id="b"]') as HTMLElement;
    const aresta = raiz.querySelector('[data-id="a-b"]') as Element;

    marcarForaDaTela(raiz, { nos: new Set(["a"]), arestas: new Set(["a-b"]) });
    expect(a.hasAttribute(ATRIBUTO_FORA_DA_TELA)).toBe(true);
    expect(b.hasAttribute(ATRIBUTO_FORA_DA_TELA)).toBe(false);
    expect(aresta.hasAttribute(ATRIBUTO_FORA_DA_TELA)).toBe(true);

    const mutacoes: MutationRecord[] = [];
    const vigia = new MutationObserver((lote) => mutacoes.push(...lote));
    vigia.observe(raiz, { attributes: true, subtree: true });
    marcarForaDaTela(raiz, { nos: new Set(["a"]), arestas: new Set(["a-b"]) });
    expect(vigia.takeRecords()).toEqual([]);
    vigia.disconnect();

    marcarForaDaTela(raiz, { nos: new Set(), arestas: new Set() });
    expect(a.hasAttribute(ATRIBUTO_FORA_DA_TELA)).toBe(false);
    expect(aresta.hasAttribute(ATRIBUTO_FORA_DA_TELA)).toBe(false);
  });

  it("a marca sobrevive à reescrita da classe do nó pelo React Flow", () => {
    const raiz = montar();
    const a = raiz.querySelector('[data-id="a"]') as HTMLElement;
    marcarForaDaTela(raiz, { nos: new Set(["a"]), arestas: new Set() });
    a.className = "react-flow__node selected";
    expect(a.hasAttribute(ATRIBUTO_FORA_DA_TELA)).toBe(true);
  });
});

describe("CSS de nós fora da tela", () => {
  const css = readFileSync(join(__dirname, "..", "..", "theme", "index.css"), "utf8");
  const bloco = css.slice(css.indexOf("Fora da área visível"));

  it("só pausa: `animation: none` reiniciaria a animação ao voltar", () => {
    const regras = [...bloco.matchAll(/(\.react-flow__(?:node|edge)\[data-fora-da-tela\][^{]*)\{([^}]*)\}/g)];
    expect(regras.length).toBeGreaterThan(0);
    for (const [, , corpo] of regras) {
      expect(corpo).not.toMatch(/animation\s*:\s*none/);
    }
  });

  it("as entradas curtas (síntese, resposta, fio-passo) não ficam pausadas fora da tela", () => {
    const seletores = [...bloco.matchAll(/(\.react-flow__(?:node|edge)\[data-fora-da-tela\][^{]*)\{/g)].map((m) => m[1]).join("\n");
    expect(seletores).toContain("[data-fora-da-tela]");
    expect(seletores).not.toMatch(/sintese-monta|resposta-no-terminal|ficha-da-sintese|cartao-de-subagente-chega|fio-anima|fio-passo(?![-\w])/);
  });
});
