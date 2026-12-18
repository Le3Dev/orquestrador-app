import { fixarIdiomaParaTestes } from "../../i18n";
import { act, fireEvent, render, screen } from "@testing-library/react";

import type { PonteDaLicenca, StatusDaLicencaParaOApp } from "../../shared/ponteDaLicenca";
import { AbaDaConta } from "./AbaDaConta";

describe("AbaDaConta", () => {
  it("no navegador (sem ponte da licença), diz onde a licença aparece, sem cota nem troca de conta", () => {
    render(<AbaDaConta ponteDaLicenca={null} />);
    expect(screen.getByRole("heading", { level: 3, name: "Licença" })).toBeInTheDocument();
    expect(screen.getByText("A licença aparece no app instalado.")).toBeInTheDocument();
    expect(screen.queryByTestId("cartao-da-licenca")).not.toBeInTheDocument();
    expect(screen.queryByRole("meter")).not.toBeInTheDocument();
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

    it("em inglês, formata a validade e permite revelar e ocultar o código", async () => {
      fixarIdiomaParaTestes("en");
      try {
        render(<AbaDaConta ponteDaLicenca={ponteCom(status)} />);
        expect(await screen.findByText(/valid until December 25, 2026/)).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Reveal" }));
        fireEvent.click(screen.getByRole("button", { name: "Hide" }));
        expect(screen.getByRole("button", { name: "Reveal" })).toBeInTheDocument();
      } finally {
        fixarIdiomaParaTestes("pt-BR");
      }
    });

    it("mostra e-mail, plano e validade em pt-BR, com o código mascarado", async () => {
      render(<AbaDaConta ponteDaLicenca={ponteCom(status)} />);
      expect(await screen.findByText("ana@exemplo.com")).toBeInTheDocument();
      expect(screen.getByRole("heading", { level: 3, name: "Licença" })).toBeInTheDocument();
      expect(screen.getByTestId("codigo-de-ativacao")).toHaveTextContent("ORQ-••••-••••-AB12");
      expect(screen.queryByText("ORQ-1234-5678-AB12")).not.toBeInTheDocument();
      expect(screen.getByText(/válida até 25 de dezembro de 2026/)).toBeInTheDocument();
    });

    it("Revelar mostra o código completo e Ocultar volta a mascarar", async () => {
      render(<AbaDaConta ponteDaLicenca={ponteCom(status)} />);
      fireEvent.click(await screen.findByRole("button", { name: "Revelar" }));
      expect(screen.getByTestId("codigo-de-ativacao")).toHaveTextContent("ORQ-1234-5678-AB12");
      fireEvent.click(screen.getByRole("button", { name: "Ocultar" }));
      expect(screen.getByTestId("codigo-de-ativacao")).toHaveTextContent("ORQ-••••-••••-AB12");
    });

    it("Copiar grava o código completo na área de transferência e avisa Copiado", async () => {
      Object.defineProperty(navigator, "clipboard", { value: { writeText: escrever }, configurable: true });
      render(<AbaDaConta ponteDaLicenca={ponteCom(status)} />);
      fireEvent.click(await screen.findByRole("button", { name: "Copiar" }));
      expect(escrever).toHaveBeenCalledWith("ORQ-1234-5678-AB12");
      expect(await screen.findByRole("button", { name: "Copiado" })).toBeInTheDocument();
    });

    it("código nulo mostra o aviso curto e sem botões de código", async () => {
      render(<AbaDaConta ponteDaLicenca={ponteCom({ ...status, codigoDeAtivacao: null })} />);
      expect(await screen.findByText("Reative a licença para ver o código.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Revelar" })).not.toBeInTheDocument();
    });

    it("sem e-mail ou com a chamada falhando, o cartão não aparece", async () => {
      const { unmount } = render(<AbaDaConta ponteDaLicenca={ponteCom({ ...status, email: null })} />);
      await act(async () => {
        await Promise.resolve();
      });
      expect(screen.queryByTestId("cartao-da-licenca")).not.toBeInTheDocument();
      unmount();
      const falha: PonteDaLicenca = { status: vi.fn().mockRejectedValue(new Error("x")) };
      render(<AbaDaConta ponteDaLicenca={falha} />);
      await act(async () => {
        await Promise.resolve();
      });
      expect(screen.queryByTestId("cartao-da-licenca")).not.toBeInTheDocument();
    });
  });
});
