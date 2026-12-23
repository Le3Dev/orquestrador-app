import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { NovaRotina, ResumoDaRotina } from "../../shared/api/rotinas";
import { type RascunhoDeAutomacao, gatilhoDaAutomacao, montarNovaRotina, pastaDeDownloads, rascunhoVazio } from "./automacao";
import { Automacoes, type DependenciasDasAutomacoes } from "./Automacoes";

const PASTA = "C:\\Users\\Ana\\Documentos";

function rotina(id: string, alteracoes: Partial<ResumoDaRotina> = {}): ResumoDaRotina {
  return {
    id,
    nome: `Rotina ${id}`,
    ativa: true,
    gatilho: { tipo: "diario", hora: "08:00" },
    etapas: [{ tipo: "pedido", orquestradorId: "o1", texto: "x", modo: "execucao" }],
    aoPerder: "pular",
    criadaEm: "2026-12-01T12:00:00Z",
    ultimaExecucaoEm: null,
    proximaExecucaoEm: null,
    execucaoAtiva: null,
    ...alteracoes,
  };
}

function dependencias(extras: Partial<DependenciasDasAutomacoes> = {}) {
  return {
    listar: vi.fn(async () => [rotina("r1")]),
    criar: vi.fn(async (nova: NovaRotina) => rotina("r2", { nome: nova.nome, gatilho: nova.gatilho })),
    alterar: vi.fn(async (id: string, alteracoes: { ativa: boolean }) => rotina(id, alteracoes)),
    listarExecucoes: vi.fn(async () => []),
    fontesDeEventos: vi.fn(async () => ({
      fontes: [{ fonte: "gmail" as const, conectada: true, eventos: ["email-recebido"], maximoDeItensDoFiltro: 10 }],
      intervaloDeConsultaEmSegundos: 60,
      limiteDeDisparosPorHora: 30,
    })),
    assistente: vi.fn(async () => "assistente-1"),
    estadoDoTelegram: vi.fn(async () => ({ situacao: "conectado" as const, nomeDoBot: "@ana_bot" })),
    pastaPadrao: vi.fn(async () => PASTA),
    ...(extras as object),
  };
}

describe("payload das automações", () => {
  const base: RascunhoDeAutomacao = { ...rascunhoVazio(PASTA), acao: "Faça isso" };

  it("e-mail vira evento do Gmail com remetente, assunto e PDF", () => {
    expect(
      gatilhoDaAutomacao({ ...base, gatilho: "email", email: { remetente: " banco@x.com ", assuntoContem: "boleto", comAnexoPdf: true } }),
    ).toEqual({
      tipo: "evento",
      fonte: "gmail",
      evento: "email-recebido",
      filtro: { remetente: "banco@x.com", assuntoContem: "boleto", comAnexoPdf: true },
    });
  });

  it("pasta vira arquivo-novo com as extensões do tipo", () => {
    expect(gatilhoDaAutomacao({ ...base, gatilho: "pasta", pasta: { caminho: "C:\\Downloads", tipo: "pdf" } })).toEqual({
      tipo: "evento",
      fonte: "pasta",
      evento: "arquivo-novo",
      filtro: { pasta: "C:\\Downloads", extensoes: ["pdf"] },
    });
    expect(gatilhoDaAutomacao({ ...base, gatilho: "pasta", pasta: { caminho: "C:\\D", tipo: "qualquer" } })).toMatchObject({
      filtro: { pasta: "C:\\D" },
    });
  });

  it("Telegram vira mensagem com a palavra-chave; horário vira diário ou semanal", () => {
    expect(gatilhoDaAutomacao({ ...base, gatilho: "telegram", telegram: { palavraChave: " pix " } })).toEqual({
      tipo: "evento",
      fonte: "telegram",
      evento: "mensagem",
      filtro: { palavraChave: "pix" },
    });
    expect(gatilhoDaAutomacao({ ...base, gatilho: "horario", horario: { dia: "todo-dia", hora: "07:30" } })).toEqual({ tipo: "diario", hora: "07:30" });
    expect(gatilhoDaAutomacao({ ...base, gatilho: "horario", horario: { dia: 0, hora: "19:00" } })).toEqual({
      tipo: "semanal",
      dias: [0],
      hora: "19:00",
    });
  });

  it("montarNovaRotina leva o pedido ao Assistente, onde salvar e o aviso no Telegram", () => {
    const nova = montarNovaRotina({ ...base, gatilho: "horario", horario: { dia: 0, hora: "19:00" }, avisarNoTelegram: true }, "a1");
    expect(nova.etapas).toEqual([{ tipo: "pedido", orquestradorId: "a1", texto: `Faça isso\n\nSalve o que criar na pasta: ${PASTA}`, modo: "execucao" }]);
    expect(nova.avisarNoTelegram).toBe(true);
    expect(nova.ativa).toBe(true);
    expect(nova.nome).toMatch(/domingo.*19:00/);
  });

  it("acha a pasta Downloads do usuário", () => {
    expect(pastaDeDownloads(PASTA)).toBe("C:\\Users\\Ana\\Downloads");
    expect(pastaDeDownloads("/home/ana/docs")).toBe("/home/ana/Downloads");
    expect(pastaDeDownloads("D:\\projetos")).toBe("");
  });
});

describe("Automações", () => {
  it("lista, liga e desliga", async () => {
    const dep = dependencias();
    render(<Automacoes aoAbrirConexoes={vi.fn()} aoAbrirTelegram={vi.fn()} dependencias={dep} />);
    const interruptor = await screen.findByRole("switch", { name: /Desligar: Todo dia às 08:00/ });
    expect(screen.getByText("Ainda não rodou")).toBeInTheDocument();
    expect(screen.getByText(/Funciona com o computador ligado e o app aberto/)).toBeInTheDocument();
    fireEvent.click(interruptor);
    await waitFor(() => expect(dep.alterar).toHaveBeenCalledWith("r1", { ativa: false }));
    expect(await screen.findByRole("switch", { name: /Ligar: Todo dia às 08:00/ })).toHaveAttribute("aria-checked", "false");
  });

  it("o exemplo do boleto gera a rotina de e-mail certa", async () => {
    const dep = dependencias();
    render(<Automacoes aoAbrirConexoes={vi.fn()} aoAbrirTelegram={vi.fn()} dependencias={dep} />);
    await screen.findByRole("switch", { name: /Desligar/ });
    await waitFor(() => expect(dep.pastaPadrao).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: /Boleto no e-mail/ }));
    expect(screen.getByRole("radio", { name: "Chegar um e-mail" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("button", { name: "Salvar automação" }));

    await waitFor(() => expect(dep.criar).toHaveBeenCalledTimes(1));
    expect(dep.assistente).toHaveBeenCalledWith(PASTA);
    const nova = dep.criar.mock.calls[0]?.[0] as NovaRotina;
    expect(nova.gatilho).toEqual({ tipo: "evento", fonte: "gmail", evento: "email-recebido", filtro: { assuntoContem: "boleto", comAnexoPdf: true } });
    expect(nova.etapas[0]).toMatchObject({ tipo: "pedido", orquestradorId: "assistente-1", modo: "execucao" });
    expect(nova.avisarNoTelegram).toBe(true);
    expect(await screen.findByText("Pronto! A automação está ligada.")).toBeInTheDocument();
  });

  it("sem o Gmail conectado, mostra o caminho para conectar e não salva", async () => {
    const aoAbrirConexoes = vi.fn();
    const dep = dependencias({
      fontesDeEventos: vi.fn(async () => ({ fontes: [], intervaloDeConsultaEmSegundos: 60, limiteDeDisparosPorHora: 30 })),
    });
    render(<Automacoes aoAbrirConexoes={aoAbrirConexoes} aoAbrirTelegram={vi.fn()} dependencias={dep} />);
    fireEvent.click(await screen.findByRole("button", { name: "Conectar o Gmail" }));
    expect(aoAbrirConexoes).toHaveBeenCalled();

    fireEvent.change(screen.getByRole("textbox", { name: /faça isto/ }), { target: { value: "Salvar o anexo" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar automação" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Conecte o Gmail/);
    expect(dep.criar).not.toHaveBeenCalled();
  });

  it("gatilho de horário: escolhe o dia e salva semanal", async () => {
    const dep = dependencias();
    render(<Automacoes aoAbrirConexoes={vi.fn()} aoAbrirTelegram={vi.fn()} dependencias={dep} />);
    await waitFor(() => expect(dep.pastaPadrao).toHaveBeenCalled());
    await screen.findByRole("switch", { name: /Desligar/ });
    fireEvent.click(screen.getByRole("radio", { name: "Num dia e horário" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Quando" }), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("Horário"), { target: { value: "18:30" } });
    fireEvent.change(screen.getByRole("textbox", { name: /faça isto/ }), { target: { value: "Resumo da semana" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar automação" }));
    await waitFor(() => expect(dep.criar).toHaveBeenCalled());
    expect((dep.criar.mock.calls[0]?.[0] as NovaRotina).gatilho).toEqual({ tipo: "semanal", dias: [5], hora: "18:30" });
  });
});
