import { act, renderHook } from "@testing-library/react";

import type { Gravacao } from "./gravacao";
import { useDitado } from "./useDitado";

/** Microfone e motor falsos: o teste decide quando a gravação e a transcrição terminam. */
const falso = vi.hoisted(() => ({
  comecar: vi.fn(),
  transcrever: vi.fn(),
}));
vi.mock("./gravacao", async (importar) => ({
  ...(await importar<typeof import("./gravacao")>()),
  comecarGravacao: falso.comecar,
}));
vi.mock("./motor", () => ({
  motorDeTranscricao: {
    aoBaixar: () => () => undefined,
    transcrever: (audio: Float32Array) => (falso.transcrever(audio) as Promise<string>).then((texto) => ({ texto })),
  },
}));

function gravacaoFalsa(audio = new Float32Array(16_000 * 3).fill(0.5)) {
  return {
    nivel: vi.fn(() => 0.4),
    parar: vi.fn(() => Promise.resolve(audio)),
    descartar: vi.fn(),
  } satisfies Gravacao;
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
    for (let i = 0; i < 20; i++) await Promise.resolve();
  });
}

let contador = 0;
/** Uma chave nova por teste: as sessões com chave vivem no módulo. */
const chaveNova = () => `teste:${++contador}`;

describe("useDitado", () => {
  beforeEach(() => {
    falso.comecar.mockReset();
    falso.transcrever.mockReset();
  });

  it("com chave, remontar durante a gravação não para de gravar e o texto chega ao campo novo", async () => {
    const gravacao = gravacaoFalsa();
    falso.comecar.mockResolvedValue(gravacao);
    falso.transcrever.mockResolvedValue("falado na tela cheia");
    const chave = chaveNova();
    const antigo = vi.fn();
    const primeiro = renderHook(() => useDitado(antigo, chave));
    act(() => primeiro.result.current.alternar());
    await esvaziar();
    expect(primeiro.result.current.fase).toBe("gravando");

    primeiro.unmount();
    expect(gravacao.descartar).not.toHaveBeenCalled();

    const novo = vi.fn();
    const segundo = renderHook(() => useDitado(novo, chave));
    expect(segundo.result.current.fase).toBe("gravando");
    act(() => segundo.result.current.alternar());
    await esvaziar();
    expect(novo).toHaveBeenCalledWith("falado na tela cheia");
    expect(antigo).not.toHaveBeenCalled();
    expect(segundo.result.current.fase).toBe("parado");
  });

  it("com chave, o início da gravação e a onda ficam na sessão: remontar não começa outra gravação", async () => {
    falso.comecar.mockResolvedValue(gravacaoFalsa());
    const chave = chaveNova();
    const primeiro = renderHook(() => useDitado(vi.fn(), chave));
    act(() => primeiro.result.current.alternar());
    await esvaziar();
    const inicio = primeiro.result.current.gravandoDesde;
    expect(inicio).not.toBeNull();
    primeiro.result.current.onda.historico.push(0.7);
    primeiro.unmount();

    const segundo = renderHook(() => useDitado(vi.fn(), chave));
    expect(falso.comecar).toHaveBeenCalledTimes(1);
    expect(segundo.result.current.fase).toBe("gravando");
    expect(segundo.result.current.gravandoDesde).toBe(inicio);
    expect(segundo.result.current.onda.historico).toEqual([0.7]);
    expect(segundo.result.current.lerNivel()).toBe(0.4);
    act(() => segundo.result.current.descartar());
    expect(segundo.result.current.gravandoDesde).toBeNull();
  });

  it("com chave, o texto que termina sem campo montado fica pendente e entra no próximo campo", async () => {
    falso.comecar.mockResolvedValue(gravacaoFalsa());
    const transcricao = resolvivel<string>();
    falso.transcrever.mockReturnValue(transcricao.promessa);
    const chave = chaveNova();
    const antigo = vi.fn();
    const primeiro = renderHook(() => useDitado(antigo, chave));
    act(() => primeiro.result.current.alternar());
    await esvaziar();
    act(() => primeiro.result.current.alternar());
    await esvaziar();
    expect(primeiro.result.current.fase).toBe("transcrevendo");

    primeiro.unmount();
    transcricao.resolver("chegou depois");
    await esvaziar();
    expect(antigo).not.toHaveBeenCalled();

    const novo = vi.fn();
    const segundo = renderHook(() => useDitado(novo, chave));
    expect(novo).toHaveBeenCalledWith("chegou depois");
    expect(segundo.result.current.fase).toBe("parado");
  });

  it("falha na transcrição guarda o áudio original; transcrever de novo usa o mesmo áudio", async () => {
    const audio = new Float32Array(16_000 * 3).fill(0.25);
    falso.comecar.mockResolvedValue(gravacaoFalsa(audio));
    falso.transcrever.mockRejectedValueOnce(new Error("motor caiu")).mockResolvedValueOnce("recuperado");
    const aoTranscrever = vi.fn();
    const chave = chaveNova();
    const { result } = renderHook(() => useDitado(aoTranscrever, chave));
    act(() => result.current.alternar());
    await esvaziar();
    act(() => result.current.alternar());
    await esvaziar();
    expect(result.current.erro).not.toBeNull();
    expect(result.current.temAudioGuardado).toBe(true);
    // O motor recebe uma cópia (a reserva transfere o buffer); o original segue intacto.
    expect(falso.transcrever.mock.calls[0]?.[0]).not.toBe(audio);

    act(() => result.current.transcreverDeNovo());
    await esvaziar();
    expect(falso.transcrever.mock.calls[1]?.[0]).toEqual(audio);
    expect(aoTranscrever).toHaveBeenCalledWith("recuperado");
    expect(result.current.erro).toBeNull();
    expect(result.current.temAudioGuardado).toBe(false);
  });

  it("fechar o aviso descarta o áudio guardado", async () => {
    falso.comecar.mockResolvedValue(gravacaoFalsa());
    falso.transcrever.mockRejectedValue(new Error("motor caiu"));
    const chave = chaveNova();
    const aoTranscrever = vi.fn();
    const { result } = renderHook(() => useDitado(aoTranscrever, chave));
    act(() => result.current.alternar());
    await esvaziar();
    act(() => result.current.alternar());
    await esvaziar();
    expect(result.current.temAudioGuardado).toBe(true);

    act(() => result.current.fecharErro());
    expect(result.current.erro).toBeNull();
    expect(result.current.temAudioGuardado).toBe(false);
    act(() => result.current.transcreverDeNovo());
    expect(falso.transcrever).toHaveBeenCalledTimes(1);
  });

  it("sem chave, desmontar durante a gravação descarta e nada é entregue", async () => {
    const gravacao = gravacaoFalsa();
    falso.comecar.mockResolvedValue(gravacao);
    const aoTranscrever = vi.fn();
    const { result, unmount } = renderHook(() => useDitado(aoTranscrever));
    act(() => result.current.alternar());
    await esvaziar();

    unmount();
    expect(gravacao.descartar).toHaveBeenCalledTimes(1);
    expect(falso.transcrever).not.toHaveBeenCalled();
    expect(aoTranscrever).not.toHaveBeenCalled();
  });

  it("sem chave, desmontar durante a transcrição joga o texto fora", async () => {
    falso.comecar.mockResolvedValue(gravacaoFalsa());
    const transcricao = resolvivel<string>();
    falso.transcrever.mockReturnValue(transcricao.promessa);
    const aoTranscrever = vi.fn();
    const { result, unmount } = renderHook(() => useDitado(aoTranscrever));
    act(() => result.current.alternar());
    await esvaziar();
    act(() => result.current.alternar());
    await esvaziar();

    unmount();
    transcricao.resolver("ninguém ouve");
    await esvaziar();
    expect(aoTranscrever).not.toHaveBeenCalled();
  });
});
