import {
  aoProgredirInstalacao,
  entrarNoMotor,
  ErroDosMotoresDoComputador,
  instalarMotor,
  motoresDoComputadorDisponiveis,
  situacaoDoMotor,
} from "./motoresDoComputador";

type Janela = { electron?: unknown };

function ligarPonte(ponte: Record<string, unknown>) {
  (window as unknown as Janela).electron = { desktop: true, motoresDoComputador: ponte };
}

describe("motoresDoComputador", () => {
  afterEach(() => {
    delete (window as unknown as Janela).electron;
  });

  it("fora do app desktop fica indisponível", async () => {
    expect(motoresDoComputadorDisponiveis()).toBe(false);
    await expect(situacaoDoMotor("codex")).rejects.toMatchObject({ codigo: "indisponivel" });
    expect(aoProgredirInstalacao(() => undefined)).toBeTypeOf("function");
  });

  it("devolve a situação sem o caminho", async () => {
    ligarPonte({ situacao: vi.fn().mockResolvedValue({ ok: true, instalado: true, logado: false, versao: "1.0.0", caminho: "C:\\x" }) });
    expect(await situacaoDoMotor("claude")).toEqual({ instalado: true, logado: false, versao: "1.0.0" });
  });

  it("transforma a resposta de erro do app num erro com código", async () => {
    ligarPonte({
      instalar: vi.fn().mockResolvedValue({ ok: false, codigo: "falha-ao-instalar", mensagem: "Sem internet." }),
      entrar: vi.fn().mockResolvedValue({ ok: false, codigo: "algo-novo", mensagem: "Estranho." }),
    });
    const falha = await instalarMotor("codex").catch((erro: unknown) => erro);
    expect(falha).toBeInstanceOf(ErroDosMotoresDoComputador);
    expect(falha).toMatchObject({ codigo: "falha-ao-instalar", message: "Sem internet." });
    await expect(entrarNoMotor("codex")).rejects.toMatchObject({ codigo: "erro", message: "Estranho." });
  });

  it("repassa só as etapas da instalação", () => {
    let ouvinte: ((p: { motor: string; etapa: string; porcentagem?: number; endereco?: string }) => void) | null = null;
    const cancelar = vi.fn();
    ligarPonte({
      aoProgredir: (callback: typeof ouvinte) => {
        ouvinte = callback;
        return cancelar;
      },
    });
    const recebidos: unknown[] = [];
    const parar = aoProgredirInstalacao((p) => recebidos.push(p));
    ouvinte!({ motor: "codex", etapa: "Baixando…", porcentagem: 40 });
    ouvinte!({ motor: "codex", etapa: "Abrimos o navegador", endereco: "https://auth.openai.com/x" });
    expect(recebidos).toEqual([{ etapa: "Baixando…", porcentagem: 40 }]);
    parar();
    expect(cancelar).toHaveBeenCalled();
  });
});
