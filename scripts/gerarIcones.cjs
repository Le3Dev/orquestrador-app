// Gera o ícone do aplicativo desktop: `npm run icones`.
//
// O desenho é o ícone aprovado da marca Go subagents, guardado em
// electron/icones/icone.svg (1024 × 1024): o quadro Tangerina em gradiente com
// o visor do mascote P1, sobre a margem e a sombra da grade de ícones do macOS.
// Este script rasteriza esse SVG e grava:
//   - electron/icones/icone.png: 1024 × 1024, o desenho inteiro, com a margem
//     do macOS (o electron-builder gera o .icns do Mac a partir dele; fora do
//     Windows ele também é o ícone da janela);
//   - electron/icones/icone.ico: 16, 24, 32, 48 e 256 px, cada tamanho como um
//     PNG embutido (janela, barra de tarefas, bandeja e instalador no Windows),
//     com o desenho recortado no quadro laranja: sem a margem e sem a sombra.
//
// Só módulos nativos do Node (fs, path, zlib): nada de bibliotecas de imagem.
// O rasterizador entende só o que o icone.svg usa: <rect> (com rx, fill,
// stroke, stroke-width e opacity) e <linearGradient> em objectBoundingBox com
// <stop>. Qualquer outro elemento desenhável no SVG é recusado, para uma troca
// do desenho não sair errada em silêncio. Cada pixel é a média de N × N
// amostras (antialias por superamostragem).
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const TAMANHOS_DO_ICO = [16, 24, 32, 48, 256];
const TAMANHO_DO_PNG = 1024;
const PASTA_DE_SAIDA = path.resolve(__dirname, "..", "electron", "icones");
const CAMINHO_DO_SVG = path.join(PASTA_DE_SAIDA, "icone.svg");

// O quadro laranja do icone.svg (o segundo <rect>), em unidades do viewBox.
// É o recorte do .ico do Windows, que não usa a margem da grade do macOS.
const QUADRO = Object.freeze({ x: 100, y: 100, lado: 824, raio: 185 });

// Amostras por eixo, por pixel: no mínimo 4; em tamanhos pequenos, o bastante
// para cada amostra cobrir no máximo 1/4 de unidade do SVG, até 64.
const AMOSTRAS_MINIMAS = 4;
const AMOSTRAS_MAXIMAS = 64;

const ELEMENTOS_ACEITOS = new Set(["svg", "defs", "g", "linearGradient", "stop", "rect", "title", "desc"]);

function atributos(texto) {
  const lidos = {};
  for (const [, nome, valor] of texto.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) lidos[nome] = valor;
  return lidos;
}

/** [r, g, b] de "#rgb" ou "#rrggbb". */
function corHex(texto) {
  const hex = String(texto || "").trim().replace(/^#/, "");
  const cheio = hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex;
  if (!/^[0-9a-f]{6}$/i.test(cheio)) throw new Error(`Cor não suportada no SVG: ${texto}`);
  return [0, 2, 4].map((i) => parseInt(cheio.slice(i, i + 2), 16));
}

function numero(valor, padrao = 0) {
  if (valor === undefined) return padrao;
  const texto = String(valor).trim();
  const n = texto.endsWith("%") ? Number(texto.slice(0, -1)) / 100 : Number(texto);
  if (!Number.isFinite(n)) throw new Error(`Número inválido no SVG: ${valor}`);
  return n;
}

/** Pintura de fill/stroke: null (none), { cor } ou { gradiente }. */
function pintura(valor, gradientes) {
  if (valor === undefined || valor === "none") return null;
  const url = /^url\(#([^)]+)\)$/.exec(valor.trim());
  if (url) {
    const gradiente = gradientes[url[1]];
    if (!gradiente) throw new Error(`Gradiente não encontrado no SVG: ${url[1]}`);
    return { gradiente };
  }
  return { cor: corHex(valor) };
}

/**
 * Lê o SVG do ícone: viewBox, gradientes lineares e a lista de retângulos na
 * ordem de pintura. Recusa elementos que o rasterizador não sabe desenhar.
 */
function lerSvg(texto) {
  const svg = /<svg\b([^>]*)>/.exec(texto);
  if (!svg) throw new Error("O conteúdo não é um SVG.");
  const viewBox = (atributos(svg[1]).viewBox || "").trim().split(/[\s,]+/).map(Number);
  if (viewBox.length !== 4 || viewBox.some((n) => !Number.isFinite(n)) || viewBox[2] <= 0 || viewBox[3] <= 0) {
    throw new Error("O SVG do ícone precisa de um viewBox válido.");
  }
  for (const [, nome] of texto.matchAll(/<([a-zA-Z][\w:-]*)\b/g)) {
    if (!ELEMENTOS_ACEITOS.has(nome)) throw new Error(`Elemento não suportado no SVG do ícone: <${nome}>`);
  }

  const gradientes = {};
  for (const [, attrs, corpo] of texto.matchAll(/<linearGradient\b([^>]*)>([\s\S]*?)<\/linearGradient>/g)) {
    const a = atributos(attrs);
    if (a.gradientUnits && a.gradientUnits !== "objectBoundingBox") {
      throw new Error(`gradientUnits não suportado no SVG do ícone: ${a.gradientUnits}`);
    }
    const paradas = [...corpo.matchAll(/<stop\b([^>]*)\/?>/g)].map(([, s]) => {
      const p = atributos(s);
      return { posicao: numero(p.offset), cor: corHex(p["stop-color"] || "#000"), opacidade: numero(p["stop-opacity"], 1) };
    });
    if (paradas.length === 0) throw new Error(`Gradiente sem <stop> no SVG: ${a.id}`);
    gradientes[a.id] = {
      x1: numero(a.x1, 0),
      y1: numero(a.y1, 0),
      x2: numero(a.x2, 1),
      y2: numero(a.y2, 0),
      paradas,
    };
  }

  const retangulos = [...texto.matchAll(/<rect\b([^>]*)\/?>/g)].map(([, attrs]) => {
    const a = atributos(attrs);
    const largura = numero(a.width);
    const altura = numero(a.height);
    const raio = Math.min(numero(a.rx, numero(a.ry, 0)), largura / 2, altura / 2);
    return {
      x: numero(a.x),
      y: numero(a.y),
      largura,
      altura,
      raio,
      preenchimento: pintura(a.fill === undefined ? "#000" : a.fill, gradientes),
      contorno: pintura(a.stroke, gradientes),
      espessura: numero(a["stroke-width"], 1),
      opacidade: numero(a.opacity, 1) * numero(a["fill-opacity"], 1),
    };
  });
  return { viewBox: { x: viewBox[0], y: viewBox[1], largura: viewBox[2], altura: viewBox[3] }, retangulos };
}

/** O ponto (px, py) está no retângulo [x, y, l, a] de cantos com raio r? */
function dentroDoArredondado(px, py, x, y, l, a, r) {
  if (px < x || py < y || px >= x + l || py >= y + a) return false;
  if (r <= 0) return true;
  const cx = Math.min(Math.max(px, x + r), x + l - r);
  const cy = Math.min(Math.max(py, y + r), y + a - r);
  return (px - cx) ** 2 + (py - cy) ** 2 <= r * r;
}

/** [r, g, b, alpha 0–1] da pintura no ponto, relativo à caixa do retângulo. */
function corDaPintura(tinta, px, py, ret) {
  if (tinta.cor) return [tinta.cor[0], tinta.cor[1], tinta.cor[2], 1];
  const { x1, y1, x2, y2, paradas } = tinta.gradiente;
  const u = (px - ret.x) / ret.largura;
  const v = (py - ret.y) / ret.altura;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const comprimento = dx * dx + dy * dy;
  let t = comprimento === 0 ? 0 : ((u - x1) * dx + (v - y1) * dy) / comprimento;
  t = Math.min(Math.max(t, 0), 1);
  if (t <= paradas[0].posicao) return [...paradas[0].cor, paradas[0].opacidade];
  for (let i = 1; i < paradas.length; i += 1) {
    const a = paradas[i - 1];
    const b = paradas[i];
    if (t <= b.posicao) {
      const f = b.posicao === a.posicao ? 1 : (t - a.posicao) / (b.posicao - a.posicao);
      return [0, 1, 2].map((c) => a.cor[c] + (b.cor[c] - a.cor[c]) * f).concat(a.opacidade + (b.opacidade - a.opacidade) * f);
    }
  }
  const ultima = paradas[paradas.length - 1];
  return [...ultima.cor, ultima.opacidade];
}

/** As camadas (preenchimento e contorno) de cada retângulo, com a caixa que ocupam. */
function camadasDoDesenho(desenho) {
  const camadas = [];
  for (const ret of desenho.retangulos) {
    if (ret.preenchimento) {
      camadas.push({
        ret,
        tinta: ret.preenchimento,
        caixa: [ret.x, ret.y, ret.x + ret.largura, ret.y + ret.altura],
        contem: (px, py) => dentroDoArredondado(px, py, ret.x, ret.y, ret.largura, ret.altura, ret.raio),
      });
    }
    if (ret.contorno && ret.espessura > 0) {
      const m = ret.espessura / 2;
      camadas.push({
        ret,
        tinta: ret.contorno,
        caixa: [ret.x - m, ret.y - m, ret.x + ret.largura + m, ret.y + ret.altura + m],
        contem: (px, py) =>
          dentroDoArredondado(px, py, ret.x - m, ret.y - m, ret.largura + 2 * m, ret.altura + 2 * m, ret.raio + m) &&
          !dentroDoArredondado(px, py, ret.x + m, ret.y + m, ret.largura - 2 * m, ret.altura - 2 * m, Math.max(ret.raio - m, 0)),
      });
    }
  }
  return camadas;
}

/**
 * Rasteriza `desenho` (de lerSvg) num quadrado de `tamanho` px que mostra a
 * região quadrada { x, y, lado } do SVG. Com `recorte` ({ x, y, lado, raio }),
 * o que fica fora desse quadrado arredondado sai transparente. Devolve RGBA
 * não pré-multiplicado.
 */
function rasterizar(desenho, tamanho, regiao, recorte = null) {
  if (!Number.isInteger(tamanho) || tamanho < 1) throw new Error(`Tamanho inválido para o ícone: ${tamanho}.`);
  const camadas = camadasDoDesenho(desenho);
  const escala = regiao.lado / tamanho;
  const n = Math.min(AMOSTRAS_MAXIMAS, Math.max(AMOSTRAS_MINIMAS, Math.ceil(escala * 4)));
  const rgba = Buffer.alloc(tamanho * tamanho * 4);

  for (let y = 0; y < tamanho; y += 1) {
    const y0 = regiao.y + y * escala;
    const y1 = y0 + escala;
    const daLinha = camadas.filter((c) => c.caixa[1] < y1 && c.caixa[3] > y0);
    for (let x = 0; x < tamanho; x += 1) {
      const x0 = regiao.x + x * escala;
      const x1 = x0 + escala;
      const doPixel = daLinha.filter((c) => c.caixa[0] < x1 && c.caixa[2] > x0);
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;
      if (doPixel.length > 0) {
        for (let j = 0; j < n; j += 1) {
          const py = y0 + ((j + 0.5) / n) * escala;
          for (let i = 0; i < n; i += 1) {
            const px = x0 + ((i + 0.5) / n) * escala;
            if (recorte && !dentroDoArredondado(px, py, recorte.x, recorte.y, recorte.lado, recorte.lado, recorte.raio)) continue;
            // Composição "source-over" em cores pré-multiplicadas.
            let r = 0;
            let g = 0;
            let b = 0;
            let a = 0;
            for (const camada of doPixel) {
              if (!camada.contem(px, py)) continue;
              const cor = corDaPintura(camada.tinta, px, py, camada.ret);
              const alfa = cor[3] * camada.ret.opacidade;
              r = cor[0] * alfa + r * (1 - alfa);
              g = cor[1] * alfa + g * (1 - alfa);
              b = cor[2] * alfa + b * (1 - alfa);
              a = alfa + a * (1 - alfa);
            }
            sr += r;
            sg += g;
            sb += b;
            sa += a;
          }
        }
      }
      const i = (y * tamanho + x) * 4;
      const amostras = n * n;
      const alfa = sa / amostras;
      if (alfa > 0) {
        rgba[i] = Math.round(sr / amostras / alfa);
        rgba[i + 1] = Math.round(sg / amostras / alfa);
        rgba[i + 2] = Math.round(sb / amostras / alfa);
        rgba[i + 3] = Math.round(alfa * 255);
      }
    }
  }
  return rgba;
}

let desenhoEmCache = null;
function desenhoDoIcone() {
  if (!desenhoEmCache) desenhoEmCache = lerSvg(fs.readFileSync(CAMINHO_DO_SVG, "utf8"));
  return desenhoEmCache;
}

/**
 * Pixels RGBA (não pré-multiplicados) do ícone de `tamanho` × `tamanho`.
 * `recortado: false` (padrão): o SVG inteiro, com a margem do macOS.
 * `recortado: true`: só o quadro laranja, sem margem nem sombra (Windows).
 */
function pixelsDoIcone(tamanho, { recortado = false, desenho = desenhoDoIcone() } = {}) {
  if (!Number.isInteger(tamanho) || tamanho < 16) {
    throw new Error(`Tamanho inválido para o ícone: ${tamanho} (inteiro, a partir de 16).`);
  }
  if (recortado) return rasterizar(desenho, tamanho, { x: QUADRO.x, y: QUADRO.y, lado: QUADRO.lado }, QUADRO);
  const { x, y, largura, altura } = desenho.viewBox;
  if (largura !== altura) throw new Error("O SVG do ícone precisa ser quadrado.");
  return rasterizar(desenho, tamanho, { x, y, lado: largura });
}

// CRC-32 (polinômio 0xEDB88320), o mesmo do PNG; sem depender do zlib.crc32.
const TABELA_CRC = (() => {
  const tabela = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tabela[n] = c >>> 0;
  }
  return tabela;
})();

function crc32(dados) {
  let c = 0xffffffff;
  for (const byte of dados) c = TABELA_CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function blocoPng(tipo, dados) {
  const tamanho = Buffer.alloc(4);
  tamanho.writeUInt32BE(dados.length, 0);
  const tipoEDados = Buffer.concat([Buffer.from(tipo, "ascii"), dados]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(tipoEDados), 0);
  return Buffer.concat([tamanho, tipoEDados, crc]);
}

const ASSINATURA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** PNG RGBA de 8 bits (color type 6), filtro 0 em todas as linhas. */
function gerarPng(largura, altura, rgba) {
  if (!Number.isInteger(largura) || !Number.isInteger(altura) || largura < 1 || altura < 1) {
    throw new Error(`Dimensões inválidas para o PNG: ${largura} × ${altura}.`);
  }
  if (rgba.length !== largura * altura * 4) {
    throw new Error(`Esperados ${largura * altura * 4} bytes RGBA para ${largura} × ${altura}; vieram ${rgba.length}.`);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(largura, 0);
  ihdr.writeUInt32BE(altura, 4);
  ihdr[8] = 8; // bits por canal
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compressão deflate
  ihdr[11] = 0; // filtro adaptativo (método 0)
  ihdr[12] = 0; // sem entrelaçamento

  const bytesPorLinha = largura * 4;
  const cru = Buffer.alloc((bytesPorLinha + 1) * altura);
  for (let y = 0; y < altura; y += 1) {
    const destino = y * (bytesPorLinha + 1);
    cru[destino] = 0; // filtro "None"
    rgba.copy(cru, destino + 1, y * bytesPorLinha, (y + 1) * bytesPorLinha);
  }

  return Buffer.concat([
    ASSINATURA_PNG,
    blocoPng("IHDR", ihdr),
    blocoPng("IDAT", zlib.deflateSync(cru, { level: 9 })),
    blocoPng("IEND", Buffer.alloc(0)),
  ]);
}

/** Largura e altura lidas do IHDR de um PNG. */
function dimensoesDoPng(png) {
  if (png.length < 24 || !png.subarray(0, 8).equals(ASSINATURA_PNG) || png.toString("ascii", 12, 16) !== "IHDR") {
    throw new Error("O conteúdo não é um PNG válido.");
  }
  return { largura: png.readUInt32BE(16), altura: png.readUInt32BE(20) };
}

/**
 * Arquivo .ico com cada PNG embutido como está (formato aceito desde o
 * Windows Vista). Tamanho 256 vira 0 na entrada, como manda o formato.
 */
function gerarIco(pngs) {
  if (!Array.isArray(pngs) || pngs.length === 0) {
    throw new Error("O .ico precisa de pelo menos um PNG.");
  }
  const cabecalho = Buffer.alloc(6);
  cabecalho.writeUInt16LE(0, 0); // reservado
  cabecalho.writeUInt16LE(1, 2); // tipo 1 = ícone
  cabecalho.writeUInt16LE(pngs.length, 4);

  const entradas = [];
  let deslocamento = 6 + 16 * pngs.length;
  for (const png of pngs) {
    const { largura, altura } = dimensoesDoPng(png);
    if (largura > 256 || altura > 256) {
      throw new Error(`O .ico aceita no máximo 256 × 256; veio ${largura} × ${altura}.`);
    }
    const entrada = Buffer.alloc(16);
    entrada[0] = largura === 256 ? 0 : largura;
    entrada[1] = altura === 256 ? 0 : altura;
    entrada[2] = 0; // sem paleta
    entrada[3] = 0; // reservado
    entrada.writeUInt16LE(1, 4); // planes
    entrada.writeUInt16LE(32, 6); // bitCount
    entrada.writeUInt32LE(png.length, 8);
    entrada.writeUInt32LE(deslocamento, 12);
    entradas.push(entrada);
    deslocamento += png.length;
  }
  return Buffer.concat([cabecalho, ...entradas, ...pngs]);
}

function pngDoIcone(tamanho, opcoes) {
  return gerarPng(tamanho, tamanho, pixelsDoIcone(tamanho, opcoes));
}

function gravarIcones(pasta = PASTA_DE_SAIDA) {
  fs.mkdirSync(pasta, { recursive: true });
  const ico = gerarIco(TAMANHOS_DO_ICO.map((tamanho) => pngDoIcone(tamanho, { recortado: true })));
  const png = pngDoIcone(TAMANHO_DO_PNG);
  const caminhoDoIco = path.join(pasta, "icone.ico");
  const caminhoDoPng = path.join(pasta, "icone.png");
  fs.writeFileSync(caminhoDoIco, ico);
  fs.writeFileSync(caminhoDoPng, png);
  return [
    { caminho: caminhoDoIco, bytes: ico.length },
    { caminho: caminhoDoPng, bytes: png.length },
  ];
}

module.exports = {
  CAMINHO_DO_SVG,
  QUADRO,
  TAMANHOS_DO_ICO,
  TAMANHO_DO_PNG,
  crc32,
  dimensoesDoPng,
  gerarIco,
  gerarPng,
  gravarIcones,
  lerSvg,
  pixelsDoIcone,
};

if (require.main === module) {
  try {
    for (const { caminho, bytes } of gravarIcones()) {
      console.log(`[icones] ${path.relative(process.cwd(), caminho)} (${bytes} bytes)`);
    }
    console.log(`[icones] tamanhos no .ico: ${TAMANHOS_DO_ICO.join(", ")}`);
  } catch (erro) {
    console.error(`[icones] Não foi possível gerar os ícones: ${erro && erro.message ? erro.message : erro}`);
    process.exitCode = 1;
  }
}
