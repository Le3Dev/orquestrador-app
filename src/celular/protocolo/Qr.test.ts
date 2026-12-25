import { describe, expect, it } from "vitest";

import { paraBase64Url, textoParaBytes } from "./Base64";
import { gerarParDeChaves } from "./Cifra";
import { ConteudoDoQr, PREFIXO_DO_QR, codificarQr, lerQr } from "./Qr";

const conteudo: ConteudoDoQr = {
  v: 1,
  ponte: "https://ponte.exemplo.com",
  pareamentoId: "par_1",
  segredo: "abc123",
  chavePublicaDoComputador: gerarParDeChaves().chavePublica,
  nomeDoComputador: "Mesa da Ana",
};

const qrDe = (x: unknown): string => PREFIXO_DO_QR + paraBase64Url(textoParaBytes(JSON.stringify(x)));

describe("QR de pareamento", () => {
  it("codifica e lê de volta o mesmo conteúdo", () => {
    const qr = codificarQr(conteudo);
    expect(qr.startsWith(PREFIXO_DO_QR)).toBe(true);
    expect(qr).toMatch(/^gosubagents:\/\/parear\?d=[A-Za-z0-9_-]+$/);
    expect(lerQr(qr)).toEqual(conteudo);
  });

  it("tolera espaços, outros parâmetros e campos extras", () => {
    const qr = codificarQr(conteudo).replace("?d=", "?x=1&d=");
    expect(lerQr(`  ${qr}\n`)).toEqual(conteudo);
    expect(lerQr(qrDe({ ...conteudo, novo: true }))).toEqual(conteudo);
  });

  it("devolve null para QR que não é de pareamento v1 válido", () => {
    const invalidos = [
      "https://exemplo.com",
      "gosubagents://parear?x=1",
      "gosubagents://parear?d=%%%",
      "gosubagents://parear?d=!!!!",
      PREFIXO_DO_QR + paraBase64Url(textoParaBytes("não é json")),
      qrDe({ ...conteudo, v: 2 }),
      qrDe({ ...conteudo, ponte: "http://ponte.exemplo.com" }),
      qrDe({ ...conteudo, ponte: "https://ponte.exemplo.com?x=1" }),
      qrDe({ ...conteudo, chavePublicaDoComputador: "curta" }),
      qrDe({ ...conteudo, segredo: "" }),
      qrDe({ ...conteudo, nomeDoComputador: undefined }),
    ];
    for (const qr of invalidos) expect(lerQr(qr)).toBeNull();
  });
});
