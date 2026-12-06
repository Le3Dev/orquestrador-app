"use strict";

const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
// O vitest não pode ser carregado por require(); o resto do arquivo segue em CommonJS.
import { describe, expect, it } from "vitest";

const {
  CAMINHO_DO_SVG,
  QUADRO,
  TAMANHOS_DO_ICO,
  TAMANHO_DO_PNG,
  crc32,
  dimensoesDoPng,
  gerarIco,
  gerarPng,
  lerSvg,
  pixelsDoIcone,
} = require("../scripts/gerarIcones.cjs");

const ASSINATURA_PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PASTA_DOS_ICONES = path.join(__dirname, "icones");

const pixel = (rgba, tamanho, linha, coluna) => {
  const i = (linha * tamanho + coluna) * 4;
  return [rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]];
};
const opaco = (cor) => [...cor, 255];
/** Pixel que contém o ponto (sx, sy) do SVG, numa imagem de `tamanho` que mostra a região { x, y, lado }. */
const pixelDoPonto = (rgba, tamanho, regiao, sx, sy) =>
  pixel(rgba, tamanho, Math.floor(((sy - regiao.y) / regiao.lado) * tamanho), Math.floor(((sx - regiao.x) / regiao.lado) * tamanho));
const SVG_INTEIRO = { x: 0, y: 0, lado: 1024 };

/** Entradas do diretório de um .ico: largura, altura, bitCount, tamanho e offset. */
function entradasDoIco(ico) {
  const quantidade = ico.readUInt16LE(4);
  return Array.from({ length: quantidade }, (_, n) => {
    const base = 6 + 16 * n;
    return {
      larguraGravada: ico[base],
      alturaGravada: ico[base + 1],
      planes: ico.readUInt16LE(base + 4),
      bitCount: ico.readUInt16LE(base + 6),
      bytes: ico.readUInt32LE(base + 8),
      offset: ico.readUInt32LE(base + 12),
    };
  });
}

describe("crc32", () => {
  it("bate com o CRC conhecido do bloco IEND", () => {
    expect(crc32(Buffer.from("IEND", "ascii"))).toBe(0xae426082);
  });
});

describe("gerarPng", () => {
  it("começa com a assinatura PNG e o IHDR traz largura, altura e RGBA de 8 bits", () => {
    const rgba = Buffer.alloc(3 * 2 * 4, 0x7f);
    const png = gerarPng(3, 2, rgba);

    expect([...png.subarray(0, 8)]).toEqual(ASSINATURA_PNG);
    expect(png.toString("ascii", 12, 16)).toBe("IHDR");
    expect(png.readUInt32BE(16)).toBe(3);
    expect(png.readUInt32BE(20)).toBe(2);
    expect(png[24]).toBe(8);
    expect(png[25]).toBe(6);
    expect(dimensoesDoPng(png)).toEqual({ largura: 3, altura: 2 });
    expect(png.toString("ascii", png.length - 8, png.length - 4)).toBe("IEND");
  });

  it("grava no IDAT cada linha com o filtro 0 seguido dos pixels", () => {
    const rgba = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]); // 1 × 2
    const png = gerarPng(1, 2, rgba);
    const inicioDoIdat = png.indexOf("IDAT", 0, "ascii");
    const tamanhoDoIdat = png.readUInt32BE(inicioDoIdat - 4);
    const cru = zlib.inflateSync(png.subarray(inicioDoIdat + 4, inicioDoIdat + 4 + tamanhoDoIdat));

    expect([...cru]).toEqual([0, 1, 2, 3, 4, 0, 5, 6, 7, 8]);
  });

  it("recusa RGBA com a quantidade errada de bytes", () => {
    expect(() => gerarPng(2, 2, Buffer.alloc(4))).toThrow(/Esperados 16 bytes/);
  });
});

describe("lerSvg", () => {
  it("lê o icone.svg versionado: viewBox 1024, gradiente do quadro e o QUADRO no segundo retângulo", () => {
    const desenho = lerSvg(fs.readFileSync(CAMINHO_DO_SVG, "utf8"));
    const [sombra, quadro] = desenho.retangulos;

    expect(desenho.viewBox).toEqual({ x: 0, y: 0, largura: 1024, altura: 1024 });
    expect(sombra.opacidade).toBeCloseTo(0.28);
    expect({ x: quadro.x, y: quadro.y, lado: quadro.largura, raio: quadro.raio }).toEqual({ ...QUADRO });
    expect(quadro.altura).toBe(QUADRO.lado);
    expect(quadro.preenchimento.gradiente.paradas.map((p) => p.cor)).toEqual([
      [0xff, 0x94, 0x45],
      [0xf0, 0x62, 0x0c],
    ]);
  });

  it("recusa elemento que o rasterizador não desenha", () => {
    expect(() => lerSvg('<svg viewBox="0 0 10 10"><circle r="2"/></svg>')).toThrow(/<circle>/);
    expect(() => lerSvg('<svg><rect width="1" height="1"/></svg>')).toThrow(/viewBox/);
  });
});

// A rasterização por superamostragem leva vários segundos por ícone; no runner
// do CI (windows-latest) passa dos 5 s padrão do Vitest.
describe("pixelsDoIcone", { timeout: 120_000 }, () => {
  it("o desenho inteiro (Mac) tem a margem transparente, o quadro em gradiente, o visor e os olhos", () => {
    const tamanho = 128;
    const rgba = pixelsDoIcone(tamanho);
    const em = (sx, sy) => pixelDoPonto(rgba, tamanho, SVG_INTEIRO, sx, sy);

    expect(rgba.length).toBe(tamanho * tamanho * 4);
    expect(em(4, 4)[3]).toBe(0);
    expect(em(1020, 1020)[3]).toBe(0);
    // Sombra: abaixo do quadro, preto a 28%.
    expect(em(512, 932)).toEqual([0, 0, 0, Math.round(0.28 * 255)]);
    // Gradiente de cima (#FF9445) para baixo (#F0620C): o alto é mais claro.
    const alto = em(512, 200);
    const baixo = em(512, 860);
    expect(alto[3]).toBe(255);
    expect(baixo[3]).toBe(255);
    expect(alto[1]).toBeGreaterThan(baixo[1]);
    expect(em(340, 500)).toEqual(opaco([0xf4, 0xf6, 0xfa])); // olho
    expect(em(500, 500)).toEqual(opaco([0x0f, 0x11, 0x17])); // visor
    expect(em(500, 410)).toEqual(opaco([0x2b, 0x31, 0x40])); // faixa de vidro
  });

  it("recortado (Windows): só o quadro, sem margem nem sombra, com a borda suavizada", () => {
    const tamanho = 64;
    const rgba = pixelsDoIcone(tamanho, { recortado: true });
    const regiao = { x: QUADRO.x, y: QUADRO.y, lado: QUADRO.lado };
    const em = (sx, sy) => pixelDoPonto(rgba, tamanho, regiao, sx, sy);

    expect(pixel(rgba, tamanho, 0, 0)[3]).toBe(0);
    expect(pixel(rgba, tamanho, tamanho - 1, tamanho - 1)[3]).toBe(0);
    // O meio das bordas já é o quadro laranja, opaco (a margem do Mac saiu).
    expect(pixel(rgba, tamanho, tamanho - 1, tamanho / 2)[3]).toBe(255);
    expect(pixel(rgba, tamanho, tamanho / 2, 0)[3]).toBe(255);
    expect(em(500, 500)).toEqual(opaco([0x0f, 0x11, 0x17]));
    const alphas = new Set();
    for (let d = 0; d < tamanho / 4; d += 1) alphas.add(pixel(rgba, tamanho, d, d)[3]);
    expect([...alphas].some((a) => a > 0 && a < 255)).toBe(true);
  });

  it("recusa tamanho menor que 16 ou não inteiro", () => {
    expect(() => pixelsDoIcone(8)).toThrow(/Tamanho inválido/);
    expect(() => pixelsDoIcone(20.5)).toThrow(/Tamanho inválido/);
  });
});

describe("gerarIco", () => {
  it("grava o cabeçalho de ícone, as entradas e 0 na largura do 256", () => {
    const pngs = [16, 256].map((t) => gerarPng(t, t, Buffer.alloc(t * t * 4, 0x80)));
    const ico = gerarIco(pngs);
    const entradas = entradasDoIco(ico);

    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    expect(ico.readUInt16LE(4)).toBe(2);
    expect(entradas.map((e) => e.larguraGravada)).toEqual([16, 0]);
    expect(entradas.map((e) => e.alturaGravada)).toEqual([16, 0]);
    expect(entradas.every((e) => e.planes === 1 && e.bitCount === 32)).toBe(true);
    entradas.forEach((entrada, n) => {
      expect(entrada.bytes).toBe(pngs[n].length);
      expect(ico.subarray(entrada.offset, entrada.offset + entrada.bytes).equals(pngs[n])).toBe(true);
    });
  });

  it("recusa lista vazia e PNG maior que 256", () => {
    expect(() => gerarIco([])).toThrow(/pelo menos um PNG/);
    expect(() => gerarIco([gerarPng(257, 1, Buffer.alloc(257 * 4))])).toThrow(/no máximo 256/);
  });
});

describe("ícones versionados em electron/icones", () => {
  it("o icone.ico tem os 5 tamanhos, inclusive o 256, cada um como PNG", () => {
    const ico = fs.readFileSync(path.join(PASTA_DOS_ICONES, "icone.ico"));
    const entradas = entradasDoIco(ico);
    const tamanhos = entradas.map((e) => {
      const png = ico.subarray(e.offset, e.offset + e.bytes);
      expect([...png.subarray(0, 8)]).toEqual(ASSINATURA_PNG);
      const { largura, altura } = dimensoesDoPng(png);
      expect(altura).toBe(largura);
      expect(e.larguraGravada).toBe(largura === 256 ? 0 : largura);
      return largura;
    });

    expect(ico.readUInt16LE(2)).toBe(1);
    expect(tamanhos).toEqual(TAMANHOS_DO_ICO);
    expect(tamanhos).toEqual([16, 24, 32, 48, 256]);
    expect(tamanhos).toContain(256);
  });

  it("o icone.png tem 1024 × 1024 (base do .icns do Mac)", () => {
    const png = fs.readFileSync(path.join(PASTA_DOS_ICONES, "icone.png"));

    expect(TAMANHO_DO_PNG).toBe(1024);
    expect(dimensoesDoPng(png)).toEqual({ largura: 1024, altura: 1024 });
  });
});
