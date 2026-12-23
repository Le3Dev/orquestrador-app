import { describe, expect, it } from "vitest";

import { ConfiguracaoDoOrquestrador, DadosDaConfiguracao } from "./ConfiguracaoDoOrquestrador";
import {
  predefinicaoCorrespondente,
  PREDEFINICOES,
  predefinicaoPorNome,
} from "./PredefinicaoDeConfiguracao";

const configuracao = ConfiguracaoDoOrquestrador.de({
  modeloDoOrquestrador: "fable",
  modeloDosSubagentes: "haiku",
  quantidadeDeSubagentes: { modo: "fixa", limite: 4 },
  nivelDePermissao: "edicao_e_comandos",
  permitirCommitEPush: true,
  esforcoDoOrquestrador: "maximo",
  esforcoDosSubagentes: "padrao",
});

function economico() {
  const predefinicao = predefinicaoPorNome("economico");
  if (predefinicao === null) {
    throw new Error("predefinição econômica ausente");
  }
  return predefinicao;
}

describe("PredefinicaoDeConfiguracao", () => {
  it("o catálogo tem o modo econômico e nome desconhecido devolve null", () => {
    expect(PREDEFINICOES.map((predefinicao) => predefinicao.nome)).toEqual(["automatico", "economico"]);
    expect(economico().rotulo).toBe("Modo econômico");
    expect(predefinicaoPorNome("turbo")).toBeNull();
    expect(predefinicaoPorNome("")).toBeNull();
  });

  it("aplica exatamente os campos do modo econômico e preserva permissão e commit/push", () => {
    const aplicada = economico().aplicarEm(configuracao);

    expect(aplicada.paraDados()).toEqual({
      modeloDoOrquestrador: "opus",
      esforcoDoOrquestrador: "medio",
      modeloDosSubagentes: "sonnet",
      esforcoDosSubagentes: "medio",
      quantidadeDeSubagentes: { modo: "automatica", limite: 1 },
      nivelDePermissao: "edicao_e_comandos",
      permitirCommitEPush: true,
      // Nem os artefatos online: seguem como estavam.
      permitirArtefatosOnline: false,
      // As instruções personalizadas não fazem parte da predefinição: ficam como estavam.
      instrucoesPersonalizadas: "",
      // Nem a escolha dos subagentes prontos.
      subagentesProntos: "todos",
      // Num orquestrador que já era do Claude Code, o motor e a reserva seguem como estavam.
      motorDoOrquestrador: "claude-code",
      motorDosSubagentes: "claude-code",
      ordemDeReserva: [],
      // Nem o navegador do agente.
      navegadorDoAgente: false,
      controleDoComputador: false,
      // Nem a compactação de conversas longas: a predefinição não a liga.
      compactarConversasLongas: false,
      modelosAutomaticos: false,
      // Nem o aviso no celular, que segue ligado.
      avisarNoCelular: true,
    });
    // A configuração de origem não muda (objeto de valor).
    expect(configuracao.modeloDoOrquestrador).toBe("fable");
  });

  it("aplicada sobre outros motores, mantém o motor de cada papel e o modelo vira o padrão do CLI", () => {
    const noCodex = configuracao.com({
      motorDoOrquestrador: "codex",
      modeloDoOrquestrador: "gpt-5.1-codex",
      motorDosSubagentes: "copilot",
      modeloDosSubagentes: "gpt-5",
      ordemDeReserva: ["claude-code", "copilot"],
    });

    const aplicada = economico().aplicarEm(noCodex);

    expect(aplicada.paraDados()).toMatchObject({
      motorDoOrquestrador: "codex",
      motorDosSubagentes: "copilot",
      // Os modelos do Claude não servem lá: o padrão do próprio CLI.
      modeloDoOrquestrador: "padrao",
      modeloDosSubagentes: "padrao",
      // O resto da predefinição vale em qualquer motor.
      esforcoDoOrquestrador: "medio",
      esforcoDosSubagentes: "medio",
      quantidadeDeSubagentes: { modo: "automatica", limite: 1 },
      // A reserva fica como estava.
      ordemDeReserva: ["claude-code", "copilot"],
    });
  });

  it("com um papel só fora do Claude Code, só ele vai para o padrão do CLI", () => {
    const misto = configuracao.com({ motorDosSubagentes: "antigravity" });

    expect(economico().aplicarEm(misto).paraDados()).toMatchObject({
      motorDoOrquestrador: "claude-code",
      modeloDoOrquestrador: "opus",
      motorDosSubagentes: "antigravity",
      modeloDosSubagentes: "padrao",
    });
  });

  it("é reconhecida também nos outros motores, inclusive num agente cadastrado", () => {
    for (const motor of ["codex", "copilot", "antigravity", "qwen-code"]) {
      const noMotor = configuracao.com({ motorDoOrquestrador: motor, motorDosSubagentes: motor });
      const aplicada = economico().aplicarEm(noMotor);

      expect(economico().correspondeA(aplicada)).toBe(true);
      expect(predefinicaoCorrespondente(aplicada)).toBe("economico");
      // Um id de modelo escolhido depois deixa de corresponder.
      expect(economico().correspondeA(aplicada.com({ modeloDoOrquestrador: "gpt-5" }))).toBe(false);
    }
  });

  it("um modelo do Claude guardado num papel fora do Claude Code não corresponde a ela", () => {
    const aplicada = economico().aplicarEm(configuracao);

    expect(economico().correspondeA(aplicada.com({ motorDoOrquestrador: "codex", modeloDoOrquestrador: "opus" }))).toBe(false);
    expect(economico().correspondeA(aplicada.com({ motorDosSubagentes: "copilot", modeloDosSubagentes: "sonnet" }))).toBe(false);
  });

  it("não mexe no trivial nem no plano em pedidos grandes, que valem sempre (ADR-28)", () => {
    const predefinicao = economico();
    const aplicada = predefinicao.aplicarEm(configuracao);

    expect(Object.keys(predefinicao.alteracoes).sort()).toEqual(
      [
        "esforcoDoOrquestrador",
        "esforcoDosSubagentes",
        "modeloDoOrquestrador",
        "modeloDosSubagentes",
        "quantidadeDeSubagentes",
        "modelosAutomaticos",
      ].sort(),
    );
    expect(predefinicao.descricao).not.toMatch(/plano|trivial/i);
    expect(aplicada.propoePlanoEmPedidosGrandes("execucao")).toBe(true);
  });

  it("um orquestrador salvo com o modo econômico antigo (que desligava o plano) continua correspondendo a ele", () => {
    const salvaAntes = ConfiguracaoDoOrquestrador.de(
      JSON.parse(
        JSON.stringify({
          ...economico().aplicarEm(configuracao).paraDados(),
          permitirTrabalhoDireto: true,
          proporPlanoEmPedidosGrandes: false,
        }),
      ) as DadosDaConfiguracao,
    );

    expect(predefinicaoCorrespondente(salvaAntes)).toBe("economico");
    expect(salvaAntes.propoePlanoEmPedidosGrandes("execucao")).toBe(true);
  });

  it("correspondeA é verdadeiro depois de aplicar e falso se um campo dela muda", () => {
    const aplicada = economico().aplicarEm(configuracao);

    expect(economico().correspondeA(configuracao)).toBe(false);
    expect(economico().correspondeA(aplicada)).toBe(true);
    expect(economico().correspondeA(aplicada.com({ nivelDePermissao: "leitura" }))).toBe(true);
    expect(economico().correspondeA(aplicada.com({ esforcoDosSubagentes: "alto" }))).toBe(false);
    expect(
      economico().correspondeA(aplicada.com({ quantidadeDeSubagentes: { modo: "automatica", limite: 2 } })),
    ).toBe(false);
    expect(predefinicaoCorrespondente(aplicada)).toBe("economico");
    expect(predefinicaoCorrespondente(configuracao)).toBeNull();
  });

  it("paraDados devolve uma cópia; a predefinição é imutável", () => {
    const dados = economico().paraDados();
    dados.configuracao.modeloDoOrquestrador = "haiku";

    expect(economico().paraDados().configuracao.modeloDoOrquestrador).toBe("opus");
    expect(economico().paraDados()).toMatchObject({ nome: "economico", rotulo: "Modo econômico" });
    expect(Object.isFrozen(economico())).toBe(true);
    expect(Object.isFrozen(economico().alteracoes)).toBe(true);
  });
});
