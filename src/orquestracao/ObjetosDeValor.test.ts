import path from "node:path";

import { describe, expect, it } from "vitest";

import { ConfiguracaoDoOrquestrador, DadosDaConfiguracao } from "./ConfiguracaoDoOrquestrador";
import { ErroDeOrquestracao } from "./ErroDeOrquestracao";
import { ESFORCOS_DE_RACIOCINIO } from "./EsforcoDeRaciocinio";
import {
  instrucoesDoOrquestrador,
  instrucoesDoSubagente,
  MARCADOR_DE_PLANO,
  mensagemDeAprovacaoDoPlano,
  mensagemParaOOrquestrador,
  PEDIDO_DE_COMMIT_AO_FINAL,
  REGRA_DOS_SERVIDORES_UNIX,
  REGRA_DOS_SERVIDORES_WINDOWS,
  regraDosServidores,
  separarPropostaDePlano,
} from "./InstrucoesDoOrquestrador";
import { ehModeloClaude, MODELOS_CLAUDE } from "./ModeloClaude";
import { ModoDoTurno } from "./ModoDoTurno";
import { DESCRICAO_DO_NIVEL, NivelDePermissao, TRABALHO_DIRETO_NO_NIVEL } from "./NivelDePermissao";
import { PastaDeTrabalho } from "./PastaDeTrabalho";
import { LIMITE_DE_SUBAGENTES, QuantidadeDeSubagentes } from "./QuantidadeDeSubagentes";

const raiz = path.resolve("/projetos");

describe("ModeloClaude", () => {
  it("aceita fable, opus, sonnet e haiku", () => {
    expect(MODELOS_CLAUDE).toEqual(["fable", "opus", "sonnet", "haiku"]);
    for (const modelo of MODELOS_CLAUDE) {
      expect(ehModeloClaude(modelo)).toBe(true);
    }
  });

  it.each(["claude-opus-4", "Opus", "", null, 3])("recusa %s", (valor) => {
    expect(ehModeloClaude(valor)).toBe(false);
  });

  it("vale para os orquestradores: aceita fable na configuração", () => {
    const configuracao = ConfiguracaoDoOrquestrador.de({
      modeloDoOrquestrador: "fable",
      modeloDosSubagentes: "fable",
      quantidadeDeSubagentes: { modo: "fixa", limite: 1 },
      nivelDePermissao: "leitura",
    });
    expect(configuracao.paraDados().modeloDoOrquestrador).toBe("fable");
  });
});

describe("QuantidadeDeSubagentes", () => {
  it("aceita de 1 até o limite, nos dois modos", () => {
    expect(QuantidadeDeSubagentes.fixa(1).paraDados()).toEqual({ modo: "fixa", limite: 1 });
    expect(QuantidadeDeSubagentes.automatica(LIMITE_DE_SUBAGENTES).limite).toBe(LIMITE_DE_SUBAGENTES);
  });

  it.each([0, -1, 2.5, LIMITE_DE_SUBAGENTES + 1, Number.NaN])("recusa %s", (valor) => {
    expect(() => QuantidadeDeSubagentes.fixa(valor)).toThrow(ErroDeOrquestracao);
  });
});

describe("PastaDeTrabalho", () => {
  it("resolve caminhos relativos a partir da raiz", () => {
    const pasta = PastaDeTrabalho.dentroDe(raiz, "salasdereuniao-painel-app");

    expect(pasta.caminho).toBe(path.join(raiz, "salasdereuniao-painel-app"));
    expect(pasta.nome).toBe("salasdereuniao-painel-app");
  });

  it("aceita caminho absoluto dentro da raiz e a própria raiz", () => {
    expect(PastaDeTrabalho.dentroDe(raiz, path.join(raiz, "a", "b")).caminho).toBe(path.join(raiz, "a", "b"));
    expect(PastaDeTrabalho.dentroDe(raiz, raiz).caminho).toBe(raiz);
  });

  it.each(["..", path.join("..", "Windows"), path.join("app", "..", "..", "outro"), path.resolve("/fora")])(
    "recusa %s, que sai da raiz",
    (caminho) => {
      expect(() => PastaDeTrabalho.dentroDe(raiz, caminho)).toThrow(/fora de/);
    },
  );

  it("não confunde uma pasta cujo nome começa com '..' com sair da raiz", () => {
    expect(PastaDeTrabalho.dentroDe(raiz, "..rascunho").nome).toBe("..rascunho");
  });

  it("recusa pasta vazia", () => {
    expect(() => PastaDeTrabalho.dentroDe(raiz, "  ")).toThrow(/Informe/);
  });

  describe("qualquer", () => {
    it("aceita um caminho absoluto fora da raiz, escolhido à mão", () => {
      const fora = path.resolve("/outro", "projeto");

      expect(PastaDeTrabalho.qualquer(fora).caminho).toBe(fora);
      expect(PastaDeTrabalho.qualquer(fora).nome).toBe("projeto");
    });

    it("recusa caminho relativo, que só o seletor de projetos usa", () => {
      expect(() => PastaDeTrabalho.qualquer("projeto")).toThrow(/caminho completo/);
    });

    it("recusa pasta vazia", () => {
      expect(() => PastaDeTrabalho.qualquer("  ")).toThrow(/Informe/);
    });
  });
});

describe("ConfiguracaoDoOrquestrador", () => {
  const dados = {
    modeloDoOrquestrador: "opus",
    modeloDosSubagentes: "haiku",
    quantidadeDeSubagentes: { modo: "fixa", limite: 2 },
    nivelDePermissao: "edicao_e_comandos",
  } as const;
  const esforcosPadrao = { esforcoDoOrquestrador: "padrao", esforcoDosSubagentes: "padrao" } as const;
  // Sem instruções personalizadas, o campo existe e fica vazio.
  const semInstrucoes = { instrucoesPersonalizadas: "" } as const;
  // Sem a escolha dos subagentes prontos, recebe todos (como antes da opção).
  const todosOsProntos = { subagentesProntos: "todos" } as const;
  // Sem escolher o motor, tudo roda no Claude Code e sem reserva (como antes dos outros motores).
  const motoresPadrao = {
    motorDoOrquestrador: "claude-code",
    motorDosSubagentes: "claude-code",
    ordemDeReserva: [],
    // E sem o navegador do agente.
    navegadorDoAgente: false,
    controleDoComputador: false,
    // E sem compactar as conversas longas.
    compactarConversasLongas: false,
    // E sem os modelos automáticos (só os orquestradores novos nascem no Automático, pela tela).
    modelosAutomaticos: false,
    // E avisando no celular pareado (ADR-72).
    avisarNoCelular: true,
  } as const;

  it("nasce com commit e push desligados quando a opção não é informada", () => {
    const configuracao = ConfiguracaoDoOrquestrador.de(dados);

    expect(configuracao.permitirCommitEPush).toBe(false);
    expect(configuracao.paraDados()).toEqual({
      ...dados,
      permitirCommitEPush: false,
      permitirArtefatosOnline: false,
      ...esforcosPadrao,
      ...semInstrucoes,
      ...todosOsProntos,
      ...motoresPadrao,
    });
  });

  it("reconstitui dados gravados antes da opção existir como desligada", () => {
    const gravados = JSON.parse(JSON.stringify(dados)) as typeof dados;

    expect(ConfiguracaoDoOrquestrador.de(gravados).paraDados().permitirCommitEPush).toBe(false);
  });

  it("altera só a opção informada e mantém o resto", () => {
    const ligada = ConfiguracaoDoOrquestrador.de(dados).com({ permitirCommitEPush: true });

    expect(ligada.paraDados()).toEqual({
      ...dados,
      permitirCommitEPush: true,
      permitirArtefatosOnline: false,
      ...esforcosPadrao,
      ...semInstrucoes,
      ...todosOsProntos,
      ...motoresPadrao,
    });
    expect(ligada.com({ nivelDePermissao: "edicao" }).permitirCommitEPush).toBe(true);
    expect(ligada.com({ permitirCommitEPush: undefined }).permitirCommitEPush).toBe(true);
  });

  it("recusa valor que não é verdadeiro ou falso", () => {
    const invalido = { ...dados, permitirCommitEPush: "sim" as unknown as boolean };

    expect(() => ConfiguracaoDoOrquestrador.de(invalido)).toThrow(ErroDeOrquestracao);
  });

  describe("publicar artefatos online no claude.ai", () => {
    it("nasce desligada quando a opção não é informada e dados antigos (sem o campo) valem false", () => {
      expect(ConfiguracaoDoOrquestrador.de(dados).permitirArtefatosOnline).toBe(false);
      expect(ConfiguracaoDoOrquestrador.de(dados).paraDados().permitirArtefatosOnline).toBe(false);
    });

    it("com() liga só ela, mantém o resto e a ausência mantém o valor atual", () => {
      const ligada = ConfiguracaoDoOrquestrador.de({ ...dados, permitirCommitEPush: true }).com({
        permitirArtefatosOnline: true,
      });

      expect(ligada.permitirArtefatosOnline).toBe(true);
      expect(ligada.permitirCommitEPush).toBe(true);
      expect(ligada.com({ nivelDePermissao: "edicao" }).permitirArtefatosOnline).toBe(true);
      expect(ligada.com({ permitirArtefatosOnline: undefined }).permitirArtefatosOnline).toBe(true);
      expect(ligada.com({ permitirArtefatosOnline: false }).permitirArtefatosOnline).toBe(false);
    });

    it("recusa valor que não é verdadeiro ou falso", () => {
      const invalido = { ...dados, permitirArtefatosOnline: "sim" as unknown as boolean };

      expect(() => ConfiguracaoDoOrquestrador.de(invalido)).toThrow(ErroDeOrquestracao);
    });
  });

  describe("compactar conversas longas", () => {
    it("nasce desligada e dados antigos (sem o campo) valem false", () => {
      expect(ConfiguracaoDoOrquestrador.de(dados).compactarConversasLongas).toBe(false);
      expect(ConfiguracaoDoOrquestrador.de(dados).paraDados().compactarConversasLongas).toBe(false);
    });

    it("com() liga só ela e a ausência mantém o valor atual", () => {
      const ligada = ConfiguracaoDoOrquestrador.de(dados).com({ compactarConversasLongas: true });

      expect(ligada.compactarConversasLongas).toBe(true);
      expect(ligada.com({ nivelDePermissao: "edicao" }).compactarConversasLongas).toBe(true);
      expect(ligada.com({ compactarConversasLongas: false }).compactarConversasLongas).toBe(false);
    });

    it("recusa valor que não é verdadeiro ou falso", () => {
      const invalido = { ...dados, compactarConversasLongas: "sim" as unknown as boolean };

      expect(() => ConfiguracaoDoOrquestrador.de(invalido)).toThrow(ErroDeOrquestracao);
    });
  });

  describe("navegador do agente", () => {
    it("nasce desligado e dados antigos (sem o campo) valem false", () => {
      expect(ConfiguracaoDoOrquestrador.de(dados).navegadorDoAgente).toBe(false);
      expect(ConfiguracaoDoOrquestrador.de(dados).paraDados().navegadorDoAgente).toBe(false);
    });

    it("com() liga só ele, mantém o resto e a ausência mantém o valor atual", () => {
      const ligado = ConfiguracaoDoOrquestrador.de({ ...dados, permitirCommitEPush: true }).com({
        navegadorDoAgente: true,
      });

      expect(ligado.navegadorDoAgente).toBe(true);
      expect(ligado.permitirCommitEPush).toBe(true);
      expect(ligado.com({ nivelDePermissao: "edicao" }).navegadorDoAgente).toBe(true);
      expect(ligado.com({ navegadorDoAgente: undefined }).navegadorDoAgente).toBe(true);
      expect(ligado.com({ navegadorDoAgente: false }).navegadorDoAgente).toBe(false);
    });

    it("recusa valor que não é verdadeiro ou falso", () => {
      const invalido = { ...dados, navegadorDoAgente: "sim" as unknown as boolean };

      expect(() => ConfiguracaoDoOrquestrador.de(invalido)).toThrow(ErroDeOrquestracao);
    });

    it("um motor de reserva herda a opção", () => {
      const ligado = ConfiguracaoDoOrquestrador.de({ ...dados, ordemDeReserva: ["codex"], navegadorDoAgente: true });

      expect(ligado.paraMotor("codex").navegadorDoAgente).toBe(true);
    });

    it("só libera as ferramentas com a opção ligada, em Editar e rodar comandos e num turno de execução", () => {
      const ligado = ConfiguracaoDoOrquestrador.de({ ...dados, navegadorDoAgente: true });

      expect(ligado.permiteNavegador("execucao")).toBe(true);
      expect(ligado.permiteNavegador("planejamento")).toBe(false);
      expect(ligado.com({ nivelDePermissao: "edicao" }).permiteNavegador("execucao")).toBe(false);
      expect(ligado.com({ nivelDePermissao: "leitura" }).permiteNavegador("execucao")).toBe(false);
      expect(ligado.com({ navegadorDoAgente: false }).permiteNavegador("execucao")).toBe(false);
    });
  });

  describe("avisar no celular", () => {
    it("nasce ligado, dados antigos (sem o campo) valem true e com() liga e desliga; recusa valor inválido", () => {
      const configuracao = ConfiguracaoDoOrquestrador.de(dados);
      expect(configuracao.avisarNoCelular).toBe(true);
      expect(configuracao.paraDados().avisarNoCelular).toBe(true);
      const desligado = configuracao.com({ avisarNoCelular: false });
      expect(desligado.avisarNoCelular).toBe(false);
      expect(desligado.com({ nivelDePermissao: "leitura" }).avisarNoCelular).toBe(false);
      expect(desligado.paraMotor("codex").avisarNoCelular).toBe(false);
      expect(() => ConfiguracaoDoOrquestrador.de({ ...dados, avisarNoCelular: "sim" as unknown as boolean })).toThrow(
        ErroDeOrquestracao,
      );
    });
  });

  describe("controle do computador", () => {
    it("nasce desligado e dados antigos (sem o campo) valem false", () => {
      expect(ConfiguracaoDoOrquestrador.de(dados).controleDoComputador).toBe(false);
      expect(ConfiguracaoDoOrquestrador.de(dados).paraDados().controleDoComputador).toBe(false);
    });

    it("com() liga e desliga, e a ausência mantém o valor; recusa valor inválido", () => {
      const ligado = ConfiguracaoDoOrquestrador.de(dados).com({ controleDoComputador: true });
      expect(ligado.controleDoComputador).toBe(true);
      expect(ligado.com({ nivelDePermissao: "leitura" }).controleDoComputador).toBe(true);
      expect(ligado.com({ controleDoComputador: false }).controleDoComputador).toBe(false);
      expect(() => ConfiguracaoDoOrquestrador.de({ ...dados, controleDoComputador: "sim" as unknown as boolean })).toThrow(
        ErroDeOrquestracao,
      );
    });

    it("permiteComputador: opção ligada e execução, independe do nível", () => {
      const ligado = ConfiguracaoDoOrquestrador.de({ ...dados, nivelDePermissao: "leitura", controleDoComputador: true });
      expect(ligado.permiteComputador("execucao")).toBe(true);
      expect(ligado.permiteComputador("planejamento")).toBe(false);
      expect(ligado.com({ controleDoComputador: false }).permiteComputador("execucao")).toBe(false);
    });
  });

  it("só libera commit e push com a opção ligada e num turno de execução", () => {
    const ligada = ConfiguracaoDoOrquestrador.de({ ...dados, permitirCommitEPush: true });
    const desligada = ConfiguracaoDoOrquestrador.de(dados);

    expect(ligada.permiteCommitEPush("execucao")).toBe(true);
    expect(ligada.permiteCommitEPush("planejamento")).toBe(false);
    expect(desligada.permiteCommitEPush("execucao")).toBe(false);
  });

  describe("esforço de raciocínio", () => {
    it("nasce com o esforço padrão nos dois papéis quando não é informado", () => {
      const configuracao = ConfiguracaoDoOrquestrador.de(dados);

      expect(configuracao.esforcoDoOrquestrador).toBe("padrao");
      expect(configuracao.esforcoDosSubagentes).toBe("padrao");
      expect(configuracao.paraDados()).toMatchObject(esforcosPadrao);
    });

    it("reconstitui dados gravados antes da opção existir com o esforço padrão", () => {
      const gravados = JSON.parse(JSON.stringify({ ...dados, permitirCommitEPush: true })) as typeof dados;

      expect(ConfiguracaoDoOrquestrador.de(gravados).paraDados()).toMatchObject(esforcosPadrao);
    });

    it.each(ESFORCOS_DE_RACIOCINIO.filter((esforco) => esforco !== "ultracode"))("aceita o esforço %s nos dois papéis", (esforco) => {
      const configuracao = ConfiguracaoDoOrquestrador.de({
        ...dados,
        esforcoDoOrquestrador: esforco,
        esforcoDosSubagentes: esforco,
      });

      expect(configuracao.paraDados()).toMatchObject({ esforcoDoOrquestrador: esforco, esforcoDosSubagentes: esforco });
    });

    it("altera só o esforço informado e mantém o resto", () => {
      const alta = ConfiguracaoDoOrquestrador.de(dados).com({ esforcoDoOrquestrador: "alto" });

      expect(alta.esforcoDoOrquestrador).toBe("alto");
      expect(alta.esforcoDosSubagentes).toBe("padrao");
      expect(alta.com({ esforcoDosSubagentes: "maximo" }).paraDados()).toMatchObject({
        esforcoDoOrquestrador: "alto",
        esforcoDosSubagentes: "maximo",
      });
      expect(alta.com({ esforcoDoOrquestrador: undefined }).esforcoDoOrquestrador).toBe("alto");
    });

    it.each<[string, Record<string, unknown>, string]>([
      ["do orquestrador", { esforcoDoOrquestrador: "turbo" }, "Esforço do orquestrador inválido."],
      ["dos subagentes", { esforcoDosSubagentes: "high" }, "Esforço dos subagentes inválido."],
      ["dos subagentes", { esforcoDosSubagentes: 3 }, "Esforço dos subagentes inválido."],
    ])("recusa esforço inválido %s com mensagem clara", (_papel, invalido, mensagem) => {
      const dadosInvalidos = { ...dados, ...invalido } as unknown as DadosDaConfiguracao;

      expect(() => ConfiguracaoDoOrquestrador.de(dadosInvalidos)).toThrow(new ErroDeOrquestracao("dados_invalidos", mensagem));
    });

    it("aceita o ultracode só no orquestrador", () => {
      const configuracao = ConfiguracaoDoOrquestrador.de({ ...dados, esforcoDoOrquestrador: "ultracode" });

      expect(configuracao.paraDados()).toMatchObject({ esforcoDoOrquestrador: "ultracode", esforcoDosSubagentes: "padrao" });
    });

    it("recusa o ultracode nos subagentes, também ao alterar, com mensagem clara", () => {
      const erro = new ErroDeOrquestracao(
        "dados_invalidos",
        'O esforço "ultracode" vale só para o orquestrador e o chat. Escolha outro esforço para os subagentes.',
      );

      expect(() => ConfiguracaoDoOrquestrador.de({ ...dados, esforcoDosSubagentes: "ultracode" })).toThrow(erro);
      expect(() => ConfiguracaoDoOrquestrador.de(dados).com({ esforcoDosSubagentes: "ultracode" })).toThrow(erro);
    });
  });

  describe("subagentes prontos do orquestrador", () => {
    it("reconstitui dados gravados antes da opção existir recebendo todos", () => {
      const gravados = JSON.parse(JSON.stringify(dados)) as typeof dados;

      expect(ConfiguracaoDoOrquestrador.de(gravados).subagentesProntos).toBe("todos");
    });

    it.each<[DadosDaConfiguracao["subagentesProntos"], unknown]>([
      ["todos", "todos"],
      ["nenhum", "nenhum"],
      [[], []],
      [["revisor", " testador ", "revisor"], ["revisor", "testador"]],
    ])("aceita %j e guarda %j", (selecao, esperado) => {
      expect(ConfiguracaoDoOrquestrador.de({ ...dados, subagentesProntos: selecao }).paraDados().subagentesProntos).toEqual(
        esperado,
      );
    });

    it("altera só a escolha informada; a ausência mantém a atual", () => {
      const lista = ConfiguracaoDoOrquestrador.de(dados).com({ subagentesProntos: ["revisor"] });

      expect(lista.subagentesProntos).toEqual(["revisor"]);
      expect(lista.com({ nivelDePermissao: "leitura" }).subagentesProntos).toEqual(["revisor"]);
      expect(lista.com({ subagentesProntos: "nenhum" }).subagentesProntos).toBe("nenhum");
    });

    it.each<[unknown]>([["alguns"], [3], [[1]], [[""]], [["x".repeat(41)]], [Array.from({ length: 31 }, (_, i) => `s${i}`)]])(
      "recusa %j com erro de dados inválidos",
      (selecao) => {
        const invalidos = { ...dados, subagentesProntos: selecao } as unknown as DadosDaConfiguracao;

        expect(() => ConfiguracaoDoOrquestrador.de(invalidos)).toThrow(ErroDeOrquestracao);
      },
    );
  });

  describe("motor e modelo de cada papel, e a ordem de reserva", () => {
    it("dados antigos, sem motor nem reserva, valem Claude Code nos dois papéis, com os mesmos modelos e sem reserva", () => {
      const antiga = ConfiguracaoDoOrquestrador.de(JSON.parse(JSON.stringify(dados)) as typeof dados);

      expect(antiga.motorDoOrquestrador).toBe("claude-code");
      expect(antiga.motorDosSubagentes).toBe("claude-code");
      expect(antiga.modeloDoOrquestrador).toBe("opus");
      expect(antiga.modeloDosSubagentes).toBe("haiku");
      expect(antiga.ordemDeReserva).toEqual([]);
      expect(antiga.motoresEmOrdem).toEqual(["claude-code"]);
    });

    it("guarda e devolve o motor, o modelo e a reserva exatamente como vieram", () => {
      const configuracao = ConfiguracaoDoOrquestrador.de({
        ...dados,
        motorDoOrquestrador: "codex",
        modeloDoOrquestrador: "gpt-5.1-codex",
        motorDosSubagentes: "copilot",
        modeloDosSubagentes: "padrao",
        ordemDeReserva: ["claude-code", "copilot"],
      });

      expect(configuracao.paraDados()).toMatchObject({
        motorDoOrquestrador: "codex",
        modeloDoOrquestrador: "gpt-5.1-codex",
        motorDosSubagentes: "copilot",
        modeloDosSubagentes: "padrao",
        ordemDeReserva: ["claude-code", "copilot"],
      });
      expect(configuracao.motoresEmOrdem).toEqual(["codex", "claude-code", "copilot"]);
      // Os dados que saem são cópia: mexer neles não muda a configuração.
      (configuracao.paraDados().ordemDeReserva as unknown as string[]).push("codex");
      expect(configuracao.ordemDeReserva).toEqual(["claude-code", "copilot"]);
      expect(Object.isFrozen(configuracao.ordemDeReserva)).toBe(true);
    });

    it.each([
      ["claude-code", "padrao"],
      ["claude-code", "gpt-5"],
      ["codex", ""],
      ["codex", "gpt 5"],
      ["copilot", "modelo/com/barra"],
      ["codex", "a".repeat(65)],
    ] as const)("recusa o modelo %s/%j: não serve ao motor", (motor, modelo) => {
      expect(() =>
        ConfiguracaoDoOrquestrador.de({ ...dados, motorDoOrquestrador: motor, modeloDoOrquestrador: modelo }),
      ).toThrow(ErroDeOrquestracao);
      expect(() =>
        ConfiguracaoDoOrquestrador.de({ ...dados, motorDosSubagentes: motor, modeloDosSubagentes: modelo }),
      ).toThrow(ErroDeOrquestracao);
    });

    it("aceita 'padrao' e ids com letras, números, ponto, dois-pontos, sublinhado e hífen nos motores novos", () => {
      for (const modelo of ["padrao", "gpt-5.1", "claude-sonnet-4.5", "o3_mini", "provedor:modelo"]) {
        expect(
          ConfiguracaoDoOrquestrador.de({ ...dados, motorDoOrquestrador: "codex", modeloDoOrquestrador: modelo })
            .modeloDoOrquestrador,
        ).toBe(modelo);
      }
    });

    it("recusa motor sem a forma de um id, em qualquer papel e na reserva", () => {
      const invalido = "Grok CLI!";

      expect(() => ConfiguracaoDoOrquestrador.de({ ...dados, motorDoOrquestrador: invalido })).toThrow(
        "Motor do orquestrador inválido.",
      );
      expect(() => ConfiguracaoDoOrquestrador.de({ ...dados, motorDosSubagentes: invalido })).toThrow(/Motor/);
      expect(() => ConfiguracaoDoOrquestrador.de({ ...dados, ordemDeReserva: [invalido] })).toThrow(
        "Motor de reserva inválido.",
      );
    });

    it("aceita o id de um agente cadastrado em qualquer papel e na reserva, com 'padrao' ou um id de modelo", () => {
      const configuracao = ConfiguracaoDoOrquestrador.de({
        ...dados,
        motorDoOrquestrador: "qwen-code",
        modeloDoOrquestrador: "padrao",
        motorDosSubagentes: "opencode",
        modeloDosSubagentes: "qwen3-coder",
        ordemDeReserva: ["claude-code", "goose"],
      });

      expect(configuracao.motoresEmOrdem).toEqual(["qwen-code", "claude-code", "goose"]);
      expect(configuracao.paraMotor("goose").modeloDoOrquestrador).toBe("padrao");
      expect(() => ConfiguracaoDoOrquestrador.de({ ...dados, motorDoOrquestrador: "qwen-code", modeloDoOrquestrador: "gpt 5" })).toThrow(
        /qwen-code/,
      );
    });

    it("recusa reserva que repete motor, que traz o motor do orquestrador ou que não é uma lista", () => {
      expect(() => ConfiguracaoDoOrquestrador.de({ ...dados, ordemDeReserva: ["codex", "codex"] })).toThrow(/repetir/);
      expect(() => ConfiguracaoDoOrquestrador.de({ ...dados, ordemDeReserva: ["claude-code"] })).toThrow(
        /motor do orquestrador/,
      );
      expect(() =>
        ConfiguracaoDoOrquestrador.de({
          ...dados,
          motorDoOrquestrador: "codex",
          modeloDoOrquestrador: "padrao",
          ordemDeReserva: ["codex"],
        }),
      ).toThrow(ErroDeOrquestracao);
      expect(() =>
        ConfiguracaoDoOrquestrador.de({ ...dados, ordemDeReserva: "codex" as unknown as readonly "codex"[] }),
      ).toThrow(/lista/);
    });

    it("com(): trocar o motor sem escolher o modelo volta ao modelo padrão do motor novo", () => {
      const base = ConfiguracaoDoOrquestrador.de(dados);

      const noCodex = base.com({ motorDoOrquestrador: "codex" });
      expect(noCodex.motorDoOrquestrador).toBe("codex");
      expect(noCodex.modeloDoOrquestrador).toBe("padrao");
      // O outro papel não muda.
      expect(noCodex.motorDosSubagentes).toBe("claude-code");
      expect(noCodex.modeloDosSubagentes).toBe("haiku");

      // De volta ao Claude Code: o padrão do papel (Opus para o orquestrador, Sonnet para os subagentes).
      expect(noCodex.com({ motorDoOrquestrador: "claude-code" }).modeloDoOrquestrador).toBe("opus");
      expect(base.com({ motorDosSubagentes: "copilot" }).com({ motorDosSubagentes: "claude-code" }).modeloDosSubagentes).toBe("sonnet");

      // Escolhendo o modelo junto, vale o escolhido.
      expect(base.com({ motorDoOrquestrador: "codex", modeloDoOrquestrador: "gpt-5" }).modeloDoOrquestrador).toBe("gpt-5");
    });

    it("com(): o modelo de um motor novo precisa servir a ele, e o motor atual é o que vale quando só o modelo muda", () => {
      const noCodex = ConfiguracaoDoOrquestrador.de({ ...dados, motorDoOrquestrador: "codex", modeloDoOrquestrador: "padrao" });

      expect(() => noCodex.com({ modeloDoOrquestrador: "gpt 5" })).toThrow(ErroDeOrquestracao);
      expect(noCodex.com({ modeloDoOrquestrador: "gpt-5" }).modeloDoOrquestrador).toBe("gpt-5");
      expect(() => ConfiguracaoDoOrquestrador.de(dados).com({ modeloDoOrquestrador: "gpt-5" })).toThrow(ErroDeOrquestracao);
    });

    it("com(): o motor que passa a ser o do orquestrador sai da reserva; sem informar a reserva, ela se mantém", () => {
      const base = ConfiguracaoDoOrquestrador.de({ ...dados, ordemDeReserva: ["codex", "copilot"] });

      expect(base.com({ nivelDePermissao: "edicao" }).ordemDeReserva).toEqual(["codex", "copilot"]);
      expect(base.com({ motorDoOrquestrador: "codex" }).ordemDeReserva).toEqual(["copilot"]);
      expect(base.com({ ordemDeReserva: [] }).ordemDeReserva).toEqual([]);
      expect(base.com({ ordemDeReserva: undefined }).ordemDeReserva).toEqual(["codex", "copilot"]);
    });

    it("proximoMotorDeReserva: o primeiro da reserva que ainda não foi tentado, ou nenhum", () => {
      const configuracao = ConfiguracaoDoOrquestrador.de({ ...dados, ordemDeReserva: ["codex", "copilot"] });

      expect(configuracao.proximoMotorDeReserva(["claude-code"])).toBe("codex");
      expect(configuracao.proximoMotorDeReserva(["claude-code", "codex"])).toBe("copilot");
      expect(configuracao.proximoMotorDeReserva(["claude-code", "codex", "copilot"])).toBeNull();
      expect(ConfiguracaoDoOrquestrador.de(dados).proximoMotorDeReserva(["claude-code"])).toBeNull();
    });

    it("paraMotor: no motor do orquestrador é a própria configuração; em outro, os dois papéis passam para ele com o modelo padrão", () => {
      const configuracao = ConfiguracaoDoOrquestrador.de({
        ...dados,
        permitirCommitEPush: true,
        esforcoDoOrquestrador: "alto",
        ordemDeReserva: ["codex"],
      });

      expect(configuracao.paraMotor("claude-code")).toBe(configuracao);
      const reserva = configuracao.paraMotor("codex");
      expect(reserva.paraDados()).toMatchObject({
        motorDoOrquestrador: "codex",
        motorDosSubagentes: "codex",
        modeloDoOrquestrador: "padrao",
        modeloDosSubagentes: "padrao",
        ordemDeReserva: [],
        // O resto não muda.
        nivelDePermissao: "edicao_e_comandos",
        permitirCommitEPush: true,
        quantidadeDeSubagentes: { modo: "fixa", limite: 2 },
      });
      // O Claude Code como reserva volta aos modelos de sempre de cada papel.
      const noClaude = ConfiguracaoDoOrquestrador.de({
        ...dados,
        motorDoOrquestrador: "codex",
        modeloDoOrquestrador: "padrao",
        ordemDeReserva: ["claude-code"],
      }).paraMotor("claude-code");
      expect([noClaude.modeloDoOrquestrador, noClaude.modeloDosSubagentes]).toEqual(["opus", "sonnet"]);
    });

    it("o esforço vale no Claude Code e nos CLIs embutidos; num agente cadastrado vale o padrão, e o valor guardado não se perde", () => {
      const configuracao = ConfiguracaoDoOrquestrador.de({
        ...dados,
        esforcoDoOrquestrador: "alto",
        esforcoDosSubagentes: "medio",
      });

      for (const motor of ["claude-code", "codex", "copilot", "antigravity"]) {
        expect(configuracao.esforcoDoOrquestradorNo(motor)).toBe("alto");
        expect(configuracao.esforcoDosSubagentesNo(motor)).toBe("medio");
      }
      expect(configuracao.esforcoDoOrquestradorNo("qwen-code")).toBe("padrao");
      expect(configuracao.esforcoDosSubagentesNo("qwen-code")).toBe("padrao");
      expect(configuracao.paraMotor("codex").paraDados()).toMatchObject({
        esforcoDoOrquestrador: "alto",
        esforcoDosSubagentes: "medio",
      });
    });
  });

  describe("trivial e plano em pedidos grandes, sempre ligados (ADR-28)", () => {
    /** Configuração gravada quando as duas ainda eram opções da tela. */
    function gravadosComAsOpcoesAntigas(trivial: unknown, plano: unknown): DadosDaConfiguracao {
      return JSON.parse(
        JSON.stringify({
          ...dados,
          permitirCommitEPush: true,
          ...esforcosPadrao,
          permitirTrabalhoDireto: trivial,
          proporPlanoEmPedidosGrandes: plano,
        }),
      ) as DadosDaConfiguracao;
    }

    it("os dois campos não fazem mais parte da configuração", () => {
      const configuracao = ConfiguracaoDoOrquestrador.de(dados);

      expect(Object.keys(configuracao.paraDados()).sort()).toEqual(
        [
          "esforcoDoOrquestrador",
          "esforcoDosSubagentes",
          "instrucoesPersonalizadas",
          "modeloDoOrquestrador",
          "modeloDosSubagentes",
          "motorDoOrquestrador",
          "motorDosSubagentes",
          "navegadorDoAgente",
          "controleDoComputador",
          "nivelDePermissao",
          "ordemDeReserva",
          "permitirArtefatosOnline",
          "permitirCommitEPush",
          "quantidadeDeSubagentes",
          "subagentesProntos",
          "compactarConversasLongas",
          "modelosAutomaticos",
          "avisarNoCelular",
        ].sort(),
      );
    });

    it.each<[unknown, unknown]>([
      [true, true],
      [false, false],
      [true, false],
      [false, true],
    ])("lê dados antigos com trivial=%j e plano=%j sem erro e os descarta ao salvar de novo", (trivial, plano) => {
      const configuracao = ConfiguracaoDoOrquestrador.de(gravadosComAsOpcoesAntigas(trivial, plano));

      expect(configuracao.paraDados()).toEqual({
        ...dados,
        permitirCommitEPush: true,
        permitirArtefatosOnline: false,
        ...esforcosPadrao,
        ...semInstrucoes,
        ...todosOsProntos,
        ...motoresPadrao,
      });
      expect(configuracao.paraDados()).not.toHaveProperty("permitirTrabalhoDireto");
      expect(configuracao.paraDados()).not.toHaveProperty("proporPlanoEmPedidosGrandes");
    });

    it("dados antigos com valores fora do esperado também são lidos, sem erro", () => {
      expect(() => ConfiguracaoDoOrquestrador.de(gravadosComAsOpcoesAntigas("sim", 1))).not.toThrow();
    });

    it("um orquestrador antigo com as duas desligadas passa a propor plano na execução", () => {
      const antiga = ConfiguracaoDoOrquestrador.de(gravadosComAsOpcoesAntigas(false, false));

      expect(antiga.propoePlanoEmPedidosGrandes("execucao")).toBe(true);
    });

    it("alterar outro campo não traz os campos antigos de volta", () => {
      const alterada = ConfiguracaoDoOrquestrador.de(gravadosComAsOpcoesAntigas(false, false)).com({
        nivelDePermissao: "edicao",
      });

      expect(alterada.paraDados()).not.toHaveProperty("permitirTrabalhoDireto");
      expect(alterada.paraDados()).not.toHaveProperty("proporPlanoEmPedidosGrandes");
    });

    it("propõe plano em pedidos grandes em todo turno de execução e nunca no planejamento", () => {
      const configuracao = ConfiguracaoDoOrquestrador.de(dados);

      expect(configuracao.propoePlanoEmPedidosGrandes("execucao")).toBe(true);
      expect(configuracao.propoePlanoEmPedidosGrandes("planejamento")).toBe(false);
    });
  });
});

describe("instrucoesDoOrquestrador", () => {
  const pasta = PastaDeTrabalho.dentroDe(raiz, "painel");

  it("traz as regras fixas e a pasta, sem a configuração — que muda entre pedidos", () => {
    const texto = instrucoesDoOrquestrador(pasta);

    expect(texto).toContain(pasta.caminho);
    expect(texto).toContain("<configuracao-do-pedido>");
    expect(texto).not.toMatch(/exatamente \d|no máximo \d/);
  });

  it("deixa commit e push para o bloco do pedido, proibidos sem ele", () => {
    const texto = instrucoesDoOrquestrador(pasta);

    expect(texto).toContain(
      "Commits e push seguem a permissão do bloco <configuracao-do-pedido> mais recente; sem o bloco, são proibidos.",
    );
    expect(texto).not.toContain("sempre proibidos");
  });

  it("coordena, deixa a delegação para o bloco do pedido e nunca edita arquivos", () => {
    const texto = instrucoesDoOrquestrador(pasta);

    expect(texto).not.toContain("não leia, edite nem execute nada diretamente");
    expect(texto).toContain("Faça você mesmo o trivial quando o bloco <configuracao-do-pedido> permitir");
    expect(texto).toContain("Toda alteração no projeto vai para um subagente, salvo a exceção de arquivo único");
    expect(texto).toContain("as regras de delegação, a quantidade de subagentes e as permissões");
    expect(texto).toContain("Responda em português, salvo se o usuário pedir explicitamente outro idioma.");
  });
});

describe("mensagemParaOOrquestrador", () => {
  const pasta = PastaDeTrabalho.dentroDe(raiz, "painel");
  const base = {
    modeloDoOrquestrador: "opus",
    modeloDosSubagentes: "opus",
    nivelDePermissao: "leitura",
  } as const;

  it("no modo fixo exige o número exato de subagentes quando delegar, sem forçar a divisão", () => {
    const configuracao = ConfiguracaoDoOrquestrador.de({ ...base, quantidadeDeSubagentes: { modo: "fixa", limite: 4 } });
    const texto = mensagemParaOOrquestrador("analise", configuracao);

    expect(texto).toContain('- Subagentes: quando delegar, use exatamente 4 subagentes "executor"');
    expect(texto).not.toContain("Se o pedido for pequeno, divida-o");
  });

  it("só com comandos liberados explica como subir servidor sem prender o pedido", () => {
    const quantidadeDeSubagentes = { modo: "fixa", limite: 1 } as const;
    const comComandos = ConfiguracaoDoOrquestrador.de({
      ...base,
      quantidadeDeSubagentes,
      nivelDePermissao: "edicao_e_comandos",
    });
    const soLeitura = ConfiguracaoDoOrquestrador.de({ ...base, quantidadeDeSubagentes });

    expect(mensagemParaOOrquestrador("suba o site", comComandos)).toContain(`- ${REGRA_DOS_SERVIDORES_UNIX}`);
    expect(mensagemParaOOrquestrador("suba o site", comComandos, [], "planejamento")).not.toContain(
      REGRA_DOS_SERVIDORES_UNIX,
    );
    expect(mensagemParaOOrquestrador("suba o site", soLeitura)).not.toContain(REGRA_DOS_SERVIDORES_UNIX);
    expect(REGRA_DOS_SERVIDORES_UNIX).toContain("Não abra o navegador");
  });

  it("no Windows explica a subida pelo PowerShell, e não a do unix", () => {
    const comComandos = ConfiguracaoDoOrquestrador.de({
      ...base,
      quantidadeDeSubagentes: { modo: "fixa", limite: 1 },
      nivelDePermissao: "edicao_e_comandos",
    });
    const noWindows = mensagemParaOOrquestrador("suba o site", comComandos, [], "execucao", null, null, false, [], "windows");
    const semPlataforma = mensagemParaOOrquestrador("suba o site", comComandos);

    expect(noWindows).toContain(`- ${REGRA_DOS_SERVIDORES_WINDOWS}`);
    expect(noWindows).not.toContain(REGRA_DOS_SERVIDORES_UNIX);
    expect(semPlataforma).toContain(`- ${REGRA_DOS_SERVIDORES_UNIX}`);
    expect(semPlataforma).not.toContain(REGRA_DOS_SERVIDORES_WINDOWS);
  });

  it("no modo automático informa o máximo", () => {
    const configuracao = ConfiguracaoDoOrquestrador.de({
      ...base,
      quantidadeDeSubagentes: { modo: "automatica", limite: 3 },
    });
    const texto = mensagemParaOOrquestrador("analise", configuracao);

    expect(texto).toContain("no máximo 3");
    expect(texto).not.toContain("exatamente");
  });

  it("declara que substitui configurações anteriores, descreve a permissão e termina com o pedido", () => {
    const configuracao = ConfiguracaoDoOrquestrador.de({ ...base, quantidadeDeSubagentes: { modo: "fixa", limite: 1 } });
    const texto = mensagemParaOOrquestrador("liste os testes", configuracao);

    expect(texto).toMatch(/^<configuracao-do-pedido>/);
    expect(texto).toContain(
      "substitui as regras anteriores de delegação, quantidade de subagentes e permissão.",
    );
    expect(texto).toContain("só podem ler arquivos");
    expect(texto).toContain("a única exceção é gravar artefatos na pasta de artefatos do pedido");
    expect(texto).toContain("exatamente 1 subagente ");
    expect(texto.endsWith("\n\nliste os testes")).toBe(true);
    expect(texto).not.toContain(pasta.caminho);
  });

  it("no planejamento trava em leitura, pede um plano e diz o que valerá na execução", () => {
    const configuracao = ConfiguracaoDoOrquestrador.de({
      ...base,
      nivelDePermissao: "edicao_e_comandos",
      quantidadeDeSubagentes: { modo: "automatica", limite: 3 },
    });
    const texto = mensagemParaOOrquestrador("migre o banco", configuracao, [], "planejamento");
    const bloco = texto.slice(0, texto.indexOf("</configuracao-do-pedido>"));

    expect(bloco).toContain("PLANEJAMENTO");
    expect(bloco).toContain(`- Permissões: ${DESCRICAO_DO_NIVEL.leitura}.`);
    expect(bloco).toContain(`Na execução valerá: ${DESCRICAO_DO_NIVEL.edicao_e_comandos}.`);
    expect(bloco).toContain("aprovar, ajustar ou descartar");
    expect(texto.endsWith("\n\nmigre o banco")).toBe(true);
  });

  it("na execução não fala de planejamento", () => {
    const configuracao = ConfiguracaoDoOrquestrador.de({
      ...base,
      nivelDePermissao: "edicao",
      quantidadeDeSubagentes: { modo: "fixa", limite: 1 },
    });
    const texto = mensagemParaOOrquestrador("corrija", configuracao);

    expect(texto).not.toContain("PLANEJAMENTO");
    expect(texto).toContain(`- Permissões: ${DESCRICAO_DO_NIVEL.edicao}.`);
    // A exceção dos artefatos só precisa ser dita no nível só leitura.
    expect(DESCRICAO_DO_NIVEL.edicao).not.toContain("artefatos");
  });

  describe("regra de commit e push", () => {
    const PROIBIDOS = "Commits e push são sempre proibidos.";
    const POR_FEATURE =
      "Commits e push: por feature. Ao fim de CADA feature ou correção (testada, com lint e build ok), um commit só dela, com os arquivos adicionados um a um (nunca git add -A nem git add .), e push da branch (git push -u no primeiro). Branch feature/, fix/, hotfix/ ou refactor/; nunca main, push forçado nem Co-authored-by. Conventional Commits. Em paralelo, só um commita. PR e merge: proibidos sem pedido explícito.";

    function bloco(permitirCommitEPush: boolean, modo: "execucao" | "planejamento"): string {
      const configuracao = ConfiguracaoDoOrquestrador.de({
        ...base,
        nivelDePermissao: "edicao_e_comandos",
        quantidadeDeSubagentes: { modo: "fixa", limite: 1 },
        permitirCommitEPush,
      });
      const texto = mensagemParaOOrquestrador("faça o commit", configuracao, [], modo);
      return texto.slice(0, texto.indexOf("</configuracao-do-pedido>"));
    }

    it("com a opção desligada, proíbe sempre", () => {
      const texto = bloco(false, "execucao");

      expect(texto).toContain(`- Permissões: ${DESCRICAO_DO_NIVEL.edicao_e_comandos}. ${PROIBIDOS}`);
      expect(texto).not.toContain("Commits e push: por feature");
    });

    it("com a opção ligada, manda commitar e dar push a cada feature pronta", () => {
      const texto = bloco(true, "execucao");

      expect(texto).toContain(`- Permissões: ${DESCRICAO_DO_NIVEL.edicao_e_comandos}. ${POR_FEATURE}`);
      expect(texto).not.toContain(PROIBIDOS);
      expect(texto).not.toContain("somente quando o usuário pedir");
    });

    it("com a opção ligada, um commit por feature, push em seguida e sem git add às cegas", () => {
      const texto = bloco(true, "execucao");

      expect(texto).toContain("Ao fim de CADA feature ou correção (testada, com lint e build ok)");
      expect(texto).toContain("um commit só dela");
      expect(texto).toContain("e push da branch (git push -u no primeiro)");
      expect(texto).toContain("um a um (nunca git add -A nem git add .)");
    });

    it("com a opção ligada, só um commita com subagentes em paralelo", () => {
      const texto = bloco(true, "execucao");

      expect(texto).toContain("Em paralelo, só um commita");

    });

    it("com a opção ligada, mantém branch, main, push forçado e Co-authored-by proibidos, e PR e merge só a pedido", () => {
      const texto = bloco(true, "execucao");

      expect(texto).toContain("feature/, fix/, hotfix/ ou refactor/");
      expect(texto).toContain("nunca main, push forçado nem Co-authored-by");
      expect(texto).toContain("PR e merge: proibidos sem pedido explícito");
    });

    it("com a opção ligada, no planejamento continua proibindo", () => {
      const texto = bloco(true, "planejamento");

      expect(texto).toContain(PROIBIDOS);
      expect(texto).not.toContain("Commits e push: por feature");
    });
  });
});

describe("mensagemParaOOrquestrador: delegação e pedidos grandes", () => {
  const dadosDoBloco: DadosDaConfiguracao = {
    modeloDoOrquestrador: "opus",
    modeloDosSubagentes: "haiku",
    quantidadeDeSubagentes: { modo: "automatica", limite: 3 },
    nivelDePermissao: "edicao_e_comandos",
  };

  function blocoDe(configuracao: ConfiguracaoDoOrquestrador, modo: ModoDoTurno = "execucao"): string {
    const texto = mensagemParaOOrquestrador("refatore o módulo", configuracao, [], modo);
    return texto.slice(0, texto.indexOf("</configuracao-do-pedido>"));
  }

  function bloco(nivelDePermissao: NivelDePermissao = "edicao_e_comandos", modo: ModoDoTurno = "execucao"): string {
    return blocoDe(ConfiguracaoDoOrquestrador.de({ ...dadosDoBloco, nivelDePermissao }), modo);
  }

  /** A regra de "delegar tudo", que existia quando o trivial era uma opção desligável. */
  const REGRA_ESTRITA_ANTIGA = "Não faça o trabalho você mesmo";

  describe("trivial", () => {
    it("sempre: faz o trivial, delega o que vale a pena e não edita arquivos", () => {
      const texto = bloco();

      expect(texto).toContain(`- Faça você mesmo o trivial: ${TRABALHO_DIRETO_NO_NIVEL.edicao_e_comandos}.`);
      expect(texto).toContain("rodar um comando curto (ex.: git status, listar pasta)");
      expect(texto).toContain("Cada subagente custa dezenas de milhares de tokens.");
      expect(texto).toContain(
        '- Delegue a "executor" para alterar arquivos, ler muitos, rodar comandos demorados ou partes paralelas; nunca para conferir seu trabalho.',
      );
      expect(texto).toContain("Uma área ou feature por subagente: nunca várias features numa subtarefa só.");
      expect(texto).toContain("- Confie nos relatórios dos subagentes: não releia arquivos nem refaça verificações já relatadas");

      expect(texto).toContain("Se a alteração inteira do pedido afetar UM ÚNICO arquivo do projeto");
      expect(texto).not.toContain(REGRA_ESTRITA_ANTIGA);
    });

    it.each<NivelDePermissao>(["leitura", "edicao"])("no nível %s, não promete terminal ao orquestrador", (nivel) => {
      const texto = bloco(nivel);

      expect(texto).toContain(`- Faça você mesmo o trivial: ${TRABALHO_DIRETO_NO_NIVEL[nivel]}.`);
      expect(texto).toContain("não tem terminal");
      expect(texto).not.toContain("git status");
    });

    it("no planejamento, usa o que o orquestrador pode fazer só lendo e investiga ele mesmo ou delegando", () => {
      const texto = bloco("edicao_e_comandos", "planejamento");

      expect(texto).toContain(`- Faça você mesmo o trivial: ${TRABALHO_DIRETO_NO_NIVEL.leitura}.`);
      expect(texto).toContain("  Investigue (você, se for rápido, ou delegando) e responda com um PLANO, sem executá-lo:");
      expect(texto).not.toContain("Delegue a investigação");
      expect(texto).not.toContain(REGRA_ESTRITA_ANTIGA);
    });
  });

  describe("orquestrador salvo com as opções antigas desligadas", () => {
    const antiga = ConfiguracaoDoOrquestrador.de(
      JSON.parse(
        JSON.stringify({ ...dadosDoBloco, permitirTrabalhoDireto: false, proporPlanoEmPedidosGrandes: false }),
      ) as DadosDaConfiguracao,
    );

    it("na execução, passa a ter o trivial e a regra de pedidos grandes", () => {
      const texto = blocoDe(antiga);

      expect(texto).toContain(`- Faça você mesmo o trivial: ${TRABALHO_DIRETO_NO_NIVEL.edicao_e_comandos}.`);
      expect(texto).toContain("Se a alteração inteira do pedido afetar UM ÚNICO arquivo do projeto");
      expect(texto).toContain("Investigue só lendo e responda com um PLANO");
      expect(texto).toContain(`terminando com a linha ${MARCADOR_DE_PLANO};`);
      expect(texto).not.toContain(REGRA_ESTRITA_ANTIGA);
      expect(texto).toBe(bloco());
    });

    it("no planejamento, recebe o mesmo bloco de um orquestrador novo", () => {
      expect(blocoDe(antiga, "planejamento")).toBe(bloco("edicao_e_comandos", "planejamento"));
    });
  });

  describe("plano em pedidos grandes", () => {
    it.each<NivelDePermissao>(["leitura", "edicao", "edicao_e_comandos"])(
      "em todo turno de execução (nível %s), manda propor plano com o marcador e executar o pequeno",
      (nivel) => {
        const texto = bloco(nivel);

        expect(texto).toContain("- Pedidos com contratos (");
        expect(texto).toContain("Investigue só lendo e responda com um PLANO");
        expect(texto).toContain(`terminando com a linha ${MARCADOR_DE_PLANO};`);
      },
    );

    it("o texto da regra: limiar, investigação só lendo, marcador e pedido pequeno", () => {
      const texto = bloco();

      expect(texto).toContain("- Pedidos com contratos (APIs públicas), dados (migração, esquema, produção), arquitetura ou ambiguidade real: NÃO execute.");
      expect(texto).not.toContain("~3 arquivos");
      expect(texto).toContain("Investigue só lendo e responda com um PLANO");
      expect(texto).toContain(`terminando com a linha ${MARCADOR_DE_PLANO};`);
      expect(texto).toContain("Pedido claro (mesmo com vários arquivos");
      expect(texto).toContain("execute direto, delegando, sem o marcador.");
    });

    it("deixa executar sem novo marcador a mensagem que aprova o plano", () => {
      const aprovacao = mensagemDeAprovacaoDoPlano("");

      expect(bloco()).toContain(`mensagem iniciada por "${aprovacao.slice(0, aprovacao.indexOf(".") + 1)}"`);
    });

    it("a investigação nunca fica só com subagentes", () => {
      expect(bloco()).not.toContain("com subagentes em subtarefas só de leitura");
    });

    it.each<NivelDePermissao>(["leitura", "edicao", "edicao_e_comandos"])(
      "não aparece no planejamento (nível de execução %s)",
      (nivel) => {
        const texto = bloco(nivel, "planejamento");

        expect(texto).not.toContain("Pedidos com contratos");
        expect(texto).not.toContain(MARCADOR_DE_PLANO);
      },
    );
  });
});

describe("regraDosServidores", () => {
  it("no unix é o texto de sempre, com nohup e /tmp", () => {
    expect(regraDosServidores("unix")).toContain("nohup npm run dev > /tmp/servidor-<nome>.log 2>&1 & sleep 4; tail -n 20 /tmp/servidor-<nome>.log");
    expect(regraDosServidores("unix")).toContain("nunca com run_in_background");
    expect(regraDosServidores("unix")).toBe(REGRA_DOS_SERVIDORES_UNIX);
  });

  it("no Windows sobe pelo PowerShell sem herdar handles e para com taskkill", () => {
    const regra = regraDosServidores("windows");

    expect(regra).toBe(REGRA_DOS_SERVIDORES_WINDOWS);
    expect(regra).toContain("Start-Process -WindowStyle Hidden cmd");
    expect(regra).toContain(String.raw`$env:TEMP\servidor-<nome>.log`);
    expect(regra).toContain("taskkill /PID <PID> /T /F");
    expect(regra).toContain("-NoNewWindow");
    expect(regra).toContain("curl.exe e cite o endereço só se o usuário deva ver a página");
    expect(regra).not.toContain("cite o endereço completo");
    expect(regra).toContain("Não abra o navegador");
    expect(regra).not.toContain("nohup");
    expect(regra).not.toContain("/tmp");
  });
});

describe("instrucoesDoSubagente e a plataforma", () => {
  const pasta = PastaDeTrabalho.dentroDe(raiz, "painel");

  it("no Windows leva a regra dos servidores do Windows; sem a plataforma, a do unix", () => {
    const noWindows = instrucoesDoSubagente(pasta, false, null, null, "windows");

    expect(noWindows).toContain(REGRA_DOS_SERVIDORES_WINDOWS);
    expect(noWindows).not.toContain(REGRA_DOS_SERVIDORES_UNIX);
    expect(instrucoesDoSubagente(pasta)).toContain(REGRA_DOS_SERVIDORES_UNIX);
  });

  it("diz ao subagente para não citar endereços locais na verificação técnica, no unix e no Windows", () => {
    for (const plataforma of ["unix", "windows"] as const) {
      const instrucoes = instrucoesDoSubagente(pasta, false, null, null, plataforma);

      expect(instrucoes).toContain("Não cite endereços locais (http://localhost:PORTA) no relatório para verificação técnica");
      expect(instrucoes).toContain("diga só a porta");
      expect(instrucoes).not.toContain("cite o endereço completo na resposta");
    }
  });
});

describe("separarPropostaDePlano", () => {
  it("o marcador é a linha esperada", () => {
    expect(MARCADOR_DE_PLANO).toBe("<plano-para-aprovacao/>");
  });

  it.each<[string, string, string]>([
    ["no fim", "Plano:\n1. Alterar A\n\n<plano-para-aprovacao/>", "Plano:\n1. Alterar A"],
    ["no fim, com espaços e quebras", "Plano:\n1. Alterar A\n   <plano-para-aprovacao/>  \n\n", "Plano:\n1. Alterar A"],
    ["entre crases", "Plano:\n1. Alterar A\n\n`<plano-para-aprovacao/>`", "Plano:\n1. Alterar A"],
    ["entre crases, com espaços", "Plano pronto. ` <plano-para-aprovacao /> `", "Plano pronto."],
    ["no meio de uma linha", "Veja <plano-para-aprovacao/> o plano", "Veja o plano"],
    ["no meio, em linha própria", "Plano:\n<plano-para-aprovacao/>\n1. Alterar A", "Plano:\n1. Alterar A"],
    ["repetido", "<plano-para-aprovacao/>\nPlano\n<plano-para-aprovacao/>\n`<plano-para-aprovacao/>`", "Plano"],
    ["com quebra do Windows", "Plano\r\n<plano-para-aprovacao/>\r\n", "Plano"],
  ])("com o marcador %s, remove todos e informa a proposta", (_caso, resposta, esperada) => {
    expect(separarPropostaDePlano(resposta)).toEqual({ resposta: esperada, planoProposto: true });
  });

  it.each(["Pronto: alterei o arquivo.\n", "", "Use <plano> e </plano-para-aprovacao>", "plano-para-aprovacao"])(
    "sem o marcador (%j), devolve a resposta inalterada",
    (resposta) => {
      expect(separarPropostaDePlano(resposta)).toEqual({ resposta, planoProposto: false });
    },
  );
});

describe("mensagemDeAprovacaoDoPlano", () => {
  it("manda executar o plano anterior e só cita observações quando houver", () => {
    expect(mensagemDeAprovacaoDoPlano("  ")).toBe(
      "Plano aprovado. Execute agora o plano da sua resposta anterior, delegando as subtarefas como planejado.",
    );
    expect(mensagemDeAprovacaoDoPlano(" use a branch nova ")).toMatch(
      /delegando as subtarefas como planejado\.\n\nObservações do usuário: use a branch nova$/,
    );
  });

  it("com commitar ao final, pede o commit na regra por feature, sem PR nem merge, antes das observações", () => {
    const texto = mensagemDeAprovacaoDoPlano(" use a branch nova ", true);

    expect(texto).toBe(
      "Plano aprovado. Execute agora o plano da sua resposta anterior, delegando as subtarefas como planejado." +
        `\n\n${PEDIDO_DE_COMMIT_AO_FINAL}\n\nObservações do usuário: use a branch nova`,
    );
    expect(PEDIDO_DE_COMMIT_AO_FINAL).toContain("regra de commit e push por feature");
    expect(PEDIDO_DE_COMMIT_AO_FINAL).toContain("Conventional Commits");
    expect(PEDIDO_DE_COMMIT_AO_FINAL).toContain("Não abra PR nem faça merge");
    expect(PEDIDO_DE_COMMIT_AO_FINAL).not.toContain("NÃO faça push");
  });

  it("sem commitar ao final, não pede commit", () => {
    expect(mensagemDeAprovacaoDoPlano("", false)).not.toContain(PEDIDO_DE_COMMIT_AO_FINAL);
    expect(mensagemDeAprovacaoDoPlano("")).not.toContain("commit");
  });
});
