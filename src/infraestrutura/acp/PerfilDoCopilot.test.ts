import { describe, expect, it } from "vitest";

import { ESFORCOS_DE_RACIOCINIO } from "../../orquestracao/EsforcoDeRaciocinio";
import { ContextoDePermissao } from "../motores/PoliticaDePermissao";
import { criarPerfilDoCopilot, nivelDeEsforcoDoCopilot } from "./PerfilDoCopilot";

const CONTEXTO: ContextoDePermissao = {
  nivel: "edicao_e_comandos",
  modo: "execucao",
  pastaDeTrabalho: "/projeto",
  pastaDeArtefatos: "/artefatos",
  pastaDosAnexos: null,
  permiteCommitEPush: true,
};

describe("o esforço no Copilot CLI", () => {
  it("cada nível do app vira um nível do --reasoning-effort; o ultracode roda em xhigh", () => {
    expect(Object.fromEntries(ESFORCOS_DE_RACIOCINIO.map((esforco) => [esforco, nivelDeEsforcoDoCopilot(esforco)]))).toEqual({
      padrao: null,
      baixo: "low",
      medio: "medium",
      alto: "high",
      extra_alto: "xhigh",
      maximo: "max",
      ultracode: "xhigh",
    });
  });

  it("vai nos argumentos do turno fora do padrão", () => {
    const perfil = criarPerfilDoCopilot("copilot");

    expect(perfil.argumentosDoTurno({ contexto: CONTEXTO, modelo: "padrao", esforco: "maximo" })).toEqual([
      "--add-dir",
      "/artefatos",
      "--reasoning-effort=max",
    ]);
    expect(perfil.argumentosDoTurno({ contexto: CONTEXTO, modelo: "padrao", esforco: "padrao" })).toEqual(["--add-dir", "/artefatos"]);
    expect(perfil.argumentosDoTurno({ contexto: CONTEXTO, modelo: "padrao" })).toEqual(["--add-dir", "/artefatos"]);
  });
});
