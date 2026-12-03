"use strict";

import { describe, expect, it, vi } from "vitest";

const {
  criarComputadorDoAgente,
  validarComando,
  resolverTecla,
  appDoTitulo,
  geometriaDaCaptura,
  paraPixelsReais,
} = require("./computadorDoAgente");

const Key = { LeftControl: "LC", LeftAlt: "LA", C: "C", Enter: "Enter", Num5: "N5", F5: "F5" };

function criarNutFalso({ tituloAtivo = "Documento - Bloco de Notas", janelas = ["Documento - Bloco de Notas", "Google - Chrome"] } = {}) {
  class Point {
    constructor(x, y) {
      this.x = x;
      this.y = y;
    }
  }
  return {
    Key,
    Point,
    Button: { LEFT: "L", RIGHT: "R", MIDDLE: "M" },
    mouse: {
      config: {},
      setPosition: vi.fn(async () => undefined),
      click: vi.fn(async () => undefined),
      doubleClick: vi.fn(async () => undefined),
      scrollDown: vi.fn(async () => undefined),
      scrollUp: vi.fn(async () => undefined),
      scrollLeft: vi.fn(async () => undefined),
      scrollRight: vi.fn(async () => undefined),
    },
    keyboard: { config: {}, type: vi.fn(async () => undefined), pressKey: vi.fn(async () => undefined), releaseKey: vi.fn(async () => undefined) },
    getActiveWindow: vi.fn(async () => ({ title: Promise.resolve(tituloAtivo) })),
    getWindows: vi.fn(async () =>
      janelas.map((titulo) => ({ title: Promise.resolve(titulo), focus: vi.fn(async () => true) })),
    ),
  };
}

function montar({ nut = criarNutFalso(), resposta = "permitir", ...extra } = {}) {
  const miniatura = {
    isEmpty: () => false,
    getSize: () => ({ width: 1280, height: 720 }),
    toJPEG: vi.fn(() => Buffer.from("jpeg")),
  };
  const janelas = [];
  class JanelaFalsa {
    constructor(opcoes) {
      this.opcoes = opcoes;
      this.eventos = {};
      this.destruida = false;
      this.webContents = {
        on: (evento, fn) => (this.eventos[evento] = fn),
        send: vi.fn(),
      };
      this.showInactive = vi.fn();
      this.hide = vi.fn();
      this.setAlwaysOnTop = vi.fn();
      this.setIgnoreMouseEvents = vi.fn();
      this.setContentProtection = vi.fn();
      this.loadURL = vi.fn(async () => undefined);
      this.loadFile = vi.fn(async () => {
        // Janela de aprovação: responde sozinha, salvo "nenhuma" (fica pendente).
        if (resposta !== "nenhuma") queueMicrotask(() => this.eventos["ipc-message"]?.({}, "aprovacao:resposta", resposta));
      });
      this.close = vi.fn(() => {
        this.destruida = true;
      });
      this.destroy = vi.fn(() => {
        this.destruida = true;
      });
      this.isDestroyed = () => this.destruida;
      this.on = vi.fn();
      janelas.push(this);
    }
  }
  const atalhos = {};
  const globalShortcut = {
    register: vi.fn((tecla, fn) => {
      atalhos[tecla] = fn;
      return true;
    }),
    unregister: vi.fn(),
  };
  const display = { id: 1, scaleFactor: 1.5, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
  const screen = {
    getPrimaryDisplay: () => display,
    getCursorScreenPoint: () => ({ x: 10, y: 10 }),
    getDisplayNearestPoint: () => display,
  };
  const desktopCapturer = { getSources: vi.fn(async () => [{ display_id: "1", thumbnail: miniatura }]) };
  const servico = criarComputadorDoAgente({
    carregarNut: async () => nut,
    desktopCapturer,
    screen,
    globalShortcut,
    BrowserWindow: JanelaFalsa,
    plataforma: "win32",
    caminhoDaAprovacao: "aprovacao.html",
    caminhoDoPreload: "preload.js",
    tempos: { aprovacaoMs: 50, indicadorMs: 20, pausaAposAcaoMs: 0, bloqueioAposEmergenciaMs: 30_000 },
    ...extra,
  });
  return { servico, nut, janelas, atalhos, globalShortcut, desktopCapturer, miniatura };
}

const executar = (servico, comando, extra = {}) => servico.executarComando({ comando, ...extra });
const codigoDoErro = async (promessa) => promessa.then(() => null, (erro) => erro.codigo);

describe("funções puras", () => {
  it("valida comandos e rejeita lixo", () => {
    expect(validarComando({ acao: "clicar", x: 10, y: 20 })).toEqual({ acao: "clicar", x: 10, y: 20, botao: "esquerdo", duplo: false });
    expect(() => validarComando({ acao: "formatar_disco" })).toThrow(/desconhecida/);
    expect(() => validarComando({ acao: "clicar", x: -1, y: 2 })).toThrow(/"x"/);
    expect(() => validarComando({ acao: "digitar", texto: "" })).toThrow(/texto/);
    expect(() => validarComando({ acao: "rolar", direcao: "diagonal" })).toThrow(/direcao/);
  });

  it("mapeia nomes de teclas para o nut.js", () => {
    expect(resolverTecla("Control", Key)).toBe("LC");
    expect(resolverTecla("c", Key)).toBe("C");
    expect(resolverTecla("5", Key)).toBe("N5");
    expect(resolverTecla("f5", Key)).toBe("F5");
    expect(() => resolverTecla("hyper", Key)).toThrow(/desconhecida/);
  });

  it("extrai o app do título da janela", () => {
    expect(appDoTitulo("Documento - Bloco de Notas")).toBe("Bloco de Notas");
    expect(appDoTitulo("Calculadora")).toBe("Calculadora");
    expect(appDoTitulo("")).toBe("");
  });

  it("converte pixels da imagem em pixels reais com o DPI do Windows", () => {
    const display = { scaleFactor: 1.5, bounds: { x: 1920, y: 0, width: 1920, height: 1080 } };
    const g = geometriaDaCaptura({ display, plataforma: "win32", imagem: { largura: 1280, altura: 720 } });
    expect(g.escala).toBeCloseTo(2.25);
    expect(paraPixelsReais(g, 100, 100)).toEqual({ x: 2880 + 225, y: 225 });
    // No macOS o nut.js usa pontos, sem o fator.
    const mac = geometriaDaCaptura({ display, plataforma: "darwin", imagem: { largura: 1280, altura: 720 } });
    expect(mac.escala).toBeCloseTo(1.5);
    // Nunca sai do monitor.
    expect(paraPixelsReais(g, 99999, 99999).x).toBe(2880 + 2879);
  });
});

describe("computadorDoAgente", () => {
  it("captura a tela e devolve a escala real/imagem", async () => {
    const { servico } = montar();
    const r = await executar(servico, { acao: "capturar_tela" });
    expect(r).toMatchObject({ mimeType: "image/jpeg", largura: 1280, altura: 720 });
    expect(r.escala).toBeCloseTo(2.25);
    expect(Buffer.from(r.imagemBase64, "base64").toString()).toBe("jpeg");
  });

  it("lista janelas com o app", async () => {
    const { servico } = montar();
    const r = await executar(servico, { acao: "listar_janelas" });
    expect(r.janelas).toEqual([
      { titulo: "Documento - Bloco de Notas", app: "Bloco de Notas" },
      { titulo: "Google - Chrome", app: "Chrome" },
    ]);
  });

  it("move o mouse sem pedir aprovação, multiplicando pela escala", async () => {
    const { servico, nut, janelas } = montar();
    await executar(servico, { acao: "capturar_tela" });
    await executar(servico, { acao: "mover_mouse", x: 100, y: 40 });
    const ponto = nut.mouse.setPosition.mock.calls[0][0];
    expect([ponto.x, ponto.y]).toEqual([225, 90]);
    expect(janelas.some((j) => j.loadFile.mock.calls.length > 0)).toBe(false);
  });

  it("clicar em app não liberado pede aprovação; permitir clica", async () => {
    const { servico, nut, janelas } = montar({ resposta: "permitir" });
    await executar(servico, { acao: "clicar", x: 10, y: 10, botao: "direito", duplo: true });
    expect(janelas.some((j) => j.loadFile.mock.calls.length > 0)).toBe(true);
    expect(nut.mouse.doubleClick).toHaveBeenCalledWith("R");
  });

  it("negar vira negado_pelo_usuario e não clica", async () => {
    const { servico, nut } = montar({ resposta: "negar" });
    expect(await codigoDoErro(executar(servico, { acao: "clicar", x: 1, y: 1 }))).toBe("negado_pelo_usuario");
    expect(nut.mouse.click).not.toHaveBeenCalled();
  });

  it("'Sempre neste app' libera o app e dispensa as próximas aprovações", async () => {
    const { servico, nut, janelas } = montar({ resposta: "sempre" });
    await executar(servico, { acao: "digitar", texto: "oi" });
    expect(servico.obterAppsLiberados()).toEqual(["bloco de notas"]);
    const abertas = janelas.filter((j) => j.loadFile.mock.calls.length > 0).length;
    await executar(servico, { acao: "tecla", teclas: ["control", "c"] });
    await executar(servico, { acao: "clicar", x: 1, y: 1 });
    expect(janelas.filter((j) => j.loadFile.mock.calls.length > 0).length).toBe(abertas);
    expect(nut.keyboard.type).toHaveBeenCalledWith("oi");
    expect(nut.keyboard.pressKey).toHaveBeenCalledWith("LC", "C");
    expect(nut.keyboard.releaseKey).toHaveBeenCalledWith("C", "LC");
  });

  it("persiste os apps liberados: carrega ao iniciar, grava no 'Sempre neste app' e ao remover", async () => {
    const gravar = vi.fn();
    const persistencia = { ler: () => ["Bloco de Notas ", "calc"], gravar };
    const { servico } = montar({ resposta: "sempre", persistencia });
    expect(servico.obterAppsLiberados()).toEqual(["bloco de notas", "calc"]);
    servico.definirAppsLiberados(["outro"]);
    expect(gravar).toHaveBeenLastCalledWith(["outro"]);
    await executar(servico, { acao: "digitar", texto: "oi" });
    expect(gravar).toHaveBeenLastCalledWith(["outro", "bloco de notas"]);
    expect(servico.removerAppLiberado("OUTRO")).toEqual(["bloco de notas"]);
    expect(gravar).toHaveBeenLastCalledWith(["bloco de notas"]);
  });

  it("falha ao ler ou gravar os apps liberados não derruba a ação", async () => {
    const registrar = vi.fn();
    const persistencia = {
      ler: () => {
        throw new Error("disco");
      },
      gravar: () => {
        throw new Error("sem permissão");
      },
    };
    const { servico, nut } = montar({ resposta: "sempre", persistencia, registrar });
    expect(servico.obterAppsLiberados()).toEqual([]);
    await executar(servico, { acao: "digitar", texto: "oi" });
    expect(nut.keyboard.type).toHaveBeenCalledWith("oi");
    expect(registrar).toHaveBeenCalledWith(expect.stringContaining("sem permissão"));
  });
  it("aprovação sem resposta em 60 s (aqui 50 ms) nega", async () => {
    const { servico, nut } = montar({ resposta: "nenhuma" });
    expect(await codigoDoErro(executar(servico, { acao: "digitar", texto: "x" }))).toBe("negado_pelo_usuario");
    expect(nut.keyboard.type).not.toHaveBeenCalled();
  });

  it("recurso desligado para o orquestrador responde 'desligado'", async () => {
    const { servico } = montar();
    servico.definirAtivoParaOrquestrador("o1", false);
    expect(servico.estaAtivo("o2")).toBe(true);
    expect(await codigoDoErro(executar(servico, { acao: "listar_janelas" }, { orquestradorId: "o1" }))).toBe("desligado");
  });

  it("Ctrl+Alt+Esc interrompe a aprovação pendente e bloqueia novas ações por 30 s", async () => {
    let agora = 1000;
    const { servico, atalhos } = montar({ resposta: "nenhuma", agora: () => agora, tempos: { aprovacaoMs: 5000, indicadorMs: 20, pausaAposAcaoMs: 0, bloqueioAposEmergenciaMs: 30_000 } });
    servico.registrarAtalho();
    const pendente = codigoDoErro(executar(servico, { acao: "digitar", texto: "x" }));
    await new Promise((r) => setTimeout(r, 10));
    atalhos["Control+Alt+Escape"]();
    expect(await pendente).toBe("interrompido");
    expect(await codigoDoErro(executar(servico, { acao: "listar_janelas" }))).toBe("interrompido");
    agora += 31_000;
    expect(await codigoDoErro(executar(servico, { acao: "listar_janelas" }))).toBeNull();
  });

  it("nut.js que não carrega responde 'indisponivel'", async () => {
    const { servico } = montar({ carregarNut: async () => { throw new Error("libnut ausente"); } });
    expect(await codigoDoErro(executar(servico, { acao: "listar_janelas" }))).toBe("indisponivel");
  });

  it("liga ao servidor: responde com o envelope do contrato e libera o atalho ao encerrar", async () => {
    const { servico, globalShortcut } = montar();
    const ouvintes = {};
    const filho = { on: (e, fn) => (ouvintes[e] = fn), once: vi.fn(), postMessage: vi.fn() };
    servico.ligarAoServidor(filho);
    expect(globalShortcut.register).toHaveBeenCalledWith("Control+Alt+Escape", expect.any(Function));
    ouvintes.message({ tipo: "computador:comando", id: "a", orquestradorId: "o1", comando: { acao: "listar_janelas" } });
    ouvintes.message({ tipo: "computador:comando", id: "b", orquestradorId: "o1", comando: { acao: "nada" } });
    await new Promise((r) => setTimeout(r, 20));
    const respostas = Object.fromEntries(filho.postMessage.mock.calls.map(([m]) => [m.id, m]));
    expect(respostas.a).toMatchObject({ tipo: "computador:resposta", ok: true, resultado: { janelas: expect.any(Array) } });
    expect(respostas.b).toMatchObject({ tipo: "computador:resposta", ok: false, erro: { codigo: "falha" } });
    servico.encerrar();
    expect(globalShortcut.unregister).toHaveBeenCalledWith("Control+Alt+Escape");
  });
});
