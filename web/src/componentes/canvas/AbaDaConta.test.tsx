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
      expect(screen.queryByText(/teste grátis|cobrança/i)).not.toBeInTheDocument();
    });

    const testeAte = new Date(2030, 3, 8, 14, 35).getTime();

    it("mostra a primeira cobrança do teste anual em horário local e abre o portal", async () => {
      const abrirLink = vi.fn().mockResolvedValue(true);
      const ponte = ponteCom({ ...status, plano: "anual", testeAte, diasRestantesDoTeste: 1 });
      render(<AbaDaConta ponteDaLicenca={{ ...ponte, abrirLink }} />);
      expect(await screen.findByText("Teste grátis · 1 dia restante")).toBeInTheDocument();
      expect(screen.getByText("anual")).toBeInTheDocument();
      expect(screen.getByText(/Primeira cobrança automática/)).toHaveTextContent(/8 de abril de 2030.*14:35/);
      expect(screen.getByText(/cancele antes desse horário/)).toBeInTheDocument();
      expect(screen.queryByText(/válida até/)).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Gerenciar assinatura" }));
      expect(abrirLink).toHaveBeenCalledWith("portal");
    });

    it("mostra o fim do acesso sem anunciar cobrança no teste mensal cancelado", async () => {
      const ponte = ponteCom({ ...status, testeAte, diasRestantesDoTeste: 3, cancelamentoAgendado: true });
      render(<AbaDaConta ponteDaLicenca={ponte} />);
      expect(await screen.findByText("Teste grátis · 3 dias restantes")).toBeInTheDocument();
      expect(screen.getByText(/Cancelamento agendado/)).toHaveTextContent(/Acesso até .*8 de abril de 2030.*14:35/);
      expect(screen.queryByText(/cobrança|válida até/i)).not.toBeInTheDocument();
    });

    it("em inglês, mostra o teste de 7 dias com a primeira cobrança e o portal", async () => {
      fixarIdiomaParaTestes("en");
      try {
        const abrirLink = vi.fn().mockResolvedValue(true);
        const ponte = ponteCom({ ...status, plano: "anual", testeAte, diasRestantesDoTeste: 7 });
        render(<AbaDaConta ponteDaLicenca={{ ...ponte, abrirLink }} />);
        expect(await screen.findByText("Free trial · 7 days left")).toBeInTheDocument();
        expect(screen.getByText(/First automatic charge expected on/)).toHaveTextContent(/April 8, 2030.*2:35.*PM/);
        expect(screen.getByText(/cancel before that time/)).toBeInTheDocument();
        expect(screen.queryByText(/valid until/)).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Manage subscription" }));
        expect(abrirLink).toHaveBeenCalledWith("portal");
      } finally {
        fixarIdiomaParaTestes("pt-BR");
      }
    });

    it("em inglês, mostra o fim do acesso quando o cancelamento está agendado", async () => {
      fixarIdiomaParaTestes("en");
      try {
        render(<AbaDaConta ponteDaLicenca={ponteCom({ ...status, testeAte, diasRestantesDoTeste: 1, cancelamentoAgendado: true })} />);
        expect(await screen.findByText("Free trial · 1 day left")).toBeInTheDocument();
        expect(screen.getByText(/Cancellation scheduled/)).toHaveTextContent(/Access until .*April 8, 2030/);
        expect(screen.queryByText(/charge/i)).not.toBeInTheDocument();
      } finally {
        fixarIdiomaParaTestes("pt-BR");
      }
    });

    it("Revelar mostra o código completo e Ocultar volta a mascarar", async () => {      render(<AbaDaConta ponteDaLicenca={ponteCom(status)} />);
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
