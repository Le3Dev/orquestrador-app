import { bytesParaTexto, deBase64Url, paraBase64Url, textoParaBytes } from "./Base64";
import { chaveValida } from "./Cifra";
import { VERSAO_DO_PROTOCOLO, VersaoDoProtocolo } from "./Versao";
import { ehId, ehRegistro, ehTexto, lerJson } from "./validacao";

/** O que o computador mostra no QR para o celular parear. */
export interface ConteudoDoQr {
  v: VersaoDoProtocolo;
  /** URL https base da ponte, sem barra no fim (ex.: "https://licencas.exemplo.com"). */
  ponte: string;
  pareamentoId: string;
  /** Segredo de uso único do pareamento (vale 10 min); também entra no código de conferência. */
  segredo: string;
  /** 32 bytes em base64. */
  chavePublicaDoComputador: string;
  nomeDoComputador: string;
}

/** Início do texto do QR; o resto é o parâmetro `d` com o JSON do conteúdo em base64url. */
export const PREFIXO_DO_QR = "gosubagents://parear?d=";

const INICIO_DO_QR = "gosubagents://parear?";
const PONTE_HTTPS = /^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?(\/[^\s?#]*)?$/;

/** Monta o texto do QR. A ordem dos campos é fixa (os vetores de teste dependem dela). */
export function codificarQr(conteudo: ConteudoDoQr): string {
  const json = JSON.stringify({
    v: conteudo.v,
    ponte: conteudo.ponte,
    pareamentoId: conteudo.pareamentoId,
    segredo: conteudo.segredo,
    chavePublicaDoComputador: conteudo.chavePublicaDoComputador,
    nomeDoComputador: conteudo.nomeDoComputador,
  });
  return PREFIXO_DO_QR + paraBase64Url(textoParaBytes(json));
}

/** Lê o texto de um QR do Go subagents. `null` se não for um QR de pareamento v1 válido. Nunca lança. */
export function lerQr(texto: string): ConteudoDoQr | null {
  try {
    const limpo = texto.trim();
    if (!limpo.startsWith(INICIO_DO_QR)) return null;
    const parametro = limpo
      .slice(INICIO_DO_QR.length)
      .split("&")
      .find((p) => p.startsWith("d="));
    if (parametro === undefined) return null;
    const bytes = deBase64Url(decodeURIComponent(parametro.slice(2)));
    const json = bytes ? bytesParaTexto(bytes) : null;
    const x = json === null ? undefined : lerJson(json);
    if (
      !ehRegistro(x) ||
      x.v !== VERSAO_DO_PROTOCOLO ||
      !ehTexto(x.ponte) ||
      !PONTE_HTTPS.test(x.ponte) ||
      !ehId(x.pareamentoId) ||
      !ehId(x.segredo) ||
      !ehTexto(x.chavePublicaDoComputador) ||
      !chaveValida(x.chavePublicaDoComputador) ||
      !ehTexto(x.nomeDoComputador)
    ) {
      return null;
    }
    return {
      v: VERSAO_DO_PROTOCOLO,
      ponte: x.ponte,
      pareamentoId: x.pareamentoId,
      segredo: x.segredo,
      chavePublicaDoComputador: x.chavePublicaDoComputador,
      nomeDoComputador: x.nomeDoComputador,
    };
  } catch {
    return null;
  }
}
