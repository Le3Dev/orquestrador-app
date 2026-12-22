"use strict";

import { describe, expect, it, vi } from "vitest";

const { criarComandoPorVoz, posicaoDoPainel, ATALHO_PADRAO, CANAL_COMECAR, CANAL_PARAR } = require("./comandoPorVoz");

const AREA = { x: 0, y: 0, width: 1920, height: 1040 };

function montar({ guardado = null, recusados = [], invalidos = [] } = {}) {
  const registrados = new Map();
  const globalShortcut = {
    register: vi.fn((acelerador, fn) => {
      if (invalidos.includes(acelerador)) throw new Error("invalid accelerator");
      if (recusados.includes(acelerador)) return false;
      registrados.set(acelerador, fn);
      return true;
    }),
    unregister: vi.fn((acelerador) => registrados.delete(acelerador)),
    isRegistered: vi.fn((acelerador) => registrados.has(acelerador)),
  };
  const janelas = [];
  class JanelaFalsa {
    constructor(opcoes) {
      this.opcoes = opcoes;
      this.visivel = false;
      this.destruida = false;
      this.limites = null;
      this.ouvintes = {};
      this.webContents = {
        enviados: [],
        send: vi.fn((canal) => this.webContents.enviados.push(canal)),
        setWindowOpenHandler: vi.fn(),
        on: vi.fn(),
      };
      this.loadURL = vi.fn(() => Promise.resolve());
      janelas.push(this);
    }
    setAlwaysOnTop() {}
    setBounds(limites) {
      this.limites = limites;
    }
    isVisible() {
      return this.visivel;
    }
    showInactive() {
      this.visivel = true;
    }
    hide() {
      this.visivel = false;
    }
    isDestroyed() {
      return this.destruida;
    }
    destroy() {
      this.destruida = true;
      (this.ouvintes.closed || []).forEach((fn) => fn());
    }
    on(evento, fn) {
      (this.ouvintes[evento] ||= []).push(fn);
    }
  }
  const arquivos = new Map(guardado ? [["voz.json", JSON.stringify({ atalho: guardado })]] : []);
  const fs = {
    readFileSync: vi.fn((caminho) => {
      if (!arquivos.has(caminho)) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      return arquivos.get(caminho);
    }),
    writeFileSync: vi.fn((caminho, conteudo) => arquivos.set(caminho, conteudo)),
  };
  const voz = criarComandoPorVoz({
    globalShortcut,
    BrowserWindow: JanelaFalsa,
    screen: { getPrimaryDisplay: () => ({ workArea: AREA }) },
    fs,
    arquivoDaConfiguracao: "voz.json",
    preload: "preload.js",
    urlDoPainel: () => "http://127.0.0.1:1/?tela=voz",
  });
  return { voz, registrados, globalShortcut, janelas, arquivos };
}

describe("comandoPorVoz", () => {
  it("registra o atalho padrão (ou o guardado) ao iniciar", () => {
    const { voz, registrados } = montar();
    expect(voz.iniciar()).toBe(true);
    expect(registrados.has(ATALHO_PADRAO)).toBe(true);

    const guardado = montar({ guardado: "Alt+F9" });
    guardado.voz.iniciar();
    expect(guardado.voz.lerAtalho()).toBe("Alt+F9");
    expect(guardado.registrados.has("Alt+F9")).toBe(true);
  });

  it("alterna: 1º aperto abre o painel e começa; 2º para; depois do silêncio volta a começar", () => {
    const { voz, registrados, janelas } = montar();
    voz.iniciar();
    const apertar = registrados.get(ATALHO_PADRAO);

    apertar();
    expect(janelas).toHaveLength(1);
    const [janela] = janelas;
    expect(janela.visivel).toBe(true);
    expect(janela.loadURL).toHaveBeenCalledWith("http://127.0.0.1:1/?tela=voz");
    expect(janela.webContents.enviados).toEqual([CANAL_COMECAR]);
    expect(voz.ouvindo()).toBe(true);

    apertar();
    expect(janela.webContents.enviados).toEqual([CANAL_COMECAR, CANAL_PARAR]);
    expect(voz.ouvindo()).toBe(false);

    apertar();
    voz.informarParou();
    apertar();
    expect(janela.webContents.enviados).toEqual([CANAL_COMECAR, CANAL_PARAR, CANAL_COMECAR, CANAL_COMECAR]);
    expect(janelas).toHaveLength(1);
  });

  it("cria a janela pequena, sem moldura, no topo, centralizada embaixo da tela principal", () => {
    const { voz, janelas } = montar();
    voz.alternar();
    const [janela] = janelas;
    expect(janela.opcoes).toMatchObject({
      width: 380,
      height: 180,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      show: false,
      webPreferences: { preload: "preload.js", contextIsolation: true, sandbox: true },
    });
    expect(janela.limites).toEqual({ x: 770, y: 836, width: 380, height: 180 });
    expect(posicaoDoPainel({ x: 1920, y: 0, width: 1280, height: 680 })).toEqual({ x: 2370, y: 476, width: 380, height: 180 });
    expect(voz.ehDoPainel(janela.webContents)).toBe(true);
    expect(voz.ehDoPainel({})).toBe(false);
  });

  it("fechar esconde o painel e o próximo aperto começa de novo; janela destruída é recriada", () => {
    const { voz, janelas } = montar();
    voz.alternar();
    voz.fechar();
    expect(janelas[0].visivel).toBe(false);
    expect(voz.ouvindo()).toBe(false);
    voz.alternar();
    expect(janelas[0].webContents.enviados).toEqual([CANAL_COMECAR, CANAL_COMECAR]);

    janelas[0].destroy();
    voz.alternar();
    expect(janelas).toHaveLength(2);
  });

  it("troca o atalho: registra o novo, solta o antigo e guarda", () => {
    const { voz, registrados, arquivos } = montar();
    voz.iniciar();
    expect(voz.definirAtalho("Alt+Shift+V")).toEqual({ ok: true });
    expect(registrados.has("Alt+Shift+V")).toBe(true);
    expect(registrados.has(ATALHO_PADRAO)).toBe(false);
    expect(JSON.parse(arquivos.get("voz.json"))).toEqual({ atalho: "Alt+Shift+V" });
    expect(voz.lerAtalho()).toBe("Alt+Shift+V");
  });

  it("recusa atalho vazio, inválido, em uso pelo app ou por outro app, sem perder o atual", () => {
    const { voz, registrados } = montar({ recusados: ["Ctrl+F1"], invalidos: ["Bobagem+"] });
    voz.iniciar();
    registrados.set("CommandOrControl+\\", () => undefined); // do modo invisível
    expect(voz.definirAtalho("  ").ok).toBe(false);
    expect(voz.definirAtalho("Bobagem+")).toEqual({ ok: false, erro: "Atalho inválido ou já usado por outro app." });
    expect(voz.definirAtalho("Ctrl+F1")).toEqual({ ok: false, erro: "Atalho inválido ou já usado por outro app." });
    expect(voz.definirAtalho("CommandOrControl+\\")).toEqual({ ok: false, erro: "Esse atalho já é usado pelo app." });
    expect(voz.lerAtalho()).toBe(ATALHO_PADRAO);
    expect(registrados.has(ATALHO_PADRAO)).toBe(true);
  });

  it("cede o atalho ao modo invisível enquanto ele está ligado e retoma depois", () => {
    const { voz, registrados } = montar();
    voz.iniciar();
    expect(voz.suspenderSeConflitar(["Alt+X"])).toBe(false);
    expect(voz.suspenderSeConflitar([ATALHO_PADRAO])).toBe(true);
    expect(registrados.has(ATALHO_PADRAO)).toBe(false);
    voz.retomar();
    expect(registrados.has(ATALHO_PADRAO)).toBe(true);
  });

  it("encerrar solta o atalho e destrói o painel", () => {
    const { voz, registrados, janelas } = montar();
    voz.iniciar();
    voz.alternar();
    voz.encerrar();
    expect(registrados.size).toBe(0);
    expect(janelas[0].destruida).toBe(true);
  });
});
