import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";

import type { JanelaDaCota, LeituraDeMemoria } from "../../shared/api/tipos";
import { DURACAO_DA_DISPENSA_MS, SUSTENTO_PARA_AVISAR_MS, SUSTENTO_PARA_NORMALIZAR_MS } from "../../shared/memoria";
import {
  DURACAO_DO_AVISO_DA_LIGACAO_MS,
  FaixaDeArrasto,
  IlhaDaDireita,
  IlhaDeFerramentas,
  IlhaDoNome,
  MAXIMO_DE_NOTIFICACOES_VISIVEIS,
  NotificacoesDoCanvas,
} from "./IlhasDoCanvas";

// O zoom da ilha vertical: a câmera do React Flow, observada.
const camera = vi.hoisted(() => ({ zoom: 1, zoomIn: vi.fn(), zoomOut: vi.fn() }));
vi.mock("@xyflow/react", () => ({
  useReactFlow: () => ({ zoomIn: camera.zoomIn, zoomOut: camera.zoomOut }),
  useStore: (seletor: (estado: unknown) => unknown) =>
    seletor({ transform: [0, 0, camera.zoom], minZoom: 0.1, maxZoom: 2 }),
}));

const janelaComPonte = window as unknown as { electron?: unknown };

const GB = 1024 ** 3;
const LIDA_EM_BASE = Date.parse("2026-11-10T12:00:00Z");
function memoria(livreGb: number, totalGb = 16, segundos = 0): LeituraDeMemoria {
  return {
    totalBytes: totalGb * GB,
    livreBytes: livreGb * GB,
    servidorBytes: 0,
    agentesBytes: 0,
    porOrquestrador: {},
    lidaEm: new Date(LIDA_EM_BASE + segundos * 1000).toISOString(),
  };
}

describe("FaixaDeArrasto", () => {
  afterEach(() => {
    delete janelaComPonte.electron;
  });

  function ponte(plataforma: string) {
    janelaComPonte.electron = {
      desktop: true,
      plataforma,
      janela: {
        minimizar: vi.fn(),
        maximizar: vi.fn(),
        fechar: vi.fn(),
        estaMaximizada: vi.fn().mockResolvedValue(false),
        aoMudarMaximizada: vi.fn(() => () => undefined),
      },
    };
  }

  it("no Mac liga a classe janela-no-mac no <html> (a faixa arrasta) e a tira ao desmontar", () => {
    ponte("darwin");
    const { unmount } = render(<FaixaDeArrasto />);

    expect(screen.getByTestId("faixa-de-arrasto")).toHaveClass("faixa-de-arrasto");
    expect(document.documentElement).toHaveClass("janela-no-mac");
    unmount();
    expect(document.documentElement).not.toHaveClass("janela-no-mac");
  });

  it("no Windows o <html> não ganha a classe: a faixa segue sem arrastar", () => {
    ponte("win32");
    render(<FaixaDeArrasto />);

    expect(screen.getByTestId("faixa-de-arrasto")).toBeInTheDocument();
    expect(document.documentElement).not.toHaveClass("janela-no-mac");
  });
});

describe("IlhaDoNome", () => {
  it("tem o ícone e o nome do app, um divisor e o botão Novo com o menu", () => {
    const comuns = {
      aoCriar: vi.fn(),
      aoCriarNota: vi.fn(),
      aoCriarPrevia: vi.fn(),
      aoAbrirModelos: vi.fn(),
      aoBuscar: vi.fn(),
      aoAbrirConfiguracoes: vi.fn(),
      orquestradores: [],
      erroDosOrquestradores: null,
      noCanvas: new Set<string>(),
      aoEscolherOrquestrador: vi.fn(),
      subagentes: [],
      aoAbrirSubagentes: vi.fn(),
      aoAbrirRotinas: vi.fn(),
      rotinasAguardandoAprovacao: 0,
      skills: [],
      erroDasSkills: null,
      aoAbrirSkills: vi.fn(),
      aoExplorarMarketplace: vi.fn(),
    };
    render(<IlhaDoNome {...comuns} />);

    const ilha = screen.getByTestId("ilha-do-nome");
    expect(ilha).toHaveClass("ilha");
    expect(within(ilha).getByRole("heading", { name: "Go subagents" })).toBeInTheDocument();
    expect(ilha.querySelector(".divisor-da-ilha")).not.toBeNull();
    // Não arrasta nem move o canvas por baixo.
    expect(ilha).toHaveClass("nodrag", "nopan", "nowheel");
    // O fundo arrasta a janela (Electron); o botão Novo (com o menu e o submenu) não.
    expect(ilha).toHaveClass("ilha-arrasta");
    expect(within(ilha).getByRole("button", { name: "Novo" }).closest(".ancora-do-menu-novo")).toHaveClass("no-drag");

    fireEvent.click(within(ilha).getByRole("button", { name: "Novo" }));
    fireEvent.click(within(ilha).getByRole("menuitem", { name: "Nota" }));
    expect(comuns.aoCriarNota).toHaveBeenCalledTimes(1);
  });

  it("não tem botão solto das Skills: a entrada é o submenu Skills do menu Novo, que abre o painel", () => {
    const aoAbrirSkills = vi.fn();
    const aoExplorarMarketplace = vi.fn();
    render(
      <IlhaDoNome
        aoCriar={vi.fn()}
        aoCriarNota={vi.fn()}
        aoCriarPrevia={vi.fn()}
        aoBuscar={vi.fn()}
        aoAbrirConfiguracoes={vi.fn()}
        orquestradores={[]}
        erroDosOrquestradores={null}
        noCanvas={new Set<string>()}
        aoEscolherOrquestrador={vi.fn()}
        subagentes={[]}
        aoAbrirSubagentes={vi.fn()}
        aoAbrirRotinas={vi.fn()}
        rotinasAguardandoAprovacao={0}
        skills={[]}
        erroDasSkills={null}
        aoAbrirSkills={aoAbrirSkills}
        aoExplorarMarketplace={aoExplorarMarketplace}
      />,
    );
    const ilha = screen.getByTestId("ilha-do-nome");
    expect(within(ilha).getAllByRole("button").map((botao) => botao.getAttribute("aria-label"))).toEqual(["Novo"]);

    fireEvent.click(within(ilha).getByRole("button", { name: "Novo" }));
    fireEvent.click(within(ilha).getByRole("menuitem", { name: "Skills" }));
    fireEvent.click(within(ilha).getByRole("menuitem", { name: "Ver todas as skills" }));
    expect(aoAbrirSkills).toHaveBeenCalledTimes(1);
    expect(aoExplorarMarketplace).not.toHaveBeenCalled();

    fireEvent.click(within(ilha).getByRole("button", { name: "Novo" }));
    fireEvent.click(within(ilha).getByRole("menuitem", { name: "Skills" }));
    fireEvent.click(within(ilha).getByRole("menuitem", { name: "Explorar marketplace" }));
    expect(aoExplorarMarketplace).toHaveBeenCalledTimes(1);
    expect(aoAbrirSkills).toHaveBeenCalledTimes(1);
  });
});

describe("IlhaDaDireita", () => {
  afterEach(() => {
    delete janelaComPonte.electron;
  });

  function montar(extras: Partial<Parameters<typeof IlhaDaDireita>[0]> = {}) {
    const aoBuscar = vi.fn();
    const aoAlternarConfiguracoes = vi.fn();
    render(
      <IlhaDaDireita
        aoBuscar={aoBuscar}
        trabalhando={0}
        memoria={memoria(10)}
        cota={null}
        aoAlternarConfiguracoes={aoAlternarConfiguracoes}
        configuracoesAbertas={false}
        abaAberta={null}
        {...extras}
      />,
    );
    return { aoBuscar, aoAlternarConfiguracoes };
  }

  it("tem, nesta ordem, a lupa, o indicador de uso, o anel de memória e a engrenagem; sem ninguém trabalhando, não há contador", () => {
    montar();

    const ilha = screen.getByRole("group", { name: "Busca, status e configurações" });
    expect(within(ilha).getAllByRole("button").map((botao) => botao.getAttribute("aria-label"))).toEqual([
      "Buscar (Ctrl+K)",
      "Uso do Claude: sem leitura ainda. Abrir Configurações, Uso",
      "Memória do computador: 38% em uso. Abrir Configurações, Uso",
      "Configurações",
    ]);
    expect(screen.queryByTestId("contador-trabalhando")).not.toBeInTheDocument();
  });

  it("o fundo da ilha arrasta a janela e todos os controles dela são no-drag", () => {
    montar({ trabalhando: 2 });

    const ilha = screen.getByRole("group", { name: "Busca, status e configurações" });
    expect(ilha).toHaveClass("ilha-arrasta");
    for (const botao of within(ilha).getAllByRole("button")) expect(botao).toHaveClass("no-drag");
    expect(screen.getByTestId("contador-trabalhando")).toHaveClass("no-drag");
  });

  it("sem controlesDaJanela (Mac e navegador), a ilha não tem ─ ☐ ✕", () => {
    montar();

    expect(screen.queryByRole("group", { name: "Controles da janela" })).not.toBeInTheDocument();
  });

  it("com controlesDaJanela (Windows e Linux desktop), ─ ☐ ✕ ficam no fim, depois de um divisor, e agem na janela", async () => {
    const janela = {
      minimizar: vi.fn().mockResolvedValue(undefined),
      maximizar: vi.fn().mockResolvedValue(undefined),
      fechar: vi.fn().mockResolvedValue(undefined),
      estaMaximizada: vi.fn().mockResolvedValue(true),
      aoMudarMaximizada: vi.fn(() => () => undefined),
    };
    janelaComPonte.electron = { desktop: true, plataforma: "win32", janela };
    montar({ controlesDaJanela: true });

    const ilha = screen.getByRole("group", { name: "Busca, status e configurações" });
    const controles = within(ilha).getByRole("group", { name: "Controles da janela" });
    expect(ilha.lastElementChild).toBe(controles);
    expect(controles.previousElementSibling).toHaveClass("divisor-da-ilha");
    expect(controles).toHaveClass("no-drag");
    expect(within(controles).getAllByRole("button").map((botao) => botao.getAttribute("aria-label"))).toEqual([
      "Minimizar",
      expect.stringMatching(/Maximizar|Restaurar/),
      "Fechar",
    ]);
    // Mantém o estado de maximizada: a janela abriu maximizada, o ícone é o de restaurar.
    expect(await within(controles).findByRole("button", { name: "Restaurar" })).toBeInTheDocument();

    fireEvent.click(within(controles).getByRole("button", { name: "Minimizar" }));
    fireEvent.click(within(controles).getByRole("button", { name: "Fechar" }));
    expect(janela.minimizar).toHaveBeenCalledTimes(1);
    expect(janela.fechar).toHaveBeenCalledTimes(1);
  });

  it("a lupa abre a paleta (Ctrl+K) e a engrenagem abre as Configurações na aba padrão", () => {
    const { aoBuscar, aoAlternarConfiguracoes } = montar();

    const lupa = screen.getByRole("button", { name: "Buscar (Ctrl+K)" });
    expect(lupa).toHaveAttribute("aria-keyshortcuts", "Control+K");
    fireEvent.click(lupa);
    expect(aoBuscar).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Configurações" }));
    expect(aoAlternarConfiguracoes).toHaveBeenCalledWith();
  });

  it("o anel de memória abre as Configurações na aba Uso", () => {
    const { aoAlternarConfiguracoes } = montar();

    fireEvent.click(screen.getByTestId("anel-de-memoria"));

    expect(aoAlternarConfiguracoes).toHaveBeenCalledWith("sistema");
  });

  it("o contador mostra quantos orquestradores trabalham", () => {
    montar({ trabalhando: 3 });

    const contador = screen.getByTestId("contador-trabalhando");
    expect(contador).toHaveTextContent("3");
    expect(contador).toHaveAttribute("aria-label", "3 trabalhando agora");
    expect(contador).toHaveAttribute("role", "status");
  });

  it("o anel muda de cor e ganha o texto quando a memória fica baixa ou crítica", () => {
    const { unmount } = render(
      <IlhaDaDireita
        aoBuscar={vi.fn()}
        trabalhando={0}
        memoria={memoria(1.2)}
        cota={null}
        aoAlternarConfiguracoes={vi.fn()}
        configuracoesAbertas={false}
        abaAberta={null}
      />,
    );
    expect(screen.getByTestId("anel-de-memoria")).toHaveClass("anel-da-ilha-baixa");
    expect(screen.getByTestId("anel-de-memoria")).toHaveTextContent("Memória baixa");
    // A % em uso fica no rótulo e na dica (o anel só desenha o arco).
    expect(screen.getByTestId("anel-de-memoria")).toHaveAttribute(
      "aria-label",
      "Memória do computador: 93% em uso, memória baixa. Abrir Configurações, Uso",
    );
    unmount();

    render(
      <IlhaDaDireita
        aoBuscar={vi.fn()}
        trabalhando={0}
        memoria={memoria(0.4)}
        cota={null}
        aoAlternarConfiguracoes={vi.fn()}
        configuracoesAbertas={false}
        abaAberta={null}
      />,
    );
    expect(screen.getByTestId("anel-de-memoria")).toHaveClass("anel-da-ilha-critica");
    expect(screen.getByTestId("anel-de-memoria")).toHaveTextContent("Memória crítica");
  });

  it("com a memória normal, o anel não tem texto ao lado", () => {
    montar({ memoria: memoria(10) });

    expect(screen.getByTestId("anel-de-memoria")).toHaveClass("anel-da-ilha-normal");
    expect(screen.getByTestId("anel-de-memoria")).toHaveTextContent("");
  });

  it("sem leitura de memória, o anel continua e diz isso", () => {
    montar({ memoria: null });

    expect(screen.getByTestId("anel-de-memoria")).toHaveAccessibleName(
      "Memória do computador: sem leitura ainda. Abrir Configurações, Uso",
    );
  });

  describe("indicador de uso da cota", () => {
    const AGORA = new Date("2026-11-10T12:00:00Z");
    const emMinutos = (minutos: number) => new Date(AGORA.getTime() + minutos * 60_000).toISOString();
    const janela = (nome: string, utilizacao: number, extras: Partial<JanelaDaCota> = {}): JanelaDaCota => ({
      nome,
      utilizacao,
      renovaEm: null,
      situacao: "allowed",
      ...extras,
    });
    const propsSemCota = {
      aoBuscar: vi.fn(),
      trabalhando: 0,
      memoria: memoria(10),
      aoAlternarConfiguracoes: vi.fn(),
      configuracoesAbertas: false,
      abaAberta: null,
    };

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(AGORA);
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    /** O arco desenhado do anel de uso; nulo se há só a trilha. */
    const arco = (indicador: HTMLElement) => indicador.querySelector<SVGCircleElement>(".anel-de-uso .arco-do-anel");
    /** O comprimento do traço do arco, em fração (0 a 1) da circunferência. */
    const fracaoDoArco = (indicador: HTMLElement) => {
      const [traco = "0", total = "1"] = (arco(indicador)?.getAttribute("stroke-dasharray") ?? "0 1").split(" ");
      return Number(traco) / Number(total);
    };
    const numeroDoAnel = (indicador: HTMLElement) => indicador.querySelector(".valor-do-anel")?.textContent;

    it("separa janelas de mesmo nome por motor", () => {
      const base = { nome: "7 dias", renovaEm: null, situacao: "allowed" as const };
      render(<IlhaDaDireita {...propsSemCota} cota={[{ ...base, utilizacao: .2 }, { ...base, motor: "codex", utilizacao: .6 }]} />);
      expect(screen.getByRole("button", { name: /Uso do Claude: semana 20%/ })).toBeVisible();
      expect(screen.getByRole("button", { name: /Uso do Codex: semana 60%/ })).toBeVisible();
    });

    it("sem leitura (cota nula ou vazia): número \"–\", só a trilha, sem texto de alerta e a frase diz isso", () => {
      const { unmount } = render(<IlhaDaDireita {...propsSemCota} cota={null} />);
      const indicador = screen.getByTestId("indicador-de-uso");
      const frase = "Uso do Claude: sem leitura ainda. Abrir Configurações, Uso";
      expect(indicador).toHaveAttribute("aria-label", frase);
      expect(indicador).toHaveAttribute("title", frase);
      expect(indicador).toHaveClass("anel-da-ilha-normal");
      expect(numeroDoAnel(indicador)).toBe("–");
      expect(indicador.querySelector(".anel-de-uso .trilha-do-anel")).not.toBeNull();
      expect(arco(indicador)).toBeNull();
      expect(indicador).toHaveTextContent("–");
      unmount();

      montar({ cota: [] });
      expect(screen.getByTestId("indicador-de-uso")).toHaveAccessibleName(frase);
      expect(numeroDoAnel(screen.getByTestId("indicador-de-uso"))).toBe("–");
      expect(arco(screen.getByTestId("indicador-de-uso"))).toBeNull();
    });

    it("o anel mostra a semana: arco com a utilização, número inteiro no meio e o rótulo com a renovação", () => {
      montar({ cota: [janela("7 dias", 0.38, { renovaEm: emMinutos(6 * 24 * 60) })] });

      const indicador = screen.getByTestId("indicador-de-uso");
      expect(indicador).toHaveClass("anel-da-ilha-normal");
      expect(numeroDoAnel(indicador)).toBe("38");
      expect(fracaoDoArco(indicador)).toBeCloseTo(0.38, 5);
      // De um dia em diante a renovação sai como data e hora (o formato do resto do app).
      const frase = /^Uso do Claude: semana 38%, renova em \d{2}\/\d{2}, \d{2}:\d{2}\. Abrir Configurações, Uso$/;
      expect(indicador.getAttribute("aria-label")).toMatch(frase);
      expect(indicador.getAttribute("title")).toMatch(frase);
      // Nada de barras nem de rótulo 5h ou 7d.
      expect(indicador.querySelector(".trilha-de-uso, .linha-de-uso")).toBeNull();
      expect(indicador).not.toHaveTextContent(/5h|7d/);
    });

    it("o número é o percentual arredondado, de 0 a 100", () => {
      const { unmount } = render(<IlhaDaDireita {...propsSemCota} cota={[janela("7 dias", 0.376)]} />);
      expect(numeroDoAnel(screen.getByTestId("indicador-de-uso"))).toBe("38");
      unmount();

      const cheio = render(<IlhaDaDireita {...propsSemCota} cota={[janela("7 dias", 1.3)]} />);
      expect(numeroDoAnel(screen.getByTestId("indicador-de-uso"))).toBe("100");
      expect(fracaoDoArco(screen.getByTestId("indicador-de-uso"))).toBeCloseTo(1, 5);
      cheio.unmount();

      montar({ cota: [janela("7 dias", 0)] });
      expect(numeroDoAnel(screen.getByTestId("indicador-de-uso"))).toBe("0");
      expect(arco(screen.getByTestId("indicador-de-uso"))).toBeNull();
    });

    it("com semana geral e por modelo, o anel usa a geral e o rótulo traz as outras, separadas por ponto e vírgula", () => {
      montar({
        cota: [janela("7 dias (Opus)", 0.55), janela("7 dias", 0.3, { renovaEm: emMinutos(3 * 60) })],
      });

      const indicador = screen.getByTestId("indicador-de-uso");
      expect(numeroDoAnel(indicador)).toBe("30");
      expect(indicador).toHaveAccessibleName("Uso do Claude: semana 30%, renova em 3 h; semana (Opus) 55%. Abrir Configurações, Uso");
    });

    it("sem a semana geral, o anel usa a semanal de maior utilização", () => {
      montar({ cota: [janela("7 dias (Sonnet)", 0.2), janela("7 dias (Opus)", 0.55)] });

      const indicador = screen.getByTestId("indicador-de-uso");
      expect(numeroDoAnel(indicador)).toBe("55");
      expect(indicador).toHaveAccessibleName("Uso do Claude: semana (Opus) 55%; semana (Sonnet) 20%. Abrir Configurações, Uso");
    });

    it("sem semanal, o anel usa a de maior utilização entre as que vierem", () => {
      montar({ cota: [janela("30 dias", 0.1), janela("90 dias", 0.45)] });

      const indicador = screen.getByTestId("indicador-de-uso");
      expect(numeroDoAnel(indicador)).toBe("45");
      expect(indicador).toHaveAccessibleName("Uso do Claude: 90 dias 45%; 30 dias 10%. Abrir Configurações, Uso");
    });

    it("a janela de 5 horas nunca tem desenho próprio: só entra no rótulo e no alerta", () => {
      montar({ cota: [janela("5 horas", 0.42), janela("7 dias", 0.18)] });

      const indicador = screen.getByTestId("indicador-de-uso");
      expect(numeroDoAnel(indicador)).toBe("18");
      expect(fracaoDoArco(indicador)).toBeCloseTo(0.18, 5);
      expect(indicador).not.toHaveTextContent(/5h/);
      expect(indicador).toHaveAccessibleName("Uso do Claude: semana 18%; sessão de 5 h 42%. Abrir Configurações, Uso");
    });

    it("a semana vencida não vira janela principal nem alerta: o anel fica sem leitura", () => {
      montar({
        cota: [
          { ...janela("7 dias", 0), vencida: true },
          { ...janela("7 dias (Opus)", 0.3) },
        ],
      });

      const indicador = screen.getByTestId("indicador-de-uso");
      expect(numeroDoAnel(indicador)).toBe("30");
      expect(indicador).not.toHaveTextContent(/Cota/);
      expect(indicador).toHaveAccessibleName(
        "Uso do Claude: semana (Opus) 30%; semana: renovou, uso desconhecido até o próximo pedido. Abrir Configurações, Uso",
      );
    });

    it("só com a janela de 5 horas, o anel fica sem leitura, mas o rótulo e o alerta contam", () => {
      montar({ cota: [janela("5 horas", 0.97)] });

      const indicador = screen.getByTestId("indicador-de-uso");
      expect(numeroDoAnel(indicador)).toBe("–");
      expect(arco(indicador)).toBeNull();
      expect(indicador).toHaveClass("anel-da-ilha-critica");
      expect(indicador).toHaveTextContent("Cota no limite");
      expect(indicador).toHaveAccessibleName("Uso do Claude: sessão de 5 h 97%. Cota no limite. Abrir Configurações, Uso");
    });

    it("abaixo de 80% o anel é normal e o botão não tem texto de alerta", () => {
      montar({ cota: [janela("7 dias", 0.38)] });

      const indicador = screen.getByTestId("indicador-de-uso");
      expect(indicador.querySelector(".anel-de-uso")).toHaveClass("anel-de-uso-normal");
      expect(indicador).not.toHaveTextContent(/Cota/);
    });

    it("a partir de 80% o anel fica âmbar e o botão ganha o texto Cota alta", () => {
      montar({ cota: [janela("7 dias", 0.85)] });

      const indicador = screen.getByTestId("indicador-de-uso");
      expect(indicador).toHaveClass("anel-da-ilha-alta");
      expect(indicador.querySelector(".anel-de-uso")).toHaveClass("anel-de-uso-alta");
      expect(indicador).toHaveTextContent("Cota alta");
      expect(indicador).toHaveAccessibleName("Uso do Claude: semana 85%. Cota alta. Abrir Configurações, Uso");
    });

    it("a partir de 95% ou com a situação rejected, o anel fica vermelho e o botão diz Cota no limite", () => {
      const { unmount } = render(<IlhaDaDireita {...propsSemCota} cota={[janela("7 dias", 0.97)]} />);
      let indicador = screen.getByTestId("indicador-de-uso");
      expect(indicador).toHaveClass("anel-da-ilha-critica");
      expect(indicador).toHaveTextContent("Cota no limite");
      expect(indicador.querySelector(".anel-de-uso")).toHaveClass("anel-de-uso-critica");
      unmount();

      montar({ cota: [janela("7 dias", 0.6, { situacao: "rejected" })] });
      indicador = screen.getByTestId("indicador-de-uso");
      expect(indicador).toHaveClass("anel-da-ilha-critica");
      expect(indicador).toHaveTextContent("Cota no limite");
      expect(indicador.querySelector(".anel-de-uso")).toHaveClass("anel-de-uso-critica");
    });

    it("o anel tem a cor da janela mostrada, e o botão e o texto seguem a pior janela", () => {
      montar({ cota: [janela("7 dias", 0.2), janela("7 dias (Opus)", 0.9)] });

      const indicador = screen.getByTestId("indicador-de-uso");
      expect(numeroDoAnel(indicador)).toBe("20");
      expect(indicador.querySelector(".anel-de-uso")).toHaveClass("anel-de-uso-normal");
      expect(indicador).toHaveClass("anel-da-ilha-alta");
      expect(indicador).toHaveTextContent("Cota alta");
    });

    it("o clique abre as Configurações na aba Uso", () => {
      const { aoAlternarConfiguracoes } = montar({ cota: [janela("7 dias", 0.42)] });

      fireEvent.click(screen.getByTestId("indicador-de-uso"));

      expect(aoAlternarConfiguracoes).toHaveBeenCalledWith("conta");
    });

    it("aria-pressed fica ativo só com a aba Conta aberta, e a engrenagem não fica junto", () => {
      montar({ configuracoesAbertas: true, abaAberta: "conta" });

      expect(screen.getByTestId("indicador-de-uso")).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByTestId("anel-de-memoria")).toHaveAttribute("aria-pressed", "false");
      expect(screen.getByRole("button", { name: "Configurações" })).toHaveAttribute("aria-pressed", "false");
    });

    it("com as Configurações fechadas ou em outra aba, o indicador de uso não fica pressionado", () => {
      montar({ configuracoesAbertas: true, abaAberta: "sistema" });

      expect(screen.getByTestId("indicador-de-uso")).toHaveAttribute("aria-pressed", "false");
    });
  });

  it("aria-pressed marca só o botão da aba aberta: o anel no Sistema, a engrenagem nas outras", () => {
    const { unmount } = render(
      <IlhaDaDireita
        aoBuscar={vi.fn()}
        trabalhando={0}
        memoria={memoria(10)}
        cota={null}
        aoAlternarConfiguracoes={vi.fn()}
        configuracoesAbertas
        abaAberta="sistema"
      />,
    );
    expect(screen.getByTestId("anel-de-memoria")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Configurações" })).toHaveAttribute("aria-pressed", "false");
    unmount();

    render(
      <IlhaDaDireita
        aoBuscar={vi.fn()}
        trabalhando={0}
        memoria={memoria(10)}
        cota={null}
        aoAlternarConfiguracoes={vi.fn()}
        configuracoesAbertas
        abaAberta={null}
      />,
    );
    expect(screen.getByTestId("anel-de-memoria")).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Configurações" })).toHaveAttribute("aria-pressed", "true");
  });
});

describe("IlhaDeFerramentas", () => {
  beforeEach(() => {
    camera.zoom = 1;
    camera.zoomIn.mockClear();
    camera.zoomOut.mockClear();
  });

  function montar(extras: Partial<Parameters<typeof IlhaDeFerramentas>[0]> = {}) {
    const chamadas = { aoEnquadrar: vi.fn(), aoOrganizar: vi.fn(), aoAlternarDesenho: vi.fn() };
    render(<IlhaDeFerramentas {...chamadas} podeOrganizar desenhoAberto={false} {...extras} />);
    return chamadas;
  }

  it("tem, nesta ordem, aproximar, afastar, ajustar, organizar e a caneta", () => {
    montar();

    const ilha = screen.getByRole("group", { name: "Ferramentas do canvas" });
    expect(ilha).toHaveClass("nodrag", "nopan", "nowheel");
    expect(within(ilha).getAllByRole("button").map((botao) => botao.getAttribute("aria-label"))).toEqual([
      "Aproximar",
      "Afastar",
      "Ajustar à tela",
      "Organizar janelas",
      "Desenhar",
    ]);
  });

  it("aproximar e afastar mexem no zoom do canvas; ajustar e organizar chamam as funções de hoje", () => {
    const chamadas = montar();

    fireEvent.click(screen.getByRole("button", { name: "Aproximar" }));
    fireEvent.click(screen.getByRole("button", { name: "Afastar" }));
    fireEvent.click(screen.getByRole("button", { name: "Ajustar à tela" }));
    fireEvent.click(screen.getByRole("button", { name: "Organizar janelas" }));

    expect(camera.zoomIn).toHaveBeenCalledTimes(1);
    expect(camera.zoomOut).toHaveBeenCalledTimes(1);
    expect(chamadas.aoEnquadrar).toHaveBeenCalledTimes(1);
    expect(chamadas.aoOrganizar).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Organizar janelas" })).toHaveAttribute(
      "title",
      "Organizar: terminais lado a lado; notas e artefatos à direita",
    );
  });

  it("organizar fica desabilitado com uma janela só, e o zoom desabilita nos limites", () => {
    camera.zoom = 2;
    montar({ podeOrganizar: false });
    expect(screen.getByRole("button", { name: "Organizar janelas" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Aproximar" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Afastar" })).toBeEnabled();
  });

  it("a caneta usa aria-pressed e alterna a barra de desenho", () => {
    const chamadas = montar({ desenhoAberto: true });

    const caneta = screen.getByRole("button", { name: "Desenhar" });
    expect(caneta).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(caneta);
    expect(chamadas.aoAlternarDesenho).toHaveBeenCalledTimes(1);
  });
});

describe("NotificacoesDoCanvas", () => {
  afterEach(() => {
    delete janelaComPonte.electron;
  });

  const cotaAlta: JanelaDaCota[] = [
    { nome: "7 dias", utilizacao: 0.85, renovaEm: null, situacao: "allowed" },
    { nome: "5 horas", utilizacao: 0.3, renovaEm: null, situacao: "allowed" },
  ];

  // O servidor mede a memória a cada 15 s: cada leitura dos testes avança esse passo no `lidaEm`.
  const PASSO_DA_LEITURA_S = 15;
  let relogio = 0;
  beforeEach(() => {
    relogio = 0;
  });
  function lida(livreGb: number): LeituraDeMemoria {
    const leitura = memoria(livreGb, 16, relogio);
    relogio += PASSO_DA_LEITURA_S;
    return leitura;
  }
  /** Quantas leituras seguidas cobrem `ms` (da primeira à última). */
  const leiturasPara = (ms: number) => Math.ceil(ms / 1000 / PASSO_DA_LEITURA_S) + 1;

  /** Renderiza com a mesma memória lida por tempo bastante para o aviso se firmar (`null`: sem leitura). */
  function renderizarComMemoria(livreGb: number | null, elemento: (leitura: LeituraDeMemoria | null) => ReactElement) {
    const resultado = render(elemento(livreGb === null ? null : lida(livreGb)));
    for (let vez = 1; livreGb !== null && vez < leiturasPara(SUSTENTO_PARA_AVISAR_MS); vez++) {
      resultado.rerender(elemento(lida(livreGb)));
    }
    return resultado;
  }

  function montar(livreGb: number | null, cota: JanelaDaCota[] | null = null, pedidos = 0) {
    const aoVerSistema = vi.fn();
    const propriedades = { aoVerSistema, pedidosEmAndamento: pedidos };
    let cotaAtual = cota;
    const { rerender } = renderizarComMemoria(livreGb, (leitura) => (
      <NotificacoesDoCanvas memoria={leitura} cota={cotaAtual} {...propriedades} />
    ));
    /** Uma leitura nova (15 s depois da anterior). */
    const atualizar = (nova: number, novaCota: JanelaDaCota[] | null = cotaAtual) => {
      cotaAtual = novaCota;
      rerender(<NotificacoesDoCanvas memoria={lida(nova)} cota={cotaAtual} {...propriedades} />);
    };
    /** A mesma memória, leitura a leitura, por `ms`; diz se o cartão esteve na tela em cada leitura. */
    const manter = (livre: number, ms: number) =>
      Array.from({ length: leiturasPara(ms) }, () => {
        atualizar(livre);
        return cartaoDaMemoriaNaTela();
      });
    /** Alterna as memórias dadas, leitura a leitura, por `ms`; diz se o cartão esteve na tela em cada leitura. */
    const oscilar = (valores: readonly [number, ...number[]], ms: number) =>
      Array.from({ length: leiturasPara(ms) }, (_, vez) => {
        atualizar(valores[vez % valores.length] ?? valores[0]);
        return cartaoDaMemoriaNaTela();
      });
    return { aoVerSistema, atualizar, manter, oscilar };
  }
  const dispensarMemoria = () => screen.getByRole("button", { name: "Dispensar aviso de memória" });
  const cartaoDaMemoriaNaTela = () => screen.queryByRole("button", { name: "Dispensar aviso de memória" }) !== null;

  it("memória normal e cota baixa: nada na tela", () => {
    montar(10, [{ nome: "5 horas", utilizacao: 0.3, renovaEm: null, situacao: "allowed" }]);

    expect(screen.queryByRole("region", { name: "Notificações" })).not.toBeInTheDocument();
  });

  it("memória baixa: aviso com o texto de hoje, Ver uso e o X de dispensar, num alerta que não é crítico", () => {
    montar(1.2);

    const regiao = screen.getByRole("region", { name: "Notificações" });
    const aviso = within(regiao).getByRole("status");
    expect(aviso).toHaveTextContent(
      "Memória baixa: novos pedidos (sobretudo com Opus nos subagentes) podem deixar o computador lento.",
    );
    expect(within(aviso).getByRole("button", { name: "Ver uso" })).toBeInTheDocument();
    expect(within(aviso).getByRole("button", { name: "Dispensar aviso de memória" })).toBeInTheDocument();
    expect(within(aviso).queryByRole("button", { name: /Entendi/ })).not.toBeInTheDocument();
    expect(aviso).toHaveClass("notificacao-baixa");
  });

  it("informa o topo livre abaixo da pilha (para o painel de Configurações descer) e o libera ao sumir", () => {
    const aoMedirTopoLivre = vi.fn();
    const propriedades = { cota: null, aoVerSistema: vi.fn(), pedidosEmAndamento: 0, aoMedirTopoLivre };
    const { rerender } = renderizarComMemoria(0.4, (leitura) => (
      <NotificacoesDoCanvas memoria={leitura} {...propriedades} />
    ));

    // 74 de topo + altura da pilha (0 no jsdom) + 8 de respiro.
    expect(aoMedirTopoLivre).toHaveBeenLastCalledWith(82);

    for (let vez = 0; vez < leiturasPara(SUSTENTO_PARA_NORMALIZAR_MS); vez++) {
      rerender(<NotificacoesDoCanvas memoria={lida(10)} {...propriedades} />);
    }
    expect(aoMedirTopoLivre).toHaveBeenLastCalledWith(null);
  });

  it("memória crítica: alerta com o texto de hoje, e Ver uso abre as Configurações na aba Uso", () => {
    const { aoVerSistema } = montar(0.4);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Memória quase esgotada: espere os pedidos em andamento terminarem, feche programas ou use Haiku/Sonnet nos subagentes.",
    );
    expect(screen.getByRole("alert")).toHaveClass("notificacao-critica");

    fireEvent.click(screen.getByRole("button", { name: "Ver uso" }));

    expect(aoVerSistema).toHaveBeenCalledTimes(1);
  });

  it("fica até o X, que o dispensa; o Ver uso não o fecha", () => {
    const { aoVerSistema } = montar(0.4);

    fireEvent.click(screen.getByRole("button", { name: "Ver uso" }));
    expect(aoVerSistema).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert")).toBeInTheDocument();

    fireEvent.click(dispensarMemoria());

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("dispensado no nível baixo, volta se a memória ficar crítica", () => {
    const { manter } = montar(1.2);
    fireEvent.click(dispensarMemoria());
    expect(screen.queryByText(/Memória baixa/)).not.toBeInTheDocument();

    manter(0.4, SUSTENTO_PARA_AVISAR_MS);

    expect(screen.getByText(/Memória quase esgotada/)).toBeInTheDocument();
  });

  it("dispensado no crítico, não reaparece ao melhorar só para baixa", () => {
    const { manter } = montar(0.4);
    fireEvent.click(dispensarMemoria());

    expect(manter(1.2, 5 * 60_000)).not.toContain(true);
    expect(screen.queryByRole("region", { name: "Notificações" })).not.toBeInTheDocument();
  });

  describe("sem piscar com a memória oscilando", () => {
    it("uma leitura baixa solta não traz o cartão: ele espera a queda se sustentar", () => {
      const { atualizar, oscilar } = montar(8);

      // Em volta de 1,5 GB, alternando a cada leitura, por 10 minutos: nunca firma.
      expect(oscilar([1.6, 1.4], 10 * 60_000)).not.toContain(true);
      atualizar(1.4);
      atualizar(1.4);
      expect(cartaoDaMemoriaNaTela()).toBe(false);
      atualizar(1.4);
      expect(screen.getByRole("status")).toHaveTextContent("Memória baixa");
    });

    it("oscilando em volta de 1,5 GB, o cartão aparece uma vez e fica, sem sumir e voltar", () => {
      const { oscilar } = montar(1.4);
      expect(cartaoDaMemoriaNaTela()).toBe(true);

      expect(oscilar([1.6, 1.4, 1.9, 1.3], 10 * 60_000)).not.toContain(false);
    });

    it("a baixa só sai com folga (acima de 2 GB e 13%) sustentada por um minuto", () => {
      const { manter, oscilar } = montar(1.2);

      expect(manter(1.9, 5 * 60_000)).not.toContain(false);
      expect(oscilar([2.5, 2.5, 1.9], 5 * 60_000)).not.toContain(false);
      const naTela = manter(2.5, SUSTENTO_PARA_NORMALIZAR_MS);

      expect(naTela.at(-2)).toBe(true);
      expect(naTela.at(-1)).toBe(false);
    });

    it("a crítica só vira baixa acima de 1,1 GB e 7% livres, sustentado", () => {
      const { manter } = montar(0.4);

      manter(1.0, 5 * 60_000);
      expect(screen.getByText(/Memória quase esgotada/)).toBeInTheDocument();
      manter(1.3, SUSTENTO_PARA_NORMALIZAR_MS);
      expect(screen.getByRole("status")).toHaveTextContent("Memória baixa");
    });

    it("dispensado, oscilar por 30 minutos não traz o cartão de volta", () => {
      const { oscilar } = montar(1.2);
      fireEvent.click(dispensarMemoria());

      expect(oscilar([1.6, 1.3, 2.5, 1.4], DURACAO_DA_DISPENSA_MS)).not.toContain(true);
    });

    it("dispensado na baixa, piorar para crítica avisa uma vez; dispensado de novo, a oscilação fica quieta", () => {
      const { manter, oscilar } = montar(1.2);
      fireEvent.click(dispensarMemoria());

      manter(0.4, SUSTENTO_PARA_AVISAR_MS);
      expect(screen.getByRole("alert")).toHaveTextContent("Memória crítica");
      fireEvent.click(dispensarMemoria());

      expect(oscilar([0.4, 1.2, 0.6, 1.3], 20 * 60_000)).not.toContain(true);
    });

    it("dispensado, volta a avisar só depois de normal estável e de passados os 30 minutos", () => {
      const { manter } = montar(1.2);
      fireEvent.click(dispensarMemoria());

      // Normal estável logo depois, mas ainda dentro dos 30 minutos: a nova queda não avisa.
      manter(8, SUSTENTO_PARA_NORMALIZAR_MS);
      const naTela = manter(1.2, DURACAO_DA_DISPENSA_MS);

      // Passados os 30 minutos da dispensa, a queda que continua avisa, e fica.
      const primeira = naTela.indexOf(true);
      expect(primeira).toBeGreaterThan(0);
      expect(naTela.slice(primeira)).not.toContain(false);
      expect(screen.getByRole("status")).toHaveTextContent("Memória baixa");
    });

    it("dispensado, 30 minutos sem a memória voltar ao normal não bastam para avisar de novo", () => {
      const { manter } = montar(1.2);
      fireEvent.click(dispensarMemoria());

      expect(manter(1.2, 2 * DURACAO_DA_DISPENSA_MS)).not.toContain(true);
    });

    it("sem leitura (servidor fora), o cartão fica como estava", () => {
      const aoVerSistema = vi.fn();
      const { rerender } = renderizarComMemoria(1.2, (leitura) => (
        <NotificacoesDoCanvas memoria={leitura} cota={null} aoVerSistema={aoVerSistema} pedidosEmAndamento={0} />
      ));
      expect(cartaoDaMemoriaNaTela()).toBe(true);

      rerender(<NotificacoesDoCanvas memoria={null} cota={null} aoVerSistema={aoVerSistema} pedidosEmAndamento={0} />);

      expect(cartaoDaMemoriaNaTela()).toBe(true);
    });
  });

  it("dois motores com cota alta: um cartão por motor, e dispensar um mantém o do outro", () => {
    montar(10, [...cotaAlta, ...cotaAlta.map((j) => ({ ...j, motor: "codex" }))]);
    expect(screen.getAllByRole("status")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Dispensar aviso de cota do Claude" }));
    expect(screen.getByRole("status")).toHaveTextContent("Cota do Codex");
  });

  it("cota acima do limite de aviso: um cartão só, de atenção, com a frase da janela alta, Ver uso e o X", () => {
    const { aoVerSistema } = montar(10, cotaAlta);

    const aviso = screen.getByRole("status");
    expect(aviso.querySelector(".rotulo-da-notificacao")).toHaveTextContent(/^Cota do Claude$/);
    expect(aviso.querySelector(".corpo-da-notificacao p")).toHaveTextContent(/^7 dias em 85%\.$/);
    expect(aviso).not.toHaveTextContent("Passou do limite");
    expect(within(aviso).queryByRole("listitem")).not.toBeInTheDocument();
    expect(aviso).toHaveClass("notificacao-cota");
    expect(screen.queryByText(/5 horas/)).not.toBeInTheDocument();
    fireEvent.click(within(aviso).getByRole("button", { name: "Ver uso" }));
    expect(aoVerSistema).toHaveBeenCalledTimes(1);

    fireEvent.click(within(aviso).getByRole("button", { name: "Dispensar aviso de cota do Claude" }));
    expect(screen.queryByRole("region", { name: "Notificações" })).not.toBeInTheDocument();
  });

  it("duas janelas altas: um cartão só, uma frase curta por janela com quando renova", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 14, 10, 0));
    try {
      montar(10, [
        { nome: "5 horas", utilizacao: 0.92, renovaEm: new Date(2026, 11, 14, 14, 30).toISOString(), situacao: "allowed" },
        { nome: "7 dias", utilizacao: 0.85, renovaEm: new Date(2026, 11, 18, 9, 0).toISOString(), situacao: "allowed" },
      ]);

      const avisos = screen.getAllByRole("status");
      expect(avisos).toHaveLength(1);
      expect(screen.getByRole("status").querySelector(".corpo-da-notificacao p")).toHaveTextContent(
        /^5 horas em 92%, renova às 14:30\. 7 dias em 85%, renova 18\/12 às 09:00\.$/,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("memória e cota se empilham, a memória em cima", () => {
    montar(0.4, cotaAlta);

    const avisos = screen.getByRole("region", { name: "Notificações" }).querySelectorAll(".notificacao");
    expect([...avisos].map((aviso) => aviso.className)).toEqual([
      "notificacao notificacao-critica",
      "notificacao notificacao-cota",
    ]);
  });

  it("a cota dispensada volta se cair abaixo do limite e passar de novo", () => {
    const { atualizar } = montar(10, cotaAlta);
    fireEvent.click(screen.getByRole("button", { name: "Dispensar aviso de cota do Claude" }));

    atualizar(10, [{ nome: "7 dias", utilizacao: 0.5, renovaEm: null, situacao: "allowed" }]);
    atualizar(10, cotaAlta);

    expect(screen.getByText("7 dias em 85%.")).toBeInTheDocument();
  });

  it("dispensada, a cota volta quando outra janela passa do limite, listando as duas", () => {
    const { atualizar } = montar(10, cotaAlta);
    fireEvent.click(screen.getByRole("button", { name: "Dispensar aviso de cota do Claude" }));

    atualizar(10, cotaAlta);
    expect(screen.queryByRole("region", { name: "Notificações" })).not.toBeInTheDocument();

    atualizar(10, cotaAlta.map((janela, indice) => (indice === 1 ? { ...janela, utilizacao: 0.9 } : janela)));
    expect(screen.getByText("7 dias em 85%. 5 horas em 90%.")).toBeInTheDocument();
  });

  it("com a atualização pronta, o aviso entra na pilha e reiniciar com pedidos em andamento pede confirmação", async () => {
    const pronta = { situacao: "pronta", versaoAtual: "0.2.0", versaoNova: "0.2.1", progresso: null, mensagemDeErro: null };
    janelaComPonte.electron = {
      desktop: true,
      atualizacao: {
        obter: vi.fn().mockResolvedValue(pronta),
        verificar: vi.fn().mockResolvedValue(pronta),
        instalarAgora: vi.fn().mockResolvedValue(undefined),
        aoMudar: vi.fn(() => () => undefined),
      },
    };
    montar(10, null, 2);

    const regiao = await screen.findByRole("region", { name: "Notificações" });
    fireEvent.click(await within(regiao).findByRole("button", { name: "Reiniciar agora" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Há 2 pedidos em andamento");
  });

  it("atualização pronta: um cartão só com a frase, \"Depois\" dispensa no lugar do X", async () => {
    const pronta = { situacao: "pronta", versaoAtual: "0.2.0", versaoNova: "0.2.1", progresso: null, mensagemDeErro: null };
    janelaComPonte.electron = {
      desktop: true,
      atualizacao: {
        obter: vi.fn().mockResolvedValue(pronta),
        verificar: vi.fn().mockResolvedValue(pronta),
        instalarAgora: vi.fn().mockResolvedValue(undefined),
        aoMudar: vi.fn(() => () => undefined),
      },
    };
    montar(10);

    const regiao = await screen.findByRole("region", { name: "Notificações" });
    expect(await within(regiao).findByText("Versão 0.2.1 pronta. Instala ao fechar o app.")).toBeInTheDocument();
    expect(within(regiao).getByText("Atualização")).toHaveClass("rotulo-da-notificacao");
    expect(within(regiao).queryByRole("button", { name: "Dispensar aviso de atualização" })).not.toBeInTheDocument();
    expect(within(regiao).getAllByRole("button").map((botao) => botao.textContent)).toEqual(["Depois", "Reiniciar agora"]);

    fireEvent.click(within(regiao).getByRole("button", { name: "Depois" }));
    expect(screen.queryByRole("region", { name: "Notificações" })).not.toBeInTheDocument();
  });

  it("aguardando os orquestradores (Mac), o aviso da espera entra na pilha com \"Cancelar espera\"", async () => {
    const aguardando = {
      situacao: "aguardando",
      versaoAtual: "0.2.0",
      versaoNova: "0.2.1",
      progresso: null,
      mensagemDeErro: null,
      etapa: null,
      orquestradoresTrabalhando: 2,
    };
    const cancelarEspera = vi.fn().mockResolvedValue(undefined);
    janelaComPonte.electron = {
      desktop: true,
      atualizacao: {
        obter: vi.fn().mockResolvedValue(aguardando),
        verificar: vi.fn().mockResolvedValue(aguardando),
        instalarAgora: vi.fn().mockResolvedValue({ iniciou: false, orquestradoresTrabalhando: 2 }),
        instalarQuandoLivre: vi.fn().mockResolvedValue(undefined),
        cancelarEspera,
        aoMudar: vi.fn(() => () => undefined),
      },
    };
    montar(10, null, 2);

    const regiao = await screen.findByRole("region", { name: "Notificações" });
    expect(await within(regiao).findByRole("status")).toHaveTextContent("Reinicia quando 2 orquestradores terminarem");
    fireEvent.click(within(regiao).getByRole("button", { name: "Cancelar espera" }));
    expect(cancelarEspera).toHaveBeenCalledTimes(1);
  });
  it("mostra até 3 cartões; o resto abre e recolhe por \"Mais N avisos\"", async () => {
    const baixando = { situacao: "baixando", versaoAtual: "0.2.0", versaoNova: "0.2.1", progresso: 40, mensagemDeErro: null };
    janelaComPonte.electron = {
      desktop: true,
      atualizacao: {
        obter: vi.fn().mockResolvedValue(baixando),
        verificar: vi.fn().mockResolvedValue(baixando),
        instalarAgora: vi.fn().mockResolvedValue(undefined),
        aoMudar: vi.fn(() => () => undefined),
      },
    };
    renderizarComMemoria(0.4, (leitura) => (
      <NotificacoesDoCanvas
        memoria={leitura}
        cota={cotaAlta}
        aoVerSistema={vi.fn()}
        pedidosEmAndamento={0}
        avisoDaLigacao={{ texto: "Essas duas janelas já estão ligadas.", vez: 1 }}
        aoFecharAvisoDaLigacao={vi.fn()}
      />
    ));

    const mais = await screen.findByRole("button", { name: "Mais 1 aviso" });
    const regiao = screen.getByRole("region", { name: "Notificações" });
    expect(MAXIMO_DE_NOTIFICACOES_VISIVEIS).toBe(3);
    expect(mais).toHaveAttribute("aria-expanded", "false");
    expect(mais).toHaveAttribute("aria-controls", regiao.id);
    // A atualização (quarta) fica montada, mas escondida.
    expect(await within(regiao).findByText(/Baixando atualização/)).not.toBeVisible();
    expect(within(regiao).getByText(/Ligação não feita/)).toBeVisible();

    fireEvent.click(mais);
    expect(mais).toHaveAttribute("aria-expanded", "true");
    expect(mais).toHaveTextContent("Mostrar menos");
    expect(within(regiao).getByText(/Baixando atualização/)).toBeVisible();

    fireEvent.click(mais);
    expect(mais).toHaveAttribute("aria-expanded", "false");
    expect(within(regiao).getByText(/Baixando atualização/)).not.toBeVisible();
  });

  it("com até 3 cartões, não há \"Mais avisos\"", () => {
    montar(0.4, cotaAlta);

    expect(screen.queryByRole("button", { name: /^Mais/ })).not.toBeInTheDocument();
  });

  describe("aviso da ligação recusada", () => {
    const texto = "Janelas se ligam a um orquestrador, não entre si.";
    afterEach(() => {
      vi.useRealTimers();
    });

    function montarAviso() {
      const aoFechar = vi.fn();
      render(
        <NotificacoesDoCanvas
          memoria={memoria(10)}
          cota={null}
          aoVerSistema={vi.fn()}
          pedidosEmAndamento={0}
          avisoDaLigacao={{ texto, vez: 1 }}
          aoFecharAvisoDaLigacao={aoFechar}
        />,
      );
      return aoFechar;
    }

    it("sai na pilha do canto superior direito, como status de aviso com título, texto e X", () => {
      montarAviso();

      const regiao = screen.getByRole("region", { name: "Notificações" });
      const aviso = within(regiao).getByRole("status");
      expect(aviso).toHaveClass("notificacao", "notificacao-aviso");
      expect(aviso).toHaveTextContent("Ligação não feita");
      expect(aviso).toHaveTextContent(texto);
      expect(within(aviso).getByRole("button", { name: "Dispensar aviso da ligação" })).toBeInTheDocument();
      expect(within(aviso).queryByRole("button", { name: "Ver uso" })).not.toBeInTheDocument();
    });

    it("some sozinho depois do tempo do aviso, saindo suave antes de fechar", () => {
      vi.useFakeTimers();
      const aoFechar = montarAviso();

      act(() => vi.advanceTimersByTime(DURACAO_DO_AVISO_DA_LIGACAO_MS - 1));
      expect(screen.getByRole("status")).not.toHaveClass("notificacao-saindo");
      act(() => vi.advanceTimersByTime(1));
      expect(screen.getByRole("status")).toHaveClass("notificacao-saindo");
      expect(aoFechar).not.toHaveBeenCalled();
      act(() => vi.advanceTimersByTime(200));
      expect(aoFechar).toHaveBeenCalledTimes(1);
    });

    it("o X fecha na hora, com a mesma saída suave", () => {
      vi.useFakeTimers();
      const aoFechar = montarAviso();

      fireEvent.click(screen.getByRole("button", { name: "Dispensar aviso da ligação" }));
      expect(screen.getByRole("status")).toHaveClass("notificacao-saindo");
      act(() => vi.advanceTimersByTime(200));
      expect(aoFechar).toHaveBeenCalledTimes(1);
    });

    it("sem quem feche, o aviso não aparece", () => {
      render(
        <NotificacoesDoCanvas
          memoria={memoria(10)}
          cota={null}
          aoVerSistema={vi.fn()}
          pedidosEmAndamento={0}
          avisoDaLigacao={{ texto, vez: 1 }}
        />,
      );

      expect(screen.queryByRole("region", { name: "Notificações" })).not.toBeInTheDocument();
    });
  });
});
