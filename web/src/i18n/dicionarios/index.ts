import * as canvasConfiguracoes from "./canvasConfiguracoes";
import * as canvasNos from "./canvasNos";
import * as chatETelas from "./chatETelas";
import * as comum from "./comum";

const areas = [canvasNos, canvasConfiguracoes, chatETelas, comum];

/** Toda chave de texto do app (vem dos objetos `pt`). */
export type ChaveDeTexto =
  | keyof typeof canvasNos.pt
  | keyof typeof canvasConfiguracoes.pt
  | keyof typeof chatETelas.pt
  | keyof typeof comum.pt;

export const DICIONARIO_PT: Readonly<Record<string, string>> = Object.assign({}, ...areas.map((a) => a.pt));
export const DICIONARIO_EN: Readonly<Record<string, string>> = Object.assign({}, ...areas.map((a) => a.en));
