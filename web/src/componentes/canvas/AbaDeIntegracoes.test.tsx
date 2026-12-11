import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { EstadoDaIntegracao } from "../../shared/api/integracoes";
import { AbaDeIntegracoes, INTERVALO_DA_CONSULTA_MS } from "./AbaDeIntegracoes";

function estado(parcial: Partial<EstadoDaIntegracao> & Pick<EstadoDaIntegracao, "id" | "nome">): EstadoDaIntegracao {
  return {
    descricao: "descrição",
    provedor: "github",
    modoDeLogin: "popup",
    escopos: [],
    configurada: true,
    conectada: false,
    conectando: false,
    conta: null,
    conectadaEm: null,
    erro: null,
    orquestradoresLigados: [],
    ...parcial,
  };
}

const orquestradores = [
  { id: "o1", nome: "Backend" },
  { id: "o2", nome: "Site" },
];

function resposta(corpo: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } }));
}

describe("AbaDeIntegracoes", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    delete (window as unknown as { electron?: unknown }).electron;
  });

  it("mostra um cartão por integração, com a conta e os interruptores por orquestrador", async () => {
    const fetchFalso = vi.fn((url: string, opcoes?: RequestInit) => {
      if (url === "/api/integracoes" && opcoes?.method === undefined) {
        return resposta({
          integracoes: [
            estado({ id: "github", nome: "GitHub", conectada: true, conta: "le3dev", orquestradoresLigados: ["o1"] }),
            estado({ id: "slack", nome: "Slack" }),
          ],
        });
      }
      return resposta({
        integracao: estado({ id: "github", nome: "GitHub", conectada: true, conta: "le3dev", orquestradoresLigados: ["o1", "o2"] }),
      });
    });
    vi.stubGlobal("fetch", fetchFalso);
    render(<AbaDeIntegracoes orquestradores={orquestradores} />);

    expect(await screen.findByText("le3dev")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Testar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Conectar" })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Backend usa GitHub" })).toHaveAttribute("aria-checked", "true");
    const site = screen.getByRole("switch", { name: "Site usa GitHub" });
    expect(site).toHaveAttribute("aria-checked", "false");

    fireEvent.click(site);
    await waitFor(() => expect(screen.getByRole("switch", { name: "Site usa GitHub" })).toHaveAttribute("aria-checked", "true"));
    const put = fetchFalso.mock.calls.find(([, opcoes]) => opcoes?.method === "PUT");
    expect(put?.[0]).toBe("/api/integracoes/github/orquestradores");
    expect(JSON.parse(String(put?.[1]?.body))).toEqual({ orquestradorId: "o2", ligada: true });
  });

  it("integração não configurada aparece como Em breve, sem botões nem interruptores, depois das configuradas", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        resposta({
          integracoes: [
            estado({ id: "slack", nome: "Slack", configurada: false }),
            estado({ id: "github", nome: "GitHub" }),
          ],
        }),
      ),
    );
    render(<AbaDeIntegracoes orquestradores={orquestradores} />);

    const [pronto, embreve] = (await screen.findAllByRole("listitem")) as [HTMLElement, HTMLElement];
    expect(pronto).toHaveTextContent("GitHub");
    expect(embreve).toHaveTextContent("Slack");
    expect(within(embreve).getByText("em breve")).toBeInTheDocument();
    expect(within(embreve).getByText("Disponível em breve.")).toBeInTheDocument();
    expect(within(embreve).queryByRole("button")).toBeNull();
    expect(within(embreve).queryByRole("switch")).toBeNull();
    expect(within(embreve).queryByText(/Depois de conectar/)).toBeNull();
    expect(within(pronto).getByRole("button", { name: "Conectar" })).toBeInTheDocument();
    expect(within(pronto).getByText("desconectada")).toBeInTheDocument();
  });

  it("explica de forma amigável quando falta o client ID (409)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, opcoes?: RequestInit) =>
        opcoes?.method === "POST"
          ? resposta({ erro: "Integração não configurada: falta o client ID." }, 409)
          : resposta({ integracoes: [estado({ id: "github", nome: "GitHub" })] }),
      ),
    );
    render(<AbaDeIntegracoes orquestradores={orquestradores} />);
    fireEvent.click(await screen.findByRole("button", { name: "Conectar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/ainda não foi configurada/);
  });

  it("mostra a dica de onde ligar por orquestrador no cartão desconectado", async () => {
    vi.stubGlobal("fetch", vi.fn(() => resposta({ integracoes: [estado({ id: "github", nome: "GitHub" })] })));
    render(<AbaDeIntegracoes orquestradores={orquestradores} />);
    expect(await screen.findByText(/Depois de conectar, escolha aqui quais orquestradores/)).toBeInTheDocument();
  });

  it("a mensagem de não configurada aponta README e variáveis do .env", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, opcoes?: RequestInit) =>
        opcoes?.method === "POST" ? resposta({ erro: "x" }, 409) : resposta({ integracoes: [estado({ id: "github", nome: "GitHub" })] }),
      ),
    );
    render(<AbaDeIntegracoes orquestradores={orquestradores} />);
    fireEvent.click(await screen.findByRole("button", { name: "Conectar" }));
    const alerta = await screen.findByRole("alert");
    expect(alerta).toHaveTextContent(/README/);
    expect(alerta).toHaveTextContent(/INTEGRACAO_<PROVEDOR>_CLIENT_ID/);
  });

  it("popup fora do Electron só avisa, cancela no backend e volta a desconectada", async () => {
    const fetchFalso = vi.fn<(url: string, opcoes?: RequestInit) => Promise<Response>>((url, opcoes) => {
      if (url.endsWith("/conectar")) return resposta({ modo: "popup", url: "https://x/auth", redirectUri: "http://127.0.0.1/retorno" });
      if (url.endsWith("/cancelar")) return resposta({ integracao: estado({ id: "github", nome: "GitHub" }) });
      return opcoes?.method === undefined ? resposta({ integracoes: [estado({ id: "github", nome: "GitHub" })] }) : resposta({});
    });
    vi.stubGlobal("fetch", fetchFalso);
    render(<AbaDeIntegracoes orquestradores={orquestradores} />);
    fireEvent.click(await screen.findByRole("button", { name: "Conectar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/app desktop/);
    await waitFor(() => expect(within(screen.getByRole("listitem")).getByRole("button", { name: "Conectar" })).toBeEnabled());
    expect(screen.getByText("desconectada")).toBeInTheDocument();
    expect(fetchFalso.mock.calls.some(([url]) => url.endsWith("/cancelar"))).toBe(true);
  });

  it("janela do popup fechada cancela o login no backend", async () => {
    (window as unknown as { electron: unknown }).electron = { integracoes: { loginPopup: vi.fn().mockResolvedValue(null) } };
    const fetchFalso = vi.fn<(url: string, opcoes?: RequestInit) => Promise<Response>>((url, opcoes) => {
      if (url.endsWith("/conectar")) return resposta({ modo: "popup", url: "https://x/auth", redirectUri: "http://127.0.0.1/retorno" });
      if (url.endsWith("/cancelar")) return resposta({ integracao: estado({ id: "github", nome: "GitHub" }) });
      return opcoes?.method === undefined ? resposta({ integracoes: [estado({ id: "github", nome: "GitHub" })] }) : resposta({});
    });
    vi.stubGlobal("fetch", fetchFalso);
    render(<AbaDeIntegracoes orquestradores={orquestradores} />);
    fireEvent.click(await screen.findByRole("button", { name: "Conectar" }));
    expect(await screen.findByText(/Login cancelado/)).toBeInTheDocument();
    expect(fetchFalso.mock.calls.some(([url]) => url.endsWith("/cancelar"))).toBe(true);
  });

  it("falha no concluir cancela o login no backend", async () => {
    (window as unknown as { electron: unknown }).electron = { integracoes: { loginPopup: vi.fn().mockResolvedValue("http://127.0.0.1/retorno?code=1") } };
    const fetchFalso = vi.fn<(url: string, opcoes?: RequestInit) => Promise<Response>>((url, opcoes) => {
      if (url.endsWith("/conectar")) return resposta({ modo: "popup", url: "https://x/auth", redirectUri: "http://127.0.0.1/retorno" });
      if (url.endsWith("/concluir")) return resposta({ erro: "falhou" }, 502);
      if (url.endsWith("/cancelar")) return resposta({ integracao: estado({ id: "github", nome: "GitHub" }) });
      return opcoes?.method === undefined ? resposta({ integracoes: [estado({ id: "github", nome: "GitHub" })] }) : resposta({});
    });
    vi.stubGlobal("fetch", fetchFalso);
    render(<AbaDeIntegracoes orquestradores={orquestradores} />);
    fireEvent.click(await screen.findByRole("button", { name: "Conectar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/falhou/);
    expect(fetchFalso.mock.calls.some(([url]) => url.endsWith("/cancelar"))).toBe(true);
  });

  it("popup no Electron: abre a janela e conclui com a URL de retorno", async () => {
    const loginPopup = vi.fn().mockResolvedValue("http://127.0.0.1/retorno?code=1&state=2");
    (window as unknown as { electron: unknown }).electron = { integracoes: { loginPopup } };
    const fetchFalso = vi.fn<(url: string, opcoes?: RequestInit) => Promise<Response>>((url) => {
      if (url.endsWith("/conectar")) {
        return resposta({ modo: "popup", url: "https://x/auth", redirectUri: "http://127.0.0.1/retorno" });
      }
      if (url.endsWith("/concluir")) {
        return resposta({ integracao: estado({ id: "github", nome: "GitHub", conectada: true, conta: "le3dev" }) });
      }
      return resposta({ integracoes: [estado({ id: "github", nome: "GitHub" })] });
    });
    vi.stubGlobal("fetch", fetchFalso);
    render(<AbaDeIntegracoes orquestradores={orquestradores} />);
    fireEvent.click(await screen.findByRole("button", { name: "Conectar" }));

    expect(await screen.findByText("le3dev")).toBeInTheDocument();
    expect(loginPopup).toHaveBeenCalledWith({ url: "https://x/auth", prefixoDeRetorno: "http://127.0.0.1/retorno" });
    const concluir = fetchFalso.mock.calls.find(([url]) => url.endsWith("/concluir"));
    expect(JSON.parse(String(concluir?.[1]?.body))).toEqual({ urlDeRetorno: "http://127.0.0.1/retorno?code=1&state=2" });
  });

  it("login pelo navegador: espera, consulta até conectar e permite cancelar", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let conectada = false;
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, opcoes?: RequestInit) => {
        if (opcoes?.method === "POST") return resposta({ modo: "navegador", url: "https://g/auth", redirectUri: "http://127.0.0.1:1/cb" });
        return resposta({
          integracoes: [estado({ id: "gmail", nome: "Gmail", modoDeLogin: "navegador", conectada, conta: conectada ? "a@b.com" : null })],
        });
      }),
    );
    render(<AbaDeIntegracoes orquestradores={orquestradores} />);
    fireEvent.click(await screen.findByRole("button", { name: "Conectar" }));
    expect(await screen.findByText(/Termine o login no navegador/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeInTheDocument();

    conectada = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVALO_DA_CONSULTA_MS + 50);
    });
    expect(await screen.findByText("a@b.com")).toBeInTheDocument();
    expect(screen.queryByText(/Termine o login/)).not.toBeInTheDocument();
  });

  it("cancelar interrompe a espera do navegador e encerra o login no backend", async () => {
    const fetchFalso = vi.fn<(url: string, opcoes?: RequestInit) => Promise<Response>>((url, opcoes) => {
      if (url.endsWith("/cancelar")) return resposta({ integracao: estado({ id: "gmail", nome: "Gmail", modoDeLogin: "navegador" }) });
      if (opcoes?.method === "POST") return resposta({ modo: "navegador", url: "https://g/auth", redirectUri: "http://127.0.0.1:1/cb" });
      return resposta({ integracoes: [estado({ id: "gmail", nome: "Gmail", modoDeLogin: "navegador" })] });
    });
    vi.stubGlobal("fetch", fetchFalso);
    render(<AbaDeIntegracoes orquestradores={orquestradores} />);
    fireEvent.click(await screen.findByRole("button", { name: "Conectar" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancelar" }));
    const cartao = screen.getByRole("listitem");
    expect(within(cartao).getByText("Conexão cancelada.")).toBeInTheDocument();
    expect(within(cartao).getByRole("button", { name: "Conectar" })).toBeEnabled();
    await waitFor(() => expect(fetchFalso.mock.calls.some(([url]) => url === "/api/integracoes/gmail/cancelar")).toBe(true));
  });
});
