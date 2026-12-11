import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { publicarConfirmacao, type ConfirmacaoDeIntegracao } from "../../shared/api/integracoes";
import { CartaoDeConfirmacaoDeIntegracao, ConfirmacaoDeIntegracaoDoOrquestrador } from "./ConfirmacaoDeIntegracao";

const pedido: ConfirmacaoDeIntegracao = {
  id: "c1",
  orquestradorId: "o1",
  integracao: "gmail",
  titulo: "Enviar e-mail para ana@exemplo.com",
  detalhes: "Assunto: Proposta\n\nOlá, Ana.",
  criadaEm: "2026-12-10T12:00:00Z",
};

function resposta(corpo: unknown) {
  return Promise.resolve(new Response(JSON.stringify(corpo), { status: 200, headers: { "Content-Type": "application/json" } }));
}

describe("CartaoDeConfirmacaoDeIntegracao", () => {
  it("mostra integração, título e detalhes, com o foco inicial em Recusar", () => {
    render(
      <CartaoDeConfirmacaoDeIntegracao confirmacao={pedido} outras={0} ocupado={false} erro={null} aoConfirmar={vi.fn()} aoRecusar={vi.fn()} />,
    );
    const dialogo = screen.getByRole("alertdialog", { name: "Enviar e-mail para ana@exemplo.com" });
    expect(dialogo).toHaveTextContent("Gmail pede o seu ok");
    expect(dialogo).toHaveTextContent("Assunto: Proposta");
    expect(screen.getByRole("button", { name: "Recusar" })).toHaveFocus();
  });

  it("Esc recusa e Confirmar confirma", () => {
    const aoConfirmar = vi.fn();
    const aoRecusar = vi.fn();
    render(
      <CartaoDeConfirmacaoDeIntegracao confirmacao={pedido} outras={2} ocupado={false} erro={null} aoConfirmar={aoConfirmar} aoRecusar={aoRecusar} />,
    );
    expect(screen.getByText("Mais 2 pedidos esperam depois deste.")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("button", { name: "Recusar" }), { key: "Escape" });
    expect(aoRecusar).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    expect(aoConfirmar).toHaveBeenCalledTimes(1);
  });
});

describe("ConfirmacaoDeIntegracaoDoOrquestrador", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("busca as pendentes ao montar, reage ao evento e responde à API", async () => {
    const fetchFalso = vi.fn((_url: string, opcoes?: RequestInit) =>
      opcoes?.method === "POST" ? resposta({ ok: true }) : resposta({ confirmacoes: [pedido] }),
    );
    vi.stubGlobal("fetch", fetchFalso);
    render(<ConfirmacaoDeIntegracaoDoOrquestrador orquestradorId="o1" />);

    expect(await screen.findByRole("alertdialog")).toBeInTheDocument();
    expect(fetchFalso.mock.calls[0]?.[0]).toBe("/api/integracoes/confirmacoes?orquestradorId=o1");

    act(() => {
      publicarConfirmacao({ tipo: "nova", orquestradorId: "o1", confirmacao: { ...pedido, id: "c2", titulo: "Criar issue" } });
      publicarConfirmacao({ tipo: "nova", orquestradorId: "outro", confirmacao: { ...pedido, id: "c3" } });
    });
    expect(screen.getByText("Mais 1 pedido espera depois deste.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(screen.getByRole("alertdialog", { name: "Criar issue" })).toBeInTheDocument());
    const post = fetchFalso.mock.calls.find(([, opcoes]) => opcoes?.method === "POST");
    expect(post?.[0]).toBe("/api/integracoes/confirmacoes/c1");
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ aprovar: true });

    act(() => publicarConfirmacao({ tipo: "resolvida", orquestradorId: "o1", id: "c2", aprovada: false }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
});
