import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  EVENTO_DE_CONFIRMACAO,
  EVENTO_DE_CONFIRMACAO_RESOLVIDA,
  ServicoDeConfirmacoes,
} from "./confirmacoes";

describe("ServicoDeConfirmacoes", () => {
  let avisos: Array<{ orquestradorId: string; evento: string; dados: unknown }>;
  let servico: ServicoDeConfirmacoes;
  const pedido = { orquestradorId: "o1", integracao: "gmail" as const, titulo: "Enviar e-mail", detalhes: "Para ana" };

  beforeEach(() => {
    vi.useFakeTimers();
    avisos = [];
    let n = 0;
    servico = new ServicoDeConfirmacoes({
      avisador: { avisar: (orquestradorId, evento, dados) => void avisos.push({ orquestradorId, evento, dados }) },
      gerarId: () => `c${++n}`,
      agora: () => new Date("2026-01-01T00:00:00.000Z"),
    });
  });

  afterEach(() => vi.useRealTimers());

  it("publica a pendência e resolve true ao aprovar", async () => {
    const espera = servico.confirmarEscrita(pedido, new AbortController().signal);
    const esperada = { id: "c1", ...pedido, criadaEm: "2026-01-01T00:00:00.000Z" };
    expect(avisos).toEqual([{ orquestradorId: "o1", evento: EVENTO_DE_CONFIRMACAO, dados: esperada }]);
    expect(servico.pendentes("o1")).toEqual([esperada]);
    expect(servico.pendentes("outro")).toEqual([]);

    expect(servico.responder("c1", true)).toBe(true);
    await expect(espera).resolves.toBe(true);
    expect(avisos[1]).toEqual({ orquestradorId: "o1", evento: EVENTO_DE_CONFIRMACAO_RESOLVIDA, dados: { id: "c1", aprovada: true } });
    expect(servico.pendentes("o1")).toEqual([]);
    expect(servico.responder("c1", true)).toBe(false);
  });

  it("recusar resolve false", async () => {
    const espera = servico.confirmarEscrita(pedido, new AbortController().signal);
    servico.responder("c1", false);
    await expect(espera).resolves.toBe(false);
    expect(avisos[1]?.dados).toEqual({ id: "c1", aprovada: false });
  });

  it("expira em 10 minutos como recusa", async () => {
    const espera = servico.confirmarEscrita(pedido, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000 - 1);
    expect(servico.pendentes("o1")).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(espera).resolves.toBe(false);
    expect(avisos[1]?.evento).toBe(EVENTO_DE_CONFIRMACAO_RESOLVIDA);
    expect(servico.pendentes("o1")).toEqual([]);
  });

  it("abortar o sinal resolve false; sinal já abortado nem publica", async () => {
    const controle = new AbortController();
    const espera = servico.confirmarEscrita(pedido, controle.signal);
    controle.abort();
    await expect(espera).resolves.toBe(false);
    expect(avisos[1]?.dados).toEqual({ id: "c1", aprovada: false });

    const abortado = new AbortController();
    abortado.abort();
    avisos.length = 0;
    await expect(servico.confirmarEscrita(pedido, abortado.signal)).resolves.toBe(false);
    expect(avisos).toEqual([]);
  });

  it("apagar o orquestrador recusa o que ele tinha pendente", async () => {
    const espera = servico.confirmarEscrita(pedido, new AbortController().signal);
    servico.esquecerOrquestrador("o1");
    await expect(espera).resolves.toBe(false);
  });
});
