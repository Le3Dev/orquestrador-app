import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, ErroDaApi } from "../../shared/api/cliente";
import { apiDasRotinas } from "../../shared/api/rotinas";
import type { AcaoDeCriarRotina } from "../../shared/api/tipos";
import { CartaoDeRotina } from "./CartaoDeRotina";

const ACAO: AcaoDeCriarRotina = {
  tipo: "criar_rotina",
  rotina: {
    nome: "Revisar PRs",
    gatilho: { tipo: "evento", fonte: "github", evento: "pr_aberto", filtro: { repositorios: ["dono/repo"] } },
    etapas: [{ tipo: "pedido", orquestradorId: "o1", texto: "Revise o PR.", modo: "execucao" }],
  },
};

const ORQUESTRADORES = [{ id: "o1", nome: "Backend" }] as never;

afterEach(() => vi.restoreAllMocks());

describe("CartaoDeRotina", () => {
  it("mostra nome, gatilho e etapas e só cria no clique", async () => {
    const criar = vi.spyOn(apiDasRotinas, "criar").mockResolvedValue({} as never);
    render(<CartaoDeRotina acao={ACAO} orquestradores={ORQUESTRADORES} />);

    expect(screen.getByText("Revisar PRs")).toBeTruthy();
    expect(screen.getByText(/pull request for aberto no GitHub \(dono\/repo\)/)).toBeTruthy();
    expect(screen.getByText(/Pedir a Backend: Revise o PR\./)).toBeTruthy();
    expect(criar).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "criar" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "criada ✓" })).toBeTruthy());
    expect(criar).toHaveBeenCalledWith(ACAO.rotina);
  });

  it("mostra o erro do servidor e permite tentar de novo", async () => {
    vi.spyOn(apiDasRotinas, "criar").mockRejectedValue(new ErroDaApi("Escolha ao menos um dia.", 400));
    render(<CartaoDeRotina acao={ACAO} orquestradores={ORQUESTRADORES} />);

    fireEvent.click(screen.getByRole("button", { name: "criar" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Escolha ao menos um dia."));
    expect(screen.getByRole("button", { name: "tentar de novo" })).toBeTruthy();
  });

  it("grava a resolução no servidor ao criar e ao descartar", async () => {
    vi.spyOn(apiDasRotinas, "criar").mockResolvedValue({} as never);
    const resolver = vi.spyOn(api, "resolverAcaoDoChat").mockResolvedValue({ resolucao: "feita" });
    const { unmount } = render(<CartaoDeRotina acao={ACAO} orquestradores={ORQUESTRADORES} mensagemId="m1" indice={2} />);
    fireEvent.click(screen.getByRole("button", { name: "criar" }));
    await waitFor(() => expect(resolver).toHaveBeenCalledWith("m1", 2, "feita"));
    unmount();

    render(<CartaoDeRotina acao={ACAO} orquestradores={ORQUESTRADORES} mensagemId="m1" indice={3} />);
    fireEvent.click(screen.getByRole("button", { name: "descartar" }));
    expect(resolver).toHaveBeenCalledWith("m1", 3, "descartada");
  });

  it("depois de recarregar, o estado vindo do servidor mantém o cartão encerrado", () => {
    const criar = vi.spyOn(apiDasRotinas, "criar");
    const { unmount } = render(<CartaoDeRotina acao={ACAO} orquestradores={ORQUESTRADORES} resolvida="feita" />);
    expect((screen.getByRole("button", { name: "criada ✓" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "descartar" })).toBeNull();
    unmount();

    render(<CartaoDeRotina acao={ACAO} orquestradores={ORQUESTRADORES} resolvida="descartada" />);
    expect((screen.getByRole("button", { name: "descartada" }) as HTMLButtonElement).disabled).toBe(true);
    expect(criar).not.toHaveBeenCalled();
  });

  it("clicar duas vezes seguidas em criar só cria uma rotina", async () => {
    const criar = vi.spyOn(apiDasRotinas, "criar").mockResolvedValue({} as never);
    render(<CartaoDeRotina acao={ACAO} orquestradores={ORQUESTRADORES} />);
    const botao = screen.getByRole("button", { name: "criar" });
    fireEvent.click(botao);
    fireEvent.click(botao);
    await waitFor(() => expect(screen.getByRole("button", { name: "criada ✓" })).toBeTruthy());
    expect(criar).toHaveBeenCalledTimes(1);
  });

  it("descartar encerra o cartão sem criar", () => {
    const criar = vi.spyOn(apiDasRotinas, "criar");
    render(<CartaoDeRotina acao={ACAO} orquestradores={ORQUESTRADORES} />);

    fireEvent.click(screen.getByRole("button", { name: "descartar" }));
    expect((screen.getByRole("button", { name: "descartada" }) as HTMLButtonElement).disabled).toBe(true);
    expect(criar).not.toHaveBeenCalled();
  });
});
