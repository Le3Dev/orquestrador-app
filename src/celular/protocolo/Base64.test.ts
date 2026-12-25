import { describe, expect, it } from "vitest";

import { bytesParaTexto, deBase64, deBase64Url, paraBase64, paraBase64Url, textoParaBytes } from "./Base64";

describe("Base64", () => {
  it("vai e volta em todos os tamanhos de 0 a 300 bytes", () => {
    for (let tamanho = 0; tamanho <= 300; tamanho++) {
      const bytes = Uint8Array.from({ length: tamanho }, (_, i) => (i * 131 + tamanho) & 0xff);
      expect(deBase64(paraBase64(bytes))).toEqual(bytes);
      expect(deBase64Url(paraBase64Url(bytes))).toEqual(bytes);
    }
  });

  it("base64url não tem `=`, `+` nem `/`", () => {
    const bytes = Uint8Array.from({ length: 64 }, (_, i) => 255 - i);
    expect(paraBase64Url(bytes)).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(paraBase64(bytes)).toMatch(/[+/]/);
  });

  it("aceita base64 sem o `=` final", () => {
    expect(deBase64("Zg")).toEqual(new Uint8Array([0x66]));
    expect(deBase64Url("Zm8=")).toEqual(new Uint8Array([0x66, 0x6f]));
  });

  it("devolve null para texto inválido, sem lançar", () => {
    for (const invalido of ["Zm9v!", "Z", "Zg=", "Zm9v====", "Zm 9v", "Zm9vé", "-_-_"]) {
      expect(deBase64(invalido)).toBeNull();
    }
    expect(deBase64Url("+/+/")).toBeNull();
  });

  it("converte texto UTF-8 e recusa bytes inválidos", () => {
    const texto = "ação 🚀";
    expect(bytesParaTexto(textoParaBytes(texto))).toBe(texto);
    expect(bytesParaTexto(new Uint8Array([0xff, 0xfe]))).toBeNull();
  });
});
