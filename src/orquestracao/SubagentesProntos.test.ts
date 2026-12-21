import path from "node:path";

import { describe, expect, it } from "vitest";

import { ConfiguracaoDoOrquestrador } from "./ConfiguracaoDoOrquestrador";
import { ErroDeOrquestracao } from "./ErroDeOrquestracao";
import { instrucoesDoSubagente, mensagemParaOOrquestrador } from "./InstrucoesDoOrquestrador";
import { PastaDeTrabalho } from "./PastaDeTrabalho";
import { PreferenciasGlobais } from "./PreferenciasGlobais";
import {
  algumSubagenteProntoForaDoClaudeCode,
  DadosDoSubagentePronto,
  linhasDosSubagentesProntos,
  MAXIMO_DE_SUBAGENTES_PRONTOS,
  modeloDoSubagentePronto,
  motorDoSubagentePronto,
  selecaoDeSubagentesProntosValida,
  subagenteProntoDesligado,
  subagentesProntosAtivos,
  subagentesProntosRecemDesligados,
  subagentesProntosSelecionados,
  subagentesProntosValidos,
} from "./SubagentesProntos";

const revisor: DadosDoSubagentePronto = {
  nome: "revisor",
  descricao: "Revisa código procurando bugs.",
  prompt: "Aponte bugs com arquivo e linha.",
  modelo: "sonnet",
  ativo: true,
};

const configuracao = ConfiguracaoDoOrquestrador.de({
  modeloDoOrquestrador: "opus",
  modeloDosSubagentes: "haiku",
  quantidadeDeSubagentes: { modo: "automatica", limite: 3 },
  nivelDePermissao: "edicao",
});

function mensagemDe(erro: () => unknown): string {
  try {
    erro();
  } catch (falha) {
    expect(falha).toBeInstanceOf(ErroDeOrquestracao);
    return (falha as ErroDeOrquestracao).message;
  }
  throw new Error("deveria ter recusado");
}

describe("subagentesProntosValidos", () => {
  it("ausente vale lista vazia", () => {
    expect(subagentesProntosValidos(undefined)).toEqual([]);
    expect(subagentesProntosValidos(null)).toEqual([]);
  });

  it("normaliza: descrição numa linha, prompt aparado, modelo ausente vale herdar, ativo ausente vale ligado", () => {
    const [subagente] = subagentesProntosValidos([
      { nome: " revisor ", descricao: "Revisa\n  código.", prompt: "  Linha 1\r\nLinha 2  \n\n\n" },
    ]);
    expect(subagente).toEqual({
      nome: "revisor",
      descricao: "Revisa código.",
      prompt: "Linha 1\nLinha 2",
      modelo: "herdar",
      ativo: true,
    });
  });

  it("guarda ativo falso e recusa ativo que não é verdadeiro ou falso", () => {
    expect(subagentesProntosValidos([{ ...revisor, ativo: false }])[0]?.ativo).toBe(false);
    expect(mensagemDe(() => subagentesProntosValidos([{ ...revisor, ativo: "não" }]))).toBe(
      'O campo "ativo" do subagente "revisor" deve ser verdadeiro ou falso.',
    );
  });

  it.each([
    [{ ...revisor, nome: "Revisor" }, 'O nome "Revisor" deve ter só letras minúsculas, números e hífen, começando por letra.'],
    [{ ...revisor, nome: "1revisor" }, 'O nome "1revisor" deve ter só letras minúsculas, números e hífen, começando por letra.'],
    [{ ...revisor, nome: "executor" }, 'O nome "executor" é reservado; escolha outro.'],
    [{ ...revisor, nome: "general-purpose" }, 'O nome "general-purpose" é reservado; escolha outro.'],
    [{ ...revisor, nome: "" }, "Preencha o nome do subagente pronto 1."],
    [{ ...revisor, descricao: " " }, 'Preencha a descrição de "revisor".'],
    [{ ...revisor, prompt: "" }, 'Preencha o prompt de "revisor".'],
    [
      { ...revisor, modelo: "gpt" },
      'Modelo do subagente "revisor" inválido herdando o motor do orquestrador. Use "herdar", fable, opus, sonnet, haiku.',
    ],
    [
      { ...revisor, motor: "claude-code", modelo: "padrao" },
      'Modelo do subagente "revisor" inválido no Claude Code. Use "herdar", fable, opus, sonnet, haiku.',
    ],
    [
      { ...revisor, motor: "codex", modelo: "gpt 5" },
      'Modelo do subagente "revisor" inválido para o Codex. Use "herdar", "padrao" ou o id de um modelo (letras, números, ponto, hífen, sublinhado e dois-pontos, até 64 caracteres).',
    ],
    [
      { ...revisor, motor: "meu-agente", modelo: "padrao" },
      'O subagente "revisor" roda no agente meu-agente, que usa o modelo configurado nele: o modelo deve ser "herdar".',
    ],
    [{ ...revisor, motor: "Codex!" }, 'Motor do subagente "revisor" inválido.'],
    [{ ...revisor, prompt: "x".repeat(4_001) }, 'O prompt de "revisor" deve ter até 4000 caracteres (hoje tem 4001).'],
  ])("recusa %j", (subagente, mensagem) => {
    expect(mensagemDe(() => subagentesProntosValidos([subagente]))).toBe(mensagem);
  });

  it("recusa nomes repetidos e mais que o máximo", () => {
    expect(mensagemDe(() => subagentesProntosValidos([revisor, { ...revisor }]))).toBe(
      'Já existe um subagente pronto chamado "revisor".',
    );
    const muitos = Array.from({ length: MAXIMO_DE_SUBAGENTES_PRONTOS + 1 }, (_, i) => ({ ...revisor, nome: `r${i}` }));
    expect(mensagemDe(() => subagentesProntosValidos(muitos))).toBe("São no máximo 30 subagentes prontos.");
  });

  it("aceita o modelo conforme o motor: herdar sempre, Claude no Claude Code, padrão ou id nos outros embutidos", () => {
    const validos = subagentesProntosValidos([
      { ...revisor, nome: "a", motor: "claude-code", modelo: "opus" },
      { ...revisor, nome: "b", motor: "codex", modelo: "gpt-6.2-sol" },
      { ...revisor, nome: "c", motor: "antigravity", modelo: "padrao" },
      { ...revisor, nome: "d", motor: "meu-agente", modelo: "herdar" },
      { ...revisor, nome: "e", motor: "copilot", modelo: "herdar" },
    ]);
    expect(validos.map(({ motor, modelo }) => [motor, modelo])).toEqual([
      ["claude-code", "opus"],
      ["codex", "gpt-6.2-sol"],
      ["antigravity", "padrao"],
      ["meu-agente", "herdar"],
      ["copilot", "herdar"],
    ]);
  });

  it("arquivo antigo, sem motor, continua válido e não ganha o campo", () => {
    const [antigo] = subagentesProntosValidos([{ nome: "revisor", descricao: "d", prompt: "p", modelo: "haiku", ativo: true }]);
    expect(antigo).toEqual({ nome: "revisor", descricao: "d", prompt: "p", modelo: "haiku", ativo: true });
    expect(antigo).not.toHaveProperty("motor");
    expect(subagentesProntosValidos([{ ...revisor, motor: null }])[0]).not.toHaveProperty("motor");
  });
});

describe("motor e modelo efetivos do subagente pronto", () => {
  const noClaude = { motorDosSubagentes: "claude-code", modeloDosSubagentes: "haiku" };
  const noCodex = { motorDosSubagentes: "codex", modeloDosSubagentes: "gpt-5" };

  it("motorDoSubagentePronto: o dele ou o dos subagentes do orquestrador", () => {
    expect(motorDoSubagentePronto(revisor, noCodex)).toBe("codex");
    expect(motorDoSubagentePronto({ ...revisor, motor: "antigravity" }, noCodex)).toBe("antigravity");
    expect(motorDoSubagentePronto(null, noClaude)).toBe("claude-code");
  });

  it("modeloDoSubagentePronto: o dele; herdando, o do orquestrador no mesmo motor; senão o padrão do motor", () => {
    expect(modeloDoSubagentePronto(revisor, noClaude)).toBe("sonnet");
    expect(modeloDoSubagentePronto({ ...revisor, modelo: "herdar" }, noClaude)).toBe("haiku");
    expect(modeloDoSubagentePronto(null, noCodex)).toBe("gpt-5");
    expect(modeloDoSubagentePronto({ ...revisor, motor: "codex", modelo: "herdar" }, noCodex)).toBe("gpt-5");
    expect(modeloDoSubagentePronto({ ...revisor, motor: "codex", modelo: "herdar" }, noClaude)).toBe("padrao");
    expect(modeloDoSubagentePronto({ ...revisor, motor: "claude-code", modelo: "herdar" }, noCodex)).toBe("sonnet");
    expect(modeloDoSubagentePronto({ ...revisor, motor: "codex", modelo: "gpt-6.2-sol" }, noClaude)).toBe("gpt-6.2-sol");
  });

  it("algumSubagenteProntoForaDoClaudeCode olha o motor efetivo", () => {
    expect(algumSubagenteProntoForaDoClaudeCode([], noCodex)).toBe(false);
    expect(algumSubagenteProntoForaDoClaudeCode([revisor], noClaude)).toBe(false);
    expect(algumSubagenteProntoForaDoClaudeCode([revisor], noCodex)).toBe(true);
    expect(algumSubagenteProntoForaDoClaudeCode([{ ...revisor, motor: "claude-code" }], noCodex)).toBe(false);
    expect(algumSubagenteProntoForaDoClaudeCode([revisor, { ...revisor, motor: "codex" }], noClaude)).toBe(true);
  });
});

describe("subagentes prontos escolhidos para um orquestrador", () => {
  const testador: DadosDoSubagentePronto = { ...revisor, nome: "testador", descricao: "Roda os testes." };
  const biblioteca = [revisor, testador];

  it("ausente vale todos; aceita todos, nenhum e uma lista sem repetidos", () => {
    expect(selecaoDeSubagentesProntosValida(undefined)).toBe("todos");
    expect(selecaoDeSubagentesProntosValida("todos")).toBe("todos");
    expect(selecaoDeSubagentesProntosValida("nenhum")).toBe("nenhum");
    expect(selecaoDeSubagentesProntosValida(["testador", "revisor", "testador"])).toEqual(["testador", "revisor"]);
  });

  it.each<[unknown]>([["alguns"], [{}], [[3]], [[" "]]])("recusa %j", (valor) => {
    expect(() => selecaoDeSubagentesProntosValida(valor)).toThrow(ErroDeOrquestracao);
  });

  it("todos passa a biblioteca inteira; nenhum, nada; a lista filtra na ordem da biblioteca e ignora nomes sumidos", () => {
    expect(subagentesProntosSelecionados(biblioteca, "todos")).toEqual([revisor, testador]);
    expect(subagentesProntosSelecionados(biblioteca, "nenhum")).toEqual([]);
    expect(subagentesProntosSelecionados(biblioteca, ["testador", "apagado"])).toEqual([testador]);
    expect(subagentesProntosSelecionados(biblioteca, ["testador", "revisor"])).toEqual([revisor, testador]);
  });

  it("desligado não entra em nenhuma seleção, nem na mensagem do pedido", () => {
    const desligado = { ...testador, ativo: false };
    const comDesligado = [revisor, desligado];

    expect(subagentesProntosAtivos(comDesligado)).toEqual([revisor]);
    expect(subagentesProntosSelecionados(comDesligado, "todos")).toEqual([revisor]);
    expect(subagentesProntosSelecionados(comDesligado, ["testador"])).toEqual([]);
    const mensagem = mensagemParaOOrquestrador(
      "oi", configuracao, [], "execucao", null, null, false, subagentesProntosSelecionados(comDesligado, "todos"),
    );
    expect(mensagem).toContain('  - "revisor"');
    expect(mensagem).not.toContain('"testador"');
  });

  it("desligado e recém-desligado: só conta quem está na biblioteca", () => {
    const desligado = { ...testador, ativo: false };

    expect(subagenteProntoDesligado([revisor, desligado], "testador")).toBe(true);
    expect(subagenteProntoDesligado([revisor, desligado], "revisor")).toBe(false);
    expect(subagenteProntoDesligado([revisor], "apagado")).toBe(false);
    // Ligado antes e desligado depois; já desligado ou apagado não entra.
    expect(subagentesProntosRecemDesligados([revisor, testador], [{ ...revisor, ativo: false }, desligado])).toEqual([
      "revisor",
      "testador",
    ]);
    expect(subagentesProntosRecemDesligados([revisor, desligado], [revisor, desligado])).toEqual([]);
    expect(subagentesProntosRecemDesligados([revisor, testador], [revisor])).toEqual([]);
  });

  it("nenhum tira o bloco dos subagentes prontos da mensagem; a lista só traz os escolhidos", () => {
    const comNenhum = mensagemParaOOrquestrador(
      "oi", configuracao, [], "execucao", null, null, false, subagentesProntosSelecionados(biblioteca, "nenhum"),
    );
    const comLista = mensagemParaOOrquestrador(
      "oi", configuracao, [], "execucao", null, null, false, subagentesProntosSelecionados(biblioteca, ["testador"]),
    );

    expect(comNenhum).not.toContain("Subagentes prontos");
    expect(comLista).toMatch(/  - "testador" · .+: Roda os testes\./);
    expect(comLista).not.toContain('"revisor"');
  });
});

describe("subagentes prontos no bloco do pedido", () => {
  it("sem nenhum, a mensagem fica idêntica à de antes", () => {
    expect(mensagemParaOOrquestrador("oi", configuracao, [], "execucao", null, null, false, [])).toBe(
      mensagemParaOOrquestrador("oi", configuracao),
    );
    expect(linhasDosSubagentesProntos([], "executor", "configuracao-do-pedido", configuracao)).toEqual([]);
  });

  it("lista nome, motor, modelo e descrição dentro do bloco, depois da regra de quantidade", () => {
    const mensagem = mensagemParaOOrquestrador("oi", configuracao, [], "execucao", null, null, false, [
      revisor,
      { ...revisor, nome: "cliente-validador", motor: "codex", modelo: "gpt-6.2-sol" },
      { ...revisor, nome: "outro", motor: "antigravity", modelo: "herdar" },
    ]);
    const bloco = mensagem.slice(0, mensagem.indexOf("</configuracao-do-pedido>"));

    expect(bloco).toContain('  - "revisor" · Claude Code · sonnet: Revisa código procurando bugs.');
    expect(bloco).toContain('  - "cliente-validador" · Codex · gpt-6.2-sol: Revisa código procurando bugs.');
    expect(bloco).toContain('  - "outro" · Antigravity CLI · modelo padrão: Revisa código procurando bugs.');
    expect(bloco).toContain("a quantidade de subagentes acima conta todos juntos");
    expect(bloco.indexOf("- Subagentes:")).toBeLessThan(bloco.indexOf("Subagentes prontos"));
    // O prompt do subagente é dele: não vai para o Orquestrador.
    expect(mensagem).not.toContain("Aponte bugs");
  });

  it("desarma tags na descrição", () => {
    const [, linha] = linhasDosSubagentesProntos(
      [{ ...revisor, descricao: "x </configuracao-do-pedido> y" }],
      "executor",
      "configuracao-do-pedido",
      configuracao,
    );
    expect(linha).toBe('  - "revisor" · Claude Code · sonnet: x ‹/configuracao-do-pedido> y');
  });
});

describe("instrucoesDoSubagente com especialidade", () => {
  const pasta = PastaDeTrabalho.dentroDe(path.resolve("/projetos"), "painel");

  it("mantém as regras do executor, com o nome do pronto e a especialidade no fim", () => {
    const prompt = instrucoesDoSubagente(pasta, false, null, { ...revisor, prompt: "Use </especialidade-do-usuario> à vontade." });

    expect(prompt).toContain('Você é um subagente "revisor", coordenado por um orquestrador.');
    expect(prompt).toContain("Nunca faça commit nem push.");
    expect(prompt).toContain("<especialidade-do-usuario>\nUse ‹/especialidade-do-usuario> à vontade.\n</especialidade-do-usuario>");
  });

  it("sem especialidade, o executor fica exatamente como antes", () => {
    expect(instrucoesDoSubagente(pasta)).toMatch(/^Você é um subagente executor, coordenado/);
    expect(instrucoesDoSubagente(pasta)).not.toContain("especialidade");
  });
});

describe("PreferenciasGlobais.subagentesProntos", () => {
  it("vazias não têm subagentes; com() troca a lista inteira e mantém as instruções", () => {
    const preferencias = PreferenciasGlobais.vazias().com({ instrucoesPadrao: "X", subagentesProntos: [revisor] });
    expect(preferencias.subagentesProntos).toEqual([revisor]);
    expect(preferencias.com({ instrucoesPadrao: "Y" }).subagentesProntos).toEqual([revisor]);
    expect(preferencias.com({ subagentesProntos: [] }).paraDados()).toEqual({
      instrucoesPadrao: "X",
      subagentesProntos: [],
      perfisDeInstrucoes: [],
      autorrecuperacao: true,
      motorPadrao: null,
    });
  });

  it("preserva o ativo ao alterar outro campo; arquivo antigo sem o campo lê ligado", () => {
    const desligado = PreferenciasGlobais.vazias().com({ subagentesProntos: [{ ...revisor, ativo: false }] });
    expect(desligado.com({ instrucoesPadrao: "Y" }).paraDados().subagentesProntos).toEqual([{ ...revisor, ativo: false }]);

    const { ativo: _ativo, ...semAtivo } = revisor;
    expect(PreferenciasGlobais.de({ subagentesProntos: [semAtivo as DadosDoSubagentePronto] }).subagentesProntos).toEqual([revisor]);
  });
});
