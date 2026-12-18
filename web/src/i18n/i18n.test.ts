import { afterEach, describe, expect, it } from "vitest";

import { fixarIdiomaParaTestes, formatarNumero, idiomaDoSistema, obterIdioma, t, traduzir } from ".";

const dicionarios = {
  "pt-BR": { "a.ola": "Olá, {nome}! {n} itens", "a.so-pt": "Só português" },
  en: { "a.ola": "Hello, {nome}! {n} items" },
};

describe("traduzir", () => {
  it("interpola variáveis e deixa as desconhecidas", () => {
    expect(traduzir(dicionarios, "en", "a.ola", { nome: "Ana", n: 3 })).toBe("Hello, Ana! 3 items");
    expect(traduzir(dicionarios, "pt-BR", "a.ola", { nome: "Ana" })).toBe("Olá, Ana! {n} itens");
  });
  it("cai para pt-BR quando falta no idioma e para a chave quando falta em todos", () => {
    expect(traduzir(dicionarios, "en", "a.so-pt")).toBe("Só português");
    expect(traduzir(dicionarios, "en", "a.nada")).toBe("a.nada");
  });
});

describe("idioma", () => {
  afterEach(() => fixarIdiomaParaTestes("pt-BR"));

  it("idioma do sistema: pt* vira pt-BR e o resto vira en", () => {
    expect(idiomaDoSistema("pt-PT")).toBe("pt-BR");
    expect(idiomaDoSistema("pt")).toBe("pt-BR");
    expect(idiomaDoSistema("en-US")).toBe("en");
    expect(idiomaDoSistema("es-ES")).toBe("en");
    expect(idiomaDoSistema(undefined)).toBe("pt-BR");
  });

  it("t() segue o idioma atual", () => {
    expect(obterIdioma()).toBe("pt-BR");
    expect(t("canvasConfiguracoes.abas.aparencia")).toBe("Aparência");
    fixarIdiomaParaTestes("en");
    expect(t("canvasConfiguracoes.abas.aparencia")).toBe("Appearance");
    expect(formatarNumero(1234.5)).toBe("1,234.5");
  });
});
