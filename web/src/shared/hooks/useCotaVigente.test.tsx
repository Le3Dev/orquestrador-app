import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { JanelaDaCota } from "../api/tipos";
import { janelaVigente } from "../formatacao";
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

  it("zera o uso quando a renovação já passou", () => {
    expect(janelaVigente(janela("2026-11-08T11:59:00Z"), AGORA)).toEqual({
      nome: "5 horas",
      utilizacao: 0,
      renovaEm: null,
      situacao: "ok",
    });
  });
});

function Sonda({ cota }: { cota: JanelaDaCota[] | null }) {
  const vigente = useCotaVigente(cota);
  return <p data-testid="uso">{vigente?.map((j) => j.utilizacao).join(",") ?? "nada"}</p>;
}

describe("useCotaVigente", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(AGORA);
  });
  afterEach(() => vi.useRealTimers());

  it("zera a janela sozinho quando a renovação chega, sem novo evento", () => {
    render(<Sonda cota={[janela("2026-11-08T12:00:30Z")]} />);
    expect(screen.getByTestId("uso").textContent).toBe("0.8");
    act(() => {
      vi.advanceTimersByTime(31_000);
    });
    expect(screen.getByTestId("uso").textContent).toBe("0");
  });

  it("já mostra zero se a renovação passou antes da leitura chegar", () => {
    render(<Sonda cota={[janela("2026-11-08T11:00:00Z")]} />);
    expect(screen.getByTestId("uso").textContent).toBe("0");
  });
});
