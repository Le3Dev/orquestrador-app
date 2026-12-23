import nacl from "tweetnacl";

import { bytesParaTexto, deBase64, paraBase64, textoParaBytes } from "./Base64";

/**
 * Cifra de ponta a ponta entre o computador e o celular: `nacl.box`
 * (X25519 + XSalsa20-Poly1305). A ponte só vê `nonce` e `carga`, nunca o conteúdo.
 * Chaves, nonce e carga trafegam em base64 padrão.
 */

/** Tamanho, em bytes, das chaves pública e secreta. */
export const TAMANHO_DA_CHAVE = nacl.box.publicKeyLength;

/** Tamanho, em bytes, do nonce de cada mensagem. */
export const TAMANHO_DO_NONCE = nacl.box.nonceLength;

/** Par de chaves de um lado (computador ou celular), em base64. A secreta nunca sai do aparelho. */
export interface ParDeChaves {
  chavePublica: string;
  chaveSecreta: string;
}

/** Mensagem cifrada: o que vai nos campos `nonce` e `carga` do envelope. */
export interface MensagemCifrada {
  /** 24 bytes em base64, aleatório a cada mensagem. */
  nonce: string;
  /** Texto cifrado com o autenticador Poly1305 (16 bytes a mais que a mensagem), em base64. */
  carga: string;
}

function paraParDeChaves(par: { publicKey: Uint8Array; secretKey: Uint8Array }): ParDeChaves {
  return { chavePublica: paraBase64(par.publicKey), chaveSecreta: paraBase64(par.secretKey) };
}

function chaveEmBytes(chave: string): Uint8Array | null {
  const bytes = deBase64(chave);
  return bytes && bytes.length === TAMANHO_DA_CHAVE ? bytes : null;
}

/** Diz se o texto é uma chave (pública ou secreta) de 32 bytes em base64. */
export function chaveValida(chave: string): boolean {
  return chaveEmBytes(chave) !== null;
}

/** Gera um par de chaves novo, com o gerador aleatório seguro do ambiente. */
export function gerarParDeChaves(): ParDeChaves {
  return paraParDeChaves(nacl.box.keyPair());
}

/** Reconstrói o par a partir da chave secreta guardada (ou de bytes fixos, nos vetores). `null` se inválida. */
export function parDeChavesDaChaveSecreta(chaveSecreta: string): ParDeChaves | null {
  const bytes = chaveEmBytes(chaveSecreta);
  return bytes ? paraParDeChaves(nacl.box.keyPair.fromSecretKey(bytes)) : null;
}

/**
 * Cifra um texto (o JSON de uma mensagem) para o outro lado.
 * @param nonce 24 bytes em base64; só os vetores de teste informam. Sem ele, é aleatório.
 * @throws Error se alguma chave ou o nonce informado for inválido (erro de programação, não de rede).
 */
export function cifrar(
  mensagem: string,
  chavePublicaDoOutro: string,
  minhaChaveSecreta: string,
  nonce?: string,
): MensagemCifrada {
  const publica = chaveEmBytes(chavePublicaDoOutro);
  if (!publica) throw new Error("Chave pública do outro lado inválida: esperava 32 bytes em base64.");
  const secreta = chaveEmBytes(minhaChaveSecreta);
  if (!secreta) throw new Error("Chave secreta inválida: esperava 32 bytes em base64.");
  const bytesDoNonce = nonce === undefined ? nacl.randomBytes(TAMANHO_DO_NONCE) : deBase64(nonce);
  if (!bytesDoNonce || bytesDoNonce.length !== TAMANHO_DO_NONCE) {
    throw new Error("Nonce inválido: esperava 24 bytes em base64.");
  }
  const carga = nacl.box(textoParaBytes(mensagem), bytesDoNonce, publica, secreta);
  return { nonce: paraBase64(bytesDoNonce), carga: paraBase64(carga) };
}

/**
 * Decifra uma mensagem do outro lado. Aceita o próprio envelope (tem `nonce` e `carga`).
 * Devolve `null` se qualquer coisa falhar: base64 ou chave inválida, carga adulterada,
 * chave errada ou texto que não é UTF-8. Nunca lança.
 */
export function decifrar(
  cifrada: MensagemCifrada,
  chavePublicaDoOutro: string,
  minhaChaveSecreta: string,
): string | null {
  try {
    const publica = chaveEmBytes(chavePublicaDoOutro);
    const secreta = chaveEmBytes(minhaChaveSecreta);
    const nonce = deBase64(cifrada.nonce);
    const carga = deBase64(cifrada.carga);
    if (!publica || !secreta || !nonce || nonce.length !== TAMANHO_DO_NONCE || !carga) return null;
    const aberta = nacl.box.open(carga, nonce, publica, secreta);
    return aberta ? bytesParaTexto(aberta) : null;
  } catch {
    return null;
  }
}
