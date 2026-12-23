import { describe, expect, it } from "vitest";

import { AvisoDoCelular, TIPOS_DE_AVISO, avisoValido, textoDoAviso } from "./Avisos";

const aviso: AvisoDoCelular = { tipo: "plano-para-aprovar", orquestradorId: "o-1", nomeDoOrquestrador: "Site", turnoId: "t-1" };

describe("textoDoAviso", () => {
  it("usa só o nome do Orquestrador e o tipo", () => {
    expect(textoDoAviso(aviso, "pt")).toEqual({ titulo: "Orquestrador Site", corpo: "Tem um plano para você aprovar" });
    expect(textoDoAviso(aviso, "en")).toEqual({ titulo: "Orchestrator Site", corpo: "There is a plan for you to approve" });
  });

  it("tem texto para todos os tipos nos dois idiomas", () => {
    for (const tipo of TIPOS_DE_AVISO) {
      for (const idioma of ["pt", "en"] as const) {
        expect(textoDoAviso({ ...aviso, tipo }, idioma).corpo.length).toBeGreaterThan(0);
      }
    }
  });

  it("sem nome, o título é só a palavra Orquestrador", () => {
    expect(textoDoAviso({ ...aviso, nomeDoOrquestrador: "  " }, "pt").titulo).toBe("Orquestrador");
  });
});

describe("avisoValido", () => {
  it("aceita os dados de um aviso e recusa o resto", () => {
    expect(avisoValido(aviso)).toBe(true);
    expect(avisoValido({ tipo: "pedido-concluido", orquestradorId: "o", nomeDoOrquestrador: "" })).toBe(true);
    expect(avisoValido({ ...aviso, tipo: "outro" })).toBe(false);
    expect(avisoValido({ ...aviso, turnoId: 3 })).toBe(false);
    expect(avisoValido(null)).toBe(false);
  });
});
