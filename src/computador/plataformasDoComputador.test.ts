import { describe, expect, it } from "vitest";

import { PLATAFORMAS_COM_CONTROLE_DO_COMPUTADOR, sistemaTemControleDoComputador } from "./plataformasDoComputador";

describe("sistemaTemControleDoComputador", () => {
  it("Windows e Mac nesta versão", () => {
    expect(PLATAFORMAS_COM_CONTROLE_DO_COMPUTADOR).toEqual(["win32", "darwin"]);
    expect(sistemaTemControleDoComputador("win32")).toBe(true);
    expect(sistemaTemControleDoComputador("darwin")).toBe(true);
    expect(sistemaTemControleDoComputador("linux")).toBe(false);
  });
});
