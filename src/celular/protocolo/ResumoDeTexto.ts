import { ehBooleano, ehListaDe, ehRegistro, ehTexto } from "./validacao";

/** Versão curta de um texto longo (síntese ou plano), para caber na tela do celular. */
export interface ResumoDeTexto {
  /** Primeiro parágrafo de texto, com no máximo 400 caracteres ("…" se cortou). Pode ser vazio. */
  resumo: string;
  /** Até 3 itens de lista de primeiro nível, com no máximo 140 caracteres cada. */
  topicos: string[];
  /** Verdadeiro se o texto completo tem mais do que o resumo e os tópicos mostram. */
  temMais: boolean;
}

export const LIMITE_DO_RESUMO = 400;
export const LIMITE_DO_TOPICO = 140;
export const MAXIMO_DE_TOPICOS = 3;

const CERCA = /^ {0,3}(`{3,}|~{3,})/;
const TITULO = /^ {0,3}#{1,6}(\s|$)/;
const REGUA = /^ {0,3}([-*_=])( *\1){2,} *$/;
const ITEM_DE_PRIMEIRO_NIVEL = /^ ?(?:[-*+]|\d{1,9}[.)])\s+(.*)$/;
const RECUADA = /^(?: {2,}|\t)/;
const TABELA = /^\s*\|/;
const CITACAO = /^\s*(?:>\s?)+/;

/** Tira a marcação inline mais comum: citação, imagens, links, negrito e código. */
function limparInline(texto: string): string {
  return texto
    .replace(CITACAO, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** Corta em `maximo` caracteres (contando emojis como um), terminando em "…". */
function limitar(texto: string, maximo: number): { texto: string; cortou: boolean } {
  const caracteres = Array.from(texto);
  if (caracteres.length <= maximo) return { texto, cortou: false };
  return { texto: `${caracteres.slice(0, maximo - 1).join("").trimEnd()}…`, cortou: true };
}

/**
 * Resume um markdown sem IA, de forma determinística (o celular e o computador dão o mesmo resultado):
 * - `resumo`: o primeiro parágrafo de texto, pulando títulos, réguas, blocos de código e linhas vazias;
 * - `topicos`: os primeiros itens de lista de primeiro nível (só a primeira linha de cada);
 * - `temMais`: se sobrou qualquer conteúdo (outro parágrafo, mais itens, subitens, código, tabela)
 *   ou se algo foi cortado. Títulos e réguas sozinhos não contam como conteúdo.
 */
export function resumirTexto(markdown: string): ResumoDeTexto {
  const paragrafo: string[] = [];
  let estado: "procurando" | "lendo" | "feito" = "procurando";
  const topicos: string[] = [];
  let sobrou = false;
  let cortou = false;
  let cerca: string | null = null;
  let dentroDeItem = false;

  const fecharParagrafo = (): void => {
    if (estado === "lendo") estado = "feito";
  };

  for (const linha of markdown.split(/\r\n|\r|\n/)) {
    if (cerca !== null) {
      const fechamento = CERCA.exec(linha);
      if (fechamento?.[1]?.startsWith(cerca) && linha.trim() === fechamento[1]) cerca = null;
      else if (linha.trim() !== "") sobrou = true;
      continue;
    }
    if (linha.trim() === "") {
      fecharParagrafo();
      dentroDeItem = false;
      continue;
    }
    const abertura = CERCA.exec(linha);
    if (abertura?.[1]) {
      fecharParagrafo();
      dentroDeItem = false;
      cerca = abertura[1];
      continue;
    }
    if (TITULO.test(linha) || REGUA.test(linha)) {
      fecharParagrafo();
      dentroDeItem = false;
      continue;
    }
    const item = ITEM_DE_PRIMEIRO_NIVEL.exec(linha);
    if (item) {
      fecharParagrafo();
      dentroDeItem = true;
      if (topicos.length < MAXIMO_DE_TOPICOS) {
        const topico = limitar(limparInline(item[1] ?? ""), LIMITE_DO_TOPICO);
        topicos.push(topico.texto);
        cortou ||= topico.cortou;
      } else {
        sobrou = true;
      }
      continue;
    }
    if (estado === "lendo") {
      paragrafo.push(linha);
      continue;
    }
    if (estado === "procurando" && !dentroDeItem && !RECUADA.test(linha) && !TABELA.test(linha)) {
      estado = "lendo";
      paragrafo.push(linha);
      continue;
    }
    sobrou = true;
  }

  const resumo = limitar(limparInline(paragrafo.map((l) => l.replace(CITACAO, "")).join(" ")), LIMITE_DO_RESUMO);
  return { resumo: resumo.texto, topicos, temMais: sobrou || cortou || resumo.cortou };
}

/** Diz se o valor tem a forma de um {@link ResumoDeTexto}. */
export function resumoDeTextoValido(x: unknown): x is ResumoDeTexto {
  return ehRegistro(x) && ehTexto(x.resumo) && ehListaDe(x.topicos, ehTexto) && ehBooleano(x.temMais);
}
