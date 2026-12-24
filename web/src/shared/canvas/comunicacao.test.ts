import { describe, expect, it } from "vitest";

import type { ComunicacaoDoVinculo, EventoRegistrado } from "../api/tipos";
import { aplicarEvento, ESTADO_INICIAL, type EstadoDaConversa } from "../estado/aplicarEvento";
import {
  comunicacoesNovas,
  ESPERA_PELO_TRABALHO_MS,
  IDADE_MAXIMA_DA_COMUNICACAO_MS,
  luzApaga,
  MAXIMO_ACESA_MS,
} from "./comunicacao";

const AGORA = Date.parse("2026-11-30T15:00:00Z");

function comunicacao(quando: number, natureza: ComunicacaoDoVinculo["natureza"] = "mensagem"): ComunicacaoDoVinculo {
  return { vinculoId: "v1", deId: "o1", paraId: "o2", natureza, quando: new Date(quando).toISOString() };
}

function conversaCom(...comunicacoes: ComunicacaoDoVinculo[]): EstadoDaConversa {
  return { ...ESTADO_INICIAL, comunicacoes };
}

describe("comunicacoesNovas", () => {
  it("o mesmo evento nos dois lados vale uma vez só", () => {
    const vistas = new Set<string>();
    const evento = comunicacao(AGORA - 1_000);
    const conversas = new Map([
      ["o1", conversaCom(evento)],
      ["o2", conversaCom(evento)],
    ]);

    expect(comunicacoesNovas(conversas, vistas, AGORA)).toEqual([evento]);
    // Reconectar reenvia o histórico: nada novo.
    expect(comunicacoesNovas(conversas, vistas, AGORA + 500)).toEqual([]);
  });

  it("a mensagem e as notas do mesmo instante são duas comunicações", () => {
    const conversas = new Map([["o1", conversaCom(comunicacao(AGORA, "mensagem"), comunicacao(AGORA, "notas"))]]);

    expect(comunicacoesNovas(conversas, new Set(), AGORA)).toHaveLength(2);
  });

  it(`ignora as mais velhas que ${IDADE_MAXIMA_DA_COMUNICACAO_MS / 1000} s (o histórico ao abrir ou recarregar)`, () => {
    const vistas = new Set<string>();
    const velha = comunicacao(AGORA - IDADE_MAXIMA_DA_COMUNICACAO_MS - 1);
    const recente = comunicacao(AGORA - IDADE_MAXIMA_DA_COMUNICACAO_MS);
    const conversas = new Map([["o1", conversaCom(velha, recente)]]);

    expect(comunicacoesNovas(conversas, vistas, AGORA)).toEqual([recente]);
    expect(vistas.size).toBe(2);
  });
});

describe("luzApaga", () => {
  const trabalhando = new Set(["o2"]);
  const parado = new Set<string>();
  const luz = { deId: "o1", paraId: "o2", desde: AGORA, destinoTrabalhou: false };

  it("fica acesa enquanto o destino trabalha", () => {
    expect(luzApaga({ ...luz, destinoTrabalhou: true }, trabalhando, AGORA + 60_000)).toBe(false);
  });

  it("apaga quando o destino termina", () => {
    expect(luzApaga({ ...luz, destinoTrabalhou: true }, parado, AGORA + 60_000)).toBe(true);
  });

  it("espera o destino começar; sem começar, apaga", () => {
    expect(luzApaga(luz, parado, AGORA + ESPERA_PELO_TRABALHO_MS - 1)).toBe(false);
    expect(luzApaga(luz, parado, AGORA + ESPERA_PELO_TRABALHO_MS)).toBe(true);
  });

  it("apaga depois de 10 min, mesmo com o destino ainda trabalhando", () => {
    expect(MAXIMO_ACESA_MS).toBe(600_000);
    expect(luzApaga({ ...luz, destinoTrabalhou: true }, trabalhando, AGORA + MAXIMO_ACESA_MS)).toBe(true);
  });
});

describe("a conversa e a comunicação do vínculo", () => {
  it("guarda a comunicação sem deixar linha na conversa nem mexer nos turnos", () => {
    const comTurno = ESTADO_INICIAL;
    const evento: EventoRegistrado = { tipo: "comunicacao_do_vinculo", ...comunicacao(AGORA), sequencia: 2, em: "2026-11-30T15:00:01Z" };

    const depois = aplicarEvento(comTurno, evento);

    expect(depois.comunicacoes).toEqual([comunicacao(AGORA)]);
    expect(depois.turnos).toBe(comTurno.turnos);
    expect(depois.ultimaSequencia).toBe(2);
  });
});
