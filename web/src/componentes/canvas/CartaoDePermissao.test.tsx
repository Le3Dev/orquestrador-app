import { fireEvent, render, screen, waitFor } from "@testing-library/react";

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
