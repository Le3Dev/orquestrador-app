/** Um AudioContext de mentira: conta os tons (osciladores) criados e guarda o tipo e a frequência de cada um. */
function instalarAudioFalso(): { tons: { forma: string; frequencia: number }[] } {
  const tons: { forma: string; frequencia: number }[] = [];
  const parametro = () => ({ value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() });
  class AudioFalso {
    state = "running";
    currentTime = 0;
    destination = {};
    createOscillator() {
      const oscilador = {
        type: "sine",
        frequency: parametro(),
        connect: (destino: unknown) => destino,
        start: vi.fn(),
        stop: () => tons.push({ forma: oscilador.type, frequencia: oscilador.frequency.value }),
      };
      return oscilador;
    }
    createGain() {
      return { gain: parametro(), connect: (destino: unknown) => destino };
    }
  }
  vi.stubGlobal("AudioContext", AudioFalso);
  return { tons };
}

describe("somDaPergunta", () => {
  let agora = 10_000;

  beforeEach(() => {
    vi.resetModules();
    agora = 10_000;
    vi.spyOn(performance, "now").mockImplementation(() => agora);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("cada aviso toca os tons dele: pergunta subindo, término em acorde, erro descendo", async () => {
    const { tons } = instalarAudioFalso();
    const som = await import("./somDaPergunta");

    som.tocarSomDaPergunta();
    agora += 1000;
    som.tocarSomDoTermino();
    agora += 1000;
    som.tocarSomDoErro();

    expect(tons).toEqual([
      { forma: "sine", frequencia: 660 },
      { forma: "sine", frequencia: 880 },
      { forma: "sine", frequencia: 523.25 },
      { forma: "sine", frequencia: 659.25 },
      { forma: "sine", frequencia: 783.99 },
      { forma: "triangle", frequencia: 440 },
      { forma: "triangle", frequencia: 330 },
    ]);
  });

  it("dois avisos a menos de 1 s: só o primeiro toca (vários Orquestradores terminando juntos)", async () => {
    const { tons } = instalarAudioFalso();
    const som = await import("./somDaPergunta");

    som.tocarSomDoTermino();
    agora += 400;
    som.tocarSomDoErro();
    som.tocarSomDaPergunta();
    expect(tons).toHaveLength(3);

    agora += som.INTERVALO_MINIMO_ENTRE_SONS_MS;
    som.tocarSomDoErro();
    expect(tons).toHaveLength(5);
  });
});
