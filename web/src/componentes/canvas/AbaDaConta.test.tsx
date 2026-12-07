import { act, fireEvent, render, screen } from "@testing-library/react";

import type { JanelaDaCota } from "../../shared/api/tipos";
import type { PonteDaLicenca, StatusDaLicencaParaOApp } from "../../shared/ponteDaLicenca";
import { AbaDaConta } from "./AbaDaConta";
import { nomeLegivelDaCota } from "./usoDoSistema";

const agora = new Date(2026, 10, 10, 12, 0, 0);
const emHoras = (horas: number) => new Date(agora.getTime() + horas * 3_600_000).toISOString();

describe("AbaDaConta", () => {
  it("dá nomes legíveis às janelas que o Claude manda", () => {
    expect(nomeLegivelDaCota("5 horas")).toBe("Cota da sessão");
    expect(nomeLegivelDaCota("7 dias")).toBe("Cota da semana");
    expect(nomeLegivelDaCota("7 dias (Opus)")).toBe("Cota da semana (Opus)");
    expect(nomeLegivelDaCota("Créditos extras")).toBe("Cota de Créditos extras");
  });

  it("lista cada janela com barra, percentual usado e quando renova", () => {
    const cota: JanelaDaCota[] = [
      { nome: "5 horas", utilizacao: 0.42, renovaEm: emHoras(3), situacao: "allowed" },
      { nome: "7 dias", utilizacao: 0.61, renovaEm: emHoras(1.5), situacao: "allowed" },
    ];
    render(<AbaDaConta cota={cota} agora={agora} />);

    const sessao = screen.getByRole("meter", { name: "Cota da sessão" });
    expect(sessao).toHaveAttribute("aria-valuenow", "42");
    expect(sessao).toHaveAttribute("aria-valuetext", "42% usada");
    expect(screen.getByText("42% usada · renova em 3 h")).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: "Cota da semana" })).toHaveAttribute("aria-valuenow", "61");
    expect(screen.getByText("61% usada · renova em 1 h 30 min")).toBeInTheDocument();
  });

  it("janela alta fica vermelha e a rejeitada avisa que está no limite", () => {
    const cota: JanelaDaCota[] = [{ nome: "7 dias", utilizacao: 1, renovaEm: null, situacao: "rejected" }];
    render(<AbaDaConta cota={cota} agora={agora} />);
    expect(screen.getByRole("meter", { name: "Cota da semana" })).toHaveClass("cfgapp-barra-alta");
    expect(screen.getByText("no limite ·")).toBeInTheDocument();
    expect(screen.getByText(/sem horário de renovação/)).toBeInTheDocument();
  });

  it("janela vencida mostra uso desconhecido, sem barra preenchida nem alerta", () => {
    const cota: JanelaDaCota[] = [
      { nome: "5 horas", utilizacao: 0, renovaEm: emHoras(-1), situacao: "ok", vencida: true },
    ];
    render(<AbaDaConta cota={cota} agora={agora} />);
    const sessao = screen.getByRole("meter", { name: "Cota da sessão" });
    expect(sessao).not.toHaveAttribute("aria-valuenow");
    expect(sessao).toHaveAttribute("aria-valuetext", "uso desconhecido");
    expect(sessao).not.toHaveClass("cfgapp-barra-alta");
    expect(screen.getByText(/já renovou: o uso atualiza no próximo pedido/)).toBeInTheDocument();
    expect(screen.queryByText(/% usada/)).not.toBeInTheDocument();
  });

  it("sem cota (nula ou vazia), diz que o uso aparece depois do primeiro pedido", () => {
    const { rerender } = render(<AbaDaConta cota={null} />);
    expect(screen.getByText("O uso aparece depois do primeiro pedido.")).toBeInTheDocument();
    rerender(<AbaDaConta cota={[]} />);
    expect(screen.getByText("O uso aparece depois do primeiro pedido.")).toBeInTheDocument();
    expect(screen.queryByRole("meter")).not.toBeInTheDocument();
  });

  it("no navegador (sem ponte da licença), não mostra o cartão nem troca de conta", () => {
    render(<AbaDaConta cota={null} />);
    expect(screen.queryByTestId("cartao-da-licenca")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Trocar" })).not.toBeInTheDocument();
  });

  describe("cartão da Licença", () => {
    const status: StatusDaLicencaParaOApp = {
      conectado: true,
      email: "ana@exemplo.com",
      codigoDeAtivacao: "ORQ-1234-5678-AB12",
      plano: "mensal",
      expiraEm: null,
      pagaAte: new Date(2026, 11, 25, 12).getTime(),
      nomeDaMaquina: "PC",
    };
    const ponteCom = (dados: StatusDaLicencaParaOApp): PonteDaLicenca => ({ status: vi.fn().mockResolvedValue(dados) });
    const escrever = vi.fn().mockResolvedValue(undefined);

    beforeEach(() => {
      escrever.mockClear();
      Object.defineProperty(navigator, "clipboard", { value: { writeText: escrever }, configurable: true });
    });

    it("mostra e-mail, plano e validade em pt-BR, com o código mascarado", async () => {
      render(<AbaDaConta cota={null} ponteDaLicenca={ponteCom(status)} />);
      expect(await screen.findByText("ana@exemplo.com")).toBeInTheDocument();
      expect(screen.getByTestId("codigo-de-ativacao")).toHaveTextContent("ORQ-••••-••••-AB12");
      expect(screen.queryByText("ORQ-1234-5678-AB12")).not.toBeInTheDocument();
      expect(screen.getByText(/válida até 25 de dezembro de 2026/)).toBeInTheDocument();
    });

    it("Revelar mostra o código completo e Ocultar volta a mascarar", async () => {
      render(<AbaDaConta cota={null} ponteDaLicenca={ponteCom(status)} />);
      fireEvent.click(await screen.findByRole("button", { name: "Revelar" }));
      expect(screen.getByTestId("codigo-de-ativacao")).toHaveTextContent("ORQ-1234-5678-AB12");
      fireEvent.click(screen.getByRole("button", { name: "Ocultar" }));
      expect(screen.getByTestId("codigo-de-ativacao")).toHaveTextContent("ORQ-••••-••••-AB12");
    });

    it("Copiar grava o código completo na área de transferência e avisa Copiado", async () => {
      Object.defineProperty(navigator, "clipboard", { value: { writeText: escrever }, configurable: true });
      render(<AbaDaConta cota={null} ponteDaLicenca={ponteCom(status)} />);
      fireEvent.click(await screen.findByRole("button", { name: "Copiar" }));
      expect(escrever).toHaveBeenCalledWith("ORQ-1234-5678-AB12");
      expect(await screen.findByRole("button", { name: "Copiado" })).toBeInTheDocument();
    });

    it("código nulo mostra o aviso curto e sem botões de código", async () => {
      render(<AbaDaConta cota={null} ponteDaLicenca={ponteCom({ ...status, codigoDeAtivacao: null })} />);
      expect(await screen.findByText(/Código não disponível — reative a licença/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Revelar" })).not.toBeInTheDocument();
    });

    it("sem e-mail ou com a chamada falhando, o cartão não aparece", async () => {
      const { unmount } = render(<AbaDaConta cota={null} ponteDaLicenca={ponteCom({ ...status, email: null })} />);
      await act(async () => {
        await Promise.resolve();
      });
      expect(screen.queryByTestId("cartao-da-licenca")).not.toBeInTheDocument();
      unmount();
      const falha: PonteDaLicenca = { status: vi.fn().mockRejectedValue(new Error("x")) };
      render(<AbaDaConta cota={null} ponteDaLicenca={falha} />);
      await act(async () => {
        await Promise.resolve();
      });
      expect(screen.queryByTestId("cartao-da-licenca")).not.toBeInTheDocument();
    });
  });
});
