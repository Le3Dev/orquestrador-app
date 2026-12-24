import { describe, expect, it } from "vitest";

import { AgenteAcp, idDoNome, PedidoDoAgenteAcp } from "./AgenteAcp";
import { ErroDeAgente } from "./ErroDeAgente";
import { comoInstalarOGoose, MODELOS_PRONTOS_DE_AGENTES, modeloProntoPelaChave } from "./ModelosProntosDeAgentes";

const QWEN: PedidoDoAgenteAcp = {
  nome: "Qwen Code",
  comando: "qwen",
  argumentos: ["--acp"],
  comoInstalar: "npm install -g @qwen-code/qwen-code",
  comoEntrar: "qwen",
  modeloPronto: "qwen-code",
};

function erroDe(acao: () => unknown): ErroDeAgente {
  try {
    acao();
  } catch (erro) {
    if (erro instanceof ErroDeAgente) return erro;
    throw erro;
  }
  throw new Error("Era esperado um ErroDeAgente.");
}

describe("idDoNome", () => {
  it.each([
    ["Qwen Code", "qwen-code"],
    ["OpenCode", "opencode"],
    ["  Agente   Ação!! ", "agente-acao"],
    ["Kimi Code CLI", "kimi-code-cli"],
    ["***", ""],
    ["a".repeat(40), "a".repeat(32)],
  ])("%j vira %j", (nome, id) => {
    expect(idDoNome(nome)).toBe(id);
  });
});

describe("AgenteAcp", () => {
  it("cadastra com o id tirado do nome e devolve os dados como a API os mostra", () => {
    expect(AgenteAcp.cadastrar(QWEN).paraDados()).toEqual({
      id: "qwen-code",
      nome: "Qwen Code",
      comando: "qwen",
      argumentos: ["--acp"],
      comoInstalar: "npm install -g @qwen-code/qwen-code",
      comoEntrar: "qwen",
      modeloPronto: "qwen-code",
    });
  });

  it("só com nome e comando: sem argumentos, instruções nem modelo pronto", () => {
    const agente = AgenteAcp.cadastrar({ nome: "Meu Agente", comando: "  /opt/agente/bin/agente  " });

    expect(agente.paraDados()).toEqual({
      id: "meu-agente",
      nome: "Meu Agente",
      comando: "/opt/agente/bin/agente",
      argumentos: [],
      comoInstalar: null,
      comoEntrar: null,
      modeloPronto: null,
    });
  });

  it("instruções vazias valem nulo", () => {
    expect(AgenteAcp.cadastrar({ ...QWEN, comoInstalar: "  ", comoEntrar: "" }).paraDados()).toMatchObject({ comoInstalar: null, comoEntrar: null });
  });

  it.each<[string, Partial<PedidoDoAgenteAcp>, RegExp]>([
    ["nome vazio", { nome: "  " }, /Dê um nome/],
    ["nome longo", { nome: "x".repeat(41) }, /até 40/],
    ["nome sem letras ou números suficientes", { nome: "!" }, /duas letras ou números/],
    ["nome de um motor embutido", { nome: "Codex" }, /já vem com o app \(Codex\)/],
    ["nome que vira o id de um embutido", { nome: "Claude Code" }, /já vem com o app/],
    // O rótulo ou o nome curto de um embutido, com outra caixa ou espaços, também duplicariam os seletores.
    ["o rótulo de um embutido", { nome: "GitHub Copilot CLI" }, /já vem com o app \(GitHub Copilot CLI\)/],
    ["o nome curto de um embutido", { nome: "Claude" }, /já vem com o app \(Claude Code\)/],
    ["o rótulo de um embutido em outra caixa e com espaços", { nome: "  antigravity   CLI " }, /já vem com o app \(Antigravity CLI\)/],
    ["nome que é uma propriedade de todo objeto", { nome: "constructor" }, /"constructor" é uma palavra reservada do app/],
    ["comando vazio", { comando: " " }, /Informe o comando/],
    ["comando com quebra de linha", { comando: "qwen\nrm -rf /" }, /quebras de linha/],
    ["argumento vazio", { argumentos: [""] }, /não vazio/],
    ["argumento com quebra de linha", { argumentos: ["--acp\n--yolo"] }, /quebras de linha/],
    ["argumentos demais", { argumentos: Array.from({ length: 31 }, () => "-v") }, /no máximo 30/],
    ["como entrar com quebra de linha", { comoEntrar: "qwen\n/auth" }, /Como entrar/],
    ["modelo pronto desconhecido", { modeloPronto: "grok" }, /Modelo pronto desconhecido: grok/],
  ])("recusa %s", (_caso, alteracao, mensagem) => {
    const erro = erroDe(() => AgenteAcp.cadastrar({ ...QWEN, ...alteracao }));

    expect(erro.motivo).toBe("dados_invalidos");
    expect(erro.message).toMatch(mensagem);
  });

  it("editar mantém o id, mesmo com outro nome, e segue as regras do cadastro", () => {
    const agente = AgenteAcp.cadastrar(QWEN);

    const editado = agente.editar({ ...QWEN, nome: "Qwen (trabalho)", argumentos: ["--acp", "--experimental-skills"] });

    expect(editado.id).toBe("qwen-code");
    expect(editado.nome).toBe("Qwen (trabalho)");
    expect(editado.argumentos).toEqual(["--acp", "--experimental-skills"]);
    expect(agente.nome).toBe("Qwen Code");
    expect(erroDe(() => agente.editar({ ...QWEN, nome: "antigravity" })).message).toMatch(/já vem com o app/);
  });

  it("com o id de volta (o Desfazer), o agente volta com o id que tinha, conferido", () => {
    expect(AgenteAcp.cadastrar({ ...QWEN, nome: "Qwen Renomeado" }, "qwen-code").paraDados()).toMatchObject({
      id: "qwen-code",
      nome: "Qwen Renomeado",
    });
    expect(erroDe(() => AgenteAcp.cadastrar(QWEN, "Qwen Code")).message).toMatch(/id do agente deve ter/);
    expect(erroDe(() => AgenteAcp.cadastrar(QWEN, "constructor")).message).toMatch(/id do agente deve ter/);
    expect(erroDe(() => AgenteAcp.cadastrar(QWEN, "codex")).message).toBe("O id codex é de um motor que já vem com o app (Codex).");
    // O nome continua com as regras do cadastro.
    expect(erroDe(() => AgenteAcp.cadastrar({ ...QWEN, nome: "Claude" }, "qwen-code")).message).toMatch(/já vem com o app/);
  });

  it("os argumentos são imutáveis", () => {
    const agente = AgenteAcp.cadastrar(QWEN);

    expect(Object.isFrozen(agente.argumentos)).toBe(true);
    const dados = agente.paraDados();
    dados.argumentos.push("--yolo");
    expect(agente.argumentos).toEqual(["--acp"]);
  });
});

describe("modelos prontos", () => {
  it("cada modelo pronto vira um cadastro válido, com id próprio e diferente dos embutidos", () => {
    const ids = MODELOS_PRONTOS_DE_AGENTES.map((modelo) =>
      AgenteAcp.cadastrar({
        nome: modelo.nome,
        comando: modelo.comando,
        argumentos: modelo.argumentos,
        comoInstalar: modelo.comoInstalar,
        comoEntrar: modelo.comoEntrar,
        modeloPronto: modelo.chave,
      }).id,
    );

    expect(new Set(ids).size).toBe(MODELOS_PRONTOS_DE_AGENTES.length);
    expect(ids).toEqual(["qwen-code", "opencode", "goose", "kimi-code-cli", "augment-auggie"]);
  });

  it("os comandos ACP confirmados na documentação oficial de cada agente", () => {
    expect(MODELOS_PRONTOS_DE_AGENTES.map((modelo) => [modelo.chave, modelo.comando, ...modelo.argumentos])).toEqual([
      ["qwen-code", "qwen", "--acp"],
      ["opencode", "opencode", "acp"],
      ["goose", "goose", "acp"],
      ["kimi-code", "kimi", "acp"],
      ["auggie", "auggie", "--acp"],
    ]);
    for (const modelo of MODELOS_PRONTOS_DE_AGENTES) {
      expect(modelo.site).toMatch(/^https:\/\//);
      expect(modelo.comoInstalar).not.toBe("");
    }
  });

  it("o Goose se instala pelo script do sistema: no Windows, o do PowerShell", () => {
    expect(comoInstalarOGoose("win32")).toBe(
      'Invoke-WebRequest -Uri "https://raw.githubusercontent.com/aaif-goose/goose/main/download_cli.ps1" -OutFile "download_cli.ps1"; .\\download_cli.ps1',
    );
    expect(comoInstalarOGoose("darwin")).toMatch(/download_cli\.sh \| bash$/);
    expect(comoInstalarOGoose("linux")).toBe(comoInstalarOGoose("darwin"));
    expect(modeloProntoPelaChave("goose")?.comoInstalar).toBe(comoInstalarOGoose(process.platform));
  });

  it("são imutáveis e achados pela chave", () => {
    expect(Object.isFrozen(MODELOS_PRONTOS_DE_AGENTES)).toBe(true);
    expect(Object.isFrozen(MODELOS_PRONTOS_DE_AGENTES[0]?.argumentos)).toBe(true);
    expect(modeloProntoPelaChave("opencode")?.comoEntrar).toBe("opencode auth login");
    expect(modeloProntoPelaChave("grok")).toBeNull();
  });
});
