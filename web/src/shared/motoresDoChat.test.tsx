import { render, renderHook, screen, waitFor } from "@testing-library/react";

import { AvisoDaMelhoria, BotaoDeMelhorar } from "../componentes/MelhoriaDoPrompt";
import { AvisoDaEscuta } from "../componentes/chat/AvisoDaEscuta";
import { api } from "./api/cliente";
import type { MelhoriaDoPrompt } from "./hooks/useMelhorarPrompt";
import { useMotoresDoChat } from "./hooks/useMotoresDoChat";
import { CONFIGURACAO_PADRAO_DO_ORQUESTRADOR, modeloDoChatNoMotor, semMotores } from "./modelos";

describe("modelo do chat em cada motor", () => {
  it("segue a regra do servidor: Claude no Claude Code, o escolhido só no motor escolhido, senão o do CLI", () => {
    expect(modeloDoChatNoMotor({ motor: null, modelo: "opus" }, "claude-code")).toBe("opus");
    expect(modeloDoChatNoMotor({ motor: null, modelo: "opus" }, "codex")).toBe("padrao");
    expect(modeloDoChatNoMotor({ motor: "codex", modelo: "gpt-5-codex" }, "codex")).toBe("gpt-5-codex");
    expect(modeloDoChatNoMotor({ motor: "codex", modelo: "gpt-5-codex" }, "antigravity")).toBe("padrao");
    expect(modeloDoChatNoMotor({ motor: "codex", modelo: "gpt-5-codex" }, "claude-code")).toBe("sonnet");
    expect(modeloDoChatNoMotor({ modelo: "haiku" }, "claude-code")).toBe("haiku");
  });

  it("semMotores tira os motores dos papéis e a reserva, e mantém o resto", () => {
    const sem = semMotores({ ...CONFIGURACAO_PADRAO_DO_ORQUESTRADOR, ordemDeReserva: ["codex"] });
    expect(sem).not.toHaveProperty("motorDoOrquestrador");
    expect(sem).not.toHaveProperty("motorDosSubagentes");
    expect(sem).not.toHaveProperty("ordemDeReserva");
    expect(sem).toMatchObject({ modeloDoOrquestrador: "sonnet", nivelDePermissao: "leitura" });
    expect(CONFIGURACAO_PADRAO_DO_ORQUESTRADOR.motorDoOrquestrador).toBe("claude-code");
  });
});

describe("useMotoresDoChat", () => {
  afterEach(() => vi.restoreAllMocks());

  it("lê os motores do servidor e o escolhido vence o do Automático", async () => {
    vi.spyOn(api, "lerMotoresDoChat").mockResolvedValue({ automatico: "antigravity", chat: "antigravity", chamadasCurtas: "antigravity" });
    const { result, rerender } = renderHook(({ escolhido }) => useMotoresDoChat(escolhido, true), {
      initialProps: { escolhido: null as string | null },
    });
    expect(result.current).toEqual({ automatico: "claude-code", chat: "claude-code", chamadasCurtas: "claude-code" });
    await waitFor(() => expect(result.current).toEqual({ automatico: "antigravity", chat: "antigravity", chamadasCurtas: "antigravity" }));

    // Trocado o motor, a leitura antiga não vale para as chamadas curtas até a próxima.
    vi.spyOn(api, "lerMotoresDoChat").mockResolvedValue({ automatico: "antigravity", chat: "codex", chamadasCurtas: "antigravity" });
    rerender({ escolhido: "codex" });
    expect(result.current).toEqual({ automatico: "antigravity", chat: "codex", chamadasCurtas: "codex" });
    await waitFor(() => expect(result.current.chamadasCurtas).toBe("antigravity"));
  });

  it("desconectado não lê; uma resposta inválida é ignorada", async () => {
    const ler = vi.spyOn(api, "lerMotoresDoChat").mockResolvedValue({ automatico: "" } as never);
    const { result, rerender } = renderHook(({ conectado }) => useMotoresDoChat(null, conectado), { initialProps: { conectado: false } });
    expect(ler).not.toHaveBeenCalled();
    rerender({ conectado: true });
    await waitFor(() => expect(ler).toHaveBeenCalledTimes(1));
    expect(result.current.automatico).toBe("claude-code");
  });
});

describe("textos que dizem o motor", () => {
  const melhoria = (fase: "ocioso" | "melhorando"): MelhoriaDoPrompt =>
    ({
      estado: fase === "melhorando" ? { fase: "melhorando" } : { fase: "ocioso" },
      melhorando: fase === "melhorando",
      melhorar: vi.fn(),
      cancelar: vi.fn(),
      desfazer: vi.fn(),
    }) as unknown as MelhoriaDoPrompt;

  it("a melhoria do pedido cita o motor quando ele é dado", () => {
    render(
      <>
        <BotaoDeMelhorar melhoria={melhoria("ocioso")} desabilitado={false} nomeDoMotor="Codex" />
        <AvisoDaMelhoria melhoria={melhoria("melhorando")} nomeDoMotor="Codex" />
      </>,
    );
    expect(screen.getByRole("button", { name: "Melhorar o pedido" })).toHaveAttribute("title", "Melhorar o pedido com o Codex");
    expect(screen.getByRole("status")).toHaveTextContent("melhorando o pedido com o Codex…");
  });

  it("o aviso da escuta diz quem confirma as perguntas (o Haiku só no Claude)", () => {
    const { rerender } = render(<AvisoDaEscuta aoConfirmar={vi.fn()} aoRecusar={vi.fn()} nomeDoMotor="Antigravity" />);
    expect(screen.getByRole("dialog")).toHaveTextContent("vão ao Antigravity, que confirma");
    rerender(<AvisoDaEscuta aoConfirmar={vi.fn()} aoRecusar={vi.fn()} />);
    expect(screen.getByRole("dialog")).toHaveTextContent("vão ao Claude (Haiku), que confirma");
  });
});
