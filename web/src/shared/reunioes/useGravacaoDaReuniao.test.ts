import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { Fala, Reuniao } from "../api/reunioes";
import type { MotorDeTranscricao } from "../ditado/motor";
import type { OuvintesDaCaptura } from "../escuta/capturaDoAudio";
import type { EventoDeFala } from "../escuta/CortadorDeFala";
import type { DetectorDeVoz } from "../escuta/DetectorDeVoz";
import {
  type DependenciasDaGravacao,
  INTERVALO_DA_CONSULTA_MS,
  INTERVALO_DE_ENVIO_MS,
  MOTIVO_SEM_TRANSCRICAO,
  MOTIVO_SO_MICROFONE,
} from "./gravacaoDaReuniao";
import { useGravacaoDaReuniao } from "./useGravacaoDaReuniao";

function reuniao(situacao: Reuniao["situacao"], extras: Partial<Reuniao> = {}): Reuniao {
  return { id: "r1", titulo: "Daily", inicio: "2026-12-23T14:00:00.000Z", situacao, falas: [], ...extras };
}

interface Cenario {
  dependencias: DependenciasDaGravacao;
  capturas: Map<"sistema" | "microfone", OuvintesDaCaptura>;
  paradas: string[];
  tarefas: { acao: () => void; ms: number }[];
  relogio: { agora: number };
  api: {
    iniciarReuniao: ReturnType<typeof vi.fn>;
    enviarFalas: ReturnType<typeof vi.fn>;
    encerrarReuniao: ReturnType<typeof vi.fn>;
    buscarReuniao: ReturnType<typeof vi.fn>;
  };
}

function criarCenario(opcoes: { somDoComputador?: boolean; transcricao?: boolean; sistemaFalha?: boolean } = {}): Cenario {
  const capturas = new Map<"sistema" | "microfone", OuvintesDaCaptura>();
  const paradas: string[] = [];
  const tarefas: { acao: () => void; ms: number }[] = [];
  const relogio = { agora: 1_000_000 };
  let contador = 0;

  const detector = (): DetectorDeVoz => ({
    analisar: async (amostras) => ({ amostras, probabilidades: [1] }),
    reiniciar: () => undefined,
    encerrar: () => undefined,
  });
  const cortador = () => {
    let inicio = 0;
    return {
      adicionar: (janelas: { amostras: Float32Array }): readonly EventoDeFala[] => {
        const evento: EventoDeFala = { tipo: "fim", emMs: inicio + 900, motivo: "silencio", inicioMs: inicio, audio: janelas.amostras };
        inicio += 1000;
        return [evento];
      },
      encerrar: (): readonly EventoDeFala[] => [],
    };
  };
  const motor: MotorDeTranscricao = {
    transcrever: async () => ({ texto: ` fala ${++contador} `, segmentos: [], idioma: "pt", duracaoDaPassadaMs: 5 }),
    preparar: async () => ({ dispositivo: "cpu", modelo: "whisper", precisao: "q8", nativo: true }),
    motorAtual: () => null,
    aoMudarMotor: () => () => undefined,
    aoBaixar: () => () => undefined,
  };
  const api = {
    iniciarReuniao: vi.fn(async () => reuniao("gravando")),
    enviarFalas: vi.fn(async (_id: string, falas: readonly Fala[]) => ({ quantidadeDeFalas: falas.length })),
    encerrarReuniao: vi.fn(async () => reuniao("organizando")),
    buscarReuniao: vi.fn(async () =>
      reuniao("pronta", {
        ata: { resumo: "R", decisoes: [], tarefas: [], emailDeRetorno: { assunto: "A", corpo: "C" } },
      }),
    ),
  };

  const dependencias: DependenciasDaGravacao = {
    iniciarCapturaDoSistema: async (ouvintes) => {
      if (opcoes.sistemaFalha) throw new Error("A captura do áudio não foi liberada.");
      capturas.set("sistema", ouvintes);
      return { parar: () => paradas.push("sistema") };
    },
    iniciarCapturaDoMicrofone: async (ouvintes) => {
      capturas.set("microfone", ouvintes);
      return { parar: () => paradas.push("microfone") };
    },
    criarDetectorDeVoz: detector,
    criarCortador: cortador,
    motor,
    api,
    somDoComputadorDisponivel: () => opcoes.somDoComputador ?? true,
    transcricaoDisponivel: () => opcoes.transcricao ?? true,
    idioma: () => "portuguese",
    agora: () => relogio.agora,
    agendar: (acao, ms) => {
      const tarefa = { acao, ms };
      tarefas.push(tarefa);
      return () => {
        const indice = tarefas.indexOf(tarefa);
        if (indice >= 0) tarefas.splice(indice, 1);
      };
    },
  };
  return { dependencias, capturas, paradas, tarefas, relogio, api };
}

/** Roda (uma vez) as tarefas agendadas com este intervalo. */
async function rodar(cenario: Cenario, ms: number): Promise<void> {
  const devidas = cenario.tarefas.filter((tarefa) => tarefa.ms === ms);
  for (const tarefa of devidas) cenario.tarefas.splice(cenario.tarefas.indexOf(tarefa), 1);
  await act(async () => {
    for (const tarefa of devidas) tarefa.acao();
    await new Promise((resolver) => setTimeout(resolver, 0));
  });
}

async function falar(cenario: Cenario, fonte: "sistema" | "microfone"): Promise<void> {
  await act(async () => {
    cenario.capturas.get(fonte)?.aoReceberAmostras(new Float32Array(512));
    await new Promise((resolver) => setTimeout(resolver, 0));
  });
}

describe("useGravacaoDaReuniao", () => {
  it("sem transcrição local fica indisponível e não grava", async () => {
    const cenario = criarCenario({ transcricao: false });
    const { result } = renderHook(() => useGravacaoDaReuniao(cenario.dependencias));
    expect(result.current).toMatchObject({ disponivel: false, motivoIndisponivel: MOTIVO_SEM_TRANSCRICAO, estado: "parada" });
    await act(() => result.current.iniciar());
    expect(result.current).toMatchObject({ estado: "erro", erro: MOTIVO_SEM_TRANSCRICAO });
    expect(cenario.api.iniciarReuniao).not.toHaveBeenCalled();
  });

  it("fora do Windows grava só o microfone e explica o motivo", async () => {
    const cenario = criarCenario({ somDoComputador: false });
    const { result } = renderHook(() => useGravacaoDaReuniao(cenario.dependencias));
    expect(result.current).toMatchObject({ disponivel: true, motivoIndisponivel: MOTIVO_SO_MICROFONE });
    await act(() => result.current.iniciar("Daily"));
    expect(result.current.estado).toBe("gravando");
    expect([...cenario.capturas.keys()]).toEqual(["microfone"]);
  });

  it("grava as duas fontes, envia as falas aos poucos e entrega a ata ao parar", async () => {
    const cenario = criarCenario();
    const { result } = renderHook(() => useGravacaoDaReuniao(cenario.dependencias));
    await act(() => result.current.iniciar("Daily"));
    expect(cenario.api.iniciarReuniao).toHaveBeenCalledWith("Daily");
    expect([...cenario.capturas.keys()].sort()).toEqual(["microfone", "sistema"]);

    cenario.relogio.agora += 3_000;
    await falar(cenario, "sistema");
    await falar(cenario, "microfone");
    await rodar(cenario, 1_000);
    expect(result.current.segundos).toBe(3);
    expect(result.current.falasAoVivo.map((fala) => [fala.origem, fala.texto]).sort()).toEqual([
      ["outras", "fala 1"],
      ["voce", "fala 2"],
    ]);

    await rodar(cenario, INTERVALO_DE_ENVIO_MS);
    expect(cenario.api.enviarFalas).toHaveBeenCalledTimes(1);
    expect(cenario.api.enviarFalas.mock.calls[0]?.[1]).toHaveLength(2);

    await falar(cenario, "microfone");
    await act(() => result.current.parar());
    expect(cenario.paradas.sort()).toEqual(["microfone", "sistema"]);
    expect(cenario.api.enviarFalas).toHaveBeenCalledTimes(2);
    expect(cenario.api.enviarFalas.mock.calls[1]?.[1]).toEqual([expect.objectContaining({ origem: "voce", texto: "fala 3" })]);
    expect(cenario.api.encerrarReuniao).toHaveBeenCalledWith("r1");
    expect(result.current.estado).toBe("organizando");

    await rodar(cenario, INTERVALO_DA_CONSULTA_MS);
    expect(result.current.estado).toBe("pronta");
    expect(result.current.reuniao?.ata?.resumo).toBe("R");
  });

  it("se o som do computador não sai, segue só com o microfone e avisa", async () => {
    const cenario = criarCenario({ sistemaFalha: true });
    const { result } = renderHook(() => useGravacaoDaReuniao(cenario.dependencias));
    await act(() => result.current.iniciar());
    expect(result.current.estado).toBe("gravando");
    expect(result.current.erro).toMatch(/não foi liberada/);
    expect([...cenario.capturas.keys()]).toEqual(["microfone"]);
  });

  it("a ata em erro aparece com a mensagem do servidor", async () => {
    const cenario = criarCenario();
    cenario.api.encerrarReuniao.mockResolvedValueOnce(reuniao("erro", { erro: "Nada foi transcrito." }));
    const { result } = renderHook(() => useGravacaoDaReuniao(cenario.dependencias));
    await act(() => result.current.iniciar());
    await act(() => result.current.parar());
    expect(result.current).toMatchObject({ estado: "erro", erro: "Nada foi transcrito." });
  });
});
