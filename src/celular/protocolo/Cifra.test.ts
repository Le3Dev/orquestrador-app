import { describe, expect, it } from "vitest";

import { deBase64, paraBase64 } from "./Base64";
import { chaveValida, cifrar, decifrar, gerarParDeChaves, parDeChavesDaChaveSecreta } from "./Cifra";
import { calcularCodigoDeConferencia } from "./CodigoDeConferencia";

describe("Cifra", () => {
  const computador = gerarParDeChaves();
  const celular = gerarParDeChaves();

  it("gera chaves de 32 bytes em base64 e reconstrói o par pela secreta", () => {
    expect(chaveValida(computador.chavePublica)).toBe(true);
    expect(chaveValida(computador.chaveSecreta)).toBe(true);
    expect(parDeChavesDaChaveSecreta(computador.chaveSecreta)).toEqual(computador);
    expect(parDeChavesDaChaveSecreta("curta")).toBeNull();
    expect(chaveValida(paraBase64(new Uint8Array(31)))).toBe(false);
  });

  it("cifra e decifra entre os dois lados, com nonce novo a cada mensagem", () => {
    const mensagem = JSON.stringify({ tipo: "ola", texto: "olá 🚀" });
    const a = cifrar(mensagem, computador.chavePublica, celular.chaveSecreta);
    const b = cifrar(mensagem, computador.chavePublica, celular.chaveSecreta);
    expect(a.nonce).not.toBe(b.nonce);
    expect(deBase64(a.nonce)).toHaveLength(24);
    expect(decifrar(a, celular.chavePublica, computador.chaveSecreta)).toBe(mensagem);
  });

  it("devolve null com chave errada, carga adulterada ou dados inválidos", () => {
    const cifrada = cifrar("segredo", computador.chavePublica, celular.chaveSecreta);
    const intruso = gerarParDeChaves();
    expect(decifrar(cifrada, intruso.chavePublica, computador.chaveSecreta)).toBeNull();

    const carga = deBase64(cifrada.carga) ?? new Uint8Array();
    carga[0] = (carga[0] ?? 0) ^ 1;
    expect(decifrar({ ...cifrada, carga: paraBase64(carga) }, celular.chavePublica, computador.chaveSecreta)).toBeNull();

    expect(decifrar({ nonce: "!!", carga: cifrada.carga }, celular.chavePublica, computador.chaveSecreta)).toBeNull();
    expect(decifrar({ nonce: paraBase64(new Uint8Array(8)), carga: cifrada.carga }, celular.chavePublica, computador.chaveSecreta)).toBeNull();
    expect(decifrar(cifrada, "x", computador.chaveSecreta)).toBeNull();
  });

  it("lança em cifrar com chave ou nonce inválido (erro de programação)", () => {
    expect(() => cifrar("x", "invalida", celular.chaveSecreta)).toThrow(/Chave pública/);
    expect(() => cifrar("x", computador.chavePublica, "invalida")).toThrow(/Chave secreta/);
    expect(() => cifrar("x", computador.chavePublica, celular.chaveSecreta, paraBase64(new Uint8Array(23)))).toThrow(
      /Nonce/,
    );
  });
});

describe("calcularCodigoDeConferencia", () => {
  const computador = gerarParDeChaves();
  const celular = gerarParDeChaves();

  it("dá 6 dígitos no formato 000 000, iguais nos dois lados", () => {
    const codigo = calcularCodigoDeConferencia(computador.chavePublica, celular.chavePublica, "s3gr3do");
    expect(codigo).toMatch(/^\d{3} \d{3}$/);
    expect(calcularCodigoDeConferencia(computador.chavePublica, celular.chavePublica, "s3gr3do")).toBe(codigo);
  });

  it("muda se a ponte trocar as chaves no caminho", () => {
    const falsoCelular = gerarParDeChaves();
    const falsoComputador = gerarParDeChaves();
    const naTelaDoComputador = calcularCodigoDeConferencia(computador.chavePublica, falsoCelular.chavePublica, "s");
    const naTelaDoCelular = calcularCodigoDeConferencia(falsoComputador.chavePublica, celular.chavePublica, "s");
    expect(naTelaDoComputador).not.toBe(naTelaDoCelular);
  });

  it("devolve null com chave inválida", () => {
    expect(calcularCodigoDeConferencia("x", celular.chavePublica, "s")).toBeNull();
    expect(calcularCodigoDeConferencia(computador.chavePublica, paraBase64(new Uint8Array(16)), "s")).toBeNull();
  });
});
