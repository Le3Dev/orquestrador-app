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
  MENSAGEM_SEM_ACESSIBILIDADE,
  MENSAGEM_SEM_GRAVACAO_DE_TELA,
  TEXTOS_DA_FAIXA_MAC,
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
    // Windows: a quantidade vai direto, sem o fator do Mac.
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
  it("focarApp e abrirApp do próprio app só trazem a janela visível para a frente, sem consultar o sistema", async () => {
    const oculta = { ...proprio({ visivel: false }), show: vi.fn(), focus: vi.fn() };
    const principal = { ...proprio(), show: vi.fn(), focus: vi.fn() };
    const ativarOApp = vi.fn();
    const { controle, ps, nut } = montar({ janelasDoApp: () => [oculta, principal], ativarOApp });
    await expect(cmd(controle, { acao: "focarApp", app: "Go subagents" })).resolves.toEqual({});
    await expect(cmd(controle, { acao: "abrirApp", app: "go subagents" })).resolves.toEqual({});
    expect(principal.show).toHaveBeenCalledTimes(2);
    expect(principal.focus).toHaveBeenCalledTimes(2);
    expect(oculta.show).not.toHaveBeenCalled();
    expect(ativarOApp).toHaveBeenCalledTimes(2);
    expect(ps).not.toHaveBeenCalled();
    expect(nut.chamadas).toEqual([]);
  });
  it("focarApp do próprio app escolhe a janela principal e ignora auxiliares; no Windows segue sem moveTop", async () => {
    const espiar = (j) => ({ ...j, show: vi.fn(), focus: vi.fn(), restore: vi.fn(), moveTop: vi.fn() });
    const auxiliar = espiar(proprio({ bounds: { x: 0, y: 612, width: 500, height: 500 } }));
    const principal = espiar(proprio({ visivel: false, bounds: { x: 0, y: 0, width: 1440, height: 900 } }));
    const ativarOApp = vi.fn();
    const { controle } = montar({ janelasDoApp: () => [auxiliar, principal], janelaPrincipal: () => principal, ativarOApp });
    await expect(cmd(controle, { acao: "focarApp", app: "go subagents" })).resolves.toEqual({});
    expect(principal.show).toHaveBeenCalledTimes(1);
    expect(principal.focus).toHaveBeenCalledTimes(1);
    expect(principal.moveTop).not.toHaveBeenCalled();
    expect(auxiliar.show).not.toHaveBeenCalled();
    expect(auxiliar.focus).not.toHaveBeenCalled();
    expect(ativarOApp.mock.invocationCallOrder[0]).toBeGreaterThan(principal.focus.mock.invocationCallOrder[0]);
  });
  it("focarApp do próprio app sem a principal usa a maior janela visível, não a primeira", async () => {
    const espiar = (j) => ({ ...j, show: vi.fn(), focus: vi.fn() });
    const pequena = espiar(proprio({ bounds: { x: 0, y: 0, width: 360, height: 240 } }));
    const oculta = espiar(proprio({ visivel: false, bounds: { x: 0, y: 0, width: 3000, height: 3000 } }));
    const grande = espiar(proprio({ bounds: { x: 0, y: 0, width: 1440, height: 900 } }));
    const { controle } = montar({ janelasDoApp: () => [pequena, oculta, grande], janelaPrincipal: () => null });
    await cmd(controle, { acao: "focarApp", app: "go subagents" });
    expect(grande.focus).toHaveBeenCalled();
    expect(pequena.focus).not.toHaveBeenCalled();
    expect(oculta.show).not.toHaveBeenCalled();
  });
  it("focarApp do próprio app sem janela aberta responde nao_encontrado", async () => {
    const { controle } = montar();
    await expect(cmd(controle, { acao: "focarApp", app: "Go subagents" })).rejects.toThrow(/Go subagents/);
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
describe("macOS", () => {
  function montarMac(extra = {}) {
    const jxa = vi.fn(async () => "{}");
    const permissoes = { acessibilidade: true, tela: "granted" };
    const systemPreferences = {
      isTrustedAccessibilityClient: vi.fn(() => permissoes.acessibilidade),
      getMediaAccessStatus: vi.fn(() => permissoes.tela),
    };
    const abrirUrl = vi.fn(async () => {});
    const m = montar({ plataforma: "darwin", executarJxa: jxa, systemPreferences, abrirUrl, ...extra });
    // Retina: 1512x982 pontos, escala 2 (3024x1964 pixels).
    Object.assign(m.display, { scaleFactor: 2, size: { width: 1512, height: 982 }, bounds: { x: 0, y: 0, width: 1512, height: 982 } });
    return { ...m, jxa, permissoes, systemPreferences, abrirUrl };
  }

  it("coordenadas em pontos, sem a escala Retina (imagem 1280x831 -> 1512x982 pontos)", async () => {
    const { controle, nut, desktopCapturer, ps } = montarMac();
    await cmd(controle, { acao: "mover", x: 640, y: 100 });
    // fator = 1512 / 1280; com a escala 2 daria 1512 e 236
    expect(nut.mouse.setPosition.mock.calls[0][0]).toEqual({ x: 756, y: 118 });
    await cmd(controle, { acao: "clicar", x: 1280, y: 831 });
    expect(nut.mouse.setPosition.mock.calls[1][0]).toEqual({ x: 1511, y: 981 });
    await cmd(controle, { acao: "capturar" });
    expect(desktopCapturer.getSources.mock.calls[0][0].thumbnailSize).toEqual({ width: 1280, height: 831 });
    expect(ps).not.toHaveBeenCalled();
  });
  it("janela do próprio app em pontos (sem dipToScreenRect) e confirmação pelo JXA", async () => {
    const { controle, nut, jxa } = montarMac({ janelasDoApp: () => [proprio({ bounds: { x: 0, y: 0, width: 100, height: 100 } })] });
    jxa.mockResolvedValueOnce('{"hwnd":3,"pid":4242,"app":"go subagents","titulo":"x"}');
    // (80, 80) na imagem = (94.5, 94.5) pontos: dentro da janela própria
    await expect(cmd(controle, { acao: "clicar", x: 80, y: 80 })).rejects.toThrow(MENSAGEM_PROPRIO_APP);
    expect(jxa.mock.calls[0][0]).toContain("const x = 95, y = 95;");
    expect(nut.mouse.click).not.toHaveBeenCalled();
  });
  it("rolar: cada passo vira 40 px (o libnut do Mac rola em pixels)", async () => {
    const { controle, nut } = montarMac();
    await cmd(controle, { acao: "rolar", x: 5, y: 5, direcao: "baixo", quantidade: 3 });
    await cmd(controle, { acao: "rolar", x: 5, y: 5, direcao: "direita", quantidade: 50 });
    expect(nut.mouse.scrollDown).toHaveBeenCalledWith(120);
    expect(nut.mouse.scrollRight).toHaveBeenCalledWith(2000);
  });
  it("focarApp do próprio app com o nome do Mac (Go subagents.app) traz a janela sem JXA", async () => {
    const principal = { ...proprio(), show: vi.fn(), focus: vi.fn() };
    const ativarOApp = vi.fn();
    const { controle, jxa } = montarMac({ janelasDoApp: () => [principal], ativarOApp, nomesDoApp: ["Go subagents", "go subagents", "electron"] });
    await expect(cmd(controle, { acao: "focarApp", app: "Go subagents.app" })).resolves.toEqual({});
    expect(principal.focus).toHaveBeenCalled();
    expect(ativarOApp).toHaveBeenCalled();
    expect(jxa).not.toHaveBeenCalled();
  });
  it("no Mac, focar o próprio app ativa o app e sobe a principal (restore, show, moveTop, focus), ignorando a auxiliar", async () => {
    const ordem = [];
    const espiar = (nome, j, minimizada = false) => ({
      ...j,
      isMinimized: () => minimizada,
      restore: vi.fn(() => ordem.push(`${nome}.restore`)),
      show: vi.fn(() => ordem.push(`${nome}.show`)),
      moveTop: vi.fn(() => ordem.push(`${nome}.moveTop`)),
      focus: vi.fn(() => ordem.push(`${nome}.focus`)),
    });
    const auxiliar = espiar("auxiliar", proprio({ bounds: { x: 0, y: 612, width: 500, height: 500 } }));
    const principal = espiar("principal", proprio({ visivel: false }), true);
    const ativarOApp = vi.fn(() => ordem.push("ativar"));
    const { controle, jxa } = montarMac({ janelasDoApp: () => [auxiliar, principal], janelaPrincipal: () => principal, ativarOApp, nomesDoApp: ["Go subagents"] });
    await expect(cmd(controle, { acao: "focarApp", app: "Go subagents" })).resolves.toEqual({});
    expect(ordem).toEqual(["ativar", "principal.restore", "principal.show", "principal.moveTop", "principal.focus"]);
    expect(jxa).not.toHaveBeenCalled();
  });
  it("cmd, command e meta viram Command; option vira alt; Windows segue com LeftSuper", async () => {
    expect(resolverCombinacao("cmd+c", "darwin")).toEqual(["LeftCmd", "C"]);
    expect(resolverCombinacao("command+shift+z", "darwin")).toEqual(["LeftCmd", "LeftShift", "Z"]);
    expect(resolverCombinacao("meta+v", "darwin")).toEqual(["LeftCmd", "V"]);
    expect(resolverCombinacao("option+left", "darwin")).toEqual(["LeftAlt", "Left"]);
    expect(resolverCombinacao("cmd+c")).toEqual(["LeftSuper", "C"]);
    const { controle, nut } = montarMac();
    await cmd(controle, { acao: "tecla", combinacao: "cmd+s" });
    expect(nut.keyboard.pressKey).toHaveBeenCalledWith("K:LeftCmd", "K:S");
  });
  it("appEmPrimeiroPlano, appNoPonto e listarJanelas pelo JXA", async () => {
    const { controle, jxa } = montarMac();
    jxa.mockResolvedValueOnce('{"hwnd":10,"pid":9,"app":"textedit","titulo":"Sem título"}\n');
    expect(await cmd(controle, { acao: "appEmPrimeiroPlano" })).toEqual({ app: "textedit", titulo: "Sem título" });
    expect(jxa.mock.calls[0][0]).toContain("frontmostApplication");
    jxa.mockResolvedValueOnce('{"hwnd":11,"pid":8,"app":"safari","titulo":"Início"}');
    expect(await cmd(controle, { acao: "appNoPonto", x: 640, y: 100 })).toEqual({ app: "safari", titulo: "Início" });
    expect(jxa.mock.calls[1][0]).toContain("const x = 756, y = 118;");
    expect(jxa.mock.calls[1][0]).toContain("CGWindowListCopyWindowInfo");
    jxa.mockResolvedValueOnce('[{"hwnd":11,"pid":8,"app":"safari","titulo":"Início"},{"hwnd":12,"pid":7,"app":"google chrome","titulo":""}]');
    expect(await cmd(controle, { acao: "listarJanelas" })).toEqual({
      janelas: [
        { app: "safari", titulo: "Início" },
        { app: "google chrome", titulo: "" },
      ],
    });
    expect(jxa.mock.calls[2][0]).toContain("kCGWindowLayer === 0");
  });
  it("focarApp: aceita .app, passa o nome por GO_APP e trata não achou", async () => {
    const { controle, jxa } = montarMac();
    jxa.mockResolvedValueOnce('{"achou":true,"ok":true,"pid":9}');
    await expect(cmd(controle, { acao: "focarApp", app: "TextEdit.app" })).resolves.toEqual({});
    expect(jxa.mock.calls[0][0]).toContain("activateWithOptions");
    expect(jxa.mock.calls[0][1]).toEqual({ GO_APP: "textedit" });
    jxa.mockResolvedValueOnce('{"achou":false}');
    await expect(cmd(controle, { acao: "focarApp", app: "nada" })).rejects.toMatchObject({ motivo: "nao_encontrado" });
    jxa.mockResolvedValueOnce('{"achou":true,"ok":false,"pid":9}');
    await expect(cmd(controle, { acao: "focarApp", app: "safari" })).rejects.toThrow(/para a frente/);
    // O próprio app não passa pelo JXA; sem janela aberta, não há o que trazer.
    await expect(cmd(controle, { acao: "focarApp", app: "Go subagents.app" })).rejects.toMatchObject({ motivo: "nao_encontrado" });
    expect(jxa).toHaveBeenCalledTimes(3);
  });
  it("abrirApp: open -a, espera a janela nova e traz para frente", async () => {
    const { controle, jxa } = montarMac();
    const finder = { hwnd: 1, pid: 3, app: "finder", titulo: "" };
    const textedit = { hwnd: 20, pid: 77, app: "textedit", titulo: "Sem título" };
    const saidas = [JSON.stringify([finder]), "{}", JSON.stringify([finder]), JSON.stringify([textedit, finder]), '{"achou":true,"ok":true,"pid":77}'];
    jxa.mockImplementation(async () => saidas.shift() ?? "{}");
    expect(await cmd(controle, { acao: "abrirApp", app: "TextEdit" })).toEqual({ app: "textedit", titulo: "Sem título" });
    expect(jxa.mock.calls[1][0]).toContain('setLaunchPath("/usr/bin/open")');
    expect(jxa.mock.calls[1][1]).toEqual({ GO_APP: "textedit" });
    expect(jxa.mock.calls.at(-1)[1]).toEqual({ GO_APP: "textedit" });
  });
  it("abrirApp: falha do open vira nao_encontrado", async () => {
    const { controle, jxa } = montarMac();
    jxa.mockImplementation(async (script) => {
      if (script.includes('throw new Error("open -a falhou")') && !script.includes("JSON.stringify(janelas().map(linha))")) throw new Error("exit 1");
      return "[]";
    });
    await expect(cmd(controle, { acao: "abrirApp", app: "naoexiste" })).rejects.toMatchObject({ motivo: "nao_encontrado" });
  });
  it("sem Acessibilidade: recusa mouse e teclado com sem_permissao, sem faixa nem nut-js", async () => {
    const { controle, nut, permissoes, globalShortcut } = montarMac();
    permissoes.acessibilidade = false;
    await expect(cmd(controle, { acao: "clicar", x: 1, y: 1 })).rejects.toMatchObject({ motivo: "sem_permissao", message: MENSAGEM_SEM_ACESSIBILIDADE, permissao: "acessibilidade" });
    await expect(cmd(controle, { acao: "digitar", texto: "a" })).rejects.toMatchObject({ motivo: "sem_permissao" });
    expect(MENSAGEM_SEM_ACESSIBILIDADE).toContain("Privacidade e Segurança > Acessibilidade");
    expect(nut.mouse.click).not.toHaveBeenCalled();
    expect(nut.keyboard.type).not.toHaveBeenCalled();
    expect(globalShortcut.register).not.toHaveBeenCalled();
  });
  it("sem Gravação de Tela: recusa capturar e gravar com sem_permissao", async () => {
    const { controle, permissoes, desktopCapturer } = montarMac();
    permissoes.tela = "denied";
    await expect(cmd(controle, { acao: "capturar" })).rejects.toMatchObject({ motivo: "sem_permissao", message: MENSAGEM_SEM_GRAVACAO_DE_TELA, permissao: "gravacaoDeTela" });
    permissoes.tela = "not-determined";
    await expect(cmd(controle, { acao: "gravar", operacao: "iniciar" })).rejects.toMatchObject({ motivo: "sem_permissao" });
    expect(MENSAGEM_SEM_GRAVACAO_DE_TELA).toContain("Privacidade e Segurança > Gravação de Tela");
    expect(desktopCapturer.getSources).not.toHaveBeenCalled();
  });
  it("a resposta ao servidor leva a permissão que falta", async () => {
    const { filho, permissoes } = montarMac();
    permissoes.tela = "denied";
    const aoReceber = filho.on.mock.calls.find((c) => c[0] === "message")[1];
    aoReceber({ tipo: "computador:comando", id: "9", orquestradorId: "o", comando: { acao: "capturar" } });
    await vi.advanceTimersByTimeAsync(0);
    expect(filho.postMessage).toHaveBeenCalledWith({
      tipo: "computador:resposta",
      id: "9",
      ok: false,
      erro: { motivo: "sem_permissao", mensagem: MENSAGEM_SEM_GRAVACAO_DE_TELA, permissao: "gravacaoDeTela" },
    });
  });
  it("faixa e mensagens citam Ctrl+Option+Esc; o acelerador é o mesmo", async () => {
    const { controle, globalShortcut } = montarMac();
    await cmd(controle, { acao: "mover", x: 1, y: 1 });
    expect(controle.janelaDaFaixa().urls[0]).toContain(TEXTOS_DA_FAIXA_MAC.pt.entrada);
    expect(TEXTOS_DA_FAIXA_MAC.pt.entrada).toContain("Ctrl+Option+Esc");
    expect(globalShortcut.register).toHaveBeenCalledWith(ATALHO_DE_PARADA, expect.any(Function));
    const m = montarMac();
    m.globalShortcut.register.mockReturnValue(false);
    await expect(cmd(m.controle, { acao: "mover", x: 1, y: 1 })).rejects.toThrow(/Ctrl\+Option\+Esc/);
  });
  it("permissoes e abrirAjustesDaPermissao", async () => {
    const { controle, permissoes, systemPreferences, abrirUrl } = montarMac();
    expect(controle.permissoes()).toEqual({ plataforma: "mac", acessibilidade: true, gravacaoDeTela: true });
    permissoes.acessibilidade = false;
    permissoes.tela = "denied";
    expect(controle.permissoes()).toEqual({ plataforma: "mac", acessibilidade: false, gravacaoDeTela: false });
    expect(systemPreferences.isTrustedAccessibilityClient).toHaveBeenLastCalledWith(false);
    await expect(controle.abrirAjustesDaPermissao("acessibilidade")).resolves.toBe(true);
    expect(systemPreferences.isTrustedAccessibilityClient).toHaveBeenLastCalledWith(true);
    expect(abrirUrl).toHaveBeenLastCalledWith("x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility");
    await expect(controle.abrirAjustesDaPermissao("gravacaoDeTela")).resolves.toBe(true);
    expect(abrirUrl).toHaveBeenLastCalledWith("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture");
    await expect(controle.abrirAjustesDaPermissao("toString")).resolves.toBe(false);
    expect(abrirUrl).toHaveBeenCalledTimes(2);
    expect(montar().controle.permissoes()).toEqual({ plataforma: "windows", acessibilidade: true, gravacaoDeTela: true });
    expect(montar({ plataforma: "linux" }).controle.permissoes()).toEqual({ plataforma: "outra", acessibilidade: false, gravacaoDeTela: false });
    await expect(montar().controle.abrirAjustesDaPermissao("acessibilidade")).resolves.toBe(false);
  });
});
