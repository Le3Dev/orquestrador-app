import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { EstadoDoTelegram } from "../../shared/api/telegram";
import { INTERVALO_DO_PAREAMENTO_MS, Telegram } from "./Telegram";

const TOKEN = "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw";

describe("Telegram do Modo Simples", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("passo a passo: cola o token, mostra o link e o código e fica conectado", async () => {
    let estado: EstadoDoTelegram = { situacao: "desconectado" };
    const api = {
      obter: vi.fn(async () => estado),
      salvarToken: vi.fn(async () => {
        estado = { situacao: "aguardando-pareamento", nomeDoBot: "@ana_bot", linkDePareamento: "https://t.me/ana_bot?start=482913", codigo: "482913" };
        return estado;
      }),
      novoCodigo: vi.fn(async () => estado),
      desconectar: vi.fn(async () => {
        estado = { situacao: "desconectado" };
      }),
    };
    const aoMudarEstado = vi.fn();
    render(<Telegram api={api} aoMudarEstado={aoMudarEstado} />);

    expect(await screen.findByRole("heading", { name: "Conectar o seu Telegram" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "@BotFather" })).toHaveAttribute("href", "https://t.me/BotFather");
    expect(screen.getByText(/mande \/newbot/)).toBeInTheDocument();
    // As regras ficam sempre à vista.
    expect(screen.getByText("Só a sua conversa é atendida.")).toBeInTheDocument();
    expect(screen.getByText("O computador precisa estar ligado e o app aberto.")).toBeInTheDocument();
    expect(screen.getByText("Pedidos grandes pedem sua confirmação.")).toBeInTheDocument();

    // Token mal colado: avisa sem chamar o servidor.
    fireEvent.change(screen.getByLabelText("Código do seu robô (token)"), { target: { value: "abc" } });
    fireEvent.click(screen.getByRole("button", { name: "Conectar" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/não parece certo/);
    expect(api.salvarToken).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Código do seu robô (token)"), { target: { value: ` ${TOKEN} ` } });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(screen.getByRole("button", { name: "Conectar" }));
    await waitFor(() => expect(api.salvarToken).toHaveBeenCalledWith(TOKEN));

    expect(await screen.findByRole("link", { name: /Abrir @ana_bot no Telegram/ })).toHaveAttribute(
      "href",
      "https://t.me/ana_bot?start=482913",
    );
    expect(screen.getByText("482913")).toBeInTheDocument();
    expect(screen.getByText("Esperando sua mensagem…")).toBeInTheDocument();

    // A pessoa toca em Começar no celular: a próxima consulta já vem conectada.
    estado = { situacao: "conectado", nomeDoBot: "@ana_bot", contaVinculada: "Ana" };
    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVALO_DO_PAREAMENTO_MS);
    });
    expect(await screen.findByText("Conectado: @ana_bot")).toBeInTheDocument();
    expect(aoMudarEstado).toHaveBeenLastCalledWith(expect.objectContaining({ situacao: "conectado" }));

    fireEvent.click(screen.getByRole("button", { name: "Desconectar" }));
    await waitFor(() => expect(api.desconectar).toHaveBeenCalled());
    expect(await screen.findByRole("heading", { name: "Conectar o seu Telegram" })).toBeInTheDocument();
  });

  it("mostra o erro do servidor ao salvar o token", async () => {
    const api = {
      obter: vi.fn(async (): Promise<EstadoDoTelegram> => ({ situacao: "desconectado" })),
      salvarToken: vi.fn(async (): Promise<EstadoDoTelegram> => {
        throw new Error("O Telegram não reconheceu esse token.");
      }),
    };
    render(<Telegram api={api} />);
    fireEvent.change(await screen.findByLabelText("Código do seu robô (token)"), { target: { value: TOKEN } });
    fireEvent.click(screen.getByRole("button", { name: "Conectar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("O Telegram não reconheceu esse token.");
  });
});
