import { act, fireEvent, render, screen } from "@testing-library/react";

import { api, ErroDaApi } from "../../shared/api/cliente";
import type { SituacaoDaContaDoClaude } from "../../shared/api/tipos";
import { INTERVALO_DO_LOGIN_MS, LIMITE_DO_LOGIN_MS } from "../../shared/contasDoClaude";
import { SecaoContasDoClaude } from "./SecaoContasDoClaude";

const PRINCIPAL: SituacaoDaContaDoClaude = { id: "principal", rotulo: "Principal", conectada: false, email: null, plano: null, esgotadaAte: null };
const SECUNDARIA: SituacaoDaContaDoClaude = { id: "secundaria", rotulo: "Secundária", conectada: false, email: null, plano: null, esgotadaAte: null };
const SEM_LOGIN: SituacaoDaContaDoClaude[] = [PRINCIPAL, SECUNDARIA];

function conectada(conta: SituacaoDaContaDoClaude, extras: Partial<SituacaoDaContaDoClaude> = {}): SituacaoDaContaDoClaude {
  return { ...conta, conectada: true, email: `${conta.id}@exemplo.com`, plano: "max", ...extras };
}

/** Deixa as promessas pendentes e os timers avançarem juntos. */
async function avancar(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe("SecaoContasDoClaude", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-28T12:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("mostra cada conta: conectada com e-mail e plano, e no limite até a hora", async () => {
    vi.spyOn(api, "listarContasDoClaude").mockResolvedValue({
      contas: [conectada(PRINCIPAL), conectada(SECUNDARIA, { esgotadaAte: new Date(2026, 9, 29, 15, 0).toISOString() })],
    });
    render(<SecaoContasDoClaude />);
    await avancar(0);

    const principal = screen.getByRole("article", { name: "Conta principal do Claude" });
    expect(principal).toHaveTextContent("Conectada");
    expect(principal).toHaveTextContent("principal@exemplo.com · plano Max");
    expect(screen.getByRole("article", { name: "Conta secundária do Claude" })).toHaveTextContent(/No limite até/);
    expect(screen.getByRole("button", { name: "Sair da conta principal" })).toBeEnabled();
  });

  it("sem login, só Entrar aparece, cada conta diz o papel dela e a dica explica as regras", async () => {
    vi.spyOn(api, "listarContasDoClaude").mockResolvedValue({ contas: SEM_LOGIN });
    render(<SecaoContasDoClaude />);
    await avancar(0);

    expect(screen.getAllByText("Sem login")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Sair da conta secundária" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Entrar na conta secundária" })).toHaveClass("btn-cta");
    expect(screen.getByRole("article", { name: "Conta secundária do Claude" })).toHaveTextContent("Assume quando a principal bate o limite.");
    expect(screen.getByText(/A principal é usada primeiro/)).toHaveTextContent(/só assinaturas/i);
  });

  it("Entrar abre o login, mostra 'Aguardando login…' e consulta a cada 3 s até conectar", async () => {
    const listar = vi
      .spyOn(api, "listarContasDoClaude")
      .mockResolvedValueOnce({ contas: SEM_LOGIN }) // a leitura ao abrir
      .mockResolvedValueOnce({ contas: SEM_LOGIN }) // 1ª consulta: ainda não
      .mockResolvedValue({ contas: [PRINCIPAL, conectada(SECUNDARIA)] });
    const entrar = vi.spyOn(api, "entrarNaContaDoClaude").mockResolvedValue({ conta: "secundaria", iniciado: true });
    render(<SecaoContasDoClaude />);
    await avancar(0);

    fireEvent.click(screen.getByRole("button", { name: "Entrar na conta secundária" }));
    await avancar(0);
    expect(entrar).toHaveBeenCalledWith("secundaria");
    expect(screen.getAllByText("Aguardando login…").length).toBeGreaterThan(0);
    // Durante a espera, o outro Entrar não pode abrir um segundo login.
    expect(screen.getByRole("button", { name: "Entrar na conta principal" })).toBeDisabled();

    await avancar(INTERVALO_DO_LOGIN_MS);
    expect(screen.getAllByText("Aguardando login…").length).toBeGreaterThan(0);
    await avancar(INTERVALO_DO_LOGIN_MS);

    expect(screen.queryByText("Aguardando login…")).not.toBeInTheDocument();
    expect(screen.getByText("Conectada como secundaria@exemplo.com.")).toBeInTheDocument();
    const chamadas = listar.mock.calls.length;
    await avancar(INTERVALO_DO_LOGIN_MS * 3);
    expect(listar).toHaveBeenCalledTimes(chamadas); // parou de consultar
  });

  it("desiste depois de 3 minutos sem o login terminar", async () => {
    vi.spyOn(api, "listarContasDoClaude").mockResolvedValue({ contas: SEM_LOGIN });
    vi.spyOn(api, "entrarNaContaDoClaude").mockResolvedValue({ conta: "principal", iniciado: true });
    render(<SecaoContasDoClaude />);
    await avancar(0);

    fireEvent.click(screen.getByRole("button", { name: "Entrar na conta principal" }));
    await avancar(0);
    await avancar(LIMITE_DO_LOGIN_MS + INTERVALO_DO_LOGIN_MS);

    expect(screen.getByText("O login passou de 3 minutos e foi cancelado.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Entrar na conta principal" })).toBeEnabled();
  });

  it("Cancelar interrompe a espera", async () => {
    vi.spyOn(api, "listarContasDoClaude").mockResolvedValue({ contas: SEM_LOGIN });
    vi.spyOn(api, "entrarNaContaDoClaude").mockResolvedValue({ conta: "principal", iniciado: true });
    render(<SecaoContasDoClaude />);
    await avancar(0);

    fireEvent.click(screen.getByRole("button", { name: "Entrar na conta principal" }));
    await avancar(0);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(screen.queryByRole("button", { name: "Cancelar" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Entrar na conta principal" })).toBeEnabled();
  });

  it("erro ao abrir o login aparece na conta, sem ficar aguardando", async () => {
    vi.spyOn(api, "listarContasDoClaude").mockResolvedValue({ contas: SEM_LOGIN });
    vi.spyOn(api, "entrarNaContaDoClaude").mockRejectedValue(new ErroDaApi("Claude Code não encontrado.", 502));
    render(<SecaoContasDoClaude />);
    await avancar(0);

    fireEvent.click(screen.getByRole("button", { name: "Entrar na conta principal" }));
    await avancar(0);

    expect(screen.getByText("Não deu para abrir o login: Claude Code não encontrado.")).toBeInTheDocument();
    expect(screen.queryByText("Aguardando login…")).not.toBeInTheDocument();
  });

  it("Sair desconecta e atualiza o cartão; a falha é dita na conta", async () => {
    vi.spyOn(api, "listarContasDoClaude").mockResolvedValue({ contas: [conectada(PRINCIPAL), conectada(SECUNDARIA)] });
    const sair = vi
      .spyOn(api, "sairDaContaDoClaude")
      .mockRejectedValueOnce(new ErroDaApi("Falhou o logout.", 502))
      .mockResolvedValueOnce({ conta: SECUNDARIA });
    render(<SecaoContasDoClaude />);
    await avancar(0);

    fireEvent.click(screen.getByRole("button", { name: "Sair da conta secundária" }));
    await avancar(0);
    expect(screen.getByText("Não deu para sair: Falhou o logout.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Sair da conta secundária" }));
    await avancar(0);
    expect(sair).toHaveBeenCalledWith("secundaria");
    expect(screen.getByRole("article", { name: "Conta secundária do Claude" })).toHaveTextContent("Sem login");
  });

  it("falha ao ler as contas mostra o erro com Tentar de novo", async () => {
    const listar = vi
      .spyOn(api, "listarContasDoClaude")
      .mockRejectedValueOnce(new ErroDaApi("Não encontrado", 404))
      .mockResolvedValue({ contas: SEM_LOGIN });
    render(<SecaoContasDoClaude />);
    await avancar(0);

    expect(screen.getByRole("alert")).toHaveTextContent("Atualize o app");
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    await avancar(0);

    expect(listar).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
