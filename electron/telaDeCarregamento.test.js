"use strict";

import { describe, expect, it, vi } from "vitest";

const { criarTelaDeCarregamento } = require("./telaDeCarregamento");

function falsaJanela() {
  const janela = {
    destruida: false,
    close: vi.fn(() => {
      janela.destruida = true;
    }),
    isDestroyed: () => janela.destruida,
    on: vi.fn(),
  };
  return janela;
}

describe("tela de carregamento", () => {
  it("abre uma janela", () => {
    const janela = falsaJanela();
    const criarJanela = vi.fn(() => janela);
    const tela = criarTelaDeCarregamento({ criarJanela });
    tela.abrir();
    expect(criarJanela).toHaveBeenCalledOnce();
    expect(tela.aberta()).toBe(true);
    expect(tela.janela()).toBe(janela);
  });

  it("não abre duas vezes", () => {
    const criarJanela = vi.fn(falsaJanela);
    const tela = criarTelaDeCarregamento({ criarJanela });
    tela.abrir();
    tela.abrir();
    expect(criarJanela).toHaveBeenCalledOnce();
  });

  it("fecha uma vez só e fechar é idempotente", () => {
    const janela = falsaJanela();
    const tela = criarTelaDeCarregamento({ criarJanela: () => janela });
    tela.abrir();
    tela.fechar();
    tela.fechar();
    expect(janela.close).toHaveBeenCalledOnce();
    expect(tela.aberta()).toBe(false);
    expect(tela.janela()).toBeNull();
  });

  it("fechar sem ter aberto não faz nada", () => {
    const tela = criarTelaDeCarregamento({ criarJanela: falsaJanela });
    expect(() => tela.fechar()).not.toThrow();
  });

  it("não abre quando iniciado na bandeja", () => {
    const criarJanela = vi.fn(falsaJanela);
    const tela = criarTelaDeCarregamento({ criarJanela, iniciadoNaBandeja: () => true });
    tela.abrir();
    expect(criarJanela).not.toHaveBeenCalled();
    expect(tela.aberta()).toBe(false);
  });

  it("falha ao criar a janela não derruba a abertura", () => {
    const tela = criarTelaDeCarregamento({
      criarJanela: () => {
        throw new Error("sem janela");
      },
    });
    expect(() => tela.abrir()).not.toThrow();
    expect(tela.aberta()).toBe(false);
  });
});
