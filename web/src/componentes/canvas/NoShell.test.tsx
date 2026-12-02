import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type NodeProps, ReactFlowProvider } from "@xyflow/react";

import { api } from "../../shared/api/cliente";
import type { DadosDoShell } from "../../shared/api/tipos";
import { type AcoesDoCanvas, ProvedorDoCanvas, type ValorDoCanvas } from "../../shared/canvas/contexto";
import type { DadosDoNoDoShell, NoShell as TipoDoNo } from "../../shared/canvas/nos";
import { limparPromptsDosTerminais, registrarPromptDoTerminal } from "../../shared/canvas/promptsDosTerminais";
import { type AcoesDosShells, guardarComandoInicial, ProvedorDosShells } from "../../shared/canvas/shells";
import { SAIDA_DA_BOLINHA } from "./BolinhaDeLigacao";
import { NoShell } from "./NoShell";

// O xterm desenha com medidas de fonte e canvas que o jsdom não tem: aqui ele
// é um terminal de mentira que escreve a saída como texto no elemento.
const falsos = vi.hoisted(() => {
  class TerminalFalso {
    static instancias: TerminalFalso[] = [];
    cols = 80;
    rows = 24;
    elemento: HTMLElement | null = null;
    escrito = "";
    selecao = "";
    reinicios = 0;
    focos = 0;
    aoDigitar: ((dados: string) => void) | null = null;
    aoRedimensionar: ((tamanho: { cols: number; rows: number }) => void) | null = null;

    constructor() {
      TerminalFalso.instancias.push(this);
    }
    loadAddon(): void {}
    open(elemento: HTMLElement): void {
      this.elemento = elemento;
    }
    write(dados: string): void {
      this.escrito += dados;
      if (this.elemento !== null) {
        this.elemento.textContent = this.escrito;
      }
    }
    reset(): void {
      this.reinicios++;
      this.escrito = "";
    }
    onData(ouvinte: (dados: string) => void) {
      this.aoDigitar = ouvinte;
      return { dispose: () => undefined };
    }
    onResize(ouvinte: (tamanho: { cols: number; rows: number }) => void) {
      this.aoRedimensionar = ouvinte;
      return { dispose: () => undefined };
    }
    hasSelection(): boolean {
      return this.selecao !== "";
    }
    getSelection(): string {
      return this.selecao;
    }
    get buffer() {
      const linhas = this.escrito.split(/\r?\n/);
      return {
        active: {
          length: linhas.length,
          getLine: (indice: number) => {
            const texto = linhas[indice];
            return texto === undefined ? undefined : { isWrapped: false, translateToString: () => texto };
          },
        },
      };
    }
    focus(): void {
      this.focos++;
    }
    dispose(): void {}
  }

  class WebSocketFalso {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSED = 3;
    static instancias: WebSocketFalso[] = [];
    readyState = WebSocketFalso.CONNECTING;
    enviadas: unknown[] = [];
    onopen: (() => void) | null = null;
    onmessage: ((evento: { data: string }) => void) | null = null;
    onclose: (() => void) | null = null;

    constructor(readonly url: string) {
      WebSocketFalso.instancias.push(this);
    }
    send(texto: string): void {
      this.enviadas.push(JSON.parse(texto));
    }
    close(): void {
      this.cair();
    }
    abrir(): void {
      this.readyState = WebSocketFalso.OPEN;
      this.onopen?.();
    }
    receber(mensagem: unknown): void {
      this.onmessage?.({ data: JSON.stringify(mensagem) });
    }
    cair(): void {
      this.readyState = WebSocketFalso.CLOSED;
      this.onclose?.();
    }
  }

  class AjusteFalso {
    static ajustes = 0;
    fit(): void {
      AjusteFalso.ajustes++;
    }
  }

  return { AjusteFalso, TerminalFalso, WebSocketFalso };
});

vi.mock("@xterm/xterm", () => ({ Terminal: falsos.TerminalFalso }));
vi.mock("@xterm/addon-fit", () => ({ FitAddon: falsos.AjusteFalso }));

const { AjusteFalso, TerminalFalso, WebSocketFalso } = falsos;

function acoesDoCanvas(): AcoesDoCanvas {
  return {
    abrirTerminal: vi.fn(),
    fecharTerminal: vi.fn(),
    minimizarOuRestaurarTerminal: vi.fn(),
    limparBixinhos: vi.fn(),
    fecharBixinho: vi.fn(),
    orquestradorCriado: vi.fn(),
    descartarRascunho: vi.fn(),
    mudarEscalaDaLetra: vi.fn(),
    recarregar: vi.fn(async () => undefined),
    abrirPrevia: vi.fn(),
    navegarPrevia: vi.fn(),
    minimizarOuRestaurarPrevia: vi.fn(),
    fecharPrevia: vi.fn(),
  };
}

function valorDoCanvas(acoes: AcoesDoCanvas): ValorDoCanvas {
  return {
    orquestradores: new Map(),
    conversas: new Map(),
    conexoes: new Map(),
    sinais: new Map(),
    bixinhosLimpos: new Map(),
    servidor: { conectado: true, caiuEm: null, voltouEm: null, reiniciou: false, memoria: null },
    acoes,
  };
}

function acoesDosShells(): AcoesDosShells {
  return { abrirShell: vi.fn(), fecharShell: vi.fn(), minimizarOuRestaurarShell: vi.fn(), reabrirShell: vi.fn() };
}

/** As props que o React Flow passa ao nó. */
function propsDoNo(dados: Partial<DadosDoNoDoShell> = {}): NodeProps<TipoDoNo> {
  return {
    id: "shell:s1",
    type: "shell",
    data: { shellId: "s1", terminalId: "t1", pasta: "/projetos/meu-app", orquestradorId: "o1", ...dados },
    selected: false,
    selectable: true,
    draggable: true,
    deletable: true,
    isConnectable: false,
    dragging: false,
    zIndex: 0,
    positionAbsoluteX: 0,
    positionAbsoluteY: 0,
    width: 640,
    height: 400,
  };
}

/** Monta o bloco sem esperar o xterm, que chega por import dinâmico. */
function renderizarSemEsperar(dados: Partial<DadosDoNoDoShell> = {}) {
  const canvas = acoesDoCanvas();
  const shells = acoesDosShells();
  const valor = valorDoCanvas(canvas);
  const arvore = (novos: Partial<DadosDoNoDoShell>) => (
    <ReactFlowProvider>
      <ProvedorDoCanvas valor={valor}>
        <ProvedorDosShells valor={shells}>
          <NoShell {...propsDoNo(novos)} />
        </ProvedorDosShells>
      </ProvedorDoCanvas>
    </ReactFlowProvider>
  );
  const tela = render(arvore(dados));
  /** O canvas mudou o nó (ex.: minimizou): o mesmo bloco, com os dados novos. */
  const atualizar = (novos: Partial<DadosDoNoDoShell>) => tela.rerender(arvore({ ...dados, ...novos }));
  return { canvas, shells, tela, atualizar };
}

/** Monta o bloco e espera o xterm carregar e abrir no quadro. */
async function renderizar(dados: Partial<DadosDoNoDoShell> = {}) {
  const resultado = renderizarSemEsperar(dados);
  await waitFor(() => expect(TerminalFalso.instancias).toHaveLength(1));
  return resultado;
}

function ultimoSocket(): InstanceType<typeof WebSocketFalso> {
  const socket = WebSocketFalso.instancias.at(-1);
  if (socket === undefined) {
    throw new Error("nenhum WebSocket aberto");
  }
  return socket;
}

function ultimoTerminal(): InstanceType<typeof TerminalFalso> {
  const terminal = TerminalFalso.instancias.at(-1);
  if (terminal === undefined) {
    throw new Error("nenhum xterm criado");
  }
  return terminal;
}

const VIVO: DadosDoShell = { id: "t1", pasta: "/projetos/meu-app", orquestradorId: "o1", criadoEm: "2026-11-07T10:00:00Z" };

beforeEach(() => {
  TerminalFalso.instancias = [];
  WebSocketFalso.instancias = [];
  AjusteFalso.ajustes = 0;
  vi.stubGlobal("WebSocket", WebSocketFalso);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  limparPromptsDosTerminais();
});

describe("NoShell", () => {
  it("tem a bolinha de ligação, sempre à vista, de onde se puxa a linha até um orquestrador", async () => {
    await renderizar();

    const bolinha = screen.getByRole("button", { name: "Ligar a um orquestrador" });
    expect(bolinha).toHaveClass("bolinha-de-ligacao", "source", "react-flow__handle-right");
    expect(bolinha).toHaveAttribute("data-handleid", SAIDA_DA_BOLINHA);
  });

  it("a barra mostra Terminal, a pasta curta e o caminho inteiro na dica", async () => {
    await renderizar();

    expect(screen.getByText("Terminal")).toBeInTheDocument();
    expect(screen.getByText("meu-app")).toBeInTheDocument();
    expect(screen.getByTitle("/projetos/meu-app")).toBeInTheDocument();
    expect(screen.getByText("conectando…")).toBeInTheDocument();
  });

  it("conecta na mesma origem, manda o tamanho ao abrir, mostra a saída e manda a entrada", async () => {
    await renderizar();
    const socket = ultimoSocket();
    expect(socket.url).toBe(`ws://${window.location.host}/api/terminais/t1/conexao`);

    act(() => socket.abrir());
    expect(socket.enviadas).toContainEqual({ tipo: "tamanho", colunas: 80, linhas: 24 });
    expect(screen.queryByText("conectando…")).not.toBeInTheDocument();

    act(() => socket.receber({ tipo: "saida", dados: "olá do shell" }));
    expect(screen.getByText("olá do shell")).toBeInTheDocument();

    act(() => ultimoTerminal().aoDigitar?.("ls\r"));
    act(() => ultimoTerminal().aoRedimensionar?.({ cols: 100, rows: 30 }));
    expect(socket.enviadas).toContainEqual({ tipo: "entrada", dados: "ls\r" });
    expect(socket.enviadas).toContainEqual({ tipo: "tamanho", colunas: 100, linhas: 30 });
  });

  it("aberto para um comando (o Entrar dos Agentes de IA), digita e dá Enter só na primeira conexão", async () => {
    const listar = vi.spyOn(api, "listarShells").mockResolvedValue([VIVO]);
    guardarComandoInicial("t1", "codex login");
    await renderizar();

    act(() => ultimoSocket().abrir());
    expect(ultimoSocket().enviadas).toContainEqual({ tipo: "entrada", dados: "codex login\r" });

    // Religar não digita de novo.
    act(() => ultimoSocket().cair());
    await waitFor(() => expect(WebSocketFalso.instancias).toHaveLength(2));
    expect(listar).toHaveBeenCalled();
    act(() => ultimoSocket().abrir());
    expect(ultimoSocket().enviadas.filter((mensagem) => (mensagem as { tipo: string }).tipo === "entrada")).toEqual([]);
  });

  it("a roda do mouse e o arraste dentro do terminal não mexem no canvas", async () => {
    await renderizar();

    const quadro = ultimoTerminal().elemento;
    expect(quadro).toHaveClass("nowheel");
    expect(quadro).toHaveClass("nodrag");
  });

  it("depois do fim, mostra encerrado e abre de novo na mesma pasta", async () => {
    const { shells } = await renderizar();
    const socket = ultimoSocket();
    act(() => socket.abrir());

    act(() => socket.receber({ tipo: "fim", codigo: 0 }));

    expect(screen.getByText("encerrado")).toBeInTheDocument();
    expect(screen.getByText("o shell encerrou (código 0)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "abrir de novo" }));
    expect(shells.reabrirShell).toHaveBeenCalledWith("s1");
  });

  it("a conexão cai com o terminal vivo: religa e limpa a tela antes do histórico reenviado", async () => {
    const listar = vi.spyOn(api, "listarShells").mockResolvedValue([VIVO]);
    await renderizar();
    act(() => ultimoSocket().abrir());
    act(() => ultimoSocket().receber({ tipo: "saida", dados: "antes" }));

    act(() => ultimoSocket().cair());
    expect(screen.getByText("reconectando…")).toBeInTheDocument();

    await waitFor(() => expect(WebSocketFalso.instancias).toHaveLength(2));
    expect(listar).toHaveBeenCalled();
    act(() => ultimoSocket().abrir());
    expect(ultimoTerminal().reinicios).toBe(1);
    expect(screen.queryByText("reconectando…")).not.toBeInTheDocument();
  });

  it("a conexão cai e o terminal não está mais no servidor (recarregou a página depois): encerrado", async () => {
    vi.spyOn(api, "listarShells").mockResolvedValue([{ ...VIVO, id: "outro" }]);
    await renderizar();

    act(() => ultimoSocket().cair());

    expect(await screen.findByText("o shell encerrou")).toBeInTheDocument();
    expect(WebSocketFalso.instancias).toHaveLength(1);
  });

  it("fechar (o controle padrão da janela) pede ao canvas para encerrar o shell e tirar o bloco", async () => {
    const { shells } = await renderizar();

    const fechar = screen.getByRole("button", { name: "Fechar o terminal" });
    expect(fechar).toHaveAttribute("title", "Fechar o terminal (encerra o shell)");
    fireEvent.click(fechar);

    expect(shells.fecharShell).toHaveBeenCalledWith("s1");
  });

  it("tem os três controles das outras janelas: fechar, minimizar e tela cheia", async () => {
    await renderizar();

    const controles = screen.getByRole("group", { name: "Controles da janela" });
    expect(controles.querySelectorAll("button")).toHaveLength(3);
    expect(screen.getByRole("button", { name: "Minimizar o terminal" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ampliar o terminal" })).toBeInTheDocument();
  });

  it("solto (aberto pela barra), não oferece enviar ao orquestrador", async () => {
    await renderizar({ orquestradorId: null });

    expect(screen.queryByRole("button", { name: "Enviar ao orquestrador" })).not.toBeInTheDocument();
  });
});

describe("minimizar", () => {
  it("pede ao canvas; minimizado, o corpo some sem desmontar o xterm nem a conexão, e restaurar mostra a mesma tela", async () => {
    vi.stubGlobal("requestAnimationFrame", (chamar: FrameRequestCallback) => {
      chamar(0);
      return 1;
    });
    const { shells, tela, atualizar } = await renderizar();
    const socket = ultimoSocket();
    act(() => socket.abrir());
    act(() => socket.receber({ tipo: "saida", dados: "saída de antes" }));

    fireEvent.click(screen.getByRole("button", { name: "Minimizar o terminal" }));
    expect(shells.minimizarOuRestaurarShell).toHaveBeenCalledWith("s1");

    atualizar({ minimizada: true });
    const corpo = tela.container.querySelector(".corpo-do-shell");
    expect(corpo).not.toBeVisible();
    expect(tela.container.querySelector(".janela-shell")).toHaveClass("janela-shell-minimizada");
    expect(screen.getByRole("button", { name: "Restaurar o terminal" })).toBeInTheDocument();
    expect(socket.readyState).toBe(WebSocketFalso.OPEN);

    const ajustesAntes = AjusteFalso.ajustes;
    atualizar({ minimizada: false });
    expect(tela.container.querySelector(".corpo-do-shell")).toBeVisible();
    expect(screen.getByText("saída de antes")).toBeInTheDocument();
    expect(TerminalFalso.instancias).toHaveLength(1);
    expect(WebSocketFalso.instancias).toHaveLength(1);
    expect(AjusteFalso.ajustes).toBeGreaterThan(ajustesAntes);
  });
});

describe("tela cheia", () => {
  beforeEach(() => {
    vi.stubGlobal("requestAnimationFrame", (chamar: FrameRequestCallback) => {
      chamar(0);
      return 1;
    });
  });

  it("o mesmo xterm vai para o modal, reajusta e recebe o foco; fechar a tela cheia o devolve ao bloco", async () => {
    await renderizar();
    const socket = ultimoSocket();
    act(() => socket.abrir());
    act(() => socket.receber({ tipo: "saida", dados: "olá" }));
    const quadro = ultimoTerminal().elemento;
    const ajustesAntes = AjusteFalso.ajustes;

    fireEvent.click(screen.getByRole("button", { name: "Ampliar o terminal" }));

    const modal = screen.getByRole("dialog", { name: "Terminal · meu-app" });
    expect(modal).toContainElement(quadro);
    expect(screen.getByText("Aberto em tela cheia.")).toBeInTheDocument();
    expect(AjusteFalso.ajustes).toBeGreaterThan(ajustesAntes);
    expect(ultimoTerminal().focos).toBe(1);
    expect(screen.getByRole("button", { name: "Sair da tela cheia" })).toBeInTheDocument();

    const ajustesNaTelaCheia = AjusteFalso.ajustes;
    fireEvent.click(screen.getByRole("button", { name: "Fechar a tela cheia" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(quadro?.parentElement).toHaveClass("corpo-do-shell");
    expect(screen.getByText("olá")).toBeInTheDocument();
    expect(AjusteFalso.ajustes).toBeGreaterThan(ajustesNaTelaCheia);
    // Nada reconectou nem recriou o terminal.
    expect(TerminalFalso.instancias).toHaveLength(1);
    expect(WebSocketFalso.instancias).toHaveLength(1);
  });

  it("o Esc dentro do xterm fica com o shell; fora dele, fecha a tela cheia", async () => {
    await renderizar();
    fireEvent.click(screen.getByRole("button", { name: "Ampliar o terminal" }));
    const quadro = ultimoTerminal().elemento;
    if (quadro === null) {
      throw new Error("o xterm não abriu");
    }

    fireEvent.keyDown(quadro, { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("minimizar em tela cheia sai dela antes", async () => {
    const { shells } = await renderizar();
    fireEvent.click(screen.getByRole("button", { name: "Ampliar o terminal" }));

    fireEvent.click(screen.getAllByRole("button", { name: "Minimizar o terminal" })[0] as HTMLElement);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(shells.minimizarOuRestaurarShell).toHaveBeenCalledWith("s1");
  });
});

describe("xterm sob demanda", () => {
  it("a saída que chega antes do xterm carregar espera e é escrita quando ele monta, e o tamanho vai depois", async () => {
    renderizarSemEsperar();
    const socket = ultimoSocket();
    expect(TerminalFalso.instancias).toHaveLength(0);

    act(() => socket.abrir());
    act(() => socket.receber({ tipo: "saida", dados: "cedo " }));
    act(() => socket.receber({ tipo: "saida", dados: "e mais" }));
    expect(socket.enviadas).toEqual([]);

    await waitFor(() => expect(TerminalFalso.instancias).toHaveLength(1));
    expect(ultimoTerminal().escrito).toBe("cedo e mais");
    expect(screen.getByText("cedo e mais")).toBeInTheDocument();
    expect(socket.enviadas).toContainEqual({ tipo: "tamanho", colunas: 80, linhas: 24 });

    act(() => socket.receber({ tipo: "saida", dados: "!" }));
    expect(ultimoTerminal().escrito).toBe("cedo e mais!");
  });

  it("enquanto carrega, o quadro fica no lugar, vazio", () => {
    const { tela } = renderizarSemEsperar();

    const quadro = tela.container.querySelector(".corpo-do-shell > .quadro-do-shell");
    expect(quadro).toBeInTheDocument();
    expect(quadro).toBeEmptyDOMElement();
  });

  it("desmontar antes do xterm carregar fecha a conexão e não cria terminal", async () => {
    const { tela } = renderizarSemEsperar();
    const socket = ultimoSocket();

    tela.unmount();
    await act(async () => {
      await new Promise((resolver) => setTimeout(resolver, 0));
    });

    expect(socket.readyState).toBe(WebSocketFalso.CLOSED);
    expect(TerminalFalso.instancias).toHaveLength(0);
  });
});

describe("zoom do canvas", () => {
  it("o observador só reajusta quando a medida em pixels CSS muda, não no zoom (só a escala muda)", async () => {
    let avisar: ((entradas: { contentRect: { width: number; height: number } }[]) => void) | null = null;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(ouvinte: typeof avisar) {
          avisar = ouvinte;
        }
        observe(): void {}
        disconnect(): void {}
      },
    );
    vi.stubGlobal("requestAnimationFrame", (chamar: FrameRequestCallback) => {
      chamar(0);
      return 1;
    });
    await renderizar();
    const tamanho = (width: number, height: number) => [{ contentRect: { width, height } }];

    act(() => avisar?.(tamanho(624, 370)));
    const depoisDoPrimeiro = AjusteFalso.ajustes;
    // Zoom: o transform do React Flow muda, a caixa do quadro continua com a mesma medida.
    act(() => avisar?.(tamanho(624, 370)));
    act(() => avisar?.(tamanho(624, 370)));
    expect(AjusteFalso.ajustes).toBe(depoisDoPrimeiro);

    // Redimensionar o bloco: aí sim reajusta.
    act(() => avisar?.(tamanho(700, 400)));
    expect(AjusteFalso.ajustes).toBe(depoisDoPrimeiro + 1);
  });
});

describe("enviar ao orquestrador", () => {
  it("sem seleção, leva as últimas linhas num bloco de código ao prompt, sem enviar", async () => {
    const prompt = { acrescentarTexto: vi.fn() };
    registrarPromptDoTerminal("o1", prompt);
    const { canvas } = await renderizar();
    act(() => ultimoSocket().abrir());
    act(() => ultimoSocket().receber({ tipo: "saida", dados: "$ npm test\r\n1 falhou\r\n$ " }));

    fireEvent.click(screen.getByRole("button", { name: "Enviar ao orquestrador" }));

    expect(prompt.acrescentarTexto).toHaveBeenCalledWith("```\n$ npm test\n1 falhou\n$\n```");
    expect(canvas.abrirTerminal).not.toHaveBeenCalled();
  });

  it("com seleção, leva só a seleção", async () => {
    const prompt = { acrescentarTexto: vi.fn() };
    registrarPromptDoTerminal("o1", prompt);
    await renderizar();
    act(() => ultimoSocket().receber({ tipo: "saida", dados: "linha 1\r\nErro: falhou\r\n" }));
    ultimoTerminal().selecao = "Erro: falhou";

    fireEvent.click(screen.getByRole("button", { name: "Enviar ao orquestrador" }));

    expect(prompt.acrescentarTexto).toHaveBeenCalledWith("```\nErro: falhou\n```");
  });

  it("com o terminal do orquestrador fechado, abre ele e o texto entra no prompt quando ele aparecer", async () => {
    const { canvas } = await renderizar();
    act(() => ultimoSocket().receber({ tipo: "saida", dados: "pronto" }));

    fireEvent.click(screen.getByRole("button", { name: "Enviar ao orquestrador" }));
    expect(canvas.abrirTerminal).toHaveBeenCalledWith("o1");

    const prompt = { acrescentarTexto: vi.fn() };
    registrarPromptDoTerminal("o1", prompt);
    expect(prompt.acrescentarTexto).toHaveBeenCalledWith("```\npronto\n```");
  });
});
