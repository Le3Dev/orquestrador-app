import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AgendadorDoUsoDaConta } from "./AgendadorDoUsoDaConta";
import type { ResultadoDoUso } from "./ConsultorDeUsoDaConta";

const janelas = [{ nome: "5 horas", utilizacao: 0.2, renovaEm: null, situacao: "allowed" }];
const ok: ResultadoDoUso = { tipo: "janelas", janelas };

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("AgendadorDoUsoDaConta", () => {
  it("consulta ao iniciar e a cada 5 minutos, e para ao parar", async () => {
    const consultar = vi.fn(() => Promise.resolve(ok));
    const publicar = vi.fn();
    const agendador = new AgendadorDoUsoDaConta({ consultar, publicar });
    agendador.iniciar();
    await vi.advanceTimersByTimeAsync(0);
    expect(publicar).toHaveBeenCalledWith(janelas);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(consultar).toHaveBeenCalledTimes(2);
    agendador.parar();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(consultar).toHaveBeenCalledTimes(2);
  });

  it("vários turnos seguidos viram uma só consulta", async () => {
    const consultar = vi.fn(() => Promise.resolve(ok));
    const agendador = new AgendadorDoUsoDaConta({ consultar, publicar: vi.fn() });
    agendador.aoTerminarTurno();
    await vi.advanceTimersByTimeAsync(2_000);
    agendador.aoTerminarTurno();
    await vi.advanceTimersByTimeAsync(4_000);
    expect(consultar).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_500);
    expect(consultar).toHaveBeenCalledTimes(1);
  });

  it("nunca consulta em paralelo", async () => {
    let liberar: (r: ResultadoDoUso) => void = () => undefined;
    let emAndamento = 0;
    let maximo = 0;
    const consultar = vi.fn(async () => {
      emAndamento += 1;
      maximo = Math.max(maximo, emAndamento);
      const r = await new Promise<ResultadoDoUso>((resolver) => (liberar = resolver));
      emAndamento -= 1;
      return r;
    });
    const agendador = new AgendadorDoUsoDaConta({ consultar, publicar: vi.fn() });
    agendador.iniciar();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(consultar).toHaveBeenCalledTimes(1);
    liberar(ok);
    await vi.advanceTimersByTimeAsync(0);
    expect(consultar).toHaveBeenCalledTimes(2);
    liberar(ok);
    await vi.advanceTimersByTimeAsync(0);
    expect(maximo).toBe(1);
    agendador.parar();
  });

  it("429 pula o próximo ciclo; falha não publica nem quebra", async () => {
    const consultar = vi
      .fn<() => Promise<ResultadoDoUso>>()
      .mockResolvedValueOnce({ tipo: "indisponivel", limitado: true })
      .mockResolvedValue({ tipo: "indisponivel", limitado: false });
    const publicar = vi.fn();
    const agendador = new AgendadorDoUsoDaConta({ consultar, publicar });
    agendador.iniciar();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(consultar).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(consultar).toHaveBeenCalledTimes(2);
    expect(publicar).not.toHaveBeenCalled();
    agendador.parar();
  });
});
