import { fireEvent, render, screen, within } from "@testing-library/react";

import type { EstadoDaEscuta } from "../../shared/escuta/sessaoDaEscuta";
import { TranscricaoNaConversa, type PropsDaTranscricaoNaConversa } from "./TranscricaoNaConversa";

const AGORA = Date.now();
const VAZIA: EstadoDaEscuta["legenda"] = { frases: [], emAndamento: null };

function montar(sobrescrever: Partial<PropsDaTranscricaoNaConversa> = {}) {
  const aoResponderAgora = vi.fn();
  const aoMudarAltura = vi.fn();
  const props: PropsDaTranscricaoNaConversa = {
    legenda: VAZIA,
    situacao: "escutando",
    download: null,
    respondendo: false,
    aoResponderAgora,
    aoMudarAltura,
    ...sobrescrever,
  };
  const resultado = render(<TranscricaoNaConversa {...props} />);
  const remontar = (outras: Partial<PropsDaTranscricaoNaConversa>) =>
    resultado.rerender(<TranscricaoNaConversa {...props} {...outras} />);
  return { ...resultado, aoResponderAgora, aoMudarAltura, remontar };
}

const ENUNCIADO_LONGO =
  "Então, para pessoas nesse cenário, eles podem tolerar volatilidade. Por quê? Não vão precisar desse dinheiro. " +
  "Simples. Qual é a capital da França?";

const COM_FALAS: EstadoDaEscuta["legenda"] = {
  frases: [
    { id: "enunciado-1", texto: "Bom dia, vamos começar.", inicioMs: AGORA - 20_000, fimMs: AGORA - 18_000, pergunta: false },
    { id: "enunciado-2", texto: ENUNCIADO_LONGO, inicioMs: AGORA - 10_000, fimMs: AGORA - 8_000, pergunta: true },
    { id: "enunciado-3", texto: "Pois é, depois disso.", inicioMs: AGORA - 6_000, fimMs: AGORA - 5_000, pergunta: false },
  ],
  emAndamento: { id: "enunciado-4", confirmado: "E no pior", parcial: "caso será", inicioMs: AGORA - 2_000 },
};

/** A pergunta do COM_FALAS já entregue ao chat (enviada depois de começar). */
const ENTREGUE = { pergunta: "Qual é a capital da França?", enviadaEmMs: AGORA - 7_000 };

const balao = () => screen.getByRole("region", { name: "Transcrição ao vivo" });
const legendaAoVivo = () => screen.getByRole("log", { name: "Legenda ao vivo" });
const verFalas = () => screen.getByRole("button", { name: "Ver as falas" });

describe("TranscricaoNaConversa", () => {
  it("texto corrido, sem cabeçalho nem barrinhas, e só a legenda em aria-live (educado)", () => {
    const { container } = montar();
    expect(balao()).toHaveTextContent("Ouvindo… nada falado ainda.");
    expect(balao().querySelector("header")).toBeNull();
    expect(container.querySelector(".transcricao-viva-ondas")).toBeNull();
    expect(balao()).toHaveClass("transcricao-viva-sem-fala");
    expect(legendaAoVivo()).toHaveAttribute("aria-live", "polite");
    expect(container.querySelectorAll("[aria-live]")).toHaveLength(1);
  });

  it("estados: nada falado ainda, baixando o modelo N%, pausada e iniciando", () => {
    const { remontar } = montar();
    expect(screen.getByText("Ouvindo… nada falado ainda.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Responder agora" })).toBeDisabled();
    // Sem falas, não há o que ver.
    expect(screen.queryByRole("button", { name: "Ver as falas" })).toBeNull();

    remontar({ situacao: "baixando-modelo", download: { progresso: 6, totalMb: 641 } });
    expect(balao()).toHaveTextContent("baixando o modelo 6% de 641 MB");
    expect(balao()).toHaveClass("transcricao-viva-baixando-modelo");

    remontar({ situacao: "pausada" });
    expect(balao()).toHaveTextContent("pausada");
    expect(legendaAoVivo()).toHaveTextContent("Escuta pausada");

    remontar({ situacao: "iniciando" });
    expect(legendaAoVivo()).toHaveTextContent("Preparando a escuta…");
  });

  it("pausada com falas continua mostrando a legenda", () => {
    montar({ legenda: COM_FALAS, situacao: "pausada", perguntaEnviada: ENTREGUE });
    expect(legendaAoVivo()).toHaveTextContent("Pois é, depois disso.");
    // Com fala, não há linha de estado.
    expect(balao()).not.toHaveTextContent("Escuta pausada");
    expect(balao()).not.toHaveClass("transcricao-viva-sem-fala");
  });

  it("pergunta já entregue: não se repete; a legenda mostra só o que veio depois, confirmado normal e provisório esmaecido", () => {
    montar({ legenda: COM_FALAS, perguntaEnviada: ENTREGUE });
    expect(screen.queryByTestId("pergunta-na-fila")).toBeNull();
    expect(balao()).not.toHaveTextContent("capital da França");
    const legenda = legendaAoVivo();
    expect(legenda).toHaveTextContent("Pois é, depois disso.");
    expect(legenda).not.toHaveTextContent("Bom dia");
    const andamento = screen.getByTestId("fala-em-andamento");
    expect(within(andamento).getByText("E no pior")).toHaveClass("transcricao-viva-confirmado");
    expect(within(andamento).getByText("caso será")).toHaveClass("transcricao-viva-parcial");
  });

  it("pergunta detectada que ainda não virou mensagem: em destaque, curta, uma vez só", () => {
    const { aoMudarAltura } = montar({ legenda: COM_FALAS });
    const fila = screen.getByTestId("pergunta-na-fila");
    expect(fila).toHaveTextContent("Qual é a capital da França?");
    expect(fila).toHaveTextContent("na fila do chat");
    expect(fila).not.toHaveTextContent("volatilidade");
    expect(fila).toHaveAttribute("title", ENUNCIADO_LONGO);
    expect(screen.getAllByText(/capital da França/)).toHaveLength(1);
    expect(aoMudarAltura).toHaveBeenCalled();
  });

  it("sem pergunta, a legenda mostra as últimas falas", () => {
    montar({ legenda: { frases: COM_FALAS.frases.slice(0, 1), emAndamento: null } });
    expect(screen.queryByTestId("pergunta-na-fila")).toBeNull();
    expect(legendaAoVivo()).toHaveTextContent("Bom dia, vamos começar.");
  });

  it("as falas com hora ficam recolhidas; o botão abre a lista no próprio balão e recolhe", () => {
    const { aoMudarAltura } = montar({ legenda: COM_FALAS, perguntaEnviada: ENTREGUE });
    expect(screen.queryByTestId("fala-da-transcricao")).toBeNull();
    aoMudarAltura.mockClear();

    fireEvent.click(verFalas());
    const lista = within(balao()).getByRole("list", { name: "Falas ouvidas" });
    expect(screen.getByRole("button", { name: "Recolher as falas" })).toHaveAttribute("aria-expanded", "true");
    const falas = within(lista).getAllByTestId("fala-da-transcricao");
    expect(falas).toHaveLength(3);
    expect(falas[0]?.querySelector("time")).not.toBeNull();
    expect(falas[1]).toHaveClass("transcricao-viva-fala-pergunta");
    expect(falas[1]).toHaveTextContent("(pergunta)");
    expect(aoMudarAltura).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Recolher as falas" }));
    expect(screen.queryByRole("list", { name: "Falas ouvidas" })).toBeNull();
  });

  it("Responder agora é um ícone: rótulo acessível, atalho no title, envia o pedido montado", () => {
    const { aoResponderAgora } = montar({ legenda: COM_FALAS });
    const botao = screen.getByRole("button", { name: "Responder agora" });
    expect(botao).toHaveAttribute("title", expect.stringContaining("Ctrl+Shift+Enter"));
    expect(botao).toHaveAttribute("aria-keyshortcuts", "Control+Shift+Enter");
    expect(botao).toHaveTextContent("");
    fireEvent.click(botao);
    expect(aoResponderAgora).toHaveBeenCalledTimes(1);
    const pedido = aoResponderAgora.mock.calls[0]?.[0] as string;
    expect(pedido).toContain("Transcrição recente:");
    expect(pedido).toContain("Qual é a capital da França?");
    expect(pedido).toContain("E no pior caso será");
  });

  it("respondendo desabilita o Responder agora", () => {
    const { aoResponderAgora } = montar({ legenda: COM_FALAS, respondendo: true });
    const botao = screen.getByRole("button", { name: "Responder agora" });
    expect(botao).toBeDisabled();
    fireEvent.click(botao);
    expect(aoResponderAgora).not.toHaveBeenCalled();
  });

  it("a lista de falas rola para o fim com fala nova, mas não se o usuário rolou para cima", () => {
    const { remontar } = montar({ legenda: COM_FALAS });
    fireEvent.click(verFalas());
    const lista = screen.getByRole("list", { name: "Falas ouvidas" });
    Object.defineProperty(lista, "scrollHeight", { configurable: true, value: 1000 });
    Object.defineProperty(lista, "clientHeight", { configurable: true, value: 200 });
    const nova = (texto: string): EstadoDaEscuta["legenda"] => ({
      frases: [...COM_FALAS.frases, { id: "enunciado-9", texto, inicioMs: AGORA - 1_000, fimMs: AGORA, pergunta: false }],
      emAndamento: null,
    });

    lista.scrollTop = 800; // no fim
    fireEvent.scroll(lista);
    remontar({ legenda: nova("primeira") });
    expect(lista.scrollTop).toBe(1000);

    lista.scrollTop = 100; // rolou para cima
    fireEvent.scroll(lista);
    remontar({ legenda: nova("segunda") });
    expect(lista.scrollTop).toBe(100);
  });
});
