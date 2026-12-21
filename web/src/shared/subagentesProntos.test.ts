import { MOTORES_EMBUTIDOS, registrarMotores, restaurarCatalogoDosMotores } from "./catalogoDosMotores";
import {
  familiaDoMotorDoSubagente,
  nomeDeSubagente,
  problemaDoModeloDoSubagente,
  rotuloDoChipDoSubagente,
} from "./subagentesProntos";

describe("nomeDeSubagente", () => {
  it.each([
    ["Revisor", "revisor"],
    ["Testador de Ação", "testador-de-acao"],
    ["api_rest!", "apirest"],
    ["já-ok-2", "ja-ok-2"],
  ])("%j vira %j", (texto, nome) => {
    expect(nomeDeSubagente(texto)).toBe(nome);
  });
});

describe("motor do subagente pronto", () => {
  beforeEach(() => {
    registrarMotores([
      ...MOTORES_EMBUTIDOS,
      { motor: "agente-qwen", rotulo: "Qwen Code", nomeCurto: "Qwen", tipo: "acp", aceitaModelosClaude: false },
    ]);
  });
  afterEach(() => {
    restaurarCatalogoDosMotores();
  });

  it("classifica o motor: sem motor e Claude Code falam Claude; embutidos são CLI; o resto é agente ACP", () => {
    expect(familiaDoMotorDoSubagente(undefined)).toBe("claude");
    expect(familiaDoMotorDoSubagente("claude-code")).toBe("claude");
    expect(familiaDoMotorDoSubagente("codex")).toBe("cli");
    expect(familiaDoMotorDoSubagente("agente-qwen")).toBe("acp");
    expect(familiaDoMotorDoSubagente("agente-desconhecido")).toBe("acp");
  });

  it.each([
    [undefined, "sonnet", true],
    [undefined, "gpt-6.2-sol", false],
    ["claude-code", "haiku", true],
    ["codex", "herdar", true],
    ["codex", "padrao", true],
    ["codex", "gpt-7-nova", true],
    ["codex", "", false],
    ["codex", "gpt/7", false],
    ["agente-qwen", "herdar", true],
    ["agente-qwen", "padrao", false],
  ] as const)("motor %j com modelo %j vale: %j", (motor, modelo, vale) => {
    expect(problemaDoModeloDoSubagente({ motor, modelo }) === null).toBe(vale);
  });

  it("o chip mostra o modelo sem motor próprio e o motor com o nome amigável do modelo com ele", () => {
    expect(rotuloDoChipDoSubagente({ modelo: "sonnet" })).toBe("sonnet");
    expect(rotuloDoChipDoSubagente({ modelo: "herdar" })).toBe("herda");
    expect(rotuloDoChipDoSubagente({ motor: "codex", modelo: "gpt-6.2-sol" })).toBe("Codex · GPT-6.2 Sol");
    expect(rotuloDoChipDoSubagente({ motor: "codex", modelo: "padrao" })).toBe("Codex · Padrão do CLI");
    expect(rotuloDoChipDoSubagente({ motor: "agente-qwen", modelo: "herdar" })).toBe("Qwen · herda");
    expect(rotuloDoChipDoSubagente({ modelo: "fable" })).toBe("fable");
    // Id vazio (digitando em "Outro modelo…") ou inválido: só o motor, nada de "Codex ·" pela metade.
    expect(rotuloDoChipDoSubagente({ motor: "codex", modelo: "" })).toBe("Codex");
    expect(rotuloDoChipDoSubagente({ motor: "codex", modelo: "  " })).toBe("Codex");
    expect(rotuloDoChipDoSubagente({ motor: "codex", modelo: "gpt 6!" })).toBe("Codex");
  });
});
