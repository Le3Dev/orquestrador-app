import { describe, expect, it } from "vitest";

import { LIMITE_DO_RESUMO, resumirTexto, resumoDeTextoValido } from "./ResumoDeTexto";

describe("resumirTexto", () => {
  it("texto vazio dá resumo vazio, sem mais", () => {
    expect(resumirTexto("")).toEqual({ resumo: "", topicos: [], temMais: false });
    expect(resumirTexto("\n\n  \n")).toEqual({ resumo: "", topicos: [], temMais: false });
  });

  it("pula títulos, réguas e código antes do primeiro parágrafo", () => {
    const md = ["# Título", "---", "```", "codigo()", "```", "", "Primeiro parágrafo.", "", "Segundo."].join("\n");
    expect(resumirTexto(md)).toEqual({ resumo: "Primeiro parágrafo.", topicos: [], temMais: true });
  });

  it("títulos sozinhos não contam como conteúdo a mais", () => {
    expect(resumirTexto("# Plano\n\nSó isto.\n\n## Fim")).toEqual({ resumo: "Só isto.", topicos: [], temMais: false });
  });

  it("pega só itens de primeiro nível; subitens e continuação contam como mais", () => {
    const md = ["- um", "  - um.a", "* dois", "continuação preguiçosa", "+ três"].join("\n");
    expect(resumirTexto(md)).toEqual({ resumo: "", topicos: ["um", "dois", "três"], temMais: true });
  });

  it("uma lista que interrompe o parágrafo encerra o parágrafo", () => {
    const md = "Intro do plano:\n1) primeiro\n2) segundo";
    expect(resumirTexto(md)).toEqual({ resumo: "Intro do plano:", topicos: ["primeiro", "segundo"], temMais: false });
  });

  it("corta em 400 caracteres contando emoji como um, sem quebrar o emoji", () => {
    const { resumo, temMais } = resumirTexto("😀".repeat(LIMITE_DO_RESUMO + 1));
    expect(Array.from(resumo)).toHaveLength(LIMITE_DO_RESUMO);
    expect(resumo.endsWith("😀…")).toBe(true);
    expect(temMais).toBe(true);
  });

  it("valida a forma de um ResumoDeTexto", () => {
    expect(resumoDeTextoValido({ resumo: "", topicos: ["a"], temMais: false })).toBe(true);
    expect(resumoDeTextoValido({ resumo: "", topicos: [1], temMais: false })).toBe(false);
  });
});
