import { act, fireEvent, render, screen } from "@testing-library/react";

import type { Gravacao } from "../shared/ditado/gravacao";
import { BotaoDeDitado, TEMPO_DO_DESTAQUE_DO_DITADO_MS } from "./BotaoDeDitado";

/** Microfone e Whisper falsos: o teste decide quando a permissão, a gravação e a transcrição terminam. */
const falso = vi.hoisted(() => ({
  comecar: vi.fn(),
  transcrever: vi.fn(),
}));
vi.mock("../shared/ditado/gravacao", async (importar) => ({
  ...(await importar<typeof import("../shared/ditado/gravacao")>()),
  comecarGravacao: falso.comecar,
}));
// O ditado transcreve pelo motor de transcrição (o nativo do app ou a reserva no navegador): o falso dele
// repassa ao `falso.transcrever(audio, aoBaixar)` e avisa o download do modelo como sendo do ditado.
vi.mock("../shared/ditado/motor", () => {
  let ouvinte: ((origem: "ditado", progresso: { progresso: number; totalMb: null }) => void) | null = null;
  return {
    motorDeTranscricao: {
      aoBaixar: (novo: typeof ouvinte) => {
        ouvinte = novo;
        return () => {
          ouvinte = null;
        };
      },
      transcrever: (audio: Float32Array) =>
        (falso.transcrever(audio, (progresso: number) => ouvinte?.("ditado", { progresso, totalMb: null })) as Promise<string>).then(
          (texto) => ({ texto }),
        ),
    },
  };
});

function gravacaoFalsa(): Gravacao & {
  nivel: ReturnType<typeof vi.fn<() => number | null>>;
  descartar: ReturnType<typeof vi.fn>;
  parar: ReturnType<typeof vi.fn>;
} {
  return {
    nivel: vi.fn(() => 0.4),
    parar: vi.fn(() => Promise.resolve(new Float32Array(16_000 * 7))),
    descartar: vi.fn(),
  };
}

function resolvivel<T>() {
  let resolver!: (valor: T) => void;
  let rejeitar!: (motivo: unknown) => void;
  const promessa = new Promise<T>((ok, erro) => {
    resolver = ok;
    rejeitar = erro;
  });
  return { promessa, resolver, rejeitar };
}

async function esvaziar(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function montar(aoTranscrever = vi.fn()) {
  const resultado = render(
    <div className="composer-do-chat">
      <textarea aria-label="Mensagem" />
      <BotaoDeDitado destino="a mensagem" aoTranscrever={aoTranscrever} />
    </div>,
  );
  return { ...resultado, aoTranscrever, campo: screen.getByRole("textbox", { name: "Mensagem" }) };
}

const microfone = () => screen.getByRole("button", { name: /Ditar a mensagem por voz|Parar e transformar em texto/ });
/** A região educada que anuncia as fases (a do painel de silêncio fica dentro dele). */
const anuncios = () => document.querySelector<HTMLElement>(".sr-only[aria-live='polite']");

describe("BotaoDeDitado: retorno visual", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    falso.comecar.mockReset();
    falso.transcrever.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("percorre as fases: permissão, gravando, transcrevendo e texto adicionado ao campo", async () => {
    const permissao = resolvivel<Gravacao>();
    falso.comecar.mockReturnValue(permissao.promessa);
    const transcricao = resolvivel<string>();
    falso.transcrever.mockReturnValue(transcricao.promessa);
    const gravacao = gravacaoFalsa();
    const { aoTranscrever, campo } = montar();
    expect(anuncios()).toBeEmptyDOMElement();

    fireEvent.click(microfone());
    expect(screen.getByText("Permita o acesso ao microfone")).toBeInTheDocument();
    expect(anuncios()).toHaveTextContent("Permita o acesso ao microfone.");

    permissao.resolver(gravacao);
    await esvaziar();
    expect(screen.getByTestId("cronometro-do-ditado")).toHaveTextContent("00:00");
    expect(screen.getByText("Enter ou Esc conclui")).toBeInTheDocument();
    expect(anuncios()).toHaveTextContent("Gravando");
    act(() => vi.advanceTimersByTime(3_100));
    expect(screen.getByTestId("cronometro-do-ditado")).toHaveTextContent("00:03");

    fireEvent.click(screen.getByRole("button", { name: "Concluir" }));
    await esvaziar();
    expect(screen.getByText("Transcrevendo 7 s de áudio")).toBeInTheDocument();
    expect(campo).toHaveAttribute("data-ditado", "transcrevendo");

    transcricao.resolver("olá mundo");
    await esvaziar();
    expect(aoTranscrever).toHaveBeenCalledWith("olá mundo");
    expect(screen.getByText("Texto adicionado ao campo")).toBeInTheDocument();
    expect(campo).toHaveAttribute("data-ditado", "inserido");
    expect(anuncios()).toHaveTextContent("Texto adicionado ao campo.");

    // O aviso e o destaque somem sozinhos.
    act(() => vi.advanceTimersByTime(TEMPO_DO_DESTAQUE_DO_DITADO_MS + 50));
    expect(screen.queryByText("Texto adicionado ao campo")).not.toBeInTheDocument();
    expect(campo).not.toHaveAttribute("data-ditado");
  });

  it("na primeira vez mostra o progresso do download do modelo e depois a transcrição", async () => {
    falso.comecar.mockResolvedValue(gravacaoFalsa());
    const transcricao = resolvivel<string>();
    let informar: (progresso: number) => void = () => undefined;
    falso.transcrever.mockImplementation((_audio: Float32Array, aoBaixar: (progresso: number) => void) => {
      informar = aoBaixar;
      return transcricao.promessa;
    });
    montar();

    fireEvent.click(microfone());
    await esvaziar();
    fireEvent.click(screen.getByRole("button", { name: "Concluir" }));
    await esvaziar();

    act(() => informar(35));
    expect(screen.getByText("Baixando o modelo de voz")).toBeInTheDocument();
    expect(screen.getByTestId("porcentagem-do-ditado")).toHaveTextContent("35%");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "35");
    expect(anuncios()).toHaveTextContent("Baixando o modelo de voz");

    act(() => informar(100));
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.getByText("Transcrevendo 7 s de áudio")).toBeInTheDocument();
  });

  it("o Esc conclui (para e transcreve), de qualquer ponto do painel: a fala não se perde", async () => {
    const gravacao = gravacaoFalsa();
    falso.comecar.mockResolvedValue(gravacao);
    falso.transcrever.mockResolvedValue("olá");
    const { aoTranscrever } = montar();
    fireEvent.click(microfone());
    await esvaziar();

    fireEvent.keyDown(screen.getByRole("button", { name: "Concluir" }), { key: "Escape" });
    await esvaziar();
    await esvaziar();
    expect(gravacao.descartar).not.toHaveBeenCalled();
    expect(gravacao.parar).toHaveBeenCalledTimes(1);
    expect(aoTranscrever).toHaveBeenCalledWith("olá");
  });

  it("transcrição que falha guarda o áudio: o aviso oferece transcrever de novo", async () => {
    falso.comecar.mockResolvedValue(gravacaoFalsa());
    falso.transcrever.mockRejectedValueOnce(new Error("falhou")).mockResolvedValueOnce("de novo");
    const { aoTranscrever } = montar();
    fireEvent.click(microfone());
    await esvaziar();
    fireEvent.click(screen.getByRole("button", { name: "Concluir" }));
    await esvaziar();
    await esvaziar();

    fireEvent.click(screen.getByRole("button", { name: "transcrever de novo" }));
    await esvaziar();
    await esvaziar();
    expect(aoTranscrever).toHaveBeenCalledWith("de novo");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("o botão Descartar do painel joga a gravação fora e devolve o foco ao microfone", async () => {
    const gravacao = gravacaoFalsa();
    falso.comecar.mockResolvedValue(gravacao);
    montar();
    fireEvent.click(microfone());
    await esvaziar();

    fireEvent.click(screen.getByRole("button", { name: "Descartar" }));
    expect(gravacao.descartar).toHaveBeenCalledTimes(1);
    expect(microfone()).toHaveFocus();
  });

  it("microfone negado mostra como liberar no Mac", async () => {
    falso.comecar.mockRejectedValue(new DOMException("negado", "NotAllowedError"));
    montar();
    fireEvent.click(microfone());
    await esvaziar();
    expect(screen.getByRole("alert")).toHaveTextContent(/Ajustes do Sistema › Privacidade e Segurança › Microfone/);
    expect(screen.queryByText("Permita o acesso ao microfone")).not.toBeInTheDocument();
  });

  it("sem fala por uns 3 s, avisa que não está ouvindo nada", async () => {
    const gravacao = gravacaoFalsa();
    gravacao.nivel.mockReturnValue(0.02);
    falso.comecar.mockResolvedValue(gravacao);
    montar();
    fireEvent.click(microfone());
    await esvaziar();

    act(() => vi.advanceTimersByTime(3_300));
    expect(screen.getByText("Não estou ouvindo nada, confira o microfone")).toBeInTheDocument();
  });

  it("desmontar no meio da gravação solta o microfone e para os timers", async () => {
    const gravacao = gravacaoFalsa();
    falso.comecar.mockResolvedValue(gravacao);
    const { unmount } = montar();
    fireEvent.click(microfone());
    await esvaziar();

    unmount();
    expect(gravacao.descartar).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("com chave, remontar no meio da gravação (tela cheia) segue a mesma gravação, o cronômetro e a onda", async () => {
    const gravacao = gravacaoFalsa();
    const audio = new Float32Array(16_000 * 7).fill(0.3);
    gravacao.parar.mockResolvedValue(audio);
    falso.comecar.mockResolvedValue(gravacao);
    falso.transcrever.mockResolvedValue("a fala inteira");
    const chave = `teste-remontar:${Date.now()}`;
    const montarComChave = (aoTranscrever = vi.fn()) =>
      render(
        <div className="prompt-do-terminal">
          <textarea aria-label="Mensagem" />
          <BotaoDeDitado destino="a mensagem" aoTranscrever={aoTranscrever} chave={chave} />
        </div>,
      );

    const primeiro = montarComChave();
    fireEvent.click(microfone());
    await esvaziar();
    act(() => vi.advanceTimersByTime(4_100));
    expect(screen.getByTestId("cronometro-do-ditado")).toHaveTextContent("00:04");
    primeiro.unmount();
    expect(gravacao.descartar).not.toHaveBeenCalled();

    const aoTranscrever = vi.fn();
    montarComChave(aoTranscrever);
    expect(falso.comecar).toHaveBeenCalledTimes(1);
    // O tempo já decorrido e a onda já desenhada aparecem logo, sem voltar a zero.
    expect(screen.getByTestId("cronometro-do-ditado")).toHaveTextContent("00:04");
    const ultimaBarra = [...screen.getByTestId("onda-do-ditado").children].at(-1) as HTMLElement;
    expect(ultimaBarra.style.transform).toBe("scaleY(0.400)");
    act(() => vi.advanceTimersByTime(2_000));
    expect(screen.getByTestId("cronometro-do-ditado")).toHaveTextContent("00:06");

    fireEvent.click(screen.getByRole("button", { name: "Concluir" }));
    await esvaziar();
    await esvaziar();
    expect(gravacao.parar).toHaveBeenCalledTimes(1);
    expect(falso.transcrever).toHaveBeenCalledTimes(1);
    expect(falso.transcrever.mock.calls[0]?.[0]).toEqual(audio);
    expect(aoTranscrever).toHaveBeenCalledWith("a fala inteira");
    expect(falso.comecar).toHaveBeenCalledTimes(1);
  });
});
