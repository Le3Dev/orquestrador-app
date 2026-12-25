import { fixarIdiomaParaTestes } from "../../i18n";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import type {
  CelularConectado,
  EstadoDoPareamento,
  PreferenciasDoCelular,
  SituacaoDoCelular,
} from "../../shared/api/celular";
import { AbaDoCelular, INTERVALO_DA_CONSULTA_MS } from "./AbaDoCelular";

const PREFERENCIAS: PreferenciasDoCelular = { acoesRapidas: true, longeAposMinutos: 5, avisarSempre: false };

const IPHONE: CelularConectado = {
  id: "d1",
  nomeDoAparelho: "iPhone da Ana",
  plataforma: "ios",
  criadoEm: "2026-12-01T10:00:00.000Z",
  ultimoAcessoEm: "2026-12-20T18:40:00.000Z",
  conectadoAgora: true,
};

const GALAXY: CelularConectado = {
  id: "d2",
  nomeDoAparelho: "Galaxy S24",
  plataforma: "android",
  criadoEm: "2026-12-01T10:00:00.000Z",
  ultimoAcessoEm: "2026-12-20T18:40:00.000Z",
  conectadoAgora: false,
};

function situacao(parcial: Partial<SituacaoDoCelular> = {}): SituacaoDoCelular {
  return { disponivel: true, conectado: false, dispositivos: [], preferencias: PREFERENCIAS, ...parcial };
}

function resposta(corpo: unknown, status = 200) {
  return Promise.resolve(
    status === 204
      ? new Response(null, { status })
      : new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } }),
  );
}

type Requisicao = (url: string, opcoes?: RequestInit) => Promise<Response>;

interface Servidor {
  situacao?: SituacaoDoCelular;
  /** O que `GET /api/celular/pareamentos/p1` responde, em ordem; o último se repete. */
  pareamentos?: EstadoDoPareamento[];
  /** Responde as rotas não previstas (PUT, DELETE…). */
  outras?: Requisicao;
}

/** Um servidor falso das rotas do celular; devolve o `fetch` simulado e quantas vezes cada rota foi chamada. */
function simularServidor({ situacao: inicial = situacao(), pareamentos = [{ situacao: "aguardando" }], outras }: Servidor = {}) {
  const estado = { situacao: inicial, geracoes: 0, lidas: 0 };
  const requisicao = vi.fn<Requisicao>((url, opcoes) => {
    const metodo = opcoes?.method ?? "GET";
    if (url === "/api/celular" && metodo === "GET") return resposta(estado.situacao);
    if (url === "/api/celular/pareamentos" && metodo === "POST") {
      estado.geracoes += 1;
      return resposta({
        pareamentoId: "p1",
        qrSvg: `<svg xmlns="http://www.w3.org/2000/svg" data-geracao="${estado.geracoes}"/>`,
        expiraEm: new Date(Date.now() + 5 * 60_000).toISOString(),
      });
    }
    if (url === "/api/celular/pareamentos/p1" && metodo === "GET") {
      const atual = pareamentos[Math.min(estado.lidas, pareamentos.length - 1)];
      estado.lidas += 1;
      return resposta(atual);
    }
    if (outras !== undefined) return outras(url, opcoes);
    return resposta({ erro: "rota inesperada" }, 500);
  });
  vi.stubGlobal("fetch", requisicao);
  const chamadas = (url: string, metodo = "GET") =>
    requisicao.mock.calls.filter(([u, o]) => u === url && (o?.method ?? "GET") === metodo);
  return { requisicao, estado, chamadas };
}

/** Avança o relógio falso e deixa as respostas chegarem. */
async function avancar(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe("AbaDoCelular", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  describe("indisponível", () => {
    it("sem licença, diz para ativar a licença e não oferece conectar", async () => {
      simularServidor({ situacao: situacao({ disponivel: false, motivoIndisponivel: "sem-licenca" }) });
      render(<AbaDoCelular />);
      expect(await screen.findByText("O celular não está disponível agora")).toBeInTheDocument();
      expect(screen.getByText("Para conectar um celular, ative a sua licença na aba Conta.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Conectar um celular" })).not.toBeInTheDocument();
      expect(screen.queryByText("Avisos no celular")).not.toBeInTheDocument();
    });

    it("sem o serviço, pede para conferir a internet", async () => {
      simularServidor({ situacao: situacao({ disponivel: false, motivoIndisponivel: "sem-servico" }) });
      render(<AbaDoCelular />);
      expect(await screen.findByText(/O serviço que liga o celular a este computador não respondeu/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Conectar um celular" })).not.toBeInTheDocument();
    });
  });

  it("sem resposta do servidor, mostra o erro e tenta de novo", async () => {
    let falhar = true;
    vi.stubGlobal(
      "fetch",
      vi.fn<Requisicao>(() => (falhar ? Promise.reject(new TypeError("rede")) : resposta(situacao()))),
    );
    render(<AbaDoCelular />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/Não deu para ler os celulares/);
    falhar = false;
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByRole("button", { name: "Conectar um celular" })).toBeInTheDocument();
  });

  it("sem celulares, explica a conversa cifrada, mostra as lojas em breve e o botão de conectar", async () => {
    simularServidor();
    render(<AbaDoCelular />);
    expect(await screen.findByRole("button", { name: "Conectar um celular" })).toBeInTheDocument();
    expect(screen.getByText(/cifrada de ponta a ponta/)).toBeInTheDocument();
    expect(screen.getByText(/Nenhum celular conectado/)).toBeInTheDocument();
    const lojas = screen.getByRole("list", { name: "Baixar o app" });
    expect(within(lojas).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "App Store em breve",
      "Google Play em breve",
    ]);
    expect(within(lojas).queryByRole("link")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Celulares conectados" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Avisos no celular" })).toBeInTheDocument();
  });

  describe("pareamento", () => {
    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
    });

    it("mostra o QR como imagem e o contador, consulta a cada 2 s, confere o código e volta à lista", async () => {
      const servidor = simularServidor({
        pareamentos: [
          { situacao: "aguardando" },
          { situacao: "lido", celular: { nomeDoAparelho: "iPhone da Ana", plataforma: "ios" }, codigoDeConferencia: "482917" },
        ],
        outras: (url, opcoes) => {
          if (url === "/api/celular/pareamentos/p1/confirmacao" && opcoes?.method === "POST") {
            servidor.estado.situacao = situacao({ conectado: true, dispositivos: [IPHONE] });
            return resposta({ dispositivoId: "d1" });
          }
          return resposta({ erro: "rota inesperada" }, 500);
        },
      });
      render(<AbaDoCelular />);
      fireEvent.click(await screen.findByRole("button", { name: "Conectar um celular" }));

      const qr = await screen.findByRole("img", { name: "QR code para conectar o celular" });
      expect(qr.tagName).toBe("IMG");
      expect(qr.getAttribute("src")).toMatch(/^data:image\/svg\+xml;charset=utf-8,%3Csvg/);
      expect(screen.getByText("Expira em 5:00")).toBeInTheDocument();
      expect(screen.getByText("Esperando o celular ler o QR code…")).toBeInTheDocument();
      expect(servidor.chamadas("/api/celular/pareamentos/p1")).toHaveLength(0);

      await avancar(INTERVALO_DA_CONSULTA_MS);
      expect(servidor.chamadas("/api/celular/pareamentos/p1")).toHaveLength(1);
      expect(screen.getByText(/Expira em 4:5\d/)).toBeInTheDocument();

      await avancar(INTERVALO_DA_CONSULTA_MS);
      expect(screen.getByText("iPhone da Ana (iPhone) leu o QR code.")).toBeInTheDocument();
      expect(screen.getByRole("img", { name: "Código de conferência: 4 8 2 9 1 7" })).toHaveTextContent("482 917");

      fireEvent.click(screen.getByRole("button", { name: "Os códigos são iguais" }));
      expect(await screen.findByRole("heading", { name: "Celulares conectados" })).toBeInTheDocument();
      expect(servidor.chamadas("/api/celular/pareamentos/p1/confirmacao", "POST")).toHaveLength(1);
      expect(screen.getByText("iPhone da Ana")).toBeInTheDocument();
      expect(screen.queryByRole("img", { name: "QR code para conectar o celular" })).not.toBeInTheDocument();

      const consultas = servidor.chamadas("/api/celular/pareamentos/p1").length;
      await avancar(INTERVALO_DA_CONSULTA_MS * 3);
      expect(servidor.chamadas("/api/celular/pareamentos/p1")).toHaveLength(consultas);
    });

    it("expirado: para a consulta e gera outro QR", async () => {
      const servidor = simularServidor({ pareamentos: [{ situacao: "expirado" }] });
      render(<AbaDoCelular />);
      fireEvent.click(await screen.findByRole("button", { name: "Conectar um celular" }));
      await screen.findByRole("img", { name: "QR code para conectar o celular" });

      await avancar(INTERVALO_DA_CONSULTA_MS);
      expect(screen.getByText("O QR code expirou. Gere outro para tentar de novo.")).toBeInTheDocument();
      await avancar(INTERVALO_DA_CONSULTA_MS * 3);
      expect(servidor.chamadas("/api/celular/pareamentos/p1")).toHaveLength(1);

      fireEvent.click(screen.getByRole("button", { name: "Gerar outro QR" }));
      const qr = await screen.findByRole("img", { name: "QR code para conectar o celular" });
      expect(qr.getAttribute("src")).toContain("data-geracao%3D%222%22");
      expect(servidor.chamadas("/api/celular/pareamentos", "POST")).toHaveLength(2);
    });

    it("o contador chegando a zero vale como expirado, mesmo sem o servidor dizer", async () => {
      simularServidor();
      render(<AbaDoCelular />);
      fireEvent.click(await screen.findByRole("button", { name: "Conectar um celular" }));
      await screen.findByRole("img", { name: "QR code para conectar o celular" });
      await avancar(5 * 60_000 + 1000);
      expect(screen.getByRole("button", { name: "Gerar outro QR" })).toBeInTheDocument();
    });

    it("ao sair da aba (desmontar), a consulta para", async () => {
      const servidor = simularServidor();
      const { unmount } = render(<AbaDoCelular />);
      fireEvent.click(await screen.findByRole("button", { name: "Conectar um celular" }));
      await screen.findByRole("img", { name: "QR code para conectar o celular" });
      await avancar(INTERVALO_DA_CONSULTA_MS);
      expect(servidor.chamadas("/api/celular/pareamentos/p1")).toHaveLength(1);

      unmount();
      await avancar(INTERVALO_DA_CONSULTA_MS * 5);
      expect(servidor.chamadas("/api/celular/pareamentos/p1")).toHaveLength(1);
    });

    it("Cancelar volta ao começo e para a consulta", async () => {
      const servidor = simularServidor();
      render(<AbaDoCelular />);
      fireEvent.click(await screen.findByRole("button", { name: "Conectar um celular" }));
      await screen.findByRole("img", { name: "QR code para conectar o celular" });

      fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
      expect(screen.getByRole("button", { name: "Conectar um celular" })).toBeInTheDocument();
      await avancar(INTERVALO_DA_CONSULTA_MS * 3);
      expect(servidor.chamadas("/api/celular/pareamentos/p1")).toHaveLength(0);
    });
  });

  describe("lista de celulares", () => {
    it("mostra nome, plataforma e quando foi o último acesso, e oferece conectar outro", async () => {
      simularServidor({ situacao: situacao({ conectado: true, dispositivos: [IPHONE, GALAXY] }) });
      render(<AbaDoCelular />);
      const lista = await screen.findByRole("list", { name: "Celulares conectados" });
      const [iphone, galaxy] = within(lista).getAllByRole("listitem");
      expect(iphone).toHaveTextContent("iPhone da Ana");
      expect(iphone).toHaveTextContent("iPhone · Conectado agora");
      expect(galaxy).toHaveTextContent("Galaxy S24");
      expect(galaxy).toHaveTextContent(/Android · Último acesso: 20\/12\/2026/);
      expect(screen.getByRole("button", { name: "Conectar outro celular" })).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "Conectar um celular" })).not.toBeInTheDocument();
    });

    it("Desconectar pede confirmação, apaga e tira o celular da lista", async () => {
      const servidor = simularServidor({
        situacao: situacao({ conectado: true, dispositivos: [IPHONE, GALAXY] }),
        outras: (url, opcoes) => {
          if (url === "/api/celular/dispositivos/d2" && opcoes?.method === "DELETE") {
            servidor.estado.situacao = situacao({ conectado: true, dispositivos: [IPHONE] });
            return resposta(null, 204);
          }
          return resposta({ erro: "rota inesperada" }, 500);
        },
      });
      render(<AbaDoCelular />);
      fireEvent.click(await screen.findByRole("button", { name: "Desconectar Galaxy S24" }));
      expect(screen.getByRole("alert")).toHaveTextContent("Desconectar Galaxy S24? As chaves dele são apagadas na hora.");

      fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(servidor.chamadas("/api/celular/dispositivos/d2", "DELETE")).toHaveLength(0);

      fireEvent.click(screen.getByRole("button", { name: "Desconectar Galaxy S24" }));
      fireEvent.click(screen.getByRole("button", { name: "Desconectar" }));
      await act(async () => undefined);
      expect(servidor.chamadas("/api/celular/dispositivos/d2", "DELETE")).toHaveLength(1);
      expect(screen.queryByText("Galaxy S24")).not.toBeInTheDocument();
      expect(screen.getByText("iPhone da Ana")).toBeInTheDocument();
    });

    it("se o servidor recusa, avisa e mantém o celular", async () => {
      simularServidor({
        situacao: situacao({ conectado: true, dispositivos: [GALAXY] }),
        outras: () => resposta({ erro: "Celular não encontrado." }, 404),
      });
      render(<AbaDoCelular />);
      fireEvent.click(await screen.findByRole("button", { name: "Desconectar Galaxy S24" }));
      fireEvent.click(screen.getByRole("button", { name: "Desconectar" }));
      expect(await screen.findByText("Não deu para desconectar: Celular não encontrado.")).toBeInTheDocument();
      expect(screen.getByText("Galaxy S24")).toBeInTheDocument();
    });
  });

  describe("preferências", () => {
    it("liga e desliga as ações rápidas e o avisar sempre, e escolhe os minutos, mandando só o que mudou", async () => {
      const corpos: unknown[] = [];
      simularServidor({
        outras: (url, opcoes) => {
          if (url === "/api/celular/preferencias" && opcoes?.method === "PUT") {
            const alteracoes = JSON.parse(String(opcoes.body)) as Partial<PreferenciasDoCelular>;
            corpos.push(alteracoes);
            return resposta({ ...PREFERENCIAS, ...alteracoes });
          }
          return resposta({ erro: "rota inesperada" }, 500);
        },
      });
      render(<AbaDoCelular />);

      const acoes = await screen.findByRole("switch", { name: "Ações rápidas nos avisos" });
      expect(acoes).toHaveAttribute("aria-checked", "true");
      fireEvent.click(acoes);
      expect(screen.getByRole("switch", { name: "Ações rápidas nos avisos" })).toHaveAttribute("aria-checked", "false");
      await act(async () => undefined);

      const minutos = screen.getByRole("radiogroup", { name: "Avisar quando eu estiver longe do computador há" });
      expect(within(minutos).getAllByRole("radio").map((opcao) => opcao.textContent)).toEqual(["2 min", "5 min", "10 min", "15 min"]);
      expect(within(minutos).getByRole("radio", { name: "5 min" })).toHaveAttribute("aria-checked", "true");
      fireEvent.click(within(minutos).getByRole("radio", { name: "10 min" }));
      await act(async () => undefined);
      expect(within(minutos).getByRole("radio", { name: "10 min" })).toHaveAttribute("aria-checked", "true");

      fireEvent.click(screen.getByRole("switch", { name: "Avisar sempre, mesmo no computador" }));
      await act(async () => undefined);
      expect(screen.getByRole("switch", { name: "Avisar sempre, mesmo no computador" })).toHaveAttribute("aria-checked", "true");

      expect(corpos).toEqual([{ acoesRapidas: false }, { longeAposMinutos: 10 }, { avisarSempre: true }]);
    });

    it("se o servidor recusa, volta ao que era e avisa", async () => {
      simularServidor({ outras: () => resposta({ erro: "Sem conexão com o serviço." }, 503) });
      render(<AbaDoCelular />);
      fireEvent.click(await screen.findByRole("switch", { name: "Avisar sempre, mesmo no computador" }));
      expect(await screen.findByText("Não deu para salvar: Sem conexão com o serviço.")).toBeInTheDocument();
      expect(screen.getByRole("switch", { name: "Avisar sempre, mesmo no computador" })).toHaveAttribute("aria-checked", "false");
    });
  });

  it("em inglês, usa os textos traduzidos", async () => {
    fixarIdiomaParaTestes("en");
    try {
      simularServidor({ situacao: situacao({ dispositivos: [IPHONE] }) });
      render(<AbaDoCelular />);
      expect(await screen.findByRole("heading", { name: "Connected phones" })).toBeInTheDocument();
      expect(screen.getByText(/Connected now/)).toBeInTheDocument();
      expect(screen.getByRole("switch", { name: "Quick actions in alerts" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Disconnect iPhone da Ana" })).toBeInTheDocument();
    } finally {
      fixarIdiomaParaTestes("pt-BR");
    }
  });
});
