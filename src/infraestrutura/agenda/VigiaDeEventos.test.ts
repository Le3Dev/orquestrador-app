import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ContextoDoServico,
  esvaziarFilas,
  eventoDeTeste,
  inicioDosTestes,
  montarContextoDoServico,
  rotinaDeTeste,
} from "../../rotinas/duplasDeTeste";
import { INTERVALO_DE_CONSULTA_DE_EVENTOS_EM_MS, VigiaDeEventos } from "./VigiaDeEventos";

const MINUTO = 60_000;

async function rotinaPorEvento(contexto: ContextoDoServico): Promise<string> {
  const rotina = await contexto.servico.criar(
    rotinaDeTeste({
      gatilho: { tipo: "evento", fonte: "github", evento: "pr_aberto", filtro: { repositorios: ["dono/repo"] } },
    }),
  );
  return rotina.id;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("VigiaDeEventos", () => {
  it("consulta a cada 2 minutos e dispara o evento novo", async () => {
    const contexto = montarContextoDoServico();
    const id = await rotinaPorEvento(contexto);
    const vigia = new VigiaDeEventos({ servico: contexto.servico, temporizador: contexto.relogio });
    await vigia.iniciar();
    contexto.github.consultas.length = 0;
    contexto.github.acontecer(eventoDeTeste(inicioDosTestes(), 30_000));

    await contexto.relogio.avancar(INTERVALO_DE_CONSULTA_DE_EVENTOS_EM_MS - 1_000);
    expect(contexto.github.consultas).toHaveLength(0);
    await contexto.relogio.avancar(1_000);
    await esvaziarFilas();

    expect(INTERVALO_DE_CONSULTA_DE_EVENTOS_EM_MS).toBe(2 * MINUTO);
    expect(contexto.github.consultas).toHaveLength(1);
    expect(contexto.servico.listarExecucoes(id)).toHaveLength(1);

    await contexto.relogio.avancar(2 * MINUTO);
    expect(contexto.github.consultas).toHaveLength(2);
    expect(contexto.servico.listarExecucoes(id)).toHaveLength(1);
    await vigia.encerrar();
    await contexto.servico.interromperEmAndamento();
  });

  it("ao abrir, não dispara o que aconteceu com o app fechado: a primeira consulta só inicializa o marcador", async () => {
    const contexto = montarContextoDoServico();
    const id = await rotinaPorEvento(contexto);
    contexto.github.acontecer(eventoDeTeste(inicioDosTestes(), 10 * MINUTO));
    contexto.relogio.saltar(60 * MINUTO);
    const abertura = contexto.relogio.agora().toISOString();
    const vigia = new VigiaDeEventos({ servico: contexto.servico, temporizador: contexto.relogio });

    await vigia.iniciar();
    await contexto.relogio.avancar(INTERVALO_DE_CONSULTA_DE_EVENTOS_EM_MS);

    expect(contexto.servico.listarExecucoes(id)).toHaveLength(0);
    expect(contexto.servico.buscar(id).marcadorDeEventos).toBe(abertura);
    await vigia.encerrar();
  });

  it("não sobrepõe consultas: a próxima só é marcada quando a anterior termina", async () => {
    const contexto = montarContextoDoServico();
    const liberacoes: Array<() => void> = [];
    let consultas = 0;
    const servico = Object.assign(contexto.servico, {
      consultarEventos: (): Promise<void> => {
        consultas++;
        return new Promise<void>((resolver) => liberacoes.push(resolver));
      },
    });
    const vigia = new VigiaDeEventos({ servico, temporizador: contexto.relogio, intervaloEmMs: 1_000 });
    await vigia.iniciar();

    await contexto.relogio.avancar(10_000);
    expect(consultas).toBe(1);
    expect(contexto.relogio.avisosPendentes).toBe(0);

    liberacoes.shift()?.();
    await esvaziarFilas();
    expect(contexto.relogio.avisosPendentes).toBe(1);
    await contexto.relogio.avancar(1_000);
    expect(consultas).toBe(2);

    const encerrando = vigia.encerrar();
    liberacoes.shift()?.();
    await encerrando;
    expect(contexto.relogio.avisosPendentes).toBe(0);
  });

  it("falha numa consulta é registrada e não impede as seguintes", async () => {
    const contexto = montarContextoDoServico();
    const erro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let chamadas = 0;
    const servico = Object.assign(contexto.servico, {
      consultarEventos: (): Promise<void> => {
        chamadas++;
        return chamadas === 1 ? Promise.reject(new Error("falhou")) : Promise.resolve();
      },
    });
    const vigia = new VigiaDeEventos({ servico, temporizador: contexto.relogio, intervaloEmMs: 1_000 });
    await vigia.iniciar();

    await contexto.relogio.avancar(3_000);

    expect(chamadas).toBeGreaterThanOrEqual(2);
    expect(erro).toHaveBeenCalledTimes(1);
    await vigia.encerrar();
  });
});
