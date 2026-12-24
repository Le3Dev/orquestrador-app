import type { DadosDaConfiguracao } from "./api/tipos";
import {
  descreverAlteracoesDaConfiguracao,
  descreverConfiguracao,
  formatarDuracao,
  formatarMomento,
  formatarPercentual,
  formatarTokens,
  rotuloCurtoDaCota,
} from "./formatacao";

const configuracao: DadosDaConfiguracao = {
  modeloDoOrquestrador: "opus",
  esforcoDoOrquestrador: "padrao",
  modeloDosSubagentes: "sonnet",
  esforcoDosSubagentes: "padrao",
  quantidadeDeSubagentes: { modo: "fixa", limite: 2 },
  nivelDePermissao: "edicao_e_comandos",
  permitirCommitEPush: false,
  permitirArtefatosOnline: false,
  instrucoesPersonalizadas: "",
};

describe("formatacao", () => {
  it("formata durações curtas e longas", () => {
    expect(formatarDuracao(900)).toBe("1s");
    expect(formatarDuracao(59_400)).toBe("59s");
    expect(formatarDuracao(65_000)).toBe("1min 05s");
  });

  it("formata tokens de forma compacta, em pt-BR", () => {
    // O Intl separa o número da unidade com espaço inseparável.
    const normalizar = (texto: string) => texto.replace(/\s/g, " ");

    expect(normalizar(formatarTokens(950))).toBe("950");
    expect(normalizar(formatarTokens(235_000))).toBe("235 mil");
    expect(normalizar(formatarTokens(712_400))).toBe("712,4 mil");
    expect(normalizar(formatarTokens(4_400_000))).toBe("4,4 mi");
  });

  it("lista o que uma configuração parcial muda, só os campos presentes", () => {
    expect(
      descreverAlteracoesDaConfiguracao({
        modeloDoOrquestrador: "opus",
        esforcoDoOrquestrador: "medio",
        modeloDosSubagentes: "sonnet",
        esforcoDosSubagentes: "medio",
        quantidadeDeSubagentes: { modo: "automatica", limite: 1 },
        permitirCommitEPush: false,
      }),
    ).toEqual([
      "Modelo do orquestrador: Opus",
      "Esforço do orquestrador: Médio",
      "Modelo dos subagentes: Sonnet",
      "Esforço dos subagentes: Médio",
      "Quantidade de subagentes: automática, ≤1 agente",
      "Commit e push por feature: desligado",
    ]);
    expect(descreverAlteracoesDaConfiguracao({ permitirArtefatosOnline: true })).toEqual([
      "Artefatos online no claude.ai: ligado",
    ]);
    expect(descreverAlteracoesDaConfiguracao({})).toEqual([]);
  });

  it("formata a utilização da cota como percentual", () => {
    expect(formatarPercentual(0.094)).toBe("9%");
  });

  it("encurta o nome das janelas da cota (\"5 horas\" → \"5h\")", () => {
    expect(rotuloCurtoDaCota("5 horas")).toBe("5h");
    expect(rotuloCurtoDaCota("7 dias")).toBe("7d");
    expect(rotuloCurtoDaCota("semanal")).toBe("semanal");
  });

  it("mostra só o horário para hoje e a data para dias anteriores", () => {
    const agora = new Date(2026, 9, 28, 15, 0);

    expect(formatarMomento(new Date(2026, 9, 28, 9, 5).toISOString(), agora)).toBe("09:05");
    expect(formatarMomento(new Date(2026, 9, 27, 9, 5).toISOString(), agora)).toMatch(/^27\/10/);
  });

  it("descreve a configuração em uma linha", () => {
    expect(
      descreverConfiguracao({
        ...configuracao,
        modeloDosSubagentes: "haiku",
        quantidadeDeSubagentes: { modo: "automatica", limite: 3 },
        nivelDePermissao: "edicao",
      }),
    ).toBe("Opus → Haiku · até 3 subagentes · Ler e editar arquivos");

    expect(
      descreverConfiguracao({
        ...configuracao,
        modeloDoOrquestrador: "sonnet",
        quantidadeDeSubagentes: { modo: "fixa", limite: 1 },
        nivelDePermissao: "leitura",
      }),
    ).toBe("Sonnet → Sonnet · 1 subagente · Somente leitura");
  });

  it("indica instruções próprias só quando preenchidas", () => {
    expect(descreverConfiguracao(configuracao)).not.toContain("instruções");
    expect(descreverConfiguracao({ ...configuracao, instrucoesPersonalizadas: "  " })).not.toContain("instruções");
    expect(descreverConfiguracao({ ...configuracao, instrucoesPersonalizadas: "Use Jest." })).toMatch(
      / · instruções próprias$/,
    );
  });

  it("acrescenta o commit e push à descrição só quando liberados", () => {
    expect(descreverConfiguracao({ ...configuracao, permitirCommitEPush: true })).toBe(
      "Opus → Sonnet · 2 subagentes · Editar e rodar comandos · commit/push por feature",
    );
  });

  it("acrescenta os artefatos online à descrição só quando ligados", () => {
    expect(descreverConfiguracao(configuracao)).not.toContain("artefatos online");
    expect(descreverConfiguracao({ ...configuracao, permitirArtefatosOnline: true })).toBe(
      "Opus → Sonnet · 2 subagentes · Editar e rodar comandos · artefatos online",
    );
  });

  it("acrescenta o esforço junto do modelo só quando não é o padrão (Claude Code)", () => {
    expect(descreverConfiguracao({ ...configuracao, esforcoDoOrquestrador: "alto" })).toBe(
      "Opus (esforço alto) → Sonnet · 2 subagentes · Editar e rodar comandos",
    );
    expect(descreverConfiguracao({ ...configuracao, esforcoDosSubagentes: "medio" })).toBe(
      "Opus → Sonnet (esforço médio) · 2 subagentes · Editar e rodar comandos",
    );
    expect(
      descreverConfiguracao({ ...configuracao, esforcoDoOrquestrador: "maximo", esforcoDosSubagentes: "extra_alto" }),
    ).toBe("Opus (esforço máximo) → Sonnet (esforço extra alto) · 2 subagentes · Editar e rodar comandos");
  });

  it("fora do Claude Code, mostra o motor (e o modelo, se escolhido) e o esforço no nível que vale no CLI", () => {
    expect(
      descreverConfiguracao({
        ...configuracao,
        motorDoOrquestrador: "codex",
        modeloDoOrquestrador: "padrao",
        esforcoDoOrquestrador: "maximo",
        motorDosSubagentes: "copilot",
        modeloDosSubagentes: "gpt-5",
      }),
    ).toBe("Codex (esforço extra alto) → GitHub Copilot CLI gpt-5 · 2 subagentes · Editar e rodar comandos");
    // Num agente cadastrado, o esforço não vale: fica de fora.
    expect(
      descreverConfiguracao({ ...configuracao, motorDoOrquestrador: "qwen-code", modeloDoOrquestrador: "padrao", esforcoDoOrquestrador: "alto" }),
    ).toBe("qwen-code → Sonnet · 2 subagentes · Editar e rodar comandos");
  });

  it("a reserva e o navegador do agente entram no fim, na ordem", () => {
    expect(
      descreverConfiguracao({ ...configuracao, ordemDeReserva: ["codex", "copilot"], navegadorDoAgente: true }),
    ).toBe(
      "Opus → Sonnet · 2 subagentes · Editar e rodar comandos · reserva: Codex, GitHub Copilot CLI · navegador do agente",
    );
    expect(descreverConfiguracao({ ...configuracao, ordemDeReserva: [], navegadorDoAgente: false })).not.toContain("reserva");
  });

  it("descreve o motor e o modelo de uma configuração parcial, com o nome do motor", () => {
    expect(
      descreverAlteracoesDaConfiguracao({
        motorDoOrquestrador: "codex",
        modeloDoOrquestrador: "padrao",
        motorDosSubagentes: "copilot",
        modeloDosSubagentes: "gpt-5",
      }),
    ).toEqual([
      "Motor do orquestrador: Codex",
      "Modelo do orquestrador: padrao",
      "Motor dos subagentes: GitHub Copilot CLI",
      "Modelo dos subagentes: gpt-5",
    ]);
  });
});
