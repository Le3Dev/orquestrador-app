import { act, renderHook } from "@testing-library/react";

import {
  ATRIBUTO_DA_JANELA_INATIVA,
  aoMudarJanelaInativa,
  iniciarJanelaInativa,
  janelaEstaInativa,
  pausarAnimacoesSvg,
  useJanelaInativa,
} from "./janelaInativa";

const html = document.documentElement;

describe("janelaInativa", () => {
  let focada = true;
  let oculta = false;
  let desligar: (() => void) | null = null;

  beforeEach(() => {
    focada = true;
    oculta = false;
    vi.spyOn(document, "hasFocus").mockImplementation(() => focada);
    vi.spyOn(document, "hidden", "get").mockImplementation(() => oculta);
  });
  afterEach(() => {
    desligar?.();
    desligar = null;
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  function iniciar(): void {
    desligar = iniciarJanelaInativa();
  }

  it("com a janela ativa e visível não marca o <html>", () => {
    iniciar();
    expect(html.hasAttribute(ATRIBUTO_DA_JANELA_INATIVA)).toBe(false);
    expect(janelaEstaInativa()).toBe(false);
  });

  it("alterna o atributo ao perder e ao ganhar o foco", () => {
    iniciar();
    focada = false;
    window.dispatchEvent(new Event("blur"));
    expect(html.hasAttribute(ATRIBUTO_DA_JANELA_INATIVA)).toBe(true);
    expect(janelaEstaInativa()).toBe(true);

    focada = true;
    window.dispatchEvent(new Event("focus"));
    expect(html.hasAttribute(ATRIBUTO_DA_JANELA_INATIVA)).toBe(false);
    expect(janelaEstaInativa()).toBe(false);
  });

  it("janela oculta conta como inativa, mesmo com foco", () => {
    iniciar();
    oculta = true;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(html.hasAttribute(ATRIBUTO_DA_JANELA_INATIVA)).toBe(true);

    oculta = false;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(html.hasAttribute(ATRIBUTO_DA_JANELA_INATIVA)).toBe(false);
  });

  it("começa inativa se a janela já nasce sem foco", () => {
    focada = false;
    iniciar();
    expect(html.hasAttribute(ATRIBUTO_DA_JANELA_INATIVA)).toBe(true);
  });

  it("avisa os assinantes só nas mudanças e para de avisar ao cancelar", () => {
    iniciar();
    const ouvinte = vi.fn();
    const cancelar = aoMudarJanelaInativa(ouvinte);

    window.dispatchEvent(new Event("focus")); // nada mudou
    expect(ouvinte).not.toHaveBeenCalled();

    focada = false;
    window.dispatchEvent(new Event("blur"));
    expect(ouvinte).toHaveBeenLastCalledWith(true);

    cancelar();
    focada = true;
    window.dispatchEvent(new Event("focus"));
    expect(ouvinte).toHaveBeenCalledTimes(1);
  });

  it("useJanelaInativa acompanha a janela", () => {
    iniciar();
    const { result } = renderHook(() => useJanelaInativa());
    expect(result.current).toBe(false);
    act(() => {
      focada = false;
      window.dispatchEvent(new Event("blur"));
    });
    expect(result.current).toBe(true);
    act(() => {
      focada = true;
      window.dispatchEvent(new Event("focus"));
    });
    expect(result.current).toBe(false);
  });

  describe("SMIL", () => {
    /** O jsdom não tem `pauseAnimations`: um svg fake registra as chamadas. */
    function svgFalso(): { svg: SVGSVGElement; chamadas: string[] } {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      const chamadas: string[] = [];
      Object.assign(svg, {
        pauseAnimations: () => chamadas.push("pausa"),
        unpauseAnimations: () => chamadas.push("retoma"),
      });
      return { svg, chamadas };
    }

    it("pausa o SMIL dos <svg> ao ficar inativa e retoma ao voltar", () => {
      const a = svgFalso();
      const b = svgFalso();
      document.body.append(a.svg, b.svg);
      iniciar();

      focada = false;
      window.dispatchEvent(new Event("blur"));
      expect(a.chamadas).toEqual(["pausa"]);
      expect(b.chamadas).toEqual(["pausa"]);

      focada = true;
      window.dispatchEvent(new Event("focus"));
      expect(a.chamadas).toEqual(["pausa", "retoma"]);
      expect(b.chamadas).toEqual(["pausa", "retoma"]);
    });

    it("um <svg> que entra na página com a janela inativa nasce pausado", async () => {
      iniciar();
      focada = false;
      window.dispatchEvent(new Event("blur"));

      const { svg, chamadas } = svgFalso();
      const envoltorio = document.createElement("div");
      envoltorio.append(svg);
      document.body.append(envoltorio);
      await Promise.resolve();

      expect(chamadas).toEqual(["pausa"]);
    });

    it("pausarAnimacoesSvg alcança o próprio <svg> da raiz e é inofensiva sem a API (jsdom)", () => {
      const { svg, chamadas } = svgFalso();
      pausarAnimacoesSvg(svg, true);
      pausarAnimacoesSvg(svg, false);
      expect(chamadas).toEqual(["pausa", "retoma"]);

      const puro = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      expect(() => pausarAnimacoesSvg(puro, true)).not.toThrow();
    });

    it("ao desligar com a janela inativa, retoma tudo", () => {
      const { svg, chamadas } = svgFalso();
      document.body.append(svg);
      iniciar();
      focada = false;
      window.dispatchEvent(new Event("blur"));

      desligar?.();
      desligar = null;

      expect(chamadas).toEqual(["pausa", "retoma"]);
      expect(html.hasAttribute(ATRIBUTO_DA_JANELA_INATIVA)).toBe(false);
    });
  });
});
