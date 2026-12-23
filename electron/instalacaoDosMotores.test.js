"use strict";

const { EventEmitter } = require("node:events");
const path = require("node:path");
// O vitest não pode ser carregado por require(); o resto do arquivo segue em CommonJS.
import { describe, expect, it } from "vitest";

const {
  alvoDoProcesso,
  candidatosDoMotor,
  comandoDeInstalacao,
  criarMotoresDoComputador,
  detectarMotor,
  etapaDaLinha,
} = require("./instalacaoDosMotores");

const AMBIENTE_WIN = {
  USERPROFILE: "C:\\Users\\ana",
  LOCALAPPDATA: "C:\\Users\\ana\\AppData\\Local",
  APPDATA: "C:\\Users\\ana\\AppData\\Roaming",
  SystemRoot: "C:\\Windows",
  ComSpec: "C:\\Windows\\System32\\cmd.exe",
};
const CLAUDE_WIN = path.win32.join("C:\\Users\\ana", ".local", "bin", "claude.exe");
const CODEX_WIN = path.win32.join("C:\\Users\\ana\\AppData\\Local", "Programs", "OpenAI", "Codex", "bin", "codex.exe");

// Um processo de mentira: o roteiro decide a saída e o código de fim de cada chamada.
function processosFalsos(roteiro) {
  const chamadas = [];
  const encerrados = [];
  const iniciarProcesso = (comando, argumentos, opcoes) => {
    const filho = new EventEmitter();
    filho.stdout = new EventEmitter();
    filho.stderr = new EventEmitter();
    filho.pid = 1000 + chamadas.length;
    chamadas.push({ comando, argumentos, ambiente: opcoes.ambiente, verbatim: opcoes.verbatim });
    const passo = roteiro(comando, argumentos, chamadas.length);
    if (passo instanceof Error) throw passo;
    if (passo !== "pendurar") {
      setImmediate(() => {
        for (const linha of passo.linhas || []) filho.stdout.emit("data", Buffer.from(`${linha}\n`));
        if (passo.erro) filho.stderr.emit("data", Buffer.from(passo.erro));
        filho.emit("close", passo.codigo ?? 0);
      });
    }
    return filho;
  };
  const encerrarArvore = (filho) => encerrados.push(filho.pid);
  return { chamadas, encerrados, iniciarProcesso, encerrarArvore };
}

function fachada({ roteiro, existe = () => false, plataforma = "win32", ...resto }) {
  const falsos = processosFalsos(roteiro);
  const motores = criarMotoresDoComputador({
    ambiente: AMBIENTE_WIN,
    plataforma,
    existe,
    iniciarProcesso: falsos.iniciarProcesso,
    encerrarArvore: falsos.encerrarArvore,
    ...resto,
  });
  return { motores, ...falsos };
}

describe("comandoDeInstalacao", () => {
  it("no Windows usa o PowerShell do sistema com os instaladores oficiais, sem administrador", () => {
    const claude = comandoDeInstalacao("claude", "win32", AMBIENTE_WIN);
    expect(claude.comando).toBe("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
    expect(claude.argumentos).toEqual([
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-Command",
      "irm https://claude.ai/install.ps1 | iex",
    ]);
    expect(claude.argumentos.join(" ")).not.toMatch(/RunAs/i);
    const codex = comandoDeInstalacao("codex", "win32", AMBIENTE_WIN);
    expect(codex.argumentos.at(-1)).toBe("irm https://chatgpt.com/codex/install.ps1 | iex");
    expect(codex.ambienteExtra).toEqual({ CODEX_NON_INTERACTIVE: "1" });
  });

  it("no Mac e no Linux usa o curl com o script oficial", () => {
    expect(comandoDeInstalacao("claude", "darwin", {})).toEqual({
      comando: "/bin/bash",
      argumentos: ["-c", "curl -fsSL https://claude.ai/install.sh | bash"],
      ambienteExtra: {},
    });
    expect(comandoDeInstalacao("codex", "linux", {}).argumentos).toEqual([
      "-c",
      "curl -fsSL https://chatgpt.com/codex/install.sh | sh",
    ]);
  });

  it("recusa uma IA desconhecida", () => {
    expect(() => comandoDeInstalacao("gemini", "win32", AMBIENTE_WIN)).toThrow(/desconhecida/);
  });
});

describe("detecção do caminho", () => {
  it("acha onde os instaladores oficiais gravam no Windows", () => {
    expect(candidatosDoMotor("claude", AMBIENTE_WIN, "win32")[0]).toBe(CLAUDE_WIN);
    expect(candidatosDoMotor("codex", AMBIENTE_WIN, "win32")[0]).toBe(CODEX_WIN);
    expect(detectarMotor("codex", { ambiente: AMBIENTE_WIN, plataforma: "win32", existe: (c) => c === CODEX_WIN })).toBe(
      CODEX_WIN,
    );
  });

  it("no Mac procura em ~/.local/bin", () => {
    expect(candidatosDoMotor("claude", { HOME: "/Users/ana" }, "darwin")[0]).toBe("/Users/ana/.local/bin/claude");
    expect(candidatosDoMotor("codex", { HOME: "/Users/ana" }, "darwin")[0]).toBe("/Users/ana/.local/bin/codex");
  });

  it("prefere o gravado que existe e, sem nada, cai no PATH", () => {
    const gravado = "D:\\ferramentas\\claude.exe";
    expect(
      detectarMotor("claude", { ambiente: AMBIENTE_WIN, plataforma: "win32", existe: (c) => c === gravado, gravado }),
    ).toBe(gravado);
    expect(
      detectarMotor("claude", {
        ambiente: AMBIENTE_WIN,
        plataforma: "win32",
        existe: () => false,
        procurarNoPath: (nome) => `C:\\bin\\${nome}.exe`,
      }),
    ).toBe("C:\\bin\\claude.exe");
    expect(detectarMotor("claude", { ambiente: AMBIENTE_WIN, plataforma: "win32", existe: () => false })).toBeNull();
  });

  it("roda um .cmd pelo cmd.exe", () => {
    const alvo = alvoDoProcesso("C:\\npm\\codex.cmd", ["login"], "win32", AMBIENTE_WIN);
    expect(alvo.comando).toBe(AMBIENTE_WIN.ComSpec);
    expect(alvo.argumentos.at(-1)).toBe('""C:\\npm\\codex.cmd" "login""');
    expect(alvo.verbatim).toBe(true);
  });
});

describe("etapaDaLinha", () => {
  it("traduz as linhas do instalador sem jargão", () => {
    expect(etapaDaLinha("Downloading Codex CLI")).toEqual({ etapa: "Baixando…" });
    expect(etapaDaLinha("Installing Codex CLI")).toEqual({ etapa: "Instalando…" });
    expect(etapaDaLinha("Codex CLI 1.2.3 installed successfully.")).toEqual({ etapa: "Finalizando…" });
    expect(etapaDaLinha("Baixando 42%")).toEqual({ etapa: "Baixando…", porcentagem: 42 });
    expect(etapaDaLinha("qualquer outra coisa")).toBeNull();
  });
});

describe("instalar", () => {
  it("roda o instalador, avisa o progresso e devolve o caminho achado", async () => {
    let instalado = false;
    const { motores, chamadas } = fachada({
      existe: (c) => instalado && c === CODEX_WIN,
      roteiro: () => {
        instalado = true;
        return { linhas: ["Downloading Codex CLI", "Installing Codex CLI", "Codex CLI installed successfully."] };
      },
    });
    const etapas = [];
    const resultado = await motores.instalar("codex", (p) => etapas.push(p));
    expect(resultado).toEqual({ caminho: CODEX_WIN });
    expect(chamadas[0].comando).toMatch(/powershell\.exe$/);
    expect(chamadas[0].ambiente.CODEX_NON_INTERACTIVE).toBe("1");
    expect(etapas.map((e) => e.etapa)).toEqual(["Preparando…", "Baixando…", "Instalando…", "Finalizando…", "Pronto"]);
    expect(etapas.at(-1).porcentagem).toBe(100);
  });

  it("explica quando o instalador falha", async () => {
    const { motores } = fachada({ roteiro: () => ({ codigo: 1, erro: "Falha de rede" }) });
    await expect(motores.instalar("claude")).rejects.toMatchObject({
      codigo: "falha-ao-instalar",
      message: expect.stringContaining("Não deu para instalar o Claude (Falha de rede)"),
    });
  });

  it("explica quando o PowerShell não abre", async () => {
    const { motores } = fachada({ roteiro: () => new Error("spawn ENOENT") });
    await expect(motores.instalar("claude")).rejects.toMatchObject({ codigo: "falha-ao-instalar" });
  });

  it("explica quando terminou mas o programa não apareceu", async () => {
    const { motores } = fachada({ roteiro: () => ({ codigo: 0 }) });
    await expect(motores.instalar("codex")).rejects.toThrow(/não o encontrei/);
  });

  it("encerra a instalação que passa do limite", async () => {
    const { motores, encerrados } = fachada({ roteiro: () => "pendurar", limiteDaInstalacaoMs: 20 });
    await expect(motores.instalar("codex")).rejects.toMatchObject({ codigo: "tempo-esgotado" });
    expect(encerrados).toHaveLength(1);
  });
});

describe("situacao", () => {
  it("não instalado: nem roda nada", async () => {
    const { motores, chamadas } = fachada({ roteiro: () => ({ codigo: 0 }) });
    expect(await motores.situacao("claude")).toEqual({ instalado: false, logado: null });
    expect(chamadas).toHaveLength(0);
  });

  it("lê a versão e o login do Claude", async () => {
    const { motores } = fachada({
      existe: (c) => c === CLAUDE_WIN,
      roteiro: (_comando, argumentos) =>
        argumentos[0] === "--version"
          ? { linhas: ["2.1.211 (Claude Code)"] }
          : { linhas: [JSON.stringify({ loggedIn: true, authMethod: "claude.ai" })] },
    });
    expect(await motores.situacao("claude")).toEqual({ instalado: true, logado: true, caminho: CLAUDE_WIN, versao: "2.1.211" });
  });

  it("Codex sem login", async () => {
    const { motores } = fachada({
      existe: (c) => c === CODEX_WIN,
      roteiro: (_comando, argumentos) =>
        argumentos[0] === "--version" ? { linhas: ["codex-cli 0.80.0"] } : { codigo: 1, erro: "Not logged in" },
    });
    expect(await motores.situacao("codex")).toMatchObject({ instalado: true, logado: false, versao: "0.80.0" });
  });
});

describe("entrar", () => {
  it("sucesso: roda o login, repassa o endereço e confirma pelo status", async () => {
    const { motores, chamadas } = fachada({
      existe: (c) => c === CODEX_WIN,
      roteiro: (_comando, argumentos) =>
        argumentos[0] === "login" && argumentos.length === 1
          ? { linhas: ["Starting local login server on http://localhost:1455.", "https://auth.openai.com/oauth/authorize?x=1"] }
          : { linhas: ["Logged in using ChatGPT"] },
    });
    const enderecos = [];
    await motores.entrar("codex", (url) => enderecos.push(url));
    expect(chamadas.map((c) => c.argumentos)).toEqual([["login"], ["login", "status"]]);
    expect(enderecos).toEqual(["https://auth.openai.com/oauth/authorize?x=1"]);
  });

  it("Claude usa auth login --claudeai", async () => {
    const { motores, chamadas } = fachada({
      existe: (c) => c === CLAUDE_WIN,
      roteiro: (_comando, argumentos) =>
        argumentos[1] === "login" ? { codigo: 0 } : { linhas: [JSON.stringify({ loggedIn: true, authMethod: "claude.ai" })] },
    });
    await motores.entrar("claude");
    expect(chamadas[0].argumentos).toEqual(["auth", "login", "--claudeai"]);
  });

  it("falha: o login sai com erro", async () => {
    const { motores } = fachada({ existe: (c) => c === CODEX_WIN, roteiro: () => ({ codigo: 1, erro: "Erro de rede" }) });
    await expect(motores.entrar("codex")).rejects.toMatchObject({
      codigo: "falha-no-login",
      message: expect.stringContaining("Erro de rede"),
    });
  });

  it("cancelado pela pessoa: encerra o processo", async () => {
    const { motores, encerrados } = fachada({ existe: (c) => c === CODEX_WIN, roteiro: () => "pendurar" });
    const promessa = motores.entrar("codex");
    await new Promise((r) => setImmediate(r));
    expect(motores.cancelarEntrada("codex")).toBe(true);
    await expect(promessa).rejects.toMatchObject({ codigo: "cancelado" });
    expect(encerrados).toHaveLength(1);
    expect(motores.cancelarEntrada("codex")).toBe(false);
  });

  it("cancelado no navegador", async () => {
    const { motores } = fachada({
      existe: (c) => c === CODEX_WIN,
      roteiro: () => ({ codigo: 1, erro: "Login was cancelled" }),
    });
    await expect(motores.entrar("codex")).rejects.toMatchObject({ codigo: "cancelado" });
  });

  it("conta sem assinatura que sirva", async () => {
    const { motores } = fachada({
      existe: (c) => c === CLAUDE_WIN,
      roteiro: (_comando, argumentos) =>
        argumentos[1] === "login"
          ? { codigo: 0 }
          : { linhas: [JSON.stringify({ loggedIn: true, authMethod: "console" })] },
    });
    await expect(motores.entrar("claude")).rejects.toMatchObject({ codigo: "sem-assinatura" });
  });

  it("sem o programa instalado", async () => {
    const { motores } = fachada({ roteiro: () => ({ codigo: 0 }) });
    await expect(motores.entrar("claude")).rejects.toMatchObject({ codigo: "nao-instalado" });
  });
});
