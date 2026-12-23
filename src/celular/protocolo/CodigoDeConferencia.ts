import nacl from "tweetnacl";

import { deBase64, textoParaBytes } from "./Base64";
import { TAMANHO_DA_CHAVE } from "./Cifra";

/**
 * Código de conferência do pareamento: 6 dígitos no formato "482 917", mostrado no
 * computador e no celular. Sai de SHA-512(chavePublicaDoComputador ‖ chavePublicaDoCelular ‖ segredo),
 * com as chaves em bytes (32 cada) e o segredo do pareamento em UTF-8.
 *
 * Cada lado calcula com as chaves que recebeu: se a ponte trocasse alguma chave,
 * os códigos das duas telas seriam diferentes e o usuário não confirmaria.
 *
 * Devolve `null` se alguma chave não for 32 bytes em base64. Nunca lança.
 */
export function calcularCodigoDeConferencia(
  chavePublicaDoComputador: string,
  chavePublicaDoCelular: string,
  segredo: string,
): string | null {
  const doComputador = deBase64(chavePublicaDoComputador);
  const doCelular = deBase64(chavePublicaDoCelular);
  if (doComputador?.length !== TAMANHO_DA_CHAVE || doCelular?.length !== TAMANHO_DA_CHAVE) return null;

  const bytesDoSegredo = textoParaBytes(segredo);
  const entrada = new Uint8Array(doComputador.length + doCelular.length + bytesDoSegredo.length);
  entrada.set(doComputador, 0);
  entrada.set(doCelular, doComputador.length);
  entrada.set(bytesDoSegredo, doComputador.length + doCelular.length);

  const resumo = nacl.hash(entrada);
  const numero =
    (resumo[0] ?? 0) * 0x1000000 + (resumo[1] ?? 0) * 0x10000 + (resumo[2] ?? 0) * 0x100 + (resumo[3] ?? 0);
  const digitos = String(numero % 1_000_000).padStart(6, "0");
  return `${digitos.slice(0, 3)} ${digitos.slice(3)}`;
}
