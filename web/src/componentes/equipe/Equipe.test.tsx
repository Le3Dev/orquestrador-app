import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ErroDaApi } from "../../shared/api/cliente";
import { apiDaEquipe, type Assento, type DadosDaEquipe } from "../../shared/api/equipe";
import { AvisoDoMembroDaEquipe } from "./AvisoDoMembroDaEquipe";
import { BotaoDaMinhaEquipe } from "./BotaoDaMinhaEquipe";
import {
  descreverUltimoUso,
  diasNoMes,
  formatarCnpj,
  formatarConsumoDoMes,
  formatarTokens,
  formatarValor,
  mesesRecentes,
  nomeDoMes,
} from "./formatacaoDaEquipe";
import { PainelDaEquipe } from "./PainelDaEquipe";

function assento(parcial: Partial<Assento> & { id: string }): Assento {
  return {
    email: null,
    gestor: false,
    codigoDeAtivacao: null,
    vinculadoEm: null,
    ultimoUsoEm: null,
    consumoDoMes: null,
    ...parcial,
  };
}

function dadosDaEquipe(): DadosDaEquipe {
  return {
    equipe: {
      id: "eq1",
      razaoSocial: "Acme Ltda",
      cnpj: "12345678000190",
      assentosContratados: 3,
      assentosOcupados: 2,
      plano: "mensal",
      situacao: "ativa",
      pagaAte: Date.UTC(2027, 0, 31),
      assentosExcedentes: 0,
    },
    assentos: [
      assento({ id: "a1", email: "gestor@acme.com", gestor: true, codigoDeAtivacao: "GEST-0001", ultimoUsoEm: Date.now() }),
      assento({ id: "a2", email: "ana@acme.com", codigoDeAtivacao: "ANA-0002" }),
      assento({ id: "a3", codigoDeAtivacao: "VAGO-0003" }),
    ],
  };
}

beforeEach(() => {
  vi.spyOn(apiDaEquipe, "ler").mockResolvedValue(dadosDaEquipe());
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("botão Minha equipe e aviso do membro", () => {
  it("mostra o botão só ao gestor e abre a tela", async () => {
    vi.spyOn(apiDaEquipe, "lerSituacao").mockResolvedValue({ ehGestor: true, equipe: { id: "eq1", nome: "Acme" } });
    render(<BotaoDaMinhaEquipe />);
    fireEvent.click(await screen.findByRole("button", { name: "Minha equipe" }));
    expect(await screen.findByRole("dialog", { name: "Minha equipe" })).toBeTruthy();
  });

  it("não mostra o botão ao membro", async () => {
    const lida = vi.spyOn(apiDaEquipe, "lerSituacao").mockResolvedValue({ ehGestor: false, equipe: { id: "eq1", nome: "Acme" } });
    render(<BotaoDaMinhaEquipe />);
    await waitFor(() => expect(lida).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Minha equipe" })).toBeNull();
  });

  it("mostra o aviso só ao membro", async () => {
    vi.spyOn(apiDaEquipe, "lerSituacao").mockResolvedValue({ ehGestor: false, equipe: { id: "eq1", nome: "Acme" } });
    render(<AvisoDoMembroDaEquipe />);
    expect((await screen.findByTestId("aviso-do-membro-da-equipe")).textContent).toContain("Assento da empresa Acme");
  });

  it("não mostra o aviso ao gestor nem a quem não tem equipe", async () => {
    const lida = vi
      .spyOn(apiDaEquipe, "lerSituacao")
      .mockResolvedValueOnce({ ehGestor: true, equipe: { id: "eq1", nome: "Acme" } })
      .mockResolvedValueOnce({ ehGestor: false, equipe: null });
    render(<AvisoDoMembroDaEquipe />);
    render(<AvisoDoMembroDaEquipe />);
    await waitFor(() => expect(lida).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId("aviso-do-membro-da-equipe")).toBeNull();
  });
});

describe("PainelDaEquipe", () => {
  it("lista os assentos com cabeçalho, vago, selo do gestor e consumo", async () => {
    render(<PainelDaEquipe aoFechar={() => {}} />);
    const cabecalho = await screen.findByTestId("cabecalho-da-equipe");
    expect(cabecalho.textContent).toContain("Acme Ltda");
    expect(cabecalho.textContent).toContain("12.345.678/0001-90");
    expect(cabecalho.textContent).toContain("2 de 3 assentos ocupados");
    expect(within(screen.getByTestId("assento-a1")).getByText("Gestor")).toBeTruthy();
    expect(within(screen.getByTestId("assento-a3")).getByText("Vago")).toBeTruthy();
    expect(within(screen.getByTestId("assento-a2")).getByText("Nunca usou")).toBeTruthy();
    expect(within(screen.getByTestId("assento-a2")).getAllByText("—").length).toBeGreaterThan(0);
  });

  it("mostra o erro ao carregar", async () => {
    vi.spyOn(apiDaEquipe, "ler").mockRejectedValue(new ErroDaApi("Só o gestor vê a equipe.", 403));
    render(<PainelDaEquipe aoFechar={() => {}} />);
    expect((await screen.findByRole("alert")).textContent).toContain("Só o gestor vê a equipe.");
  });

  it("vincula um e-mail num assento vago", async () => {
    const vincular = vi
      .spyOn(apiDaEquipe, "vincular")
      .mockResolvedValue(assento({ id: "a3", email: "bia@acme.com", codigoDeAtivacao: "VAGO-0003" }));
    render(<PainelDaEquipe aoFechar={() => {}} />);
    const linha = await screen.findByTestId("assento-a3");
    fireEvent.change(within(linha).getByLabelText("E-mail da pessoa"), { target: { value: "bia@acme.com" } });
    fireEvent.click(within(linha).getByRole("button", { name: "Vincular" }));
    await waitFor(() => expect(within(screen.getByTestId("assento-a3")).getByText("bia@acme.com")).toBeTruthy());
    expect(vincular).toHaveBeenCalledWith("a3", "bia@acme.com");
    expect(screen.getByTestId("cabecalho-da-equipe").textContent).toContain("3 de 3 assentos ocupados");
  });

  it("não envia e-mail inválido", async () => {
    const vincular = vi.spyOn(apiDaEquipe, "vincular");
    render(<PainelDaEquipe aoFechar={() => {}} />);
    const linha = await screen.findByTestId("assento-a3");
    fireEvent.change(within(linha).getByLabelText("E-mail da pessoa"), { target: { value: "bia" } });
    fireEvent.click(within(linha).getByRole("button", { name: "Vincular" }));
    expect(within(linha).getByRole("alert").textContent).toContain("e-mail válido");
    expect(vincular).not.toHaveBeenCalled();
  });

  it("mostra a mensagem do servidor no erro 409 ao vincular", async () => {
    vi.spyOn(apiDaEquipe, "vincular").mockRejectedValue(new ErroDaApi("Este e-mail já tem assinatura própria.", 409));
    render(<PainelDaEquipe aoFechar={() => {}} />);
    const linha = await screen.findByTestId("assento-a3");
    fireEvent.change(within(linha).getByLabelText("E-mail da pessoa"), { target: { value: "bia@acme.com" } });
    fireEvent.click(within(linha).getByRole("button", { name: "Vincular" }));
    expect((await within(linha).findByRole("alert")).textContent).toContain("Este e-mail já tem assinatura própria.");
  });

  it("desvincula só depois de confirmar", async () => {
    const desvincular = vi.spyOn(apiDaEquipe, "desvincular").mockResolvedValue(assento({ id: "a2", codigoDeAtivacao: "NOVO-0002" }));
    render(<PainelDaEquipe aoFechar={() => {}} />);
    const linha = await screen.findByTestId("assento-a2");
    fireEvent.click(within(linha).getByRole("button", { name: "Desvincular" }));
    expect(desvincular).not.toHaveBeenCalled();
    expect(within(linha).getByRole("alertdialog").textContent).toContain("perde o acesso em até 1 dia");
    fireEvent.click(within(linha).getByRole("button", { name: "Confirmar desvínculo" }));
    await waitFor(() => expect(within(screen.getByTestId("assento-a2")).getByText("Vago")).toBeTruthy());
    expect(desvincular).toHaveBeenCalledWith("a2");
  });

  it("o gestor não tem botão de desvincular", async () => {
    render(<PainelDaEquipe aoFechar={() => {}} />);
    const linha = await screen.findByTestId("assento-a1");
    expect(within(linha).queryByRole("button", { name: "Desvincular" })).toBeNull();
  });

  it("a quantidade mínima é 2 e não fica abaixo dos ocupados", async () => {
    const alterar = vi.spyOn(apiDaEquipe, "alterarAssentosContratados");
    render(<PainelDaEquipe aoFechar={() => {}} />);
    const campo = await screen.findByLabelText("Assentos contratados");
    const botao = screen.getByRole("button", { name: "Alterar assentos" }) as HTMLButtonElement;
    fireEvent.change(campo, { target: { value: "1" } });
    expect(screen.getByText("O mínimo é de 2 assentos.")).toBeTruthy();
    expect(botao.disabled).toBe(true);
    fireEvent.submit(campo.closest("form") as HTMLFormElement);
    expect(alterar).not.toHaveBeenCalled();
  });

  it("altera a quantidade de assentos", async () => {
    const alterar = vi
      .spyOn(apiDaEquipe, "alterarAssentosContratados")
      .mockResolvedValue({ ...dadosDaEquipe().equipe, assentosContratados: 5 });
    render(<PainelDaEquipe aoFechar={() => {}} />);
    const campo = await screen.findByLabelText("Assentos contratados");
    fireEvent.change(campo, { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Alterar assentos" }));
    expect(await screen.findByText("Quantidade de assentos alterada.")).toBeTruthy();
    expect(alterar).toHaveBeenCalledWith(5);
    expect(screen.getByTestId("cabecalho-da-equipe").textContent).toContain("2 de 5 assentos ocupados");
  });

  it("alerta quando há assentos excedentes", async () => {
    const dados = dadosDaEquipe();
    vi.spyOn(apiDaEquipe, "ler").mockResolvedValue({ ...dados, equipe: { ...dados.equipe, assentosExcedentes: 2 } });
    render(<PainelDaEquipe aoFechar={() => {}} />);
    expect((await screen.findByRole("alert")).textContent).toContain("Desvincule alguém");
  });
});

describe("consumo do mês na lista de assentos", () => {
  it("mostra pedidos e tokens formatados", async () => {
    const dados = dadosDaEquipe();
    dados.assentos = dados.assentos.map((item) =>
      item.id === "a2" ? { ...item, consumoDoMes: { pedidos: 42, subagentes: 7, tokens: 1_234_567 } } : item,
    );
    vi.spyOn(apiDaEquipe, "ler").mockResolvedValue(dados);
    render(<PainelDaEquipe aoFechar={() => {}} />);
    expect(within(await screen.findByTestId("assento-a2")).getByText("42 pedidos · 1,2 mi tokens")).toBeTruthy();
  });
});

describe("aba Consumo", () => {
  const [mesAtual = "", mesAnterior = ""] = mesesRecentes();

  async function abrirConsumo() {
    render(<PainelDaEquipe aoFechar={() => {}} />);
    fireEvent.click(await screen.findByRole("tab", { name: "Consumo" }));
  }

  it("só carrega ao abrir a aba e começa no mês atual", async () => {
    const lerConsumo = vi.spyOn(apiDaEquipe, "lerConsumo").mockResolvedValue({
      mes: mesAtual,
      pessoas: [
        {
          email: "ana@acme.com",
          assentoId: "a2",
          dias: [
            { dia: `${mesAtual}-01`, pedidos: 3, subagentes: 1, tokensDeEntrada: 1000, tokensDeSaida: 500 },
            { dia: `${mesAtual}-02`, pedidos: 2, subagentes: 2, tokensDeEntrada: 10_000, tokensDeSaida: 1000 },
          ],
        },
        { email: "ex@acme.com", assentoId: null, dias: [] },
      ],
    });
    render(<PainelDaEquipe aoFechar={() => {}} />);
    await screen.findByTestId("cabecalho-da-equipe");
    expect(lerConsumo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("tab", { name: "Consumo" }));
    const ana = await screen.findByTestId("consumo-ana@acme.com");
    expect(lerConsumo).toHaveBeenCalledWith(mesAtual);
    expect((screen.getByLabelText("Mês") as HTMLSelectElement).value).toBe(mesAtual);
    expect(ana.textContent).toContain("5");
    expect(ana.textContent).toContain("12,5 mil");
    expect(within(ana).queryByText("desvinculada")).toBeNull();
    expect(within(screen.getByTestId("consumo-ex@acme.com")).getByText("desvinculada")).toBeTruthy();
    expect(screen.getByText(/contagens, nunca o conteúdo/)).toBeTruthy();
  });

  it("troca de mês pede o consumo do mês escolhido", async () => {
    const lerConsumo = vi
      .spyOn(apiDaEquipe, "lerConsumo")
      .mockImplementation((mes) => Promise.resolve({ mes, pessoas: [] }));
    await abrirConsumo();
    await screen.findByText("Ninguém usou o app neste mês ainda.");
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Mês"), { target: { value: mesAnterior } });
      await Promise.resolve();
    });
    expect(lerConsumo).toHaveBeenLastCalledWith(mesAnterior);
    expect(await screen.findByText("Ninguém usou o app neste mês ainda.")).toBeTruthy();
    expect(screen.getAllByRole("option")).toHaveLength(13);
  });

  it("a API monta o endereço com ?mes=", async () => {
    const buscar = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ mes: "2026-11", pessoas: [] }), { status: 200, headers: { "Content-Type": "application/json" } }));
    await apiDaEquipe.lerConsumo("2026-11");
    expect(String(buscar.mock.calls[0]?.[0])).toBe("/api/equipe/consumo?mes=2026-11");
  });

  it("mostra o erro e tenta de novo", async () => {
    const lerConsumo = vi
      .spyOn(apiDaEquipe, "lerConsumo")
      .mockRejectedValueOnce(new ErroDaApi("Mês inválido.", 400))
      .mockResolvedValueOnce({ mes: mesAtual, pessoas: [] });
    await abrirConsumo();
    expect((await screen.findByRole("alert")).textContent).toContain("Mês inválido.");
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByText("Ninguém usou o app neste mês ainda.")).toBeTruthy();
    expect(lerConsumo).toHaveBeenCalledTimes(2);
  });
});

describe("aba Faturas", () => {
  it("lista as faturas em R$ com selo e links", async () => {
    const lerFaturas = vi.spyOn(apiDaEquipe, "lerFaturas").mockResolvedValue([
      {
        id: "f1",
        numero: "ACME-0001",
        criadaEm: new Date(2026, 10, 5).getTime(),
        pagaEm: new Date(2026, 10, 6).getTime(),
        valor: 123_456,
        moeda: "brl",
        situacao: "paga",
        urlDoPdf: "https://pay.stripe.com/f1.pdf",
        urlDaFatura: "https://invoice.stripe.com/f1",
      },
      {
        id: "f2",
        numero: null,
        criadaEm: new Date(2026, 11, 5).getTime(),
        pagaEm: null,
        valor: 9900,
        moeda: "brl",
        situacao: "aberta",
        urlDoPdf: null,
        urlDaFatura: null,
      },
    ]);
    render(<PainelDaEquipe aoFechar={() => {}} />);
    await screen.findByTestId("cabecalho-da-equipe");
    expect(lerFaturas).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("tab", { name: "Faturas" }));
    const f1 = await screen.findByTestId("fatura-f1");
    expect(f1.textContent?.replace(/\s/g, " ")).toContain("R$ 1.234,56");
    expect(f1.textContent).toContain("05/11/2026");
    expect(within(f1).getByText("Paga")).toBeTruthy();
    const pdf = within(f1).getByRole("link", { name: "PDF" });
    expect(pdf.getAttribute("href")).toBe("https://pay.stripe.com/f1.pdf");
    expect(pdf.getAttribute("target")).toBe("_blank");
    expect(within(f1).getByRole("link", { name: "Ver fatura" }).getAttribute("href")).toBe("https://invoice.stripe.com/f1");
    const f2 = screen.getByTestId("fatura-f2");
    expect(f2.textContent?.replace(/\s/g, " ")).toContain("R$ 99,00");
    expect(within(f2).queryByRole("link")).toBeNull();
    expect(screen.getByText(/nota fiscal será emitida automaticamente/)).toBeTruthy();
  });

  it("mostra a mensagem do erro 502", async () => {
    vi.spyOn(apiDaEquipe, "lerFaturas").mockRejectedValue(new ErroDaApi("O Stripe não respondeu. Tente de novo em instantes.", 502));
    render(<PainelDaEquipe aoFechar={() => {}} />);
    fireEvent.click(await screen.findByRole("tab", { name: "Faturas" }));
    expect((await screen.findByRole("alert")).textContent).toContain("O Stripe não respondeu.");
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeTruthy();
  });
});

describe("formatação", () => {
  it("formata tokens, consumo, meses e valores", () => {
    expect(formatarTokens(950)).toBe("950");
    expect(formatarTokens(12_500)).toBe("12,5 mil");
    expect(formatarConsumoDoMes({ pedidos: 1, tokens: 1_200_000 })).toBe("1 pedido · 1,2 mi tokens");
    expect(mesesRecentes(new Date(2026, 0, 15), 2)).toEqual(["2026-01", "2025-12", "2025-11"]);
    expect(nomeDoMes("2026-12")).toBe("dezembro de 2026");
    expect(diasNoMes("2028-02")).toBe(29);
    expect(formatarValor(9900, "brl").replace(/\s/g, " ")).toBe("R$ 99,00");
  });

  it("formata o CNPJ e o último uso", () => {
    expect(formatarCnpj("12345678000190")).toBe("12.345.678/0001-90");
    const agora = Date.UTC(2026, 11, 21, 12);
    expect(descreverUltimoUso(agora - 5 * 60_000, agora)).toBe("há 5 min");
    expect(descreverUltimoUso(agora - 3 * 86_400_000, agora)).toBe("há 3 dias");
  });
});
