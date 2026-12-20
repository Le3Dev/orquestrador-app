import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CHAVE_DAS_PREFERENCIAS_DA_TELA, usePreferenciasDaTela } from "./hooks/usePreferenciasDaTela";
import { EVENTO_DE_TEMA, iniciarTema, temaDaPreferencia } from "./tema";

type Ouvinte = () => void;

function simularSistema(escuro: boolean) {
  const ouvintes = new Set<Ouvinte>();
  const consulta = {
    matches: escuro,
    addEventListener: (_: string, o: Ouvinte) => ouvintes.add(o),
    removeEventListener: (_: string, o: Ouvinte) => ouvintes.delete(o),
  };
  vi.stubGlobal("matchMedia", () => consulta);
  return (novo: boolean) => {
    consulta.matches = novo;
    ouvintes.forEach((o) => o());
  };
}

describe("tema", () => {
  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.tema;
    document.documentElement.classList.remove("modo-invisivel");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("temaDaPreferencia: Automático segue o sistema; os outros fixam", () => {
    expect(temaDaPreferencia("automatico", true)).toBe("escuro");
    expect(temaDaPreferencia("automatico", false)).toBe("claro");
    expect(temaDaPreferencia("claro", true)).toBe("claro");
    expect(temaDaPreferencia("escuro", false)).toBe("escuro");
  });

  it("sem preferência salva, aplica escuro, mesmo com o sistema claro", () => {
    simularSistema(false);
    const parar = iniciarTema();
    expect(document.documentElement.dataset.tema).toBe("escuro");
    parar();
  });

  it("valor inválido salvo vale escuro", () => {
    simularSistema(false);
    localStorage.setItem(CHAVE_DAS_PREFERENCIAS_DA_TELA, JSON.stringify({ tema: "roxo" }));
    const parar = iniciarTema();
    expect(document.documentElement.dataset.tema).toBe("escuro");
    parar();
  });

  it("aplica a preferência salva ao iniciar e troca ao vivo", () => {
    simularSistema(true);
    localStorage.setItem(CHAVE_DAS_PREFERENCIAS_DA_TELA, JSON.stringify({ tema: "claro" }));
    const parar = iniciarTema();
    expect(document.documentElement.dataset.tema).toBe("claro");
    const { result } = renderHook(() => usePreferenciasDaTela());
    act(() => result.current.mudarPreferencias({ tema: "escuro" }));
    expect(document.documentElement.dataset.tema).toBe("escuro");
    parar();
  });

  it("Automático acompanha o sistema e avisa o Electron e os terminais", () => {
    const mudarSistema = simularSistema(true);
    const definirTema = vi.fn();
    vi.stubGlobal("electron", { definirTema });
    const aoMudar = vi.fn();
    window.addEventListener(EVENTO_DE_TEMA, aoMudar);
    localStorage.setItem(CHAVE_DAS_PREFERENCIAS_DA_TELA, JSON.stringify({ tema: "automatico" }));
    const parar = iniciarTema();
    expect(document.documentElement.dataset.tema).toBe("escuro");
    act(() => mudarSistema(false));
    expect(document.documentElement.dataset.tema).toBe("claro");
    expect(definirTema).toHaveBeenLastCalledWith("claro");
    expect(aoMudar).toHaveBeenCalled();
    window.removeEventListener(EVENTO_DE_TEMA, aoMudar);
    parar();
  });

  it("o modo invisível avisa escuro mesmo com o tema claro", async () => {
    simularSistema(true);
    const definirTema = vi.fn();
    vi.stubGlobal("electron", { definirTema });
    localStorage.setItem(CHAVE_DAS_PREFERENCIAS_DA_TELA, JSON.stringify({ tema: "claro" }));
    const parar = iniciarTema();
    await vi.waitFor(() => expect(definirTema).toHaveBeenCalled());
    document.documentElement.classList.add("modo-invisivel");
    await vi.waitFor(() => expect(definirTema).toHaveBeenLastCalledWith("escuro"));
    document.documentElement.classList.remove("modo-invisivel");
    await vi.waitFor(() => expect(definirTema).toHaveBeenLastCalledWith("claro"));
    parar();
  });
});
