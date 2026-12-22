import { act, fireEvent, render, screen } from "@testing-library/react";

import type { FonteDeEventos } from "../../shared/api/ConexoesDeEventos";
import { ErroDaApi } from "../../shared/api/cliente";
import type { EventoRegistrado } from "../../shared/api/tipos";
import type { ApiDaVozNaPonte } from "../../shared/ponteDoDesktop";
import { aceleradorDoEvento, atalhoLegivel } from "./atalho";
import { primeiraFrase } from "./fala";
import { PainelDeVoz, TelaDeVoz } from "./PainelDeVoz";

/** Ditado falso: o teste decide a fase, o nível do microfone e o texto transcrito. */
const ditado = vi.hoisted(() => {
  type Fase = "parado" | "pedindo-microfone" | "gravando" | "transcrevendo";
  const estado = { fase: "parado" as Fase, erro: null as string | null, nivel: 0 };
  const ouvintes = new Set<() => void>();
  let entregar: ((texto: string) => void) | null = null;
  const mudar = (parcial: Partial<typeof estado>) => {
    Object.assign(estado, parcial);
    for (const ouvinte of ouvintes) ouvinte();
  };
  return {
    estado,
    ouvintes,
    mudar,
    alternar: vi.fn(() => mudar({ fase: estado.fase === "parado" ? "gravando" : "transcrevendo" })),
    descartar: vi.fn(() => mudar({ fase: "parado" })),
    definirEntrega: (funcao: (texto: string) => void) => {
      entregar = funcao;
    },
    transcrever: (texto: string) => {
      entregar?.(texto);
      mudar({ fase: "parado" });
    },
  };
});

vi.mock("../../shared/ditado/useDitado", async () => {
  const { useEffect, useReducer } = await import("react");
  return {
    useDitado: (aoTranscrever: (texto: string) => void) => {
      const [, atualizar] = useReducer((n: number) => n + 1, 0);
      useEffect(() => {
        ditado.ouvintes.add(atualizar);
        return () => {
          ditado.ouvintes.delete(atualizar);
        };
      }, []);
      ditado.definirEntrega(aoTranscrever);
      return {
        fase: ditado.estado.fase,
        erro: ditado.estado.erro,
        lerNivel: () => ditado.estado.nivel,
        alternar: ditado.alternar,
        descartar: ditado.descartar,
      };
    },
  };
});

const apiFalsa = vi.hoisted(() => ({
  enviarPedido: vi.fn(),
  lerConfiguracao: vi.fn(),
  salvarConfiguracao: vi.fn(),
  resolverPermissao: vi.fn(),
}));
vi.mock("../../shared/api/voz", () => ({
  apiDaVoz: {
    enviarPedido: apiFalsa.enviarPedido,
    lerConfiguracao: apiFalsa.lerConfiguracao,
    salvarConfiguracao: apiFalsa.salvarConfiguracao,
  },
}));
vi.mock("../../shared/api/cliente", async (importar) => {
  const real = await importar<typeof import("../../shared/api/cliente")>();
  return { ...real, api: { ...real.api, resolverPermissao: apiFalsa.resolverPermissao } };
});

class FonteFalsa implements FonteDeEventos {
  readyState = 1;
  onopen: FonteDeEventos["onopen"] = null;
  onerror: FonteDeEventos["onerror"] = null;
  onmessage: FonteDeEventos["onmessage"] = null;
  constructor(readonly endereco: string) {}
  addEventListener(): void {}
  close(): void {}
  receber(orquestradorId: string, evento: EventoRegistrado): void {
    this.onmessage?.(new MessageEvent("message", { data: JSON.stringify({ orquestradorId, evento }) }));
  }
}

let fontes: FonteFalsa[] = [];
let aoComecar: (() => void) | null = null;
let aoParar: (() => void) | null = null;

function ponteFalsa(): ApiDaVozNaPonte & {
  fechar: ReturnType<typeof vi.fn>;
  informarParou: ReturnType<typeof vi.fn>;
  definirAtalho: ReturnType<typeof vi.fn>;
} {
  return {
    aoComecar: (callback) => {
      aoComecar = callback;
      return () => undefined;
    },
    aoParar: (callback) => {
      aoParar = callback;
      return () => undefined;
    },
    fechar: vi.fn(),
    informarParou: vi.fn(() => Promise.resolve()),
    lerAtalho: () => Promise.resolve("Ctrl+Shift+Space"),
    definirAtalho: vi.fn(() => Promise.resolve({ ok: true })),
  };
}

function montar(respostaFalada = false) {
  apiFalsa.lerConfiguracao.mockResolvedValue({ respostaFalada, modelo: "sonnet", orquestradorId: "voz-1" });
  const ponte = ponteFalsa();
  render(
    <PainelDeVoz
      ponte={ponte}
      criarFonte={(endereco) => {
        const fonte = new FonteFalsa(endereco);
        fontes.push(fonte);
        return fonte;
      }}
    />,
  );
  return ponte;
}

async function esvaziar(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
}

function avancar(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

const em = () => new Date().toISOString();

/** Começa, fala e transcreve "abra o bloco de notas"; o pedido já foi enviado ao fim. */
async function falarEEnviar(): Promise<void> {
  act(() => aoComecar?.());
  act(() => aoParar?.());
  act(() => ditado.transcrever("abra o bloco de notas"));
  avancar(1_000);
  await esvaziar();
}

const falar = vi.fn();
const cancelarFala = vi.fn();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  fontes = [];
  aoComecar = null;
  aoParar = null;
  ditado.estado.fase = "parado";
  ditado.estado.erro = null;
  ditado.estado.nivel = 0;
  vi.clearAllMocks();
  apiFalsa.enviarPedido.mockResolvedValue({ orquestradorId: "voz-1" });
  Object.defineProperty(window, "speechSynthesis", {
    configurable: true,
    value: { speak: falar, cancel: cancelarFala, getVoices: () => [{ lang: "pt-BR", name: "Luciana" }] },
  });
  vi.stubGlobal(
    "SpeechSynthesisUtterance",
    class {
      lang = "";
      voice: unknown = null;
      constructor(readonly text: string) {}
    },
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("PainelDeVoz", () => {
  it("começa a gravar no aviso da ponte e para no aoParar", async () => {
    montar();
    await esvaziar();
    act(() => aoComecar?.());
    expect(ditado.alternar).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toHaveTextContent("Ouvindo");
    act(() => aoParar?.());
    expect(ditado.alternar).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status")).toHaveTextContent("Entendendo");
  });

  it("parado pelo atalho (aoParar), não avisa o Electron", async () => {
    const ponte = montar();
    await esvaziar();
    act(() => aoComecar?.());
    act(() => aoParar?.());
    act(() => ditado.transcrever(""));
    expect(screen.getByRole("alert")).toHaveTextContent("Não entendi");
    expect(ponte.informarParou).not.toHaveBeenCalled();
  });

  it("no silêncio avisa o Electron que parou, uma vez só", async () => {
    const ponte = montar();
    await esvaziar();
    act(() => aoComecar?.());
    ditado.estado.nivel = 0.5;
    avancar(300);
    ditado.estado.nivel = 0.01;
    avancar(1_700);
    expect(ponte.informarParou).toHaveBeenCalledTimes(1);
    act(() => ditado.transcrever(""));
    expect(ponte.informarParou).toHaveBeenCalledTimes(1);
  });

  it("Cancelar durante a gravação avisa o Electron que parou", async () => {
    const ponte = montar();
    await esvaziar();
    act(() => aoComecar?.());
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(ponte.informarParou).toHaveBeenCalledTimes(1);
    expect(ponte.fechar).toHaveBeenCalled();
  });

  it("erro do microfone avisa o Electron que parou", async () => {
    const ponte = montar();
    await esvaziar();
    act(() => aoComecar?.());
    act(() => ditado.mudar({ erro: "Sem microfone.", fase: "parado" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Sem microfone.");
    expect(ponte.informarParou).toHaveBeenCalledTimes(1);
  });

  it("para sozinho depois de 1,5 s de silêncio e envia o texto depois de 1 s", async () => {
    montar();
    await esvaziar();
    act(() => aoComecar?.());
    ditado.estado.nivel = 0.5;
    avancar(300);
    ditado.estado.nivel = 0.01;
    avancar(1_000);
    expect(ditado.alternar).toHaveBeenCalledTimes(1);
    avancar(700);
    expect(ditado.alternar).toHaveBeenCalledTimes(2);

    act(() => ditado.transcrever("abra o bloco de notas"));
    expect(screen.getByText(/abra o bloco de notas/)).toBeInTheDocument();
    expect(apiFalsa.enviarPedido).not.toHaveBeenCalled();
    avancar(1_000);
    expect(apiFalsa.enviarPedido).toHaveBeenCalledWith("abra o bloco de notas");
    await esvaziar();
  });

  it("Cancelar no texto entendido não envia e esconde o painel", async () => {
    const ponte = montar();
    await esvaziar();
    act(() => aoComecar?.());
    act(() => aoParar?.());
    act(() => ditado.transcrever("apague tudo"));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    avancar(2_000);
    expect(apiFalsa.enviarPedido).not.toHaveBeenCalled();
    expect(ponte.fechar).toHaveBeenCalled();
  });

  it("Esc cancela a gravação e fecha", async () => {
    const ponte = montar();
    await esvaziar();
    act(() => aoComecar?.());
    fireEvent.keyDown(window, { key: "Escape" });
    expect(ditado.descartar).toHaveBeenCalled();
    expect(ponte.fechar).toHaveBeenCalled();
    expect(ponte.informarParou).toHaveBeenCalledTimes(1);
  });

  it("409 ocupado mostra a mensagem do servidor", async () => {
    montar();
    await esvaziar();
    apiFalsa.enviarPedido.mockRejectedValue(new ErroDaApi("Ainda estou trabalhando no pedido anterior.", 409, "ocupado"));
    await falarEEnviar();
    expect(screen.getByRole("alert")).toHaveTextContent("Ainda estou trabalhando no pedido anterior.");
  });

  it("mostra o andamento e responde ao cartão de permissão pela API do chat", async () => {
    montar();
    await esvaziar();
    await falarEEnviar();
    expect(fontes).toHaveLength(1);
    const fonte = fontes[0]!;
    act(() => {
      fonte.receber("voz-1", { tipo: "turno_iniciado", turnoId: "t1", texto: "x", configuracao: {} as never, sequencia: 1, em: em() });
      fonte.receber("voz-1", { tipo: "ferramenta_do_orquestrador", turnoId: "t1", ferramenta: "computador", detalhe: "abrindo o app", sequencia: 2, em: em() });
    });
    expect(screen.getByRole("status")).toHaveTextContent("Trabalhando");
    expect(screen.getByText("computador: abrindo o app")).toBeInTheDocument();

    apiFalsa.resolverPermissao.mockResolvedValue({ pedido: {} });
    act(() => {
      fonte.receber("voz-1", {
        tipo: "turno_concluido",
        turnoId: "t1",
        resposta: "Preciso abrir o Bloco de Notas.",
        uso: { duracaoMs: 1, tokensDeEntrada: 1, tokensDeSaida: 1, subagentesLancados: 0 },
        permissoes: [{ id: "p1", tipo: "aplicativo", aplicativo: "notepad", motivo: "Para escrever.", estado: "pendente" }],
        sequencia: 3,
        em: em(),
      });
    });
    expect(screen.getByText("notepad")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Permitir" }));
    await esvaziar();
    expect(apiFalsa.resolverPermissao).toHaveBeenCalledWith("voz-1", "p1", "permitida");
    expect(screen.getByRole("status")).toHaveTextContent("Trabalhando");
  });

  it("ignora os turnos antigos que a conexão repete", async () => {
    montar();
    await esvaziar();
    await falarEEnviar();
    act(() => {
      fontes[0]!.receber("voz-1", { tipo: "turno_iniciado", turnoId: "velho", texto: "x", configuracao: {} as never, sequencia: 1, em: "2020-01-01T00:00:00.000Z" });
      fontes[0]!.receber("voz-1", { tipo: "turno_falhou", turnoId: "velho", motivo: "antigo", sequencia: 2, em: "2020-01-01T00:00:00.000Z" });
    });
    expect(screen.queryByText("antigo")).not.toBeInTheDocument();
  });

  async function concluir(respostaFalada: boolean) {
    const ponte = montar(respostaFalada);
    await esvaziar();
    await falarEEnviar();
    act(() => {
      fontes[0]!.receber("voz-1", { tipo: "turno_iniciado", turnoId: "t1", texto: "x", configuracao: {} as never, sequencia: 1, em: em() });
      fontes[0]!.receber("voz-1", {
        tipo: "turno_concluido",
        turnoId: "t1",
        resposta: "**Pronto!** Abri o Bloco de Notas. Mais detalhes aqui.",
        uso: { duracaoMs: 1, tokensDeEntrada: 1, tokensDeSaida: 1, subagentesLancados: 0 },
        sequencia: 2,
        em: em(),
      });
    });
    return ponte;
  }

  it("com resposta falada, lê só a primeira frase e esconde depois de 6 s", async () => {
    const ponte = await concluir(true);
    expect(screen.getByText(/Abri o Bloco de Notas/)).toBeInTheDocument();
    expect(falar).toHaveBeenCalledTimes(1);
    expect((falar.mock.calls[0]![0] as { text: string }).text).toBe("Pronto!");
    expect(ponte.fechar).not.toHaveBeenCalled();
    avancar(6_000);
    expect(ponte.fechar).toHaveBeenCalled();
  });

  it("sem resposta falada, não chama o speechSynthesis", async () => {
    await concluir(false);
    expect(screen.getByText(/Abri o Bloco de Notas/)).toBeInTheDocument();
    expect(falar).not.toHaveBeenCalled();
  });

  it("não esconde enquanto o mouse está sobre o painel", async () => {
    const ponte = await concluir(false);
    const painel = document.querySelector(".voz-painel")!;
    fireEvent.mouseEnter(painel);
    avancar(7_000);
    expect(ponte.fechar).not.toHaveBeenCalled();
    fireEvent.mouseLeave(painel);
    expect(ponte.fechar).toHaveBeenCalled();
  });

  it("os ajustes capturam a combinação e trocam o atalho", async () => {
    const ponte = montar();
    await esvaziar();
    fireEvent.click(screen.getByRole("button", { name: "Ajustes do comando por voz" }));
    await esvaziar();
    const botao = screen.getByRole("button", { name: /Atalho: Ctrl\+Shift\+Espaço/ });
    fireEvent.click(botao);
    fireEvent.keyDown(botao, { key: "Control", code: "ControlLeft", ctrlKey: true });
    expect(ponte.definirAtalho).not.toHaveBeenCalled();
    fireEvent.keyDown(botao, { key: "k", code: "KeyK", ctrlKey: true, altKey: true });
    await esvaziar();
    expect(ponte.definirAtalho).toHaveBeenCalledWith("Ctrl+Alt+K");
    expect(screen.getByRole("button", { name: /Atalho: Ctrl\+Alt\+K/ })).toBeInTheDocument();
    expect(ponte.fechar).not.toHaveBeenCalled();
  });

  it("os ajustes mostram o erro quando o sistema recusa o atalho", async () => {
    const ponte = montar();
    ponte.definirAtalho.mockResolvedValue({ ok: false, erro: "Atalho já usado por outro app." });
    await esvaziar();
    fireEvent.click(screen.getByRole("button", { name: "Ajustes do comando por voz" }));
    await esvaziar();
    const botao = screen.getByRole("button", { name: /Atalho:/ });
    fireEvent.click(botao);
    fireEvent.keyDown(botao, { key: "F9", code: "F9", shiftKey: true });
    await esvaziar();
    expect(screen.getByRole("alert")).toHaveTextContent("Atalho já usado por outro app.");
  });
});

describe("TelaDeVoz", () => {
  it("sem a ponte do app, mostra só o aviso", () => {
    render(<TelaDeVoz />);
    expect(screen.getByRole("status")).toHaveTextContent("só funciona dentro do app");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("ajudantes", () => {
  it("primeira frase sem Markdown", () => {
    expect(primeiraFrase("## Feito\n\nAbri o `notepad`. E depois?")).toBe("Feito Abri o notepad.");
    expect(primeiraFrase("Sem ponto final")).toBe("Sem ponto final");
  });

  it("acelerador exige modificador", () => {
    expect(aceleradorDoEvento({ key: "a", code: "KeyA", ctrlKey: false, altKey: false, shiftKey: false, metaKey: false }, false)).toBeNull();
    expect(aceleradorDoEvento({ key: " ", code: "Space", ctrlKey: false, altKey: true, shiftKey: false, metaKey: true }, true)).toBe(
      "Command+Option+Space",
    );
  });

  it("atalho legível no Mac e no Windows", () => {
    expect(atalhoLegivel("CommandOrControl+Shift+Space", true)).toBe("⌘⇧Espaço");
    expect(atalhoLegivel("CommandOrControl+Shift+Space", false)).toBe("Ctrl+Shift+Espaço");
    expect(atalhoLegivel("Ctrl+Option+K", true)).toBe("⌃⌥K");
    expect(atalhoLegivel("Super+Alt+Up", false)).toBe("Win+Alt+↑");
  });
});
