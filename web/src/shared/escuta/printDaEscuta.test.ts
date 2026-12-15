import {
  AntecipadorDoPrint,
  LIMITE_DO_PRINT_DA_ESCUTA_MS,
  VALIDADE_DO_PRINT_ANTECIPADO_MS,
} from "./printDaEscuta";

describe("AntecipadorDoPrint", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Um print que só chega quando o teste manda. */
  function printManual() {
    const pendentes: { resolver: (valor: string) => void; rejeitar: (erro: Error) => void }[] = [];
    const capturar = vi.fn(
      () =>
        new Promise<string>((resolver, rejeitar) => {
          pendentes.push({ resolver, rejeitar });
        }),
    );
    return { capturar, pendentes };
  }

  it("o print antecipado e ainda fresco é o do envio: uma captura só", async () => {
    const capturar = vi.fn(async () => "print-1");
    const antecipador = new AntecipadorDoPrint(capturar);

    antecipador.antecipar();
    antecipador.antecipar(); // já há um fresco: não pede outro
    await expect(antecipador.obter()).resolves.toBe("print-1");
    expect(capturar).toHaveBeenCalledTimes(1);
  });

  it("o antecipado é consumido no envio: o próximo envio pede outro print", async () => {
    let numero = 0;
    const capturar = vi.fn(async () => `print-${++numero}`);
    const antecipador = new AntecipadorDoPrint(capturar);

    antecipador.antecipar();
    await expect(antecipador.obter()).resolves.toBe("print-1");
    await expect(antecipador.obter()).resolves.toBe("print-2");
  });

  it("antecipado velho demais não vale: o envio pede um novo", async () => {
    let numero = 0;
    const capturar = vi.fn(async () => `print-${++numero}`);
    const antecipador = new AntecipadorDoPrint(capturar);

    antecipador.antecipar();
    vi.setSystemTime(1_000_000 + VALIDADE_DO_PRINT_ANTECIPADO_MS + 1);
    await expect(antecipador.obter()).resolves.toBe("print-2");
    expect(capturar).toHaveBeenCalledTimes(2);
  });

  it("print que não chega no limite: o envio segue sem ele (null)", async () => {
    const { capturar } = printManual();
    const antecipador = new AntecipadorDoPrint(capturar);

    const envio = antecipador.obter();
    await vi.advanceTimersByTimeAsync(LIMITE_DO_PRINT_DA_ESCUTA_MS - 1);
    let resolvido = false;
    void envio.then(() => {
      resolvido = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(resolvido).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await expect(envio).resolves.toBeNull();
  });

  it("o tempo do antecipado conta: começado antes, ele chega dentro do limite do envio", async () => {
    const { capturar, pendentes } = printManual();
    const antecipador = new AntecipadorDoPrint(capturar);

    antecipador.antecipar();
    await vi.advanceTimersByTimeAsync(1_000);
    const envio = antecipador.obter();
    pendentes[0]?.resolver("print-antecipado");
    await expect(envio).resolves.toBe("print-antecipado");
  });

  it("falha na captura rejeita o envio com o erro; antecipado que falha sem uso não vira rejeição solta", async () => {
    const erro = new Error("sem permissão de tela");
    const antecipador = new AntecipadorDoPrint(vi.fn(() => Promise.reject(erro)));
    await expect(antecipador.obter()).rejects.toBe(erro);

    const outro = new AntecipadorDoPrint(vi.fn(() => Promise.reject(erro)));
    outro.antecipar();
    await vi.advanceTimersByTimeAsync(0);
  });

  it("captura que lança na hora também rejeita o envio", async () => {
    const antecipador = new AntecipadorDoPrint<string>(() => {
      throw new Error("ponte fechada");
    });
    await expect(antecipador.obter()).rejects.toThrow("ponte fechada");
  });
});
