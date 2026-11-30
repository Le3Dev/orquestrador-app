import { act, fireEvent, render, screen } from "@testing-library/react";
import { type ReactNode, useSyncExternalStore } from "react";

import { type AcoesDoCanvas, ProvedorDoCanvas } from "../../shared/canvas/contexto";
import { SAIDA_DA_LIGACAO_DO_TERMINAL } from "../../shared/canvas/nos";
import { BolinhaDeLigacao, SAIDA_DA_BOLINHA, type TipoDoNoComBolinha } from "./BolinhaDeLigacao";

const atualizarMedidas = vi.fn();
/** O `onClick` do próprio Handle (o "ligar por clique" do React Flow), posto antes das props extras, como lá. */
const ligarPorCliqueDoReactFlow = vi.fn();
const propsDoHandle: Record<string, unknown>[] = [];

interface ArestaFalsa {
  id: string;
  source: string;
  target: string;
  type?: string;
  data?: Record<string, unknown>;
}

/** Um store do React Flow de mentira: só o zoom e as linhas, que a bolinha lê com `useStore`. */
let estadoDoFlow: { transform: [number, number, number]; edges: ArestaFalsa[] } = { transform: [0, 0, 1], edges: [] };
const ouvintesDoFlow = new Set<() => void>();
function mudarFlow(parcial: Partial<typeof estadoDoFlow>): void {
  estadoDoFlow = { ...estadoDoFlow, ...parcial };
  for (const avisar of ouvintesDoFlow) {
    avisar();
  }
}
function useFlowFalso<T>(selecionar: (estado: typeof estadoDoFlow) => T): T {
  return useSyncExternalStore(
    (aoMudar) => {
      ouvintesDoFlow.add(aoMudar);
      return () => ouvintesDoFlow.delete(aoMudar);
    },
    () => selecionar(estadoDoFlow),
  );
}

vi.mock("@xyflow/react", () => ({
  Position: { Right: "right" },
  useNodeId: () => "no-do-react-flow",
  useUpdateNodeInternals: () => atualizarMedidas,
  useStore: <T,>(selecionar: (estado: never) => T) => useFlowFalso(selecionar as never),
  Handle: ({
    children,
    id: _id,
    type: _tipo,
    position: _posicao,
    isConnectableEnd: _fim,
    ...props
  }: { children?: ReactNode } & Record<string, unknown>) => {
    propsDoHandle.push({ id: _id, type: _tipo, position: _posicao, isConnectableEnd: _fim, ...props });
    return (
      <div onClick={ligarPorCliqueDoReactFlow} {...props}>
        {children}
      </div>
    );
  },
}));

/** A região viva da bolinha (sem o papel "status", para não brigar com o da janela em volta). */
function anuncioDaBolinha(): HTMLElement {
  const regiao = document.querySelector<HTMLElement>(".bolinha-de-ligacao-anuncio[aria-live='polite']");
  if (regiao === null) {
    throw new Error("a região viva da bolinha não está na tela");
  }
  return regiao;
}

function montar(tipoDoNo: TipoDoNoComBolinha, noId: string, acoes: Partial<AcoesDoCanvas> = {}) {
  return render(
    <ProvedorDoCanvas valor={{ orquestradores: new Map(), acoes } as never}>
      <BolinhaDeLigacao noId={noId} tipoDoNo={tipoDoNo} />
    </ProvedorDoCanvas>,
  );
}

beforeEach(() => {
  atualizarMedidas.mockClear();
  propsDoHandle.length = 0;
  estadoDoFlow = { transform: [0, 0, 1], edges: [] };
});

describe("BolinhaDeLigacao · começar a ligação com o mouse", () => {
  it("é o próprio Handle de saída do React Flow, à direita, que pode começar ligações, sem outro elemento por cima", () => {
    montar("terminal", "o1");

    const props = propsDoHandle.at(-1);
    expect(props).toMatchObject({ id: SAIDA_DA_LIGACAO_DO_TERMINAL, type: "source", position: "right", isConnectableEnd: false });
    expect(props?.isConnectable).not.toBe(false);
    expect(props?.isConnectableStart).not.toBe(false);
    // O botão focável é o Handle (o alvo do pointerdown), não um irmão sobreposto.
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("button")).toHaveClass("alca-de-ligacao", "bolinha-de-ligacao", "nodrag", "nopan");
  });

  it("fora do terminal, usa o id da bolinha (o da alça que o canvas já entende)", () => {
    montar("shell", "shell:s1");

    expect(propsDoHandle.at(-1)).toMatchObject({ id: SAIDA_DA_BOLINHA, type: "source", position: "right" });
    expect(screen.getByRole("button", { name: "Ligar a um orquestrador" })).toBeInTheDocument();
  });

  it("o clique simples não entra no ligar por clique do React Flow, que tirava o ponteiro de todas as bolinhas", () => {
    ligarPorCliqueDoReactFlow.mockClear();
    montar("nota", "nota:n1");

    fireEvent.click(screen.getByRole("button"));

    expect(ligarPorCliqueDoReactFlow).not.toHaveBeenCalled();
  });

  it("pede a medida do nó ao nascer: a bolinha pode surgir depois da primeira medida e, sem isso, o arraste não começa", () => {
    montar("terminal", "o1");

    expect(atualizarMedidas).toHaveBeenCalledWith("no-do-react-flow");
  });
});

describe("BolinhaDeLigacao · selo", () => {
  it("sem ligações, sem selo; com elas, mostra quantas linhas tocam o nó, sem as dos bixinhos", () => {
    montar("artefato", "artefato:a1");
    expect(screen.queryByTestId("selo-da-bolinha")).not.toBeInTheDocument();

    act(() =>
      mudarFlow({
        edges: [
          { id: "e1", source: "o1", target: "artefato:a1" },
          { id: "e2", source: "artefato:a1", target: "o2" },
          { id: "e3", source: "artefato:a1", target: "bixinho:b1", type: "bixinho" },
          { id: "e4", source: "o1", target: "o2" },
        ],
      }),
    );

    expect(screen.getByTestId("selo-da-bolinha")).toHaveTextContent("2");
    expect(screen.getByRole("button", { name: "Ligar a um orquestrador (2 ligações)" })).toBeInTheDocument();
  });

  it("o número que já estava ao nascer não anima; subir dá o pop, descer assenta, zerar some", () => {
    estadoDoFlow = { transform: [0, 0, 1], edges: [{ id: "e1", source: "o1", target: "nota:n1" }] };
    montar("nota", "nota:n1");
    const selo = () => screen.getByTestId("selo-da-bolinha");
    expect(selo()).not.toHaveClass("subiu");
    expect(selo()).not.toHaveClass("desceu");

    act(() => mudarFlow({ edges: [...estadoDoFlow.edges, { id: "e2", source: "o2", target: "nota:n1" }] }));
    expect(selo()).toHaveTextContent("2");
    expect(selo()).toHaveClass("subiu");

    act(() => mudarFlow({ edges: estadoDoFlow.edges.slice(0, 1) }));
    expect(selo()).toHaveTextContent("1");
    expect(selo()).toHaveClass("desceu");

    act(() => mudarFlow({ edges: [] }));
    expect(screen.queryByTestId("selo-da-bolinha")).not.toBeInTheDocument();
  });

  it("no terminal, passar de 30 itens ligados deixa o selo em aviso: só os 30 primeiros vão no pedido", () => {
    const itens = (quantos: number) =>
      Array.from({ length: quantos }, (_, i) => ({ id: `l${i}`, source: "o1", target: `nota:n${i}`, type: "ligacao" }));
    montar("terminal", "o1");

    act(() => mudarFlow({ edges: itens(30) }));
    expect(screen.getByTestId("selo-da-bolinha")).not.toHaveClass("excedido");

    act(() => mudarFlow({ edges: itens(31) }));
    expect(screen.getByTestId("selo-da-bolinha")).toHaveClass("excedido");
    const bolinha = screen.getByRole("button");
    expect(bolinha).toHaveAttribute("title", "Só os 30 primeiros vão no pedido");
    expect(bolinha.getAttribute("aria-label")).toContain("Só os 30 primeiros vão no pedido");
  });

  it("a linha que está saindo (desligada, recolhendo) já não conta", () => {
    montar("nota", "nota:n1");
    act(() =>
      mudarFlow({
        edges: [
          { id: "e1", source: "o1", target: "nota:n1" },
          { id: "e2", source: "o2", target: "nota:n1", data: { traco: "saindo" } } as ArestaFalsa,
        ],
      }),
    );

    expect(screen.getByTestId("selo-da-bolinha")).toHaveTextContent("1");
  });
});

describe("BolinhaDeLigacao · chegada de uma comunicação", () => {
  it("a bolinha do destino pisca um anel a cada chegada (chave nova, anel novo)", () => {
    const valor = (chave?: string) =>
      ({ orquestradores: new Map(), acoes: {}, chegadas: chave === undefined ? undefined : new Map([["o2", chave]]) }) as never;
    const { rerender } = render(
      <ProvedorDoCanvas valor={valor()}>
        <BolinhaDeLigacao noId="o2" tipoDoNo="terminal" />
      </ProvedorDoCanvas>,
    );
    expect(document.querySelector(".bolinha-de-ligacao-anel")).toBeNull();

    rerender(
      <ProvedorDoCanvas valor={valor("v1|1")}>
        <BolinhaDeLigacao noId="o2" tipoDoNo="terminal" />
      </ProvedorDoCanvas>,
    );
    const primeiro = document.querySelector(".bolinha-de-ligacao-anel");
    expect(primeiro).not.toBeNull();

    rerender(
      <ProvedorDoCanvas valor={valor("v1|2")}>
        <BolinhaDeLigacao noId="o2" tipoDoNo="terminal" />
      </ProvedorDoCanvas>,
    );
    expect(document.querySelector(".bolinha-de-ligacao-anel")).not.toBe(primeiro);
  });
});

describe("BolinhaDeLigacao · tamanho mínimo na tela", () => {
  const escala = () => (propsDoHandle.at(-1)?.style as Record<string, number> | undefined)?.["--escala-da-bolinha"];

  it("a porta tem o elo dentro, escondido dos leitores de tela", () => {
    montar("nota", "nota:n1");

    const elo = screen.getByRole("button").querySelector("svg.bolinha-de-ligacao-elo");
    expect(elo).not.toBeNull();
    expect(elo).toHaveAttribute("aria-hidden", "true");
  });

  it("perto, fica no tamanho de 100%; afastado, cresce para nunca ficar menor na tela do que a 100%", () => {
    montar("previa", "previa:p1");
    expect(escala()).toBe(1);

    act(() => mudarFlow({ transform: [0, 0, 0.25] }));
    // 1 / 0,25 = 4: na tela, 27 × 4 × 0,25 = 27 px, a altura de 100%.
    expect(escala()).toBe(4);

    act(() => mudarFlow({ transform: [0, 0, 0.66] }));
    // 1 / 0,66 = 1,515..., arredondado para cima em passos de 0,1.
    expect(escala()).toBe(1.6);
  });

  it("com o zoom de 1 para cima, mexer no zoom não re-renderiza a bolinha", () => {
    montar("navegador", "navegador:o1");
    const renderizacoes = propsDoHandle.length;

    act(() => mudarFlow({ transform: [10, 20, 1.2] }));
    act(() => mudarFlow({ transform: [30, 40, 1.6] }));

    expect(propsDoHandle).toHaveLength(renderizacoes);
  });
});

describe("BolinhaDeLigacao · teclado fora do terminal", () => {
  it("Enter lista só orquestradores; Enter confirma e liga esta janela ao escolhido", () => {
    const ligarItem = vi.fn();
    const listarItensLigaveis = vi.fn(() => []);
    const listarOrquestradoresLigaveis = vi.fn(() => [
      { id: "o1", titulo: "Primeiro" },
      { id: "o2", titulo: "Segundo" },
    ]);
    montar("shell", "shell:s1", { ligarItem, listarItensLigaveis, listarOrquestradoresLigaveis });
    const bolinha = screen.getByRole("button", { name: "Ligar a um orquestrador" });

    fireEvent.keyDown(bolinha, { key: "Enter" });
    expect(listarOrquestradoresLigaveis).toHaveBeenCalledWith("shell:s1");
    expect(listarItensLigaveis).not.toHaveBeenCalled();
    expect(screen.getAllByRole("option").map((opcao) => opcao.textContent)).toEqual(["orquestradorPrimeiro", "orquestradorSegundo"]);
    expect(anuncioDaBolinha()).toHaveTextContent("orquestrador Primeiro");

    fireEvent.keyDown(bolinha, { key: "ArrowDown" });
    fireEvent.keyDown(bolinha, { key: "Enter" });

    expect(ligarItem).toHaveBeenCalledWith("o2", "shell:s1");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(anuncioDaBolinha()).toHaveTextContent("Ligado a orquestrador Segundo");
  });

  it("sem a ação ou sem orquestradores livres, anuncia e não abre a lista", () => {
    montar("previa", "previa:p1");

    fireEvent.keyDown(screen.getByRole("button"), { key: "Enter" });

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(anuncioDaBolinha()).toHaveTextContent("Nenhum destino disponível");
  });
});
