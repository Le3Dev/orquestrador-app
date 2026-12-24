import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { JanelaDaCota } from "../api/tipos";
import { janelaVigente, mesclarCota } from "../formatacao";
import { useCotaVigente } from "./useCotaVigente";

const AGORA = new Date("2026-11-08T12:00:00Z");
const janela = (renovaEm: string | null): JanelaDaCota => ({ nome: "5 horas", utilizacao: 0.8, renovaEm, situacao: "allowed_warning" });

describe("janelaVigente", () => {
  it("mantém a janela cuja renovação ainda não chegou ou não existe", () => {
    const futura = janela("2026-11-08T13:00:00Z");
    expect(janelaVigente(futura, AGORA)).toBe(futura);
    const semHorario = janela(null);
    expect(janelaVigente(semHorario, AGORA)).toBe(semHorario);
  });

  it("marca como vencida (uso desconhecido) quando a renovação já passou", () => {
    expect(janelaVigente(janela("2026-11-08T11:59:00Z"), AGORA)).toEqual({
      nome: "5 horas",
      utilizacao: 0,
      renovaEm: "2026-11-08T11:59:00Z",
      situacao: "ok",
      vencida: true,
    });
  });
});

describe("mesclarCota", () => {
  it("mantém a janela que o evento novo não trouxe e troca a que ele trouxe", () => {
    const sessao = { ...janela("2026-11-08T13:00:00Z"), nome: "5 horas" };
    const semana = { ...janela("2026-11-12T13:00:00Z"), nome: "7 dias", utilizacao: 0.42 };
    const novaSessao = { ...sessao, utilizacao: 0.17 };
    const mesclada = mesclarCota([sessao, semana], [novaSessao]);
    expect(mesclada).toHaveLength(2);
    expect(mesclada).toEqual(expect.arrayContaining([semana, novaSessao]));
    expect(mesclarCota(null, [novaSessao])).toEqual([novaSessao]);
  });
});

function Sonda({ cota }: { cota: JanelaDaCota[] | null }) {
  const vigente = useCotaVigente(cota);
  return <p data-testid="uso">{vigente?.map((j) => (j.vencida === true ? "vencida" : j.utilizacao)).join(",") ?? "nada"}</p>;
}

describe("useCotaVigente", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(AGORA);
  });
  afterEach(() => vi.useRealTimers());

  it("marca a janela como vencida sozinho quando a renovação chega, sem novo evento", () => {
    render(<Sonda cota={[janela("2026-11-08T12:00:30Z")]} />);
    expect(screen.getByTestId("uso").textContent).toBe("0.8");
    act(() => {
      vi.advanceTimersByTime(31_000);
    });
    expect(screen.getByTestId("uso").textContent).toBe("vencida");
  });

  it("já mostra vencida se a renovação passou antes da leitura chegar", () => {
    render(<Sonda cota={[janela("2026-11-08T11:00:00Z")]} />);
    expect(screen.getByTestId("uso").textContent).toBe("vencida");
  });
});
