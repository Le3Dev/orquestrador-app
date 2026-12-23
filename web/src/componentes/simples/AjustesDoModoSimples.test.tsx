import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { AjustesDoModoSimples } from "./AjustesDoModoSimples";

const definirModo = vi.fn(async () => undefined);

vi.mock("../../shared/hooks/useModoDoApp", () => ({
  useModoDoApp: () => ({ modo: "simples", definirModo, carregando: false, erro: null }),
}));

function dependencias() {
  return {
    disponivel: () => true,
    situacao: vi.fn(async (motor: "claude" | "codex") =>
      motor === "codex" ? { instalado: true, logado: true } : { instalado: true, logado: false },
    ),
    instalar: vi.fn(async () => undefined),
    entrar: vi.fn(async () => undefined),
    aoProgredir: vi.fn(() => () => undefined),
    estadoDoTelegram: vi.fn(async () => ({ situacao: "conectado" as const, nomeDoBot: "@ana_bot" })),
  };
}

describe("Ajustes do Modo Simples", () => {
  beforeEach(() => definirModo.mockClear());

  it("troca para o Modo Avançado, com a frase do que muda", async () => {
    render(<AjustesDoModoSimples aoAbrirTelegram={vi.fn()} aoAbrirConexoes={vi.fn()} dependencias={dependencias()} />);
    expect(screen.getByRole("radio", { name: "Simples" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText(/os nomes mudam. Seus trabalhos continuam os mesmos/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Avançado" }));
    await waitFor(() => expect(definirModo).toHaveBeenCalledWith("avancado"));
  });

  it("mostra a situação das IAs e entra na que falta", async () => {
    const dep = dependencias();
    render(<AjustesDoModoSimples aoAbrirTelegram={vi.fn()} aoAbrirConexoes={vi.fn()} dependencias={dep} />);
    expect(await screen.findByText("Conectada")).toBeInTheDocument();
    expect(await screen.findByText("Instalada, falta entrar na sua conta")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    await waitFor(() => expect(dep.entrar).toHaveBeenCalledWith("claude"));
  });

  it("mostra o Telegram conectado e abre a aba dele", async () => {
    const aoAbrirTelegram = vi.fn();
    render(<AjustesDoModoSimples aoAbrirTelegram={aoAbrirTelegram} aoAbrirConexoes={vi.fn()} dependencias={dependencias()} />);
    expect(await screen.findByText("Conectado @ana_bot")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ver" }));
    expect(aoAbrirTelegram).toHaveBeenCalled();
  });
});
