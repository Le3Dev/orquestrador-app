import { describe, expect, it } from "vitest";

import { PLATAFORMAS_COM_CONTROLE_DO_COMPUTADOR, sistemaTemControleDoComputador } from "./plataformasDoComputador";

describe("sistemaTemControleDoComputador", () => {
  it("só o Windows nesta versão", () => {
    expect(PLATAFORMAS_COM_CONTROLE_DO_COMPUTADOR).toEqual(["win32"]);
    expect(sistemaTemControleDoComputador("win32")).toBe(true);
    expect(sistemaTemControleDoComputador("darwin")).toBe(false);
    expect(sistemaTemControleDoComputador("linux")).toBe(false);
  });
});
