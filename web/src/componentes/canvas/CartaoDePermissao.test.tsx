import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { fixarIdiomaParaTestes } from "../../i18n";
import type { PedidoDePermissao } from "../../shared/api/tipos";
import { CartaoDePermissao } from "./CartaoDePermissao";

const pedido: PedidoDePermissao = {
  id: "p1",
  integracao: "github",
  nomeDaIntegracao: "GitHub",
  motivo: "Preciso abrir uma issue.",
  estado: "pendente",
};

function resposta(corpo: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } }));
}

function montar(p: PedidoDePermissao = pedido) {
  return render(<CartaoDePermissao orquestradorId="o1" nomeDoOrquestrador="Backend" pedido={p} />);
}

describe("CartaoDePermissao", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("pendente: mostra quem pede, o motivo, o aviso de duração e os botões", () => {
    montar();
    expect(screen.getByText(/Backend quer usar GitHub/)).toBeInTheDocument();
    expect(screen.getByText("Preciso abrir uma issue.")).toBeInTheDocument();
    expect(screen.getByText(/até você desconectar a integração/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Permitir" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Recusar" })).toBeEnabled();
  });

  it("permitir envia a resolução, evita duplo clique e mostra o resultado", async () => {
    const fetchFalso = vi.fn(() => resposta({ pedido: { ...pedido, estado: "permitida" } }));
    vi.stubGlobal("fetch", fetchFalso);
    montar();
    const permitir = screen.getByRole("button", { name: "Permitir" });
    fireEvent.click(permitir);
    fireEvent.click(permitir);

    expect(await screen.findByText(/Você permitiu/)).toBeInTheDocument();
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    const [url, opcoes] = fetchFalso.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/orquestradores/o1/permissoes/p1");
    expect(opcoes.method).toBe("POST");
    expect(JSON.parse(String(opcoes.body))).toEqual({ resolucao: "permitida" });
    expect(screen.queryByRole("button", { name: "Permitir" })).toBeNull();
  });

  it("mostra o erro do servidor e mantém os botões", async () => {
    vi.stubGlobal("fetch", vi.fn(() => resposta({ erro: "A integração não está conectada." }, 409)));
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Recusar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("A integração não está conectada.");
    await waitFor(() => expect(screen.getByRole("button", { name: "Recusar" })).toBeEnabled());
  });

  describe.each(["pt-BR", "en"] as const)("pedido de aplicativo em %s", (idioma) => {
    const en = idioma === "en";
    const pedidoDeApp: PedidoDePermissao = {
      id: "p3",
      tipo: "aplicativo",
      aplicativo: "chrome",
      motivo: "Preciso abrir a planilha.",
      estado: "pendente",
    };
    beforeEach(() => fixarIdiomaParaTestes(idioma));
    afterEach(() => fixarIdiomaParaTestes("pt-BR"));

    it("pendente: título com o nome capitalizado, motivo, aviso e botões", () => {
      montar(pedidoDeApp);
      expect(screen.getByRole("group", { name: en ? "Request to control Chrome" : "Pedido para controlar Chrome" })).toHaveTextContent(
        en ? "Allow controlling Chrome?" : "Permitir controlar Chrome?",
      );
      expect(screen.getByText("Preciso abrir a planilha.")).toBeInTheDocument();
      expect(screen.getByText(en ? /Ctrl\+Alt\+Esc stops everything/ : /Ctrl\+Alt\+Esc para tudo/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: en ? "Allow" : "Permitir" })).toBeEnabled();
      expect(screen.getByRole("button", { name: en ? "Not now" : "Agora não" })).toBeEnabled();
    });

    it("Permitir envia permitida e mostra o resultado", async () => {
      const fetchFalso = vi.fn(() => resposta({ pedido: { ...pedidoDeApp, estado: "permitida" } }));
      vi.stubGlobal("fetch", fetchFalso);
      montar(pedidoDeApp);
      fireEvent.click(screen.getByRole("button", { name: en ? "Allow" : "Permitir" }));
      expect(await screen.findByRole("status")).toHaveTextContent(en ? "Allowed." : "Permitido.");
      const [url, opcoes] = fetchFalso.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe("/api/orquestradores/o1/permissoes/p3");
      expect(JSON.parse(String(opcoes.body))).toEqual({ resolucao: "permitida" });
      expect(screen.queryByRole("button")).toBeNull();
    });

    it.each([
      ["permitida", "Permitido.", "Allowed."],
      ["recusada", "Não permitido.", "Not allowed."],
    ] as const)("estado %s do servidor: sem botões", (estado, pt, ing) => {
      montar({ ...pedidoDeApp, aplicativo: "Code.exe", estado });
      expect(screen.getByRole("status")).toHaveTextContent(en ? ing : pt);
      expect(screen.getByRole("group")).toHaveTextContent("Code");
      expect(screen.queryByRole("button")).toBeNull();
    });
  });

  describe("pedido de opção da configuração", () => {
    const pedidoDeOpcao: PedidoDePermissao = {
      id: "p2",
      tipo: "opcao",
      opcao: "edicao",
      nomeDaOpcao: "Edição de arquivos",
      motivo: "Preciso editar o README.",
      estado: "pendente",
    };

    it("pendente: pergunta se ativa, explica a mudança e mostra Ativar / Agora não", () => {
      montar(pedidoDeOpcao);
      expect(screen.getByText(/Ativar Edição de arquivos\?/)).toBeInTheDocument();
      expect(screen.getByText("Preciso editar o README.")).toBeInTheDocument();
      expect(screen.getByText(/muda a configuração de Backend/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Ativar" })).toBeEnabled();
      expect(screen.getByRole("button", { name: "Agora não" })).toBeEnabled();
    });

    it("Ativar envia permitida e mostra o resultado", async () => {
      const fetchFalso = vi.fn(() => resposta({ pedido: { ...pedidoDeOpcao, estado: "permitida" } }));
      vi.stubGlobal("fetch", fetchFalso);
      montar(pedidoDeOpcao);
      fireEvent.click(screen.getByRole("button", { name: "Ativar" }));

      expect(await screen.findByText(/Ativado\. Edição de arquivos segue ligado/)).toBeInTheDocument();
      const [url, opcoes] = fetchFalso.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe("/api/orquestradores/o1/permissoes/p2");
      expect(JSON.parse(String(opcoes.body))).toEqual({ resolucao: "permitida" });
      expect(screen.queryByRole("button")).toBeNull();
    });

    describe.each(["pt-BR", "en"] as const)("nomes em %s", (idioma) => {
      beforeEach(() => {
        fixarIdiomaParaTestes(idioma);
      });
      afterEach(() => {
        fixarIdiomaParaTestes("pt-BR");
      });

      it.each([
        ["edicao", "Edição de arquivos", "File editing"],
        ["edicao_e_comandos", "Edição e comandos no terminal", "File editing and terminal commands"],
        ["commit_e_push", "Commit e push", "Commit and push"],
        ["navegador", "Navegador do agente", "Agent browser"],
        ["artefatos_online", "Artefatos online", "Online artifacts"],
        ["computador", "Controle do computador", "Computer control"],
      ] as const)("traduz %s no título, no rótulo acessível e na confirmação", (opcao, pt, en) => {
        const nome = idioma === "en" ? en : pt;
        const aria = idioma === "en" ? "Request to turn on " : "Pedido para ativar ";
        const titulo = idioma === "en" ? "Turn on " : "Ativar ";
        for (const estado of ["pendente", "permitida", "recusada"] as const) {
          const { unmount } = montar({ ...pedidoDeOpcao, opcao, nomeDaOpcao: "Nome do servidor", estado });
          const grupo = screen.getByRole("group", { name: aria + nome });
          expect(grupo).toHaveTextContent(titulo + nome + "?");
          if (estado === "permitida") {
            expect(screen.getByRole("status")).toHaveTextContent(nome);
          }
          unmount();
        }
      });

      it("mantém o nome recebido para uma opção desconhecida", () => {
        montar({ ...pedidoDeOpcao, opcao: "futura", nomeDaOpcao: "Opção futura" } as unknown as PedidoDePermissao);
        expect(screen.getByRole("group", { name: /Opção futura/ })).toHaveTextContent("Opção futura");
      });

      it("preserva o nome da integração", () => {
        montar();
        expect(screen.getByRole("group", { name: /GitHub/ })).toHaveTextContent("GitHub");
      });
    });

    it.each([
      ["permitida", /Ativado\./],
      ["recusada", /Não ativado\./],
    ] as const)("estado %s do servidor: sem botões", (estado, texto) => {
      montar({ ...pedidoDeOpcao, estado });
      expect(screen.getByText(texto)).toBeInTheDocument();
      expect(screen.queryByRole("button")).toBeNull();
    });
  });

  it("pedido antigo, sem tipo, continua sendo de integração", () => {
    const antigo = { ...pedido };
    expect("tipo" in antigo).toBe(false);
    montar(antigo);
    expect(screen.getByText(/Backend quer usar GitHub/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Permitir" })).toBeEnabled();
  });

  it.each([
    ["permitida", /Você permitiu/],
    ["recusada", /Você recusou/],
  ] as const)("estado %s do servidor: sem botões", (estado, texto) => {
    montar({ ...pedido, estado });
    expect(screen.getByText(texto)).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
