import { describe, expect, it } from "vitest";

import { criarComandoDoComputador } from "./ComandoDoComputador";
import { ErroDoComputador } from "./ErroDoComputador";
import { ServicoDoComputador } from "./ServicoDoComputador";
import { criarResultadoDoComputador } from "./ResultadoDoComputador";

function falha(bruto: unknown): string {
  try {
    criarComandoDoComputador(bruto);
  } catch (erro) {
    expect(erro).toBeInstanceOf(ErroDoComputador);
    return (erro as Error).message;
  }
  throw new Error("deveria falhar");
}

describe("criarComandoDoComputador", () => {
  it("aceita ações sem parâmetros e devolve objeto imutável", () => {
    const comando = criarComandoDoComputador({ acao: "capturar_tela" });
    expect(comando).toEqual({ acao: "capturar_tela" });
    expect(Object.isFrozen(comando)).toBe(true);
    expect(criarComandoDoComputador({ acao: "listar_janelas" })).toEqual({ acao: "listar_janelas" });
  });

  it("clicar usa botão esquerdo e clique simples por padrão", () => {
    expect(criarComandoDoComputador({ acao: "clicar", x: 1, y: 2 })).toEqual({ acao: "clicar", x: 1, y: 2, botao: "esquerdo", duplo: false });
    expect(criarComandoDoComputador({ acao: "clicar", x: 1, y: 2, botao: "direito", duplo: true })).toMatchObject({ botao: "direito", duplo: true });
  });

  it("recusa coordenadas inválidas e botão desconhecido", () => {
    expect(falha({ acao: "mover_mouse", x: -1, y: 0 })).toMatch(/"x"/);
    expect(falha({ acao: "mover_mouse", x: 1.5, y: 0 })).toMatch(/"x"/);
    expect(falha({ acao: "clicar", x: 1, y: "2" })).toMatch(/"y"/);
    expect(falha({ acao: "clicar", x: 1, y: 2, botao: "outro" })).toMatch(/botao/);
  });

  it("rolar exige direção e quantidade, e x/y juntos", () => {
    expect(criarComandoDoComputador({ acao: "rolar", direcao: "baixo", quantidade: 3 })).toEqual({ acao: "rolar", direcao: "baixo", quantidade: 3 });
    expect(criarComandoDoComputador({ acao: "rolar", direcao: "cima", quantidade: 1, x: 5, y: 6 })).toMatchObject({ x: 5, y: 6 });
    expect(falha({ acao: "rolar", direcao: "diagonal", quantidade: 1 })).toMatch(/direcao/);
    expect(falha({ acao: "rolar", direcao: "baixo", quantidade: 0 })).toMatch(/quantidade/);
    expect(falha({ acao: "rolar", direcao: "baixo", quantidade: 1, x: 5 })).toMatch(/juntos/);
  });

  it("digitar e focar_janela exigem texto não vazio dentro do limite", () => {
    expect(criarComandoDoComputador({ acao: "digitar", texto: "olá" })).toEqual({ acao: "digitar", texto: "olá" });
    expect(falha({ acao: "digitar", texto: "  " })).toMatch(/texto/);
    expect(falha({ acao: "digitar", texto: "a".repeat(5001) })).toMatch(/passa de/);
    expect(criarComandoDoComputador({ acao: "focar_janela", titulo: " Bloco de Notas " })).toEqual({ acao: "focar_janela", titulo: "Bloco de Notas" });
    expect(falha({ acao: "focar_janela" })).toMatch(/titulo/);
  });

  it("tecla exige lista de nomes", () => {
    expect(criarComandoDoComputador({ acao: "tecla", teclas: ["control", "c"] })).toEqual({ acao: "tecla", teclas: ["control", "c"] });
    expect(falha({ acao: "tecla", teclas: [] })).toMatch(/teclas/);
    expect(falha({ acao: "tecla", teclas: "ctrl+c" })).toMatch(/teclas/);
    expect(falha({ acao: "tecla", teclas: ["a", "b", "c", "d", "e", "f", "g"] })).toMatch(/teclas/);
  });

  it("recusa ação desconhecida e comando que não é objeto", () => {
    expect(falha({ acao: "formatar" })).toMatch(/desconhecida/);
    expect(falha({})).toMatch(/ausente/);
    expect(falha("clicar")).toMatch(/objeto/);
  });
});

describe("criarResultadoDoComputador", () => {
  it("converte captura de tela e janelas", () => {
    const captura = criarResultadoDoComputador({ imagemBase64: "AAA", mimeType: "image/jpeg", largura: 100, altura: 50, escala: 2 });
    expect(captura.captura).toEqual({ imagemBase64: "AAA", tipoDeMidia: "image/jpeg", largura: 100, altura: 50, escala: 2 });
    const janelas = criarResultadoDoComputador({ janelas: [{ titulo: "A", app: "x" }, { app: "sem titulo" }] });
    expect(janelas.janelas).toEqual([{ titulo: "A", app: "x" }]);
    expect(criarResultadoDoComputador({ descricao: "ok" }).descricao).toBe("ok");
  });

  it("recusa captura incompleta e resposta que não é objeto", () => {
    expect(() => criarResultadoDoComputador({ imagemBase64: "AAA", largura: 0 })).toThrow(ErroDoComputador);
    expect(() => criarResultadoDoComputador(null)).toThrow(ErroDoComputador);
  });
});

describe("ServicoDoComputador", () => {
  it("valida o comando e o repassa ao controle", async () => {
    const chamadas: unknown[] = [];
    const servico = new ServicoDoComputador({
      executar: (orquestradorId, comando) => {
        chamadas.push([orquestradorId, comando]);
        return Promise.resolve({ descricao: "ok" });
      },
    });
    await servico.executar("orq-1", { acao: "mover_mouse", x: 1, y: 2 }, new AbortController().signal);
    expect(chamadas).toEqual([["orq-1", { acao: "mover_mouse", x: 1, y: 2 }]]);
  });

  it("não toca o computador com comando ou orquestrador inválido", async () => {
    let chamou = false;
    const servico = new ServicoDoComputador({
      executar: () => {
        chamou = true;
        return Promise.resolve({});
      },
    });
    const sinal = new AbortController().signal;
    await expect(servico.executar("orq-1", { acao: "clicar", x: -1, y: 0 }, sinal)).rejects.toBeInstanceOf(ErroDoComputador);
    await expect(servico.executar("orq 1!", { acao: "capturar_tela" }, sinal)).rejects.toBeInstanceOf(ErroDoComputador);
    expect(chamou).toBe(false);
  });
});
