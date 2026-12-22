"use strict";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  criarControleDoComputador,
  resolverCombinacao,
  ErroDoComputador,
  ATALHO_DE_PARADA,
  TEMPO_DA_FAIXA_MS,
  TEXTO_DA_FAIXA,
  TEXTOS_DA_FAIXA,
  TEXTO_DA_GRAVACAO,
  MENSAGEM_FORA_DO_WINDOWS,
  MENSAGEM_PROPRIO_APP,
} = require("./controleDoComputador");

const Key = new Proxy({}, { get: (_, nome) => (typeof nome === "string" ? `K:${nome}` : undefined) });
const Button = { LEFT: "B:LEFT", RIGHT: "B:RIGHT", MIDDLE: "B:MIDDLE" };
class Point {
  constructor(x, y) {
    this.x = x;
    this.y = y;
  }
}

function criarNut() {
  const chamadas = [];
  const reg = (nome) => vi.fn(async (...a) => void chamadas.push([nome, ...a]));
  return {
    chamadas,
    Key,
    Button,
    Point,
    mouse: {
      config: {},
      setPosition: reg("setPosition"),
      click: reg("click"),
      pressButton: reg("pressButton"),
      releaseButton: reg("releaseButton"),
      scrollUp: reg("scrollUp"),
      scrollDown: reg("scrollDown"),
      scrollLeft: reg("scrollLeft"),
      scrollRight: reg("scrollRight"),
    },
    keyboard: { config: {}, type: reg("type"), pressKey: reg("pressKey"), releaseKey: reg("releaseKey") },
  };
}

class JanelaFalsa {
  static todas = [];
  constructor(opcoes) {
    this.opcoes = opcoes;
    this.protecao = [];
    this.visivel = false;
    this.destruida = false;
    this.urls = [];
    this.webContents = { session: { setDisplayMediaRequestHandler: vi.fn() }, executeJavaScript: vi.fn(async () => "") };
    JanelaFalsa.todas.push(this);
  }
  setAlwaysOnTop() {}
  setIgnoreMouseEvents() {}
  setContentProtection(v) {
    this.protecao.push(v);
  }
  setBounds() {}
  async loadFile() {}
  async loadURL(u) {
    this.urls.push(decodeURIComponent(u));
  }
  showInactive() {
    this.visivel = true;
  }
  hide() {
    this.visivel = false;
  }
  destroy() {
    this.destruida = true;
  }
  isDestroyed() {
    return this.destruida;
  }
}

function proprio({ foco = false, visivel = true, bounds = { x: 100, y: 100, width: 200, height: 200 } } = {}) {
  return {
    isVisible: () => visivel,
    isFocused: () => foco,
    isMinimized: () => false,
    isDestroyed: () => false,
    getBounds: () => bounds,
    setContentProtection: vi.fn(),
  };
}

function montar(extra = {}) {
  JanelaFalsa.todas = [];
  const nut = criarNut();
  const display = { id: 7, scaleFactor: 1.5, size: { width: 2560, height: 1440 }, bounds: { x: 0, y: 0, width: 1707, height: 960 } };
  const atalhos = new Map();
  const globalShortcut = {
    register: vi.fn((a, f) => {
      atalhos.set(a, f);
      return true;
    }),
    unregister: vi.fn((a) => atalhos.delete(a)),
  };
  const ps = vi.fn(async () => "{}");
  const thumbnail = { isEmpty: () => false, getSize: () => ({ width: 1280, height: 720 }), toPNG: () => Buffer.from("PNG") };
  const desktopCapturer = { getSources: vi.fn(async () => [{ display_id: "7", thumbnail }]) };
  const mensagens = [];
  const filho = { postMessage: vi.fn((m) => mensagens.push(m)), on: vi.fn(), once: vi.fn() };
  const deps = {
    plataforma: "win32",
    screen: { getPrimaryDisplay: () => display },
    desktopCapturer,
    globalShortcut,
    BrowserWindow: JanelaFalsa,
    carregarNut: () => nut,
    executarPowerShell: ps,
    fs: { mkdirSync: vi.fn(), openSync: vi.fn(() => 5), writeFileSync: vi.fn(), writeSync: vi.fn(), closeSync: vi.fn() },
    path: { join: (...p) => p.join("\\") },
    pastaDeVideos: () => "C:\\Videos\\Go subagents",
    janelasDoApp: () => [],
    deveFicarProtegida: () => false,
    pidDoApp: 4242,
    nomesDoApp: ["go subagents"],
    agora: () => new Date(2026, 11, 20, 9, 5, 7),
    esperar: async () => {},
    ...extra,
  };
  const controle = criarControleDoComputador(deps);
  controle.ligarAoServidor(filho);
  return { controle, nut, ps, atalhos, globalShortcut, desktopCapturer, filho, mensagens, deps, display };
}

const cmd = (controle, comando, orquestradorId = "orq-1", sinal) => controle.executarComando({ orquestradorId, comando, sinal });

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("resolverCombinacao", () => {
  it("traduz modificadores, letras, números e F", () => {
    expect(resolverCombinacao("Ctrl+Shift+S")).toEqual(["LeftControl", "LeftShift", "S"]);
    expect(resolverCombinacao("win")).toEqual(["LeftSuper"]);
    expect(resolverCombinacao("alt+tab")).toEqual(["LeftAlt", "Tab"]);
    expect(resolverCombinacao("ctrl+1")).toEqual(["LeftControl", "Num1"]);
    expect(resolverCombinacao("f11")).toEqual(["F11"]);
    expect(resolverCombinacao("enter")).toEqual(["Enter"]);
  });
  it("recusa tecla desconhecida e combinação vazia", () => {
    expect(() => resolverCombinacao("ctrl+banana")).toThrow(/desconhecida/);
    expect(() => resolverCombinacao("")).toThrow();
  });
});

describe("fora do Windows e do Mac", () => {
  it("todo comando responde o erro fixo", async () => {
    const { controle } = montar({ plataforma: "linux" });
    await expect(cmd(controle, { acao: "capturar" })).rejects.toThrow(MENSAGEM_FORA_DO_WINDOWS);
    await expect(cmd(controle, { acao: "mover", x: 1, y: 1 })).rejects.toThrow(MENSAGEM_FORA_DO_WINDOWS);
  });
});

describe("coordenadas", () => {
  it("converte do espaço da imagem (1280) para pixels físicos (scaleFactor 1.5, 2560x1440 DIP -> 3840x2160)", async () => {
    const { controle, nut } = montar();
    // fator = 3840 / 1280 = 3
    await cmd(controle, { acao: "mover", x: 100, y: 50 });
    expect(nut.mouse.setPosition.mock.calls[0][0]).toEqual({ x: 300, y: 150 });
  });
  it("sem redução quando a tela já cabe em 1280", async () => {
    const { controle, nut, display } = montar();
    display.size = { width: 1024, height: 768 };
    display.scaleFactor = 1;
    await cmd(controle, { acao: "mover", x: 10, y: 20 });
    expect(nut.mouse.setPosition.mock.calls[0][0]).toEqual({ x: 10, y: 20 });
  });
  it("recusa ponto fora da imagem", async () => {
    const { controle } = montar();
    await expect(cmd(controle, { acao: "mover", x: 5000, y: 1 })).rejects.toThrow(/fora da imagem/);
  });
});

describe("despacho das ações", () => {
  it("clicar: botão e duplo clique", async () => {
    const { controle, nut } = montar();
    await cmd(controle, { acao: "clicar", x: 10, y: 10, botao: "direito", cliques: 2 });
    expect(nut.mouse.click.mock.calls.map((c) => c[0])).toEqual([Button.RIGHT, Button.RIGHT]);
    await cmd(controle, { acao: "clicar", x: 10, y: 10 });
    expect(nut.mouse.click.mock.calls.at(-1)[0]).toBe(Button.LEFT);
  });
  it("arrastar: pressiona, move, solta", async () => {
    const { controle, nut } = montar();
    await cmd(controle, { acao: "arrastar", de: { x: 1, y: 1 }, para: { x: 2, y: 2 } });
    expect(nut.chamadas.map((c) => c[0])).toEqual(["setPosition", "pressButton", "setPosition", "releaseButton"]);
    expect(nut.chamadas[2][1]).toEqual({ x: 6, y: 6 });
  });
  it("rolar: cada direção", async () => {
    const { controle, nut } = montar();
    await cmd(controle, { acao: "rolar", x: 5, y: 5, direcao: "baixo", quantidade: 3 });
    await cmd(controle, { acao: "rolar", x: 5, y: 5, direcao: "esquerda", quantidade: 2 });
    expect(nut.mouse.scrollDown).toHaveBeenCalledWith(3);
    expect(nut.mouse.scrollLeft).toHaveBeenCalledWith(2);
  });
  it("digitar e tecla", async () => {
    const { controle, nut } = montar();
    await cmd(controle, { acao: "digitar", texto: "olá" });
    expect(nut.keyboard.type).toHaveBeenCalledWith("olá");
    await cmd(controle, { acao: "tecla", combinacao: "ctrl+s" });
    expect(nut.keyboard.pressKey).toHaveBeenCalledWith("K:LeftControl", "K:S");
    expect(nut.keyboard.releaseKey).toHaveBeenCalledWith("K:S", "K:LeftControl");
  });
  it("capturar devolve png, tamanho e app em primeiro plano", async () => {
    const { controle, ps, desktopCapturer } = montar();
    ps.mockResolvedValueOnce('{"hwnd":1,"pid":9,"app":"notepad","titulo":"a.txt"}');
    const r = await cmd(controle, { acao: "capturar" });
    expect(r).toEqual({ imagemPngBase64: Buffer.from("PNG").toString("base64"), largura: 1280, altura: 720, app: "notepad", titulo: "a.txt" });
    expect(desktopCapturer.getSources.mock.calls[0][0].thumbnailSize).toEqual({ width: 1280, height: 720 });
  });
  it("capturar protege as janelas do app e restaura depois", async () => {
    const janela = proprio();
    const { controle } = montar({ janelasDoApp: () => [janela], deveFicarProtegida: () => true });
    await cmd(controle, { acao: "capturar" });
    expect(janela.setContentProtection.mock.calls.map((c) => c[0])).toEqual([true, true]);
    const outra = proprio();
    const m = montar({ janelasDoApp: () => [outra] });
    await cmd(m.controle, { acao: "capturar" });
    expect(outra.setContentProtection.mock.calls.map((c) => c[0])).toEqual([true, false]);
  });
  it("appNoPonto converte para físico; appEmPrimeiroPlano; listarJanelas", async () => {
    const { controle, ps } = montar();
    ps.mockResolvedValueOnce('{"pid":1,"app":"chrome","titulo":"Google"}');
    expect(await cmd(controle, { acao: "appNoPonto", x: 10, y: 10 })).toEqual({ app: "chrome", titulo: "Google" });
    expect(ps.mock.calls[0][0]).toContain("Todas($false, 30, 30, $true)");
    ps.mockResolvedValueOnce('{"app":"explorer","titulo":"Pasta"}');
    expect(await cmd(controle, { acao: "appEmPrimeiroPlano" })).toEqual({ app: "explorer", titulo: "Pasta" });
    ps.mockResolvedValueOnce('[{"app":"a","titulo":"1","hwnd":1,"pid":2},{"app":"b","titulo":"2"}]');
    expect(await cmd(controle, { acao: "listarJanelas" })).toEqual({ janelas: [{ app: "a", titulo: "1" }, { app: "b", titulo: "2" }] });
  });
  it("focarApp: sucesso, não achou e normaliza .exe", async () => {
    const { controle, ps } = montar();
    ps.mockResolvedValueOnce('{"achou":true,"ok":true,"pid":9}');
    await expect(cmd(controle, { acao: "focarApp", app: "Notepad.exe" })).resolves.toEqual({});
    expect(ps.mock.calls[0][1]).toEqual({ GO_APP: "notepad" });
    ps.mockResolvedValueOnce('{"achou":false}');
    await expect(cmd(controle, { acao: "focarApp", app: "nada" })).rejects.toThrow(/Não achei/);
  });
  it("comando desconhecido ou inválido", async () => {
    const { controle } = montar();
    await expect(cmd(controle, { acao: "explodir" })).rejects.toThrow(/desconhecido/);
    await expect(cmd(controle, { acao: "clicar", x: 1 })).rejects.toThrow(/x e y/);
  });
});

describe("próprio app", () => {
  it("recusa teclado quando uma janela do app está em foco", async () => {
    const { controle, nut } = montar({ janelasDoApp: () => [proprio({ foco: true })] });
    await expect(cmd(controle, { acao: "digitar", texto: "x" })).rejects.toThrow(MENSAGEM_PROPRIO_APP);
    expect(nut.keyboard.type).not.toHaveBeenCalled();
  });
  it("recusa clique sobre janela do app (confirmado pelo pid) e deixa passar se outra janela cobre", async () => {
    const { controle, nut, ps } = montar({ janelasDoApp: () => [proprio({ bounds: { x: 0, y: 0, width: 2000, height: 2000 } })] });
    ps.mockResolvedValueOnce('{"pid":4242,"app":"go subagents","titulo":"x"}');
    await expect(cmd(controle, { acao: "clicar", x: 10, y: 10 })).rejects.toThrow(MENSAGEM_PROPRIO_APP);
    expect(nut.mouse.click).not.toHaveBeenCalled();
    ps.mockResolvedValueOnce('{"pid":1,"app":"chrome","titulo":"x"}');
    await expect(cmd(controle, { acao: "clicar", x: 10, y: 10 })).resolves.toEqual({});
  });
  it("recusa focarApp do próprio app", async () => {
    const { controle } = montar();
    await expect(cmd(controle, { acao: "focarApp", app: "Go subagents" })).rejects.toThrow(MENSAGEM_PROPRIO_APP);
  });
});

describe("faixa de aviso e atalho de parada", () => {
  it("aparece no primeiro comando de entrada, registra o atalho e some após 15 s", async () => {
    const { controle, globalShortcut } = montar();
    expect(globalShortcut.register).not.toHaveBeenCalled();
    await cmd(controle, { acao: "mover", x: 1, y: 1 });
    const faixa = controle.janelaDaFaixa();
    expect(faixa.visivel).toBe(true);
    expect(faixa.opcoes.focusable).toBe(false);
    expect(faixa.protecao).toContain(true);
    expect(faixa.urls[0]).toContain(TEXTO_DA_FAIXA);
    expect(globalShortcut.register).toHaveBeenCalledWith(ATALHO_DE_PARADA, expect.any(Function));

    await vi.advanceTimersByTimeAsync(TEMPO_DA_FAIXA_MS - 1000);
    await cmd(controle, { acao: "mover", x: 2, y: 2 }); // reinicia a contagem
    await vi.advanceTimersByTimeAsync(TEMPO_DA_FAIXA_MS - 1000);
    expect(faixa.visivel).toBe(true);
    await vi.advanceTimersByTimeAsync(1500);
    expect(faixa.visivel).toBe(false);
    expect(globalShortcut.unregister).toHaveBeenCalledWith(ATALHO_DE_PARADA);
  });
  it("comandos de leitura não mostram faixa nem registram o atalho", async () => {
    const { controle, globalShortcut } = montar();
    await cmd(controle, { acao: "capturar" });
    expect(controle.janelaDaFaixa()).toBeNull();
    expect(globalShortcut.register).not.toHaveBeenCalled();
  });
  it("não executa se o atalho não puder ser registrado", async () => {
    const { controle, nut, globalShortcut } = montar();
    globalShortcut.register.mockReturnValue(false);
    await expect(cmd(controle, { acao: "mover", x: 1, y: 1 })).rejects.toThrow(/atalho de parada/);
    expect(nut.mouse.setPosition).not.toHaveBeenCalled();
  });
  it("Ctrl+Alt+Esc envia computador:parar, cancela pendentes, solta botões e some a faixa", async () => {
    const { controle, nut, atalhos, mensagens } = montar();
    // um arrastar travado no meio (botão pressionado) e outro comando na fila
    let liberar;
    nut.mouse.setPosition.mockImplementation(
      (p) => (p.x === 6 ? new Promise((r) => (liberar = r)) : Promise.resolve()),
    );
    const preso = cmd(controle, { acao: "arrastar", de: { x: 1, y: 1 }, para: { x: 2, y: 2 } }, "orq-9");
    const pendente = cmd(controle, { acao: "mover", x: 3, y: 3 }, "orq-9");
    const resultadoPendente = pendente.then(
      () => "ok",
      (e) => e.motivo,
    );
    await vi.advanceTimersByTimeAsync(0);
    nut.mouse.releaseButton.mockClear();
    atalhos.get(ATALHO_DE_PARADA)();
    expect(mensagens).toContainEqual({ tipo: "computador:parar", orquestradorId: "orq-9" });
    await vi.advanceTimersByTimeAsync(0);
    expect(nut.mouse.releaseButton).toHaveBeenCalledWith(Button.LEFT);
    liberar?.();
    await preso.catch(() => {});
    expect(await resultadoPendente).toBe("cancelado");
    await vi.advanceTimersByTimeAsync(0);
    expect(controle.janelaDaFaixa().visivel).toBe(false);
  });
  it("a parada usa o último orquestrador que comandou", async () => {
    const { controle, atalhos, mensagens } = montar();
    await cmd(controle, { acao: "mover", x: 1, y: 1 }, "orq-A");
    await cmd(controle, { acao: "mover", x: 1, y: 1 }, "orq-B");
    atalhos.get(ATALHO_DE_PARADA)();
    expect(mensagens.at(-1)).toEqual({ tipo: "computador:parar", orquestradorId: "orq-B" });
  });
});

describe("gravação", () => {
  it("iniciar mostra a faixa de gravação; parar grava o arquivo e devolve o caminho", async () => {
    const { controle, deps, globalShortcut } = montar();
    await expect(cmd(controle, { acao: "gravar", operacao: "parar" })).rejects.toThrow(/Não há gravação/);
    await expect(cmd(controle, { acao: "gravar", operacao: "iniciar" })).resolves.toEqual({});
    expect(deps.fs.mkdirSync).toHaveBeenCalledWith("C:\\Videos\\Go subagents", { recursive: true });
    expect(controle.janelaDaFaixa().urls.at(-1)).toContain(TEXTO_DA_GRAVACAO);
    expect(globalShortcut.register).toHaveBeenCalled();
    // a gravação não some sozinha com o tempo
    await vi.advanceTimersByTimeAsync(60_000);
    expect(controle.janelaDaFaixa().visivel).toBe(true);
    await expect(cmd(controle, { acao: "gravar", operacao: "iniciar" })).rejects.toThrow(/Já existe/);
    const r = await cmd(controle, { acao: "gravar", operacao: "parar" });
    expect(r).toEqual({ caminho: "C:\\Videos\\Go subagents\\gravacao-2026-12-20-090507.webm" });
    expect(controle.janelaDaFaixa().visivel).toBe(false);
    expect(globalShortcut.unregister).toHaveBeenCalled();
  });
});

describe("protocolo com o servidor", () => {
  it("responde ok/erro no envelope do navegador, com o tipo computador:resposta", async () => {
    const { controle, filho } = montar();
    const aoReceber = filho.on.mock.calls.find((c) => c[0] === "message")[1];
    aoReceber({ tipo: "computador:comando", id: "1", orquestradorId: "o", comando: { acao: "mover", x: 1, y: 1 } });
    aoReceber({ tipo: "computador:comando", id: "2", orquestradorId: "o", comando: { acao: "xx" } });
    await vi.advanceTimersByTimeAsync(0);
    expect(filho.postMessage).toHaveBeenCalledWith({ tipo: "computador:resposta", id: "1", ok: true, resultado: {} });
    expect(filho.postMessage).toHaveBeenCalledWith({
      tipo: "computador:resposta",
      id: "2",
      ok: false,
      erro: { motivo: "comando_invalido", mensagem: "Comando do computador desconhecido." },
    });
    expect(controle).toBeTruthy();
    expect(new ErroDoComputador("a", "b").motivo).toBe("a");
  });
});

describe("abrirApp, idioma da faixa e janelas", () => {
  const claude = { hwnd: 1, pid: 9, app: "claude", titulo: "Claude" };
  const bloco = { hwnd: 5, pid: 77, app: "notepad", titulo: "Sem titulo - Notepad" };
  it("abrirApp abre, espera a janela e traz para frente", async () => {
    const { controle, ps, globalShortcut } = montar();
    const saidas = [JSON.stringify([claude]), "{}", JSON.stringify([claude]), JSON.stringify([claude, bloco]), '{"achou":true,"ok":true,"pid":77}'];
    ps.mockImplementation(async () => saidas.shift() ?? "{}");
    const r = await cmd(controle, { acao: "abrirApp", app: "Notepad" });
    expect(r).toEqual({ app: "notepad", titulo: "Sem titulo - Notepad" });
    expect(ps.mock.calls[1][0]).toContain("Start-Process");
    expect(ps.mock.calls[1][1]).toEqual({ GO_APP: "notepad" });
    expect(ps.mock.calls.at(-1)[1]).toEqual({ GO_APP: "notepad" });
    expect(globalShortcut.register).toHaveBeenCalled();
    expect(controle.janelaDaFaixa().visivel).toBe(true);
  });
  it("abrirApp rejeita nomes perigosos e devolve nao_encontrado se nada abrir", async () => {
    const { controle } = montar();
    for (const app of ["calc; rm -rf", "a&b", "", "x".repeat(61), "..\\evil"]) {
      await expect(cmd(controle, { acao: "abrirApp", app })).rejects.toMatchObject({ motivo: "comando_invalido" });
    }
    const m = montar({ esperar: async () => void vi.advanceTimersByTime(3000) });
    m.ps.mockImplementation(async () => "[]");
    await expect(cmd(m.controle, { acao: "abrirApp", app: "naoexiste" })).rejects.toMatchObject({ motivo: "nao_encontrado" });
  });
  it("a faixa segue o idioma do app", async () => {
    const { controle } = montar({ idioma: () => "en" });
    await cmd(controle, { acao: "mover", x: 1, y: 1 });
    expect(controle.janelaDaFaixa().urls[0]).toContain("Agent controlling your computer \u00b7 Ctrl+Alt+Esc to stop");
    expect(TEXTOS_DA_FAIXA.en.gravacao).toBe("Recording the screen \u00b7 Ctrl+Alt+Esc to stop");
    const g = montar({ idioma: () => "en" });
    await cmd(g.controle, { acao: "gravar", operacao: "iniciar" });
    expect(g.controle.janelaDaFaixa().urls.at(-1)).toContain("Recording the screen");
  });
  it("a faixa some 15 s depois do ultimo comando de entrada e na hora com Ctrl+Alt+Esc", async () => {
    const { controle, atalhos } = montar();
    await cmd(controle, { acao: "mover", x: 1, y: 1 });
    const faixa = controle.janelaDaFaixa();
    await vi.advanceTimersByTimeAsync(14_999);
    expect(faixa.visivel).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(faixa.visivel).toBe(false);
    await cmd(controle, { acao: "mover", x: 2, y: 2 });
    expect(faixa.visivel).toBe(true);
    atalhos.get(ATALHO_DE_PARADA)();
    await vi.advanceTimersByTimeAsync(0);
    expect(faixa.visivel).toBe(false);
  });
  it("o script de janelas resolve apps empacotados, ignora cloaked e inclui minimizadas", async () => {
    const { controle, ps } = montar();
    ps.mockImplementation(async () => "[]");
    await cmd(controle, { acao: "listarJanelas" });
    const script = ps.mock.calls[0][0];
    expect(script).toContain("ApplicationFrameHost");
    expect(script).toContain("EnumChildWindows");
    expect(script).toContain("DwmGetWindowAttribute(h, 14");
    expect(script).not.toMatch(/\(ex & 0x80\) != 0 \|\| IsIconic/);
  });
});
describe("SistemaDoComputador", () => {
  const { criarSistemaDoComputador } = require("./computador/sistemaDoComputador");

  function sistemaFalso(extra = {}) {
    return {
      disponivel: true,
      nome: "windows",
      atalhoDeParada: "Control+Alt+Escape",
      textoDoAtalho: "Ctrl+Alt+Esc",
      appEmPrimeiroPlano: vi.fn(async () => ({ pid: 77, app: "notepad", titulo: "Bloco" })),
      listarJanelas: vi.fn(async () => []),
      appNoPonto: vi.fn(async () => ({ pid: 77, app: "notepad", titulo: "Bloco" })),
      focarApp: vi.fn(async () => ({ pid: 77, ok: true })),
      abrirApp: vi.fn(async (app) => ({ pid: 77, app, titulo: "" })),
      lerJanela: vi.fn(async () => ({
        janela: { pid: 77, app: "notepad", titulo: "Bloco" },
        elementos: [
          { ref: 0, papel: "botao", nome: "Salvar", habilitado: true, retangulo: { x: 300, y: 600, largura: 90, altura: 30 } },
          { ref: 1, papel: "campo", nome: "Texto", valor: "oi", habilitado: true, retangulo: { x: 240, y: 240, largura: 60, altura: 60 } },
        ],
      })),
      acionar: vi.fn(async ({ ref, acao }) => ({ ok: true, descricao: `${acao} ${ref}` })),
      verificarPermissoes: vi.fn(async () => ({ ok: true, faltando: [] })),
      ...extra,
    };
  }

  it("a fábrica escolhe a implementação pela plataforma", async () => {
    const ps = vi.fn(async () => "{}");
    const win = criarSistemaDoComputador({ plataforma: "win32", executarPowerShell: ps });
    expect([win.nome, win.disponivel, win.atalhoDeParada, win.textoDoAtalho]).toEqual(["windows", true, ATALHO_DE_PARADA, "Ctrl+Alt+Esc"]);
    await expect(win.verificarPermissoes()).resolves.toEqual({ ok: true, faltando: [] });
    await expect(win.lerJanela({})).rejects.toMatchObject({ motivo: "nao_suportado" });
    const mac = criarSistemaDoComputador({ plataforma: "darwin" });
    expect([mac.nome, mac.disponivel, mac.textoDoAtalho]).toEqual(["mac", true, "Ctrl+Option+Esc"]);
    expect(criarSistemaDoComputador({ plataforma: "linux" }).disponivel).toBe(false);
  });

  it("sistema indisponível responde indisponivel em todo comando", async () => {
    const { controle } = montar({ sistema: sistemaFalso({ disponivel: false }) });
    await expect(cmd(controle, { acao: "lerJanela" })).rejects.toMatchObject({ motivo: "indisponivel", message: MENSAGEM_FORA_DO_WINDOWS });
    await expect(cmd(controle, { acao: "sequencia", passos: [{ acao: "mover", x: 1, y: 1 }] })).rejects.toMatchObject({ motivo: "indisponivel" });
  });

  it("permissões faltando -> sem_permissao com a lista; depois de concedidas, segue", async () => {
    const sistema = sistemaFalso({ verificarPermissoes: vi.fn(async () => ({ ok: false, faltando: ["Acessibilidade", "Gravação da Tela"] })) });
    const { controle } = montar({ sistema });
    const erro = await cmd(controle, { acao: "listarJanelas" }).catch((e) => e);
    expect(erro).toMatchObject({ motivo: "sem_permissao" });
    expect(erro.message).toContain("Acessibilidade, Gravação da Tela");
    sistema.verificarPermissoes.mockResolvedValue({ ok: true, faltando: [] });
    await expect(cmd(controle, { acao: "listarJanelas" })).resolves.toEqual({ janelas: [] });
    await cmd(controle, { acao: "listarJanelas" });
    expect(sistema.verificarPermissoes).toHaveBeenCalledTimes(2);
  });

  it("permissões faltando com mensagem do sistema -> repassa a mensagem", async () => {
    const mensagem = "Libere o Go subagents em Ajustes do Sistema > Privacidade > Acessibilidade.";
    const sistema = sistemaFalso({ verificarPermissoes: vi.fn(async () => ({ ok: false, faltando: ["Acessibilidade"], mensagem })) });
    const { controle } = montar({ sistema });
    await expect(cmd(controle, { acao: "listarJanelas" })).rejects.toMatchObject({ motivo: "sem_permissao", message: mensagem });
  });

  it("Mac com escala 2: o mouse recebe pontos (metade do físico), em todo setPosition", async () => {
    const telaRetina = { id: 7, scaleFactor: 2, size: { width: 1440, height: 900 }, bounds: { x: 0, y: 0, width: 1440, height: 900 } };
    const getDisplayNearestPoint = vi.fn(() => telaRetina);
    const { controle, nut } = montar({ plataforma: "darwin", sistema: sistemaFalso({ nome: "mac" }), screen: { getPrimaryDisplay: () => telaRetina, getDisplayNearestPoint } });
    // físico 2880x1800 -> imagem 1280x800, fator 2.25: (100,50) -> físico (225,113) -> pontos (113,57)
    await cmd(controle, { acao: "mover", x: 100, y: 50 });
    expect(nut.mouse.setPosition.mock.calls[0][0]).toEqual({ x: 113, y: 57 });
    expect(getDisplayNearestPoint).toHaveBeenCalledWith({ x: 113, y: 57 });
    await cmd(controle, { acao: "arrastar", de: { x: 0, y: 0 }, para: { x: 1280, y: 800 } });
    expect(nut.mouse.setPosition.mock.calls.slice(1).map((c) => c[0])).toEqual([
      { x: 0, y: 0 },
      { x: 1440, y: 900 },
    ]);
  });

  it("Windows com escala 2: o mouse continua recebendo pixels físicos", async () => {
    const tela = { id: 7, scaleFactor: 2, size: { width: 1440, height: 900 }, bounds: { x: 0, y: 0, width: 1440, height: 900 } };
    const getDisplayNearestPoint = vi.fn(() => tela);
    const { controle, nut } = montar({ sistema: sistemaFalso(), screen: { getPrimaryDisplay: () => tela, getDisplayNearestPoint } });
    await cmd(controle, { acao: "mover", x: 100, y: 50 });
    expect(nut.mouse.setPosition.mock.calls[0][0]).toEqual({ x: 225, y: 113 });
    expect(getDisplayNearestPoint).not.toHaveBeenCalled();
  });

  it("o atalho e o texto da faixa vêm do sistema", async () => {
    const { controle, atalhos } = montar({ sistema: sistemaFalso({ atalhoDeParada: "Control+Option+Escape", textoDoAtalho: "Ctrl+Option+Esc" }) });
    await cmd(controle, { acao: "mover", x: 1, y: 1 });
    expect(atalhos.has("Control+Option+Escape")).toBe(true);
    expect(JanelaFalsa.todas[0].urls.at(-1)).toContain("Ctrl+Option+Esc para parar");
  });

  it("lerJanela converte os retângulos para o espaço da imagem e dá o centro", async () => {
    const sistema = sistemaFalso();
    const { controle, atalhos } = montar({ sistema });
    const r = await cmd(controle, { acao: "lerJanela", app: "Notepad.exe" });
    expect(sistema.lerJanela).toHaveBeenCalledWith({ app: "notepad" });
    expect(r.janela).toEqual({ app: "notepad", titulo: "Bloco" });
    // 3840x2160 físicos -> 1280x720 na imagem: fator 3
    expect(r.elementos[0]).toEqual({ ref: 0, papel: "botao", nome: "Salvar", habilitado: true, retangulo: { x: 100, y: 200, largura: 30, altura: 10 }, centro: { x: 115, y: 205 } });
    expect(r.elementos[1].valor).toBe("oi");
    expect(atalhos.size).toBe(0);
  });

  it("lerJanela recusa o próprio app", async () => {
    const sistema = sistemaFalso();
    const { controle } = montar({ sistema });
    await expect(cmd(controle, { acao: "lerJanela", app: "go subagents" })).rejects.toMatchObject({ motivo: "proprio_app" });
    sistema.lerJanela.mockResolvedValueOnce({ janela: { pid: 4242, app: "x", titulo: "" }, elementos: [] });
    await expect(cmd(controle, { acao: "lerJanela" })).rejects.toMatchObject({ motivo: "proprio_app" });
  });

  it("acionar: valida, exige leitura, recusa o próprio app e mostra a faixa", async () => {
    const sistema = sistemaFalso();
    const { controle, atalhos } = montar({ sistema, janelasDoApp: () => [proprio()] });
    await expect(cmd(controle, { acao: "acionar", ref: 0, operacao: "apagar" })).rejects.toMatchObject({ motivo: "comando_invalido" });
    await expect(cmd(controle, { acao: "acionar", ref: 0, operacao: "preencher" })).rejects.toMatchObject({ motivo: "comando_invalido" });
    await expect(cmd(controle, { acao: "acionar", ref: 0, operacao: "clicar" })).rejects.toThrow(/lerJanela/);
    await cmd(controle, { acao: "lerJanela" });
    // ref 0: centro físico (345, 615) fora da janela própria (150..450 físicos)
    await expect(cmd(controle, { acao: "acionar", ref: 0, operacao: "clicar" })).resolves.toEqual({ ok: true, descricao: "clicar 0" });
    expect(sistema.acionar).toHaveBeenCalledWith({ ref: 0, acao: "clicar" });
    expect(atalhos.has(ATALHO_DE_PARADA)).toBe(true);
    // ref 1: centro físico (270, 270) sobre a janela própria, confirmado pelo pid
    sistema.appNoPonto.mockResolvedValueOnce({ pid: 4242, app: "go subagents", titulo: "" });
    await expect(cmd(controle, { acao: "acionar", ref: 1, operacao: "preencher", texto: "a" })).rejects.toMatchObject({ motivo: "proprio_app" });
    expect(sistema.acionar).toHaveBeenCalledTimes(1);
    await cmd(controle, { acao: "acionar", ref: 1, operacao: "preencher", texto: "abc" });
    expect(sistema.acionar).toHaveBeenLastCalledWith({ ref: 1, acao: "preencher", texto: "abc" });
  });

  it("acionar sem padrão de acessibilidade: clica no centro ou foca e digita", async () => {
    const semPadrao = () => Promise.reject(new ErroDoComputador("sem_padrao", "Sem ação."));
    const sistema = sistemaFalso({ acionar: vi.fn(semPadrao) });
    const { controle, nut } = montar({ sistema });
    await cmd(controle, { acao: "lerJanela" });
    const r = await cmd(controle, { acao: "acionar", ref: 0, operacao: "clicar" });
    expect(r.descricao).toMatch(/centro do elemento 0/);
    // centro físico (345, 615) -> imagem (115, 205) -> físico de novo
    expect(nut.chamadas.map((c) => c[0])).toEqual(["setPosition", "click"]);
    expect(nut.chamadas[0][1]).toMatchObject({ x: 345, y: 615 });
    nut.chamadas.length = 0;
    await cmd(controle, { acao: "acionar", ref: 1, operacao: "preencher", texto: "abc" });
    expect(nut.chamadas.map((c) => c[0])).toEqual(["setPosition", "click", "pressKey", "releaseKey", "type"]);
    nut.chamadas.length = 0;
    await expect(cmd(controle, { acao: "acionar", ref: 0, operacao: "alternar" })).rejects.toMatchObject({ motivo: "sem_padrao" });
    sistema.acionar.mockRejectedValueOnce(new ErroDoComputador("ref_obsoleta", "Leia a janela de novo."));
    await expect(cmd(controle, { acao: "acionar", ref: 0, operacao: "clicar" })).rejects.toMatchObject({ motivo: "ref_obsoleta" });
    expect(nut.chamadas).toHaveLength(0);
  });

  it("acionar: Invoke recusado cai no clique físico; Invoke esgotado repassa a descrição honesta", async () => {
    const sistema = sistemaFalso();
    const { controle, nut } = montar({ sistema });
    await cmd(controle, { acao: "lerJanela" });
    sistema.acionar.mockRejectedValueOnce(new ErroDoComputador("sem_padrao", "O Invoke de «Salvar» falhou (Operation is not valid due to the current state)."));
    const r = await cmd(controle, { acao: "acionar", ref: 0, operacao: "clicar" });
    expect(r.descricao).toMatch(/centro do elemento 0/);
    expect(nut.chamadas.map((c) => c[0])).toEqual(["setPosition", "click"]);
    nut.chamadas.length = 0;
    const honesta = "Acionei «Salvar»; o app ainda não respondeu (talvez tenha aberto um diálogo). Leia a janela para conferir.";
    sistema.acionar.mockResolvedValueOnce({ ok: true, descricao: honesta });
    await expect(cmd(controle, { acao: "acionar", ref: 0, operacao: "clicar" })).resolves.toEqual({ ok: true, descricao: honesta });
    expect(nut.chamadas).toHaveLength(0);
  });

  it("tela bloqueada: recusa entrada, acionar, leitura e passos da sequência", async () => {
    const sistema = sistemaFalso({ telaBloqueada: vi.fn(async () => false) });
    const { controle, nut } = montar({ sistema });
    await cmd(controle, { acao: "lerJanela" });
    sistema.telaBloqueada.mockResolvedValue(true);
    const bloqueada = { motivo: "tela_bloqueada", message: "A tela do Windows está bloqueada: desbloqueie para o agente continuar." };
    for (const comando of [{ acao: "clicar", x: 1, y: 1 }, { acao: "digitar", texto: "x" }, { acao: "focarApp", app: "notepad" }, { acao: "acionar", ref: 0, operacao: "clicar" }, { acao: "lerJanela" }]) {
      await expect(cmd(controle, comando)).rejects.toMatchObject(bloqueada);
    }
    const r = await cmd(controle, { acao: "sequencia", passos: [{ acao: "mover", x: 1, y: 1 }] });
    expect(r).toEqual({ executados: 0, total: 1, erro: { passo: 1, ...{ motivo: bloqueada.motivo, mensagem: bloqueada.message } } });
    expect(nut.chamadas).toHaveLength(0);
    expect(sistema.acionar).not.toHaveBeenCalled();
    expect(sistema.focarApp).not.toHaveBeenCalled();
    // Checagem que falha não bloqueia.
    sistema.telaBloqueada.mockRejectedValue(new Error("caiu"));
    await expect(cmd(controle, { acao: "mover", x: 1, y: 1 })).resolves.toEqual({});
  });

  it("lerJanela que falha invalida as refs da leitura anterior", async () => {
    const sistema = sistemaFalso();
    const { controle } = montar({ sistema });
    await cmd(controle, { acao: "lerJanela" });
    sistema.lerJanela.mockRejectedValueOnce(new ErroDoComputador("falhou", "Não consegui ler a janela pela acessibilidade."));
    await expect(cmd(controle, { acao: "lerJanela" })).rejects.toMatchObject({ motivo: "falhou" });
    await expect(cmd(controle, { acao: "acionar", ref: 0, operacao: "clicar" })).rejects.toThrow(/lerJanela/);
    expect(sistema.acionar).not.toHaveBeenCalled();
  });

  it("encerrar libera o sistema (PowerShell persistente)", () => {
    const sistema = sistemaFalso({ encerrar: vi.fn() });
    const { controle } = montar({ sistema });
    controle.encerrar();
    expect(sistema.encerrar).toHaveBeenCalledTimes(1);
  });

  it("sequencia executa em ordem e para no primeiro erro", async () => {
    const sistema = sistemaFalso();
    const { controle, nut } = montar({ sistema });
    const ok = await cmd(controle, {
      acao: "sequencia",
      passos: [{ acao: "focarApp", app: "notepad" }, { acao: "clicar", x: 10, y: 10 }, { acao: "digitar", texto: "oi" }],
    });
    expect(ok).toEqual({ executados: 3, total: 3 });
    expect(sistema.focarApp).toHaveBeenCalledWith("notepad");
    expect(nut.chamadas.map((c) => c[0])).toEqual(["setPosition", "click", "type"]);
    sistema.focarApp.mockRejectedValueOnce(new ErroDoComputador("nao_encontrado", "Não achei."));
    nut.chamadas.length = 0;
    const r = await cmd(controle, { acao: "sequencia", passos: [{ acao: "mover", x: 1, y: 1 }, { acao: "focarApp", app: "x" }, { acao: "digitar", texto: "nao" }] });
    expect(r).toEqual({ executados: 1, total: 3, erro: { passo: 2, motivo: "nao_encontrado", mensagem: "Não achei." } });
    expect(nut.chamadas.map((c) => c[0])).toEqual(["setPosition"]);
  });

  it("sequencia recusa comandos proibidos, aninhados, vazia e com mais de 20 passos", async () => {
    const { controle, nut } = montar({ sistema: sistemaFalso() });
    const mover = { acao: "mover", x: 1, y: 1 };
    for (const passos of [[{ acao: "capturar" }], [{ acao: "gravar", operacao: "iniciar" }], [{ acao: "sequencia", passos: [mover] }], [], Array(21).fill(mover), [mover, { acao: "clicar" }]]) {
      await expect(cmd(controle, { acao: "sequencia", passos })).rejects.toMatchObject({ motivo: "comando_invalido" });
    }
    await expect(cmd(controle, { acao: "sequencia", passos: Array(20).fill(mover) })).resolves.toEqual({ executados: 20, total: 20 });
    expect(nut.chamadas).toHaveLength(20);
  });

  it("sequencia para com o sinal e com o atalho de parada", async () => {
    const ctl = new AbortController();
    const sistema = sistemaFalso({ focarApp: vi.fn(async () => (ctl.abort(), { pid: 77, ok: true })) });
    const { controle, nut, atalhos } = montar({ sistema });
    const r = await cmd(controle, { acao: "sequencia", passos: [{ acao: "focarApp", app: "a" }, { acao: "mover", x: 1, y: 1 }] }, "orq-1", ctl.signal);
    expect(r).toMatchObject({ executados: 1, total: 2, erro: { passo: 2, motivo: "cancelado" } });
    expect(nut.chamadas).toHaveLength(0);
    sistema.focarApp.mockImplementation(async () => (atalhos.get(ATALHO_DE_PARADA)(), { pid: 77, ok: true }));
    const r2 = await cmd(controle, { acao: "sequencia", passos: [{ acao: "mover", x: 1, y: 1 }, { acao: "focarApp", app: "a" }, { acao: "mover", x: 2, y: 2 }] });
    expect(r2).toMatchObject({ executados: 2, total: 3, erro: { passo: 3, motivo: "cancelado" } });
    expect(nut.chamadas).toHaveLength(1);
  });
});
