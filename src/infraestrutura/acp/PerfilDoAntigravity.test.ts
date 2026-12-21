import { describe, expect, it } from "vitest";

import { ESFORCOS_DE_RACIOCINIO } from "../../orquestracao/EsforcoDeRaciocinio";
import { ContextoDePermissao } from "../motores/PoliticaDePermissao";
import { ChamadaDeFerramentaAcp } from "./AdaptadorDeEventosAcp";
import { criarPerfilDoAntigravity, nivelDeEsforcoDoAntigravity } from "./PerfilDoAntigravity";

const CONTEXTO: ContextoDePermissao = {
  nivel: "edicao_e_comandos",
  modo: "execucao",
  pastaDeTrabalho: "/projeto",
  pastaDeArtefatos: "/artefatos",
  pastaDosAnexos: "/anexos",
  permiteCommitEPush: false,
};

const chamada = (titulo: string, tipo: ChamadaDeFerramentaAcp["tipo"] = "other"): ChamadaDeFerramentaAcp => ({
  id: "1",
  titulo,
  tipo,
  entrada: {},
  caminhos: [],
});

describe("PerfilDoAntigravity", () => {
  const perfil = criarPerfilDoAntigravity("agy");

  it("inicia o agy em modo ACP, sem nunca liberar tudo", () => {
    expect(perfil.motor).toBe("antigravity");
    expect(perfil.comando()).toEqual({ executavel: "agy", argumentosIniciais: ["acp"] });
    const tudo = JSON.stringify([perfil.comando(), perfil.argumentosDoTurno({ contexto: CONTEXTO, modelo: "x", esforco: "maximo" })]);
    expect(tudo).not.toContain("--dangerously-skip-permissions");
  });

  it("resolve o executável a cada turno quando recebe uma função", () => {
    let atual = "agy";
    const dinamico = criarPerfilDoAntigravity(() => atual);
    atual = "C:\\agy\\agy.exe";
    expect(dinamico.comando().executavel).toBe("C:\\agy\\agy.exe");
  });

  it("não passa flags não confirmadas para o acp e entrega o MCP só pelo session/new", () => {
    expect(perfil.argumentosDoTurno({ contexto: CONTEXTO, modelo: "padrao" })).toEqual([]);
    expect(perfil.mcpSoComHttpAnunciado).toBe(true);
    expect(perfil.mcpPorArquivo).toBeUndefined();
    expect(perfil.configuracaoPorArquivo).toBeUndefined();
  });

  it("mapeia o esforço do app para o nível do agy", () => {
    expect(Object.fromEntries(ESFORCOS_DE_RACIOCINIO.map((esforco) => [esforco, nivelDeEsforcoDoAntigravity(esforco)]))).toEqual({
      padrao: null,
      baixo: "low",
      medio: "medium",
      alto: "high",
      extra_alto: "xhigh",
      maximo: "max",
      ultracode: "max",
    });
  });

  it("reconhece a delegação pelo nome, com prefixo ou sufixo, e não confunde com comando", () => {
    expect(perfil.ehFerramentaDoApp(chamada("delegar_subtarefas"))).toBe(true);
    expect(perfil.ehFerramentaDoApp(chamada("mcp_orquestrador_delegar_subtarefas"))).toBe(true);
    expect(perfil.ehFerramentaDoApp(chamada("outra_ferramenta"))).toBe(false);
    expect(perfil.ehFerramentaDoApp(chamada("delegar_subtarefas", "execute"))).toBe(false);
  });

  it("reconhece 'não logado' só no código -32000", () => {
    expect(perfil.ehFaltaDeLogin("Authentication required", -32000)).toBe(true);
    expect(perfil.ehFaltaDeLogin("Authentication required", -32603)).toBe(false);
    expect(perfil.ehFaltaDeLogin("Rate limit exceeded", 429)).toBe(false);
  });

  it("diz como instalar e como entrar", () => {
    expect(perfil.comoInstalar).toContain("https://antigravity.google/cli/install.ps1");
    expect(perfil.comoEntrar).toContain("GEMINI_API_KEY");
    expect(perfil.nomeDoCli).toBe("Antigravity CLI");
  });
});
