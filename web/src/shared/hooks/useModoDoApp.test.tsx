import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "../../i18n";
import { api, ErroDaApi } from "../api/cliente";
import type { DadosDasPreferencias } from "../api/tipos";
import { fixarModoDoAppParaTestes } from "../modoDoApp";
import { reiniciarModoDoAppParaTestes, useModoDoApp } from "./useModoDoApp";

const preferencias = (modoDoApp: "simples" | "avancado"): DadosDasPreferencias => ({
  instrucoesPadrao: "",
  subagentesProntos: [],
  motorPadrao: null,
  modoDoApp,
});

function Rotulo({ id }: { id: string }) {
  const { modo } = useModoDoApp();
  return (
    <span data-testid={id}>
      {modo}:{t("canvasConfiguracoes.menuNovo.novoOrquestrador")}
    </span>
  );
}

describe("useModoDoApp", () => {
  beforeEach(() => {
    localStorage.clear();
    fixarModoDoAppParaTestes(null);
    reiniciarModoDoAppParaTestes();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    fixarModoDoAppParaTestes("avancado");
  });

  it("começa carregando, lê o modo do servidor uma vez só e guarda para a próxima abertura", async () => {
    const ler = vi.spyOn(api, "lerPreferencias").mockResolvedValue(preferencias("simples"));
    const { result } = renderHook(() => useModoDoApp());
    renderHook(() => useModoDoApp());

    expect(result.current.carregando).toBe(true);
    expect(result.current.modo).toBe("avancado");
    await waitFor(() => expect(result.current.carregando).toBe(false));
    expect(result.current.modo).toBe("simples");
    expect(result.current.erro).toBeNull();
    expect(ler).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("orquestrador.modoDoApp")).toBe("simples");
  });

  it("definirModo grava no servidor e todos os componentes veem a troca, com o vocabulário novo", async () => {
    vi.spyOn(api, "lerPreferencias").mockResolvedValue(preferencias("avancado"));
    const alterar = vi.spyOn(api, "alterarPreferencias").mockResolvedValue(preferencias("simples"));
    const { result } = renderHook(() => useModoDoApp());
    render(
      <>
        <Rotulo id="a" />
        <Rotulo id="b" />
      </>,
    );
    await waitFor(() => expect(result.current.carregando).toBe(false));
    expect(screen.getByTestId("a")).toHaveTextContent("avancado:Novo orquestrador");

    await act(() => result.current.definirModo("simples"));

    expect(alterar).toHaveBeenCalledWith({ modoDoApp: "simples" });
    expect(screen.getByTestId("a")).toHaveTextContent("simples:Nova tarefa");
    expect(screen.getByTestId("b")).toHaveTextContent("simples:Nova tarefa");
  });

  it("se o servidor recusa a troca, volta ao modo anterior e explica o erro", async () => {
    vi.spyOn(api, "lerPreferencias").mockResolvedValue(preferencias("avancado"));
    vi.spyOn(api, "alterarPreferencias").mockRejectedValue(new ErroDaApi("Servidor ocupado.", 500));
    const { result } = renderHook(() => useModoDoApp());
    await waitFor(() => expect(result.current.carregando).toBe(false));

    await act(() => result.current.definirModo("simples"));

    expect(result.current.modo).toBe("avancado");
    expect(result.current.erro).toBe("Não deu para trocar o modo do app: Servidor ocupado.");
  });

  it("sem servidor, fica no último modo guardado e explica o erro", async () => {
    localStorage.setItem("orquestrador.modoDoApp", "simples");
    fixarModoDoAppParaTestes(null);
    vi.spyOn(api, "lerPreferencias").mockRejectedValue(new Error("Sem conexão."));
    const { result } = renderHook(() => useModoDoApp());

    await waitFor(() => expect(result.current.carregando).toBe(false));
    expect(result.current.modo).toBe("simples");
    expect(result.current.erro).toBe("Não deu para saber o modo do app (Sem conexão.). Usando o último escolhido.");
  });
});
