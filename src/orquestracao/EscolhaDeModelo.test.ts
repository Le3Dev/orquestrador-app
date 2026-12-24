import { describe, expect, it } from "vitest";

import { ConfiguracaoDoOrquestrador } from "./ConfiguracaoDoOrquestrador";
import { escolhaDoOrquestrador, linhasDaEscolhaDeModelo, temExplorador } from "./EscolhaDeModelo";
import { predefinicaoPorNome, predefinicaoCorrespondente } from "./PredefinicaoDeConfiguracao";

const base = {
  modeloDoOrquestrador: "opus",
  modeloDosSubagentes: "haiku",
  esforcoDoOrquestrador: "baixo",
  quantidadeDeSubagentes: { modo: "automatica", limite: 3 },
  nivelDePermissao: "leitura",
} as const;

describe("EscolhaDeModelo", () => {
  it("sem o Automático, vale o que está configurado, em qualquer modo", () => {
    const configuracao = ConfiguracaoDoOrquestrador.de(base);

    expect(configuracao.modelosAutomaticos).toBe(false);
    expect(escolhaDoOrquestrador(configuracao, "planejamento")).toEqual({ modelo: "opus", esforco: "baixo" });
    expect(escolhaDoOrquestrador(configuracao, "execucao")).toEqual({ modelo: "opus", esforco: "baixo" });
    expect(temExplorador(configuracao)).toBe(false);
    expect(linhasDaEscolhaDeModelo(configuracao)).toEqual([]);
  });

  it("no Automático, planejamento é Opus/alto e execução é Sonnet/médio", () => {
    const configuracao = ConfiguracaoDoOrquestrador.de({ ...base, modelosAutomaticos: true });

    expect(escolhaDoOrquestrador(configuracao, "planejamento")).toEqual({ modelo: "opus", esforco: "alto" });
    expect(escolhaDoOrquestrador(configuracao, "execucao")).toEqual({ modelo: "sonnet", esforco: "medio" });
    expect(temExplorador(configuracao)).toBe(true);
  });

  it("as linhas explicam o explorador e quando subir o modelo de um subagente", () => {
    const linhas = linhasDaEscolhaDeModelo(ConfiguracaoDoOrquestrador.de({ ...base, modelosAutomaticos: true }));
    const texto = linhas.join("\n");

    expect(texto).toContain("explorador");
    expect(texto).toContain("haiku");
    expect(texto).toContain('"model"');
    expect(texto).toContain("opus");
  });

  it("a predefinição Automático liga a opção; a configuração existente fica como está", () => {
    const existente = ConfiguracaoDoOrquestrador.de(base);
    const automatica = predefinicaoPorNome("automatico")!.aplicarEm(existente);

    expect(existente.modelosAutomaticos).toBe(false);
    expect(automatica.modelosAutomaticos).toBe(true);
    expect(predefinicaoCorrespondente(automatica)).toBe("automatico");
    expect(predefinicaoCorrespondente(predefinicaoPorNome("economico")!.aplicarEm(automatica))).toBe("economico");
  });

  it("dados gravados antes da opção leem como desligada, e uma reserva em outro motor não a usa", () => {
    expect(ConfiguracaoDoOrquestrador.de(base).paraDados().modelosAutomaticos).toBe(false);
    const automatica = ConfiguracaoDoOrquestrador.de({ ...base, modelosAutomaticos: true });
    expect(automatica.paraMotor("codex").modelosAutomaticos).toBe(false);
  });
});
