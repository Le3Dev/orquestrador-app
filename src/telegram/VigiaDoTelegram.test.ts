import { afterEach, describe, expect, it, vi } from "vitest";

import { AtualizacaoDoTelegram, ErroDaBotApi } from "./FachadaDaBotApiDoTelegram";
import { VigiaDoTelegram } from "./VigiaDoTelegram";

type Passo = AtualizacaoDoTelegram[] | ErroDaBotApi | Error;

/** Serviço e bot falsos: cada getUpdates consome um passo do roteiro; sem passos, espera até abortar. */
function cenario(passos: Passo[]) {
  const recebidas: number[][] = [];
  const falhas: (string | null)[] = [];
  const esperas: number[] = [];
  const deslocamentos: number[] = [];
  let ultimo = 0;
  let temBot = true;
  let ouvinte: (() => void) | null = null;

  const servico = {
    temBot: () => temBot,
    deslocamento: () => ultimo + 1,
    receber: async (atualizacoes: readonly AtualizacaoDoTelegram[]) => {
      recebidas.push(atualizacoes.map((a) => a.update_id));
      ultimo = Math.max(ultimo, ...atualizacoes.map((a) => a.update_id));
    },
    registrarFalhaDaBusca: (erro: ErroDaBotApi | null) => {
      falhas.push(erro === null ? null : erro.tipo);
      if (erro?.tipo === "token_recusado") temBot = false;
    },
    aoMudarConexao: (novo: () => void) => {
      ouvinte = novo;
      return () => {
        ouvinte = null;
      };
    },
  };
  const bot = {
    buscarAtualizacoes: (deslocamento: number, _timeout: number, sinal: AbortSignal) => {
      deslocamentos.push(deslocamento);
      const passo = passos.shift();
      if (passo === undefined) {
        return new Promise<AtualizacaoDoTelegram[]>((_resolver, rejeitar) => {
          sinal.addEventListener("abort", () => rejeitar(new DOMException("parou", "AbortError")), { once: true });
        });
      }
      return passo instanceof Error ? Promise.reject(passo) : Promise.resolve(passo);
    },
  };
  const vigia = new VigiaDoTelegram({
    servico,
    bot,
    esperar: async (ms) => {
      esperas.push(ms);
    },
    esperaInicialEmMs: 1_000,
    esperaMaximaEmMs: 8_000,
  });
  return {
    vigia,
    recebidas,
    falhas,
    esperas,
    deslocamentos,
    mudarConexao: () => ouvinte?.(),
    definirTemBot: (valor: boolean) => {
      temBot = valor;
    },
  };
}

const rede = () => new ErroDaBotApi("rede", "sem rede");

describe("VigiaDoTelegram", () => {
  let parar: (() => Promise<void>) | null = null;
  afterEach(async () => {
    await parar?.();
    parar = null;
  });

  it("entrega as atualizações e pede a partir da última + 1", async () => {
    const c = cenario([[{ update_id: 3 }, { update_id: 4 }], [{ update_id: 5 }]]);
    parar = () => c.vigia.parar();
    c.vigia.iniciar();
    await vi.waitFor(() => expect(c.deslocamentos).toEqual([1, 5, 6]));
    expect(c.recebidas).toEqual([[3, 4], [5]]);
  });

  it("erro de rede: espera com backoff dobrando até o máximo e volta ao normal no sucesso", async () => {
    const c = cenario([rede(), rede(), rede(), rede(), rede(), [{ update_id: 1 }], rede()]);
    parar = () => c.vigia.parar();
    c.vigia.iniciar();
    await vi.waitFor(() => expect(c.esperas).toEqual([1_000, 2_000, 4_000, 8_000, 8_000, 1_000]));
    expect(c.recebidas).toEqual([[1]]);
    expect(c.falhas).toContain(null);
  });

  it("respeita o retry_after do limite de chamadas", async () => {
    const c = cenario([new ErroDaBotApi("limite", "calma", 429, 7)]);
    parar = () => c.vigia.parar();
    c.vigia.iniciar();
    await vi.waitFor(() => expect(c.esperas).toEqual([7_000]));
  });

  it("token recusado para o laço", async () => {
    const c = cenario([new ErroDaBotApi("token_recusado", "x", 401)]);
    parar = () => c.vigia.parar();
    c.vigia.iniciar();
    await vi.waitFor(() => expect(c.vigia.ativa).toBe(false));
    expect(c.deslocamentos).toEqual([1]);
    expect(c.esperas).toEqual([]);
  });

  it("parada limpa: aborta o long polling em andamento", async () => {
    const c = cenario([]);
    c.vigia.iniciar();
    await vi.waitFor(() => expect(c.deslocamentos).toEqual([1]));
    expect(c.vigia.ativa).toBe(true);
    await c.vigia.parar();
    expect(c.vigia.ativa).toBe(false);
    expect(c.esperas).toEqual([]);
  });

  it("sem bot não começa; começa quando o bot é conectado", async () => {
    const c = cenario([]);
    parar = () => c.vigia.parar();
    c.definirTemBot(false);
    c.vigia.iniciar();
    expect(c.vigia.ativa).toBe(false);
    c.definirTemBot(true);
    c.mudarConexao();
    await vi.waitFor(() => expect(c.vigia.ativa).toBe(true));
  });
});
