/**
 * Tradução do app (pt-BR base, en). Guia para quem traduz uma tela:
 *  1. Ache o dicionário da sua área em ./dicionarios (canvasNos, canvasConfiguracoes, chatETelas, comum).
 *  2. Adicione a chave no `pt` (texto atual, igual ao da tela) e no `en`; sem a chave no `en`, o typecheck falha.
 *     Chaves levam o prefixo da área: "canvasNos.terminal.parar".
 *  3. Na tela troque o texto por `t("canvasNos.terminal.parar")`; com variáveis: `t("x.y", { nome })`
 *     para o texto "Olá, {nome}". Vale em .tsx e .ts (import { t } from "../../i18n").
 *  4. Números e datas: use `formatarNumero`/`formatarData`/`localeAtual()`, nunca "pt-BR" fixo.
 *  5. Trocar o idioma recarrega a página; então `t()` pode ser chamado em módulo ou componente,
 *     mas textos fixos em constantes de módulo só valem se avaliados após o idioma ser lido (é síncrono, ok).
 *  Em testes (vitest) o idioma é pt-BR; para testar en use `fixarIdiomaParaTestes("en")`.
 */
import { DICIONARIO_EN, DICIONARIO_PT, type ChaveDeTexto } from "./dicionarios";
import * as vocabularioSimples from "./dicionarios/vocabularioSimples";
import { obterIdioma, localeAtual, type Idioma } from "./idioma";
import { obterModoDoApp } from "../shared/modoDoApp";

export type { ChaveDeTexto } from "./dicionarios";
export {
  definirIdioma,
  fixarIdiomaParaTestes,
  IDIOMAS,
  idiomaDoSistema,
  informarIdiomaAoBackend,
  localeAtual,
  obterEscolhaDoIdioma,
  obterIdioma,
  type Idioma,
} from "./idioma";

export type Variaveis = Readonly<Record<string, string | number>>;

/** Procura a chave no idioma, depois em pt-BR, e por fim devolve a própria chave. */
export function traduzir(
  dicionarios: Readonly<Record<Idioma, Readonly<Record<string, string>>>>,
  idioma: Idioma,
  chave: string,
  variaveis?: Variaveis,
): string {
  const texto = dicionarios[idioma][chave] ?? dicionarios["pt-BR"][chave] ?? chave;
  if (variaveis === undefined) return texto;
  return texto.replace(/\{(\w+)\}/g, (inteiro, nome: string) =>
    Object.hasOwn(variaveis, nome) ? String(variaveis[nome]) : inteiro,
  );
}

const DICIONARIOS = { "pt-BR": DICIONARIO_PT, en: DICIONARIO_EN };

/** No Modo Simples, o vocabulário do dia a dia por cima do normal (chave ausente cai no texto normal). */
const DICIONARIOS_SIMPLES = {
  "pt-BR": { ...DICIONARIO_PT, ...vocabularioSimples.pt },
  en: { ...DICIONARIO_EN, ...vocabularioSimples.en },
};

/**
 * O texto da chave no idioma atual, com `{nome}` trocado pelas variáveis. No Modo Simples (`useModoDoApp`), usa o
 * vocabulário simples (`dicionarios/vocabularioSimples.ts`) quando a chave tem variante.
 */
export function t(chave: ChaveDeTexto, variaveis?: Variaveis): string {
  return traduzir(obterModoDoApp() === "simples" ? DICIONARIOS_SIMPLES : DICIONARIOS, obterIdioma(), chave, variaveis);
}

export function formatarNumero(valor: number, opcoes?: Intl.NumberFormatOptions): string {
  return valor.toLocaleString(localeAtual(), opcoes);
}

export function formatarData(valor: Date | number, opcoes?: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(localeAtual(), opcoes).format(valor);
}
