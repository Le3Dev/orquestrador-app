"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
// O vitest não pode ser carregado por require(); o resto do arquivo segue em CommonJS.
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const {
  caminhoDaConfiguracao,
  caminhoDoMotorNaTela,
  copiarDaPastaAntiga,
  detectarClaudeCode,
  detectarCliDoWindows,
  escolherPortaDaInstalacao,
  gravarConfiguracaoLocal,
  lerConfiguracaoLocal,
  sugerirPastaDosProjetos,
  validarConfiguracao,
} = require("./configuracaoLocal");

const APPDATA = path.join("C:", "Users", "ana", "AppData", "Roaming");
const LOCALAPPDATA = path.join("C:", "Users", "ana", "AppData", "Local");
const USERPROFILE = path.join("C:", "Users", "ana");
const NO_NPM = path.join(APPDATA, "npm", "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe");
const NO_LOCAL_BIN = path.join(USERPROFILE, ".local", "bin", "claude.exe");
const NO_PROGRAMS = path.join(LOCALAPPDATA, "Programs", "claude", "claude.exe");

const existeSo = (...caminhos) => (caminho) => caminhos.includes(caminho);

describe("detectarClaudeCode", () => {
  const ambiente = { APPDATA, LOCALAPPDATA, USERPROFILE };

  it("prefere o CLAUDE_CODE_BIN quando ele existe", () => {
    const proprio = path.join("D:", "ferramentas", "claude.exe");
    const resultado = detectarClaudeCode({ ...ambiente, CLAUDE_CODE_BIN: proprio }, existeSo(proprio, NO_NPM));
    expect(resultado).toBe(proprio);
  });

  it("segue a ordem: npm, .local\\bin, Programs", () => {
    expect(detectarClaudeCode(ambiente, existeSo(NO_NPM, NO_LOCAL_BIN, NO_PROGRAMS))).toBe(NO_NPM);
    expect(detectarClaudeCode(ambiente, existeSo(NO_LOCAL_BIN, NO_PROGRAMS))).toBe(NO_LOCAL_BIN);
    expect(detectarClaudeCode(ambiente, existeSo(NO_PROGRAMS))).toBe(NO_PROGRAMS);
  });

  it("ignora um CLAUDE_CODE_BIN que não existe", () => {
    const resultado = detectarClaudeCode({ ...ambiente, CLAUDE_CODE_BIN: "X:\\nao\\tem.exe" }, existeSo(NO_PROGRAMS));
    expect(resultado).toBe(NO_PROGRAMS);
  });

  it("devolve null quando nada existe", () => {
    expect(detectarClaudeCode(ambiente, () => false)).toBeNull();
    expect(detectarClaudeCode({}, () => true)).toBeNull();
  });
});

describe("sugerirPastaDosProjetos", () => {
  it("usa %USERPROFILE%\\projetos quando existe", () => {
    const projetos = path.join(USERPROFILE, "projetos");
    expect(sugerirPastaDosProjetos({ USERPROFILE }, existeSo(projetos))).toBe(projetos);
  });

  it("cai na própria pasta do usuário quando não há projetos", () => {
    expect(sugerirPastaDosProjetos({ USERPROFILE }, () => false)).toBe(USERPROFILE);
  });

  it("devolve null sem pasta do usuário", () => {
    expect(sugerirPastaDosProjetos({}, () => true)).toBeNull();
  });
});

describe("validarConfiguracao", () => {
  const pasta = path.resolve(os.tmpdir(), "projetos-validos");
  const claude = path.resolve(os.tmpdir(), "claude.exe");
  const verificadores = { ehPasta: existeSo(pasta), ehArquivo: existeSo(claude) };

  it("aceita pasta e arquivo existentes", () => {
    expect(validarConfiguracao({ pastaRaizDosProjetos: pasta, caminhoDoClaudeCode: claude }, verificadores)).toEqual([]);
  });

  it("recusa campos vazios, caminhos relativos e inexistentes", () => {
    expect(validarConfiguracao({}, verificadores)).toHaveLength(2);
    expect(
      validarConfiguracao({ pastaRaizDosProjetos: "projetos", caminhoDoClaudeCode: "claude.exe" }, verificadores),
    ).toHaveLength(2);
    expect(validarConfiguracao({ pastaRaizDosProjetos: pasta }, verificadores)).toEqual([
      "Escolha pelo menos um motor de IA: Claude Code, Codex, GitHub Copilot CLI ou Antigravity CLI.",
    ]);
    const erros = validarConfiguracao(
      { pastaRaizDosProjetos: pasta + "-x", caminhoDoClaudeCode: claude },
      verificadores,
    );
    expect(erros).toEqual([`A pasta dos projetos não existe: ${pasta}-x`]);
  });

  it("aceita qualquer motor sozinho, sem o Claude Code", () => {
    const agy = path.resolve(os.tmpdir(), "agy.exe");
    const v = { ehPasta: existeSo(pasta), ehArquivo: existeSo(agy) };
    expect(validarConfiguracao({ pastaRaizDosProjetos: pasta, caminhoDoAntigravity: agy }, v)).toEqual([]);
  });

  it("recusa um motor preenchido que não existe, nomeando-o", () => {
    const erros = validarConfiguracao(
      { pastaRaizDosProjetos: pasta, caminhoDoClaudeCode: claude, caminhoDoCodex: "codex.cmd" },
      verificadores,
    );
    expect(erros).toEqual(["O Codex não foi encontrado em: codex.cmd"]);
  });
});

describe("detectarCliDoWindows", () => {
  const ambiente = { PATH: "C:\\bin;C:\\outra", APPDATA: "C:\\Users\\ana\\AppData\\Roaming" };

  it("acha o atalho .cmd do npm em %APPDATA%\\npm", () => {
    const cmd = "C:\\Users\\ana\\AppData\\Roaming\\npm\\codex.cmd";
    expect(detectarCliDoWindows("codex", ambiente, existeSo(cmd), "win32")).toBe(cmd);
  });

  it("prefere .exe a .cmd e o PATH ao npm", () => {
    expect(detectarCliDoWindows("agy", ambiente, existeSo("C:\\bin\\agy.exe", "C:\\bin\\agy.cmd"), "win32")).toBe(
      "C:\\bin\\agy.exe",
    );
  });

  it("devolve null fora do Windows ou sem o CLI", () => {
    expect(detectarCliDoWindows("codex", ambiente, () => true, "linux")).toBeNull();
    expect(detectarCliDoWindows("codex", ambiente, () => false, "win32")).toBeNull();
  });
});

describe("caminhoDoMotorNaTela", () => {
  const ambiente = { PATH: "C:\\bin", APPDATA: "C:\\Users\\ana\\AppData\\Roaming" };
  const copilot = "C:\\Users\\ana\\AppData\\Roaming\\npm\\copilot.cmd";
  const detectar = () => detectarCliDoWindows("copilot", ambiente, existeSo(copilot), "win32");

  it("com config.json gravado sem o motor (ou com ele vazio), acha o CLI como o servidor", () => {
    // Um config.json de antes dos motores: o Copilot está no npm, mas o campo não existe.
    const antigo = { pastaRaizDosProjetos: "C:\\projetos", caminhoDoClaudeCode: "C:\\claude.exe" };
    expect(caminhoDoMotorNaTela(antigo, "caminhoDoCopilot", detectar)).toBe(copilot);
    expect(caminhoDoMotorNaTela({ ...antigo, caminhoDoCopilot: "  " }, "caminhoDoCopilot", detectar)).toBe(copilot);
    expect(caminhoDoMotorNaTela(null, "caminhoDoCopilot", detectar)).toBe(copilot);
  });

  it("o caminho gravado vale; sem CLI ou com a detecção falhando, vazio", () => {
    expect(caminhoDoMotorNaTela({ caminhoDoCopilot: "D:\\copilot.exe" }, "caminhoDoCopilot", detectar)).toBe("D:\\copilot.exe");
    expect(caminhoDoMotorNaTela({}, "caminhoDoCopilot", () => null)).toBe("");
    expect(
      caminhoDoMotorNaTela({}, "caminhoDoCopilot", () => {
        throw new Error("sem acesso");
      }),
    ).toBe("");
  });
});

describe("lerConfiguracaoLocal / gravarConfiguracaoLocal", () => {
  let pastaDoUsuario;

  beforeEach(() => {
    pastaDoUsuario = fs.mkdtempSync(path.join(os.tmpdir(), "orq-config-"));
  });

  afterEach(() => {
    fs.rmSync(pastaDoUsuario, { recursive: true, force: true });
  });

  it("devolve null quando ainda não há config.json", () => {
    expect(lerConfiguracaoLocal(pastaDoUsuario)).toBeNull();
  });

  it("grava e lê de volta, sem deixar o temporário", () => {
    const dados = {
      pastaRaizDosProjetos: "C:\\p",
      caminhoDoClaudeCode: "C:\\c.exe",
      caminhoDoCodex: "C:\\codex.cmd",
      caminhoDoCopilot: "",
      caminhoDoAntigravity: "",
      historicoImportadoDe: null,
      porta: 51_234,
      modoDoApp: "simples",
      motorPadrao: "codex",
    };
    gravarConfiguracaoLocal(pastaDoUsuario, dados);
    expect(lerConfiguracaoLocal(pastaDoUsuario)).toEqual(dados);
    expect(fs.readdirSync(pastaDoUsuario)).toEqual(["config.json"]);
  });

  it("cria a pasta do usuário se faltar", () => {
    const dentro = path.join(pastaDoUsuario, "a", "b");
    gravarConfiguracaoLocal(dentro, { pastaRaizDosProjetos: "x", caminhoDoClaudeCode: "y" });
    expect(lerConfiguracaoLocal(dentro)).toEqual({
      pastaRaizDosProjetos: "x",
      caminhoDoClaudeCode: "y",
      caminhoDoCodex: "",
      caminhoDoCopilot: "",
      caminhoDoAntigravity: "",
      historicoImportadoDe: null,
      porta: null,
      modoDoApp: null,
      motorPadrao: null,
    });
  });

  it("descarta o caminhoDoGemini antigo, que é de outro executável", () => {
    fs.writeFileSync(
      caminhoDaConfiguracao(pastaDoUsuario),
      JSON.stringify({ pastaRaizDosProjetos: "C:\\p", caminhoDoGemini: "C:\\gemini.cmd" }),
    );
    expect(lerConfiguracaoLocal(pastaDoUsuario).caminhoDoAntigravity).toBe("");
  });

  it("normaliza um arquivo editado à mão", () => {
    fs.writeFileSync(
      caminhoDaConfiguracao(pastaDoUsuario),
      JSON.stringify({ pastaRaizDosProjetos: "  C:\\p  ", caminhoDoClaudeCode: 3, historicoImportadoDe: "", porta: 70_000 }),
    );
    expect(lerConfiguracaoLocal(pastaDoUsuario)).toEqual({
      pastaRaizDosProjetos: "C:\\p",
      caminhoDoClaudeCode: "",
      caminhoDoCodex: "",
      caminhoDoCopilot: "",
      caminhoDoAntigravity: "",
      historicoImportadoDe: null,
      porta: null,
      modoDoApp: null,
      motorPadrao: null,
    });
  });

  it("grava o modoDoApp e o motor padrão e descarta valores desconhecidos", () => {
    gravarConfiguracaoLocal(pastaDoUsuario, { pastaRaizDosProjetos: "x", modoDoApp: "avancado", motorPadrao: "claude-code" });
    expect(lerConfiguracaoLocal(pastaDoUsuario)).toMatchObject({ modoDoApp: "avancado", motorPadrao: "claude-code" });
    gravarConfiguracaoLocal(pastaDoUsuario, { pastaRaizDosProjetos: "x", modoDoApp: "outro", motorPadrao: "gpt" });
    expect(lerConfiguracaoLocal(pastaDoUsuario)).toMatchObject({ modoDoApp: null, motorPadrao: null });
  });

  it("explica quando o arquivo está corrompido", () => {
    fs.writeFileSync(caminhoDaConfiguracao(pastaDoUsuario), "{ quebrado");
    expect(() => lerConfiguracaoLocal(pastaDoUsuario)).toThrow(/corrompida/);
  });
});

describe("escolherPortaDaInstalacao", () => {
  const sortear = (porta) => async () => porta;
  const livre = (...portas) => async (porta) => portas.includes(porta);

  it("PORTA do ambiente vale por cima da gravada, sem testar se está livre", async () => {
    const resultado = await escolherPortaDaInstalacao({
      portaDoAmbiente: "4000",
      portaGravada: 51_000,
      estaLivre: async () => false,
      sortearPortaLivre: sortear(9),
    });
    expect(resultado).toEqual({ porta: 4000, origem: "ambiente" });
  });

  it("recusa uma PORTA inválida no ambiente", async () => {
    await expect(
      escolherPortaDaInstalacao({ portaDoAmbiente: "abc", portaGravada: null, estaLivre: livre(), sortearPortaLivre: sortear(9) }),
    ).rejects.toThrow(/PORTA inválida/);
  });

  it("reaproveita a porta gravada quando ela está livre", async () => {
    const resultado = await escolherPortaDaInstalacao({
      portaGravada: 51_000,
      estaLivre: livre(51_000),
      sortearPortaLivre: sortear(9),
    });
    expect(resultado).toEqual({ porta: 51_000, origem: "gravada" });
  });

  it("troca a porta gravada quando ela está ocupada", async () => {
    const resultado = await escolherPortaDaInstalacao({
      portaGravada: 51_000,
      estaLivre: livre(),
      sortearPortaLivre: sortear(52_000),
    });
    expect(resultado).toEqual({ porta: 52_000, origem: "trocada", anterior: 51_000 });
  });

  it("sorteia uma porta nova na primeira vez", async () => {
    const resultado = await escolherPortaDaInstalacao({
      portaGravada: null,
      estaLivre: livre(),
      sortearPortaLivre: sortear(53_000),
    });
    expect(resultado).toEqual({ porta: 53_000, origem: "nova" });
  });
});

describe("copiarDaPastaAntiga", () => {
  let raiz;
  let antiga;
  let nova;

  const escrever = (arquivo, conteudo) => {
    fs.mkdirSync(path.dirname(arquivo), { recursive: true });
    fs.writeFileSync(arquivo, conteudo);
  };

  beforeEach(() => {
    raiz = fs.mkdtempSync(path.join(os.tmpdir(), "orq-migracao-"));
    antiga = path.join(raiz, "orquestrador-agentes-app");
    nova = path.join(raiz, "Orquestrador de Agentes");
  });

  afterEach(() => {
    fs.rmSync(raiz, { recursive: true, force: true });
  });

  it("copia config.json e dados/, sem caches, e mantém a pasta antiga intacta", () => {
    escrever(path.join(antiga, "config.json"), '{"pastaRaizDosProjetos":"C:\\p"}');
    escrever(path.join(antiga, "dados", "orquestradores", "a.json"), "{}");
    escrever(path.join(antiga, "Cache", "f_000001"), "cache");
    escrever(path.join(antiga, "Local Storage", "leveldb", "x.log"), "ls");

    const resumo = copiarDaPastaAntiga({ pastaNova: nova, pastaAntiga: antiga });

    expect(resumo).toEqual({ de: antiga, para: nova, copiouDados: true });
    expect(fs.readFileSync(path.join(nova, "config.json"), "utf8")).toContain("pastaRaizDosProjetos");
    expect(fs.existsSync(path.join(nova, "dados", "orquestradores", "a.json"))).toBe(true);
    expect(fs.readdirSync(nova).sort()).toEqual(["config.json", "dados"]);
    expect(fs.readdirSync(antiga).sort()).toEqual(["Cache", "Local Storage", "config.json", "dados"]);
    expect(fs.existsSync(path.join(antiga, "dados", "orquestradores", "a.json"))).toBe(true);
  });

  it("não faz nada quando a pasta nova já tem config.json", () => {
    escrever(path.join(antiga, "config.json"), "{}");
    escrever(path.join(antiga, "dados", "a.json"), "{}");
    escrever(path.join(nova, "config.json"), '{"porta":5}');

    expect(copiarDaPastaAntiga({ pastaNova: nova, pastaAntiga: antiga })).toBeNull();
    expect(fs.existsSync(path.join(nova, "dados"))).toBe(false);
    expect(fs.readFileSync(path.join(nova, "config.json"), "utf8")).toBe('{"porta":5}');
  });

  it("não faz nada quando a pasta antiga não tem config.json (ou é a mesma)", () => {
    escrever(path.join(antiga, "dados", "a.json"), "{}");
    expect(copiarDaPastaAntiga({ pastaNova: nova, pastaAntiga: antiga })).toBeNull();
    expect(fs.existsSync(nova)).toBe(false);
    escrever(path.join(antiga, "config.json"), "{}");
    expect(copiarDaPastaAntiga({ pastaNova: antiga, pastaAntiga: antiga })).toBeNull();
  });

  it("sem dados/ na antiga, copia só o config.json; não sobrescreve dados já na nova", () => {
    escrever(path.join(antiga, "config.json"), "{}");
    expect(copiarDaPastaAntiga({ pastaNova: nova, pastaAntiga: antiga })).toEqual({
      de: antiga,
      para: nova,
      copiouDados: false,
    });

    const outraNova = path.join(raiz, "outra");
    escrever(path.join(antiga, "dados", "a.json"), "antigo");
    escrever(path.join(outraNova, "dados", "a.json"), "novo");
    copiarDaPastaAntiga({ pastaNova: outraNova, pastaAntiga: antiga });
    expect(fs.readFileSync(path.join(outraNova, "dados", "a.json"), "utf8")).toBe("novo");
  });
});
