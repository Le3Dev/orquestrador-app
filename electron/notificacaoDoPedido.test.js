"use strict";

// O vitest não pode ser carregado por require(); o resto do arquivo segue em CommonJS.
import { describe, expect, it, vi } from "vitest";

const {
  CANAL_ABRIR_ORQUESTRADOR,
  criarNotificacaoDoPedido,
  normalizarAviso,
  textoDaNotificacao,
} = require("./notificacaoDoPedido");

function criarJanelaFalsa(estado = {}) {
  const janela = {
    visivel: estado.visivel ?? true,
    minimizada: estado.minimizada ?? false,
    focada: estado.focada ?? false,
    destruida: false,
    show: vi.fn(() => {
      janela.visivel = true;
    }),
    restore: vi.fn(() => {
      janela.minimizada = false;
    }),
    focus: vi.fn(() => {
      janela.focada = true;
    }),
    isVisible: () => janela.visivel,
    isMinimized: () => janela.minimizada,
    isFocused: () => janela.focada,
    isDestroyed: () => janela.destruida,
    webContents: { send: vi.fn(), isDestroyed: () => false },
  };
  return janela;
}

function montar(opcoes = {}) {
  const janela = opcoes.janela === undefined ? criarJanelaFalsa() : opcoes.janela;
  const mostradas = [];
  class Notification {
    static isSupported() {
      return opcoes.notificacaoSuportada !== false;
    }
    constructor(conteudo) {
      this.conteudo = conteudo;
      this.ouvintes = {};
    }
    on(evento, ouvinte) {
      this.ouvintes[evento] = ouvinte;
    }
    show() {
      mostradas.push(this);
    }
  }
  const abrirJanela = vi.fn();
  const trazerAppParaFrente = vi.fn();
  const notificador = criarNotificacaoDoPedido({
    Notification,
    nomeDoApp: "Go subagents",
    obterJanela: () => janela,
    abrirJanela,
    silenciar: () => opcoes.silenciar === true,
    trazerAppParaFrente,
  });
  return { notificador, janela, mostradas, abrirJanela, trazerAppParaFrente };
}

const AVISO = { chave: "t1", orquestradorId: "o1", tipo: "termino", nome: "Marca", trecho: "Pronto, revisei os ícones." };

describe("normalizarAviso", () => {
  it("aceita o aviso válido e encurta nome e trecho numa linha", () => {
    expect(normalizarAviso(AVISO)).toEqual(AVISO);
    const longo = normalizarAviso({ ...AVISO, nome: "n".repeat(200), trecho: `linha um\n\n  linha   dois ${"x".repeat(300)}` });
    expect(longo.nome).toHaveLength(80);
    expect(longo.trecho).toHaveLength(100);
    expect(longo.trecho.startsWith("linha um linha dois x")).toBe(true);
    expect(longo.trecho.endsWith("…")).toBe(true);
  });

  it("recusa sem chave, sem id, com tipo desconhecido ou formato errado; nome e trecho de outro tipo viram vazios", () => {
    expect(normalizarAviso(null)).toBeNull();
    expect(normalizarAviso("t1")).toBeNull();
    expect(normalizarAviso({ ...AVISO, chave: "" })).toBeNull();
    expect(normalizarAviso({ ...AVISO, chave: "c".repeat(201) })).toBeNull();
    expect(normalizarAviso({ ...AVISO, orquestradorId: 7 })).toBeNull();
    expect(normalizarAviso({ ...AVISO, tipo: "toString" })).toBeNull();
    expect(normalizarAviso({ ...AVISO, tipo: "cancelado" })).toBeNull();
    expect(normalizarAviso({ ...AVISO, nome: { a: 1 }, trecho: 42 })).toMatchObject({ nome: "", trecho: "" });
  });
});

describe("textoDaNotificacao", () => {
  it("o nome do Orquestrador, o texto do tipo e o começo da resposta", () => {
    expect(textoDaNotificacao("termino", "Feito.", "Marca")).toBe("Marca: Terminou: Feito.");
    expect(textoDaNotificacao("pergunta", "Qual cor?", "Marca")).toBe("Marca: Tem uma pergunta para você: Qual cor?");
    expect(textoDaNotificacao("erro", "", "Marca")).toBe("Marca: O pedido falhou");
  });

  it("sem nome do Orquestrador, começa pelo tipo", () => {
    expect(textoDaNotificacao("termino", "Feito.")).toBe("Terminou: Feito.");
    expect(textoDaNotificacao("erro", "", "")).toBe("O pedido falhou");
  });
});

describe("criarNotificacaoDoPedido", () => {
  it("com a janela fora de foco, notifica com o nome do app no título e o do Orquestrador no texto", () => {
    const { notificador, mostradas } = montar();
    expect(notificador.avisar(AVISO)).toBe(true);
    expect(mostradas).toHaveLength(1);
    expect(mostradas[0].conteudo).toEqual({ title: "Go subagents", body: "Marca: Terminou: Pronto, revisei os ícones." });
  });

  it("sem nome do Orquestrador, o título segue o nome do app e o texto começa pelo tipo", () => {
    const { notificador, mostradas } = montar();
    notificador.avisar({ ...AVISO, tipo: "pergunta", nome: "  " });
    expect(mostradas[0].conteudo).toEqual({ title: "Go subagents", body: "Tem uma pergunta para você: Pronto, revisei os ícones." });
  });

  it("janela em foco não notifica; minimizada, escondida ou sem foco notifica", () => {
    expect(montar({ janela: criarJanelaFalsa({ focada: true }) }).notificador.avisar(AVISO)).toBe(false);
    expect(montar({ janela: criarJanelaFalsa({ focada: true, minimizada: true }) }).notificador.avisar(AVISO)).toBe(true);
    expect(montar({ janela: criarJanelaFalsa({ focada: true, visivel: false }) }).notificador.avisar(AVISO)).toBe(true);
    expect(montar({ janela: null }).notificador.avisar(AVISO)).toBe(true);
  });

  it("o mesmo pedido nunca notifica duas vezes, nem depois de um aviso em silêncio", () => {
    const { notificador, janela, mostradas } = montar({ janela: criarJanelaFalsa({ focada: true }) });
    expect(notificador.avisar(AVISO)).toBe(false);
    janela.focada = false;
    expect(notificador.avisar(AVISO)).toBe(false);
    expect(notificador.avisar({ ...AVISO, chave: "t2" })).toBe(true);
    expect(notificador.avisar({ ...AVISO, chave: "t2" })).toBe(false);
    expect(mostradas).toHaveLength(1);
  });

  it("modo invisível, sistema sem suporte ou aviso inválido: nada", () => {
    expect(montar({ silenciar: true }).notificador.avisar(AVISO)).toBe(false);
    expect(montar({ notificacaoSuportada: false }).notificador.avisar(AVISO)).toBe(false);
    expect(montar().notificador.avisar({ ...AVISO, tipo: "pausado" })).toBe(false);
  });

  it("clicar restaura, mostra e foca a janela e pede à tela o Orquestrador", () => {
    const janela = criarJanelaFalsa({ minimizada: true, visivel: false });
    const { notificador, mostradas, trazerAppParaFrente } = montar({ janela });
    notificador.avisar(AVISO);
    mostradas[0].ouvintes.click();
    expect(janela.restore).toHaveBeenCalled();
    expect(janela.show).toHaveBeenCalled();
    expect(janela.focus).toHaveBeenCalled();
    expect(trazerAppParaFrente).toHaveBeenCalled();
    expect(janela.webContents.send).toHaveBeenCalledWith(CANAL_ABRIR_ORQUESTRADOR, { orquestradorId: "o1" });
  });

  it("clicar sem janela pede que o app abra uma", () => {
    const { notificador, mostradas, abrirJanela } = montar({ janela: null });
    notificador.avisar(AVISO);
    mostradas[0].ouvintes.click();
    expect(abrirJanela).toHaveBeenCalledTimes(1);
  });
});
