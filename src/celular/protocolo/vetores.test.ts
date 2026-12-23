import { describe, expect, it } from "vitest";

import {
  ConteudoDoQr,
  VERSAO_DO_PROTOCOLO,
  bytesParaTexto,
  calcularCodigoDeConferencia,
  cifrar,
  codificarQr,
  deBase64,
  deBase64Url,
  decifrar,
  lerMensagemDoCelular,
  lerMensagemDoComputador,
  lerQr,
  paraBase64,
  paraBase64Url,
  parDeChavesDaChaveSecreta,
  resumirTexto,
  textoParaBytes,
} from "./index";
import vetores from "./vetores-do-protocolo.json";

/*
 * Os mesmos vetores rodam no app do celular (jest). Para lá, troque só a linha do import do vitest.
 */

const deHex = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (b) => parseInt(b, 16));

describe("vetores do protocolo v1", () => {
  it("são da versão atual do protocolo", () => {
    expect(vetores.versaoDoProtocolo).toBe(VERSAO_DO_PROTOCOLO);
  });

  it("base64 e base64url batem com os textos de referência (RFC 4648)", () => {
    for (const caso of vetores.base64.textos) {
      expect(paraBase64(textoParaBytes(caso.texto))).toBe(caso.base64);
      expect(paraBase64Url(textoParaBytes(caso.texto))).toBe(caso.base64url);
      expect(bytesParaTexto(deBase64(caso.base64) ?? new Uint8Array([0xff]))).toBe(caso.texto);
      expect(bytesParaTexto(deBase64Url(caso.base64url) ?? new Uint8Array([0xff]))).toBe(caso.texto);
    }
    const binario = deHex(vetores.base64.binario.hex);
    expect(paraBase64(binario)).toBe(vetores.base64.binario.base64);
    expect(paraBase64Url(binario)).toBe(vetores.base64.binario.base64url);
    expect(deBase64(vetores.base64.binario.base64)).toEqual(binario);
    expect(deBase64Url(vetores.base64.binario.base64url)).toEqual(binario);
  });

  it("os pares de chaves saem dos bytes fixos", () => {
    for (const lado of [vetores.chaves.computador, vetores.chaves.celular]) {
      const par = parDeChavesDaChaveSecreta(paraBase64(deHex(lado.chaveSecretaEmHex)));
      expect(par).toEqual({ chavePublica: lado.chavePublica, chaveSecreta: lado.chaveSecreta });
    }
  });

  it("cifra com nonce fixo dá a carga esperada, e a carga volta à mensagem", () => {
    for (const caso of vetores.cifra) {
      const de = caso.de === "celular" ? vetores.chaves.celular : vetores.chaves.computador;
      const para = caso.para === "celular" ? vetores.chaves.celular : vetores.chaves.computador;
      expect(cifrar(caso.mensagem, para.chavePublica, de.chaveSecreta, caso.nonce)).toEqual({
        nonce: caso.nonce,
        carga: caso.carga,
      });
      expect(decifrar({ nonce: caso.nonce, carga: caso.carga }, de.chavePublica, para.chaveSecreta)).toBe(
        caso.mensagem,
      );
      const lida = caso.de === "celular" ? lerMensagemDoCelular(caso.mensagem) : lerMensagemDoComputador(caso.mensagem);
      expect(lida).not.toBeNull();
    }
  });

  it("os dois lados calculam o código de conferência esperado", () => {
    const { computador, celular } = vetores.chaves;
    const { segredo, esperado } = vetores.codigoDeConferencia;
    expect(calcularCodigoDeConferencia(computador.chavePublica, celular.chavePublica, segredo)).toBe(esperado);
  });

  it("o QR codificado é o esperado e volta ao conteúdo", () => {
    const conteudo: ConteudoDoQr = { ...vetores.qr.conteudo, v: VERSAO_DO_PROTOCOLO };
    expect(codificarQr(conteudo)).toBe(vetores.qr.esperado);
    expect(lerQr(vetores.qr.esperado)).toEqual(conteudo);
  });

  it("resumirTexto dá o resumo esperado", () => {
    expect(vetores.resumirTexto).toHaveLength(3);
    for (const caso of vetores.resumirTexto) {
      expect(resumirTexto(caso.markdown)).toEqual(caso.esperado);
    }
  });
});
