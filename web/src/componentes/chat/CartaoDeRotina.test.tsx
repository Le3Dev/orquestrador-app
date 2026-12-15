import { fireEvent, render, screen, within } from "@testing-library/react";

import { ErroDaApi } from "../../shared/api/cliente";
import { apiDasRotinas, type ResumoDaRotina } from "../../shared/api/rotinas";
import type { AcaoDeCriarRotina, GatilhoDaRotinaNoChat } from "../../shared/api/tipos";
import { CartaoDeRotina } from "./CartaoDeRotina";
import { descreverGatilhoDaRotina } from "./gatilhoDaRotina";

const ROTINA: AcaoDeCriarRotina = {
  tipo: "criar_rotina",
  nome: "Testes da manhã",
  gatilho: { tipo: "diario", hora: "09:00" },
  etapas: [
    { tipo: "pedido", orquestradorId: "o1", orquestradorNome: "Painel", texto: "Rode os testes.", modo: "execucao" },
    { tipo: "aprovacao", mensagem: "Publicar?" },
    { tipo: "espera", minutos: 5 },
  ],
};

const POR_EVENTO: AcaoDeCriarRotina = {
  ...ROTINA,
  nome: "Revisar PRs",
  gatilho: { tipo: "evento", fonte: "github", evento: "pr_aberto", repositorio: "dono/repo" },
};

const CRIADA = {} as ResumoDaRotina;

describe("descreverGatilhoDaRotina", () => {
  it.each<[GatilhoDaRotinaNoChat, string]>([
    [{ tipo: "diario", hora: "09:00" }, "Todo dia às 09:00"],
    [{ tipo: "semanal", dias: [1, 2, 3, 4, 5], hora: "18:30" }, "De segunda a sexta às 18:30"],
    [{ tipo: "intervalo", minutos: 60 }, "A cada 1 hora"],
    [{ tipo: "evento", fonte: "github", evento: "pr_aberto", repositorio: "dono/repo" }, "Quando abrir um PR em dono/repo"],
    [{ tipo: "evento", fonte: "github", evento: "issue_nova", repositorio: "dono/repo" }, "Quando abrir uma issue em dono/repo"],
    [
      { tipo: "evento", fonte: "github", evento: "ci_quebrado", repositorio: "dono/repo", palavraChave: "main" },
      'Quando o CI quebrar em dono/repo com "main"',
    ],
    [
      { tipo: "evento", fonte: "slack", evento: "mensagem", canal: "C0123ABCD", palavraChave: "deploy" },
      'Quando chegar uma mensagem no canal C0123ABCD do Slack com "deploy"',
    ],
    [{ tipo: "evento", fonte: "slack", evento: "mensagem", canal: "C0123ABCD" }, "Quando chegar uma mensagem no canal C0123ABCD do Slack"],
  ])("%j", (gatilho, texto) => {
    expect(descreverGatilhoDaRotina(gatilho)).toBe(texto);
  });
});

describe("CartaoDeRotina", () => {
  afterEach(() => vi.restoreAllMocks());

  it("mostra o nome, o gatilho legível e as etapas, e não cria antes do clique", () => {
    const criar = vi.spyOn(apiDasRotinas, "criar");
    render(<CartaoDeRotina acao={ROTINA} />);

    expect(screen.getByText("Criar rotina")).toBeInTheDocument();
    expect(screen.getByText("Testes da manhã")).toBeInTheDocument();
    expect(screen.getByText("quando: Todo dia às 09:00")).toBeInTheDocument();
    const etapas = within(screen.getByRole("list", { name: "Etapas da rotina" })).getAllByRole("listitem");
    expect(etapas.map((etapa) => etapa.textContent)).toEqual([
      "Pedido (executar) para Painel: Rode os testes.",
      "Pedir aprovação: Publicar?",
      "Esperar 5 minutos",
    ]);
    expect(screen.queryByText(/Precisa da integração/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Plan Mode/)).not.toBeInTheDocument();
    expect(criar).not.toHaveBeenCalled();
  });

  it("pedido em planejamento: a etapa diz o modo, o cartão avisa do Plan Mode e o modo vai ao servidor", async () => {
    const criar = vi.spyOn(apiDasRotinas, "criar").mockResolvedValue(CRIADA);
    const acao: AcaoDeCriarRotina = {
      ...POR_EVENTO,
      etapas: [
        { tipo: "pedido", orquestradorId: "o1", orquestradorNome: "Painel", texto: "Revise o PR.", modo: "planejamento" },
        { tipo: "pedido", orquestradorId: "o1", orquestradorNome: "Painel", texto: "Rode os testes.", modo: "execucao" },
      ],
    };
    render(<CartaoDeRotina acao={acao} />);

    const etapas = within(screen.getByRole("list", { name: "Etapas da rotina" })).getAllByRole("listitem");
    expect(etapas.map((etapa) => etapa.textContent)).toEqual([
      "Pedido (planejar) para Painel: Revise o PR.",
      "Pedido (executar) para Painel: Rode os testes.",
    ]);
    expect(screen.getByText(/^Plan Mode: /)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "criar" }));
    await screen.findByRole("button", { name: "criada ✓" });

    expect(criar.mock.calls[0]?.[0].etapas).toEqual([
      { tipo: "pedido", orquestradorId: "o1", texto: "Revise o PR.", modo: "planejamento" },
      { tipo: "pedido", orquestradorId: "o1", texto: "Rode os testes.", modo: "execucao" },
    ]);
  });

  it("no clique, cria pela rota de rotinas (sem o nome do orquestrador) e fica marcado como feito", async () => {
    const criar = vi.spyOn(apiDasRotinas, "criar").mockResolvedValue(CRIADA);
    render(<CartaoDeRotina acao={ROTINA} />);

    fireEvent.click(screen.getByRole("button", { name: "criar" }));

    const feito = await screen.findByRole("button", { name: "criada ✓" });
    expect(feito).toBeDisabled();
    expect(criar).toHaveBeenCalledTimes(1);
    expect(criar).toHaveBeenCalledWith({
      nome: "Testes da manhã",
      gatilho: { tipo: "diario", hora: "09:00" },
      etapas: [
        { tipo: "pedido", orquestradorId: "o1", texto: "Rode os testes.", modo: "execucao" },
        { tipo: "aprovacao", mensagem: "Publicar?" },
        { tipo: "espera", minutos: 5 },
      ],
    });
    // Feito, um clique a mais não cria outra.
    fireEvent.click(feito);
    expect(criar).toHaveBeenCalledTimes(1);
  });

  it("rotina por evento: mostra o gatilho, lembra da integração e manda o gatilho como veio", async () => {
    const criar = vi.spyOn(apiDasRotinas, "criar").mockResolvedValue(CRIADA);
    render(<CartaoDeRotina acao={POR_EVENTO} />);

    expect(screen.getByText("quando: Quando abrir um PR em dono/repo")).toBeInTheDocument();
    expect(screen.getByText("Precisa da integração com o GitHub conectada.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "criar" }));
    await screen.findByRole("button", { name: "criada ✓" });

    expect(criar.mock.calls[0]?.[0].gatilho).toEqual({ tipo: "evento", fonte: "github", evento: "pr_aberto", repositorio: "dono/repo" });
  });

  it("erro do servidor aparece no cartão com a mensagem dele, e dá para tentar de novo", async () => {
    const criar = vi
      .spyOn(apiDasRotinas, "criar")
      .mockRejectedValueOnce(new ErroDaApi("Conecte o GitHub em Integrações para usar este gatilho.", 400))
      .mockResolvedValueOnce(CRIADA);
    render(<CartaoDeRotina acao={POR_EVENTO} />);

    fireEvent.click(screen.getByRole("button", { name: "criar" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Conecte o GitHub em Integrações para usar este gatilho.");

    fireEvent.click(screen.getByRole("button", { name: "tentar de novo" }));

    expect(await screen.findByRole("button", { name: "criada ✓" })).toBeDisabled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(criar).toHaveBeenCalledTimes(2);
  });
});
