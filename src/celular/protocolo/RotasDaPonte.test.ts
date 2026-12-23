import { describe, expect, it } from "vitest";

import { ROTAS_DA_PONTE, cabecalhoDeAutorizacao, caminhoDaRota } from "./RotasDaPonte";

describe("RotasDaPonte", () => {
  it("todas as rotas ficam em /v1/celular/", () => {
    for (const rota of Object.values(ROTAS_DA_PONTE)) expect(rota.caminho.startsWith("/v1/celular/")).toBe(true);
  });

  it("troca o :id, codificado, e exige o id quando a rota pede", () => {
    expect(caminhoDaRota(ROTAS_DA_PONTE.consultarPareamento, "a/b")).toBe("/v1/celular/pareamentos/a%2Fb");
    expect(caminhoDaRota(ROTAS_DA_PONTE.entrarNoPareamento, "p1")).toBe("/v1/celular/pareamentos/p1/celular");
    expect(caminhoDaRota(ROTAS_DA_PONTE.listarDispositivos)).toBe("/v1/celular/dispositivos");
    expect(() => caminhoDaRota(ROTAS_DA_PONTE.revogarDispositivo)).toThrow(/precisa de um id/);
  });

  it("monta o cabeçalho Bearer", () => {
    expect(cabecalhoDeAutorizacao("abc")).toBe("Bearer abc");
  });
});
