/**
 * Base64 (padrão, com `=`) e base64url (sem `=`) em TypeScript puro, sem `Buffer` nem `atob`,
 * para rodar igual no Node, no Worker da ponte e no Hermes do celular.
 * Os decodificadores devolvem `null` para texto inválido, nunca lançam.
 */

const ALFABETO_PADRAO = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const ALFABETO_URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function tabelaDe(alfabeto: string): Int16Array {
  const tabela = new Int16Array(128).fill(-1);
  for (let i = 0; i < alfabeto.length; i++) tabela[alfabeto.charCodeAt(i)] = i;
  return tabela;
}

const TABELA_PADRAO = tabelaDe(ALFABETO_PADRAO);
const TABELA_URL = tabelaDe(ALFABETO_URL);

function codificar(bytes: Uint8Array, alfabeto: string, comPreenchimento: boolean): string {
  const partes: string[] = [];
  const preenchimento = comPreenchimento ? "=" : "";
  for (let i = 0; i < bytes.length; i += 3) {
    const restantes = bytes.length - i;
    const n = ((bytes[i] ?? 0) << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    partes.push(
      alfabeto.charAt((n >> 18) & 63) +
        alfabeto.charAt((n >> 12) & 63) +
        (restantes > 1 ? alfabeto.charAt((n >> 6) & 63) : preenchimento) +
        (restantes > 2 ? alfabeto.charAt(n & 63) : preenchimento),
    );
  }
  return partes.join("");
}

function decodificar(texto: string, tabela: Int16Array): Uint8Array | null {
  let fim = texto.length;
  if (texto.endsWith("==")) fim -= 2;
  else if (texto.endsWith("=")) fim -= 1;
  if (fim < texto.length && texto.length % 4 !== 0) return null;
  if (fim % 4 === 1) return null;

  const saida = new Uint8Array(Math.floor((fim * 3) / 4));
  let acumulado = 0;
  let bits = 0;
  let j = 0;
  for (let i = 0; i < fim; i++) {
    const codigo = texto.charCodeAt(i);
    const valor = codigo < 128 ? (tabela[codigo] ?? -1) : -1;
    if (valor < 0) return null;
    acumulado = ((acumulado << 6) | valor) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      saida[j++] = (acumulado >> bits) & 0xff;
    }
  }
  return saida;
}

/** Bytes → base64 padrão, com `=` no fim. */
export function paraBase64(bytes: Uint8Array): string {
  return codificar(bytes, ALFABETO_PADRAO, true);
}

/** Base64 padrão (com ou sem `=`) → bytes, ou `null` se inválido. */
export function deBase64(texto: string): Uint8Array | null {
  return decodificar(texto, TABELA_PADRAO);
}

/** Bytes → base64url (`-` e `_`, sem `=`), seguro para URL e QR. */
export function paraBase64Url(bytes: Uint8Array): string {
  return codificar(bytes, ALFABETO_URL, false);
}

/** Base64url (com ou sem `=`) → bytes, ou `null` se inválido. */
export function deBase64Url(texto: string): Uint8Array | null {
  return decodificar(texto, TABELA_URL);
}

/** Texto → bytes UTF-8. */
export function textoParaBytes(texto: string): Uint8Array {
  return new TextEncoder().encode(texto);
}

/** Bytes UTF-8 → texto, ou `null` se não for UTF-8 válido. */
export function bytesParaTexto(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}
