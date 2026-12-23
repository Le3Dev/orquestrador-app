import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { Reuniao } from "../../shared/api/reunioes";
import type { GravacaoDaReuniaoNaTela } from "../../shared/reunioes/useGravacaoDaReuniao";
import { ataEmTexto, formatarTempo } from "./reuniao";
import { Reunioes } from "./Reunioes";

const REUNIAO_PRONTA: Reuniao = {
  id: "r1",
  titulo: "Assembleia do condomínio",
  inicio: "2026-12-23T19:00:00Z",
  fim: "2026-12-23T19:38:00Z",
  situacao: "pronta",
  falas: [],
  ata: {
    resumo: "Aprovada a pintura da fachada.",
    decisoes: ["Pintar a fachada em março"],
    tarefas: [{ oque: "Pedir 3 orçamentos", quem: "Síndico", quando: "15/01" }],
    emailDeRetorno: { assunto: "Resumo da assembleia", corpo: "Olá a todos..." },
  },
};

function gravacao(alteracoes: Partial<GravacaoDaReuniaoNaTela> = {}): GravacaoDaReuniaoNaTela {
  return {
    disponivel: true,
    estado: "parada",
    segundos: 0,
    falasAoVivo: [],
    iniciar: vi.fn(async () => undefined),
    parar: vi.fn(async () => undefined),
    ...alteracoes,
  };
}

function dependencias(atual: GravacaoDaReuniaoNaTela) {
  return {
    useGravacao: () => atual,
    listar: vi.fn(async () => [
      { id: "r0", titulo: "Ligação com o banco", inicio: "2026-12-20T10:00:00Z", situacao: "pronta" as const, quantidadeDeFalas: 4, temAta: true },
    ]),
    buscar: vi.fn(async () => REUNIAO_PRONTA),
    apagar: vi.fn(async () => undefined),
    salvarAta: vi.fn(async () => ({ caminho: "C:\\Users\\Ana\\Documents\\Reuniões\\assembleia.md" })),
    enviarAoTelegram: vi.fn(async () => undefined),
  };
}

describe("Reuniões do Modo Simples", () => {
  it("pede o consentimento antes de gravar", async () => {
    const atual = gravacao({ motivoIndisponivel: "Neste computador, só o microfone é gravado." });
    render(<Reunioes telegramConectado aoAbrirTelegram={vi.fn()} dependencias={dependencias(atual)} />);

    expect(screen.getByText("Neste computador, só o microfone é gravado.")).toBeInTheDocument();
    expect(screen.getByText(/use fone de ouvido/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Gravar reunião ou ligação" }));

    const comecar = screen.getByRole("button", { name: "Começar a gravar" });
    expect(comecar).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Nome da reunião"), { target: { value: "Assembleia" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Eu avisei as pessoas" }));
    expect(comecar).toBeEnabled();
    fireEvent.click(comecar);
    await waitFor(() => expect(atual.iniciar).toHaveBeenCalledWith("Assembleia"));
    expect(await screen.findByText("Ligação com o banco")).toBeInTheDocument();
  });

  it("gravando: tempo e falas ao vivo com Você e Outras pessoas; Parar", () => {
    const atual = gravacao({
      estado: "gravando",
      segundos: 125,
      falasAoVivo: [
        { origem: "voce", texto: "Bom dia a todos", inicioMs: 0, fimMs: 900 },
        { origem: "outras", texto: "Bom dia!", inicioMs: 1000, fimMs: 1500 },
      ],
    });
    render(<Reunioes telegramConectado aoAbrirTelegram={vi.fn()} dependencias={dependencias(atual)} />);
    expect(screen.getByRole("timer")).toHaveTextContent("02:05");
    expect(screen.getByText("Você")).toBeInTheDocument();
    expect(screen.getByText("Outras pessoas")).toBeInTheDocument();
    expect(screen.getByText("Bom dia a todos")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Parar" }));
    expect(atual.parar).toHaveBeenCalled();
  });

  it("organizando mostra a espera", () => {
    render(<Reunioes telegramConectado aoAbrirTelegram={vi.fn()} dependencias={dependencias(gravacao({ estado: "organizando" }))} />);
    expect(screen.getByRole("heading", { name: "Organizando a conversa…" })).toBeInTheDocument();
  });

  it("pronta: resumo, decisões, tarefas e e-mail; salva e manda no Telegram", async () => {
    const atual = gravacao({ estado: "pronta", reuniao: REUNIAO_PRONTA });
    const dep = dependencias(atual);
    render(<Reunioes telegramConectado aoAbrirTelegram={vi.fn()} dependencias={dep} />);

    expect(screen.getByRole("heading", { name: "Assembleia do condomínio" })).toBeInTheDocument();
    expect(screen.getByText("Aprovada a pintura da fachada.")).toBeInTheDocument();
    expect(screen.getByText("Pintar a fachada em março")).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Pedir 3 orçamentos" })).toBeInTheDocument();
    expect(screen.getByText(/Resumo da assembleia/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Salvar em Documentos" }));
    expect(await screen.findByText(/Salvo em C:\\Users\\Ana\\Documents\\Reuniões\\assembleia.md/)).toBeInTheDocument();
    expect(dep.salvarAta).toHaveBeenCalledWith("r1");

    fireEvent.click(screen.getByRole("button", { name: "Mandar no meu Telegram" }));
    await waitFor(() => expect(dep.enviarAoTelegram).toHaveBeenCalledWith(ataEmTexto("Assembleia do condomínio", REUNIAO_PRONTA.ata!)));
  });

  it("sem Telegram, o botão fica desabilitado com a explicação", () => {
    const aoAbrirTelegram = vi.fn();
    const atual = gravacao({ estado: "pronta", reuniao: REUNIAO_PRONTA });
    render(<Reunioes telegramConectado={false} aoAbrirTelegram={aoAbrirTelegram} dependencias={dependencias(atual)} />);
    expect(screen.getByRole("button", { name: "Mandar no meu Telegram" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Conectar agora" }));
    expect(aoAbrirTelegram).toHaveBeenCalled();
  });

  it("abre uma reunião anterior", async () => {
    const dep = dependencias(gravacao());
    render(<Reunioes telegramConectado aoAbrirTelegram={vi.fn()} dependencias={dep} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Ligação com o banco/ }));
    await waitFor(() => expect(dep.buscar).toHaveBeenCalledWith("r0"));
    expect(await screen.findByText("Aprovada a pintura da fachada.")).toBeInTheDocument();
  });

  it("formata o tempo", () => {
    expect(formatarTempo(5)).toBe("00:05");
    expect(formatarTempo(3725)).toBe("1:02:05");
  });
});
