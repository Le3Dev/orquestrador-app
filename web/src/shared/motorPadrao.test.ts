import { api } from "./api/cliente";
import { CONFIGURACAO_PADRAO_DO_ORQUESTRADOR } from "./modelos";
import { lembrarMotorInicial, motorInicialConhecido } from "./motorInicial";
import { comMotorInicial, configuracaoInicialNoMotor, motorAutomatico, motorPadraoEfetivo } from "./motorPadrao";

const pronto = (motor: string) => ({ motor, instalado: true, logado: true });
const semLogin = (motor: string) => ({ motor, instalado: true, logado: false });
const ausente = (motor: string) => ({ motor, instalado: false, logado: null });

describe("motor padrão dos novos (a regra do servidor, ADR-55)", () => {
  it("Automático: o primeiro instalado e logado (ou com login desconhecido); sem nenhum, o Claude Code", () => {
    expect(motorAutomatico([ausente("claude-code"), semLogin("codex"), pronto("copilot")])).toBe("copilot");
    expect(motorAutomatico([ausente("claude-code"), { motor: "antigravity", instalado: true, logado: null }])).toBe("antigravity");
    expect(motorAutomatico([ausente("claude-code")])).toBe("claude-code");
    expect(motorAutomatico(null)).toBe("claude-code");
  });

  it("efetivo: a preferência instalada; senão o Automático; sem a lista, a preferência", () => {
    const lista = [ausente("claude-code"), pronto("codex"), ausente("antigravity")];
    expect(motorPadraoEfetivo("codex", lista)).toBe("codex");
    expect(motorPadraoEfetivo("antigravity", lista)).toBe("codex");
    expect(motorPadraoEfetivo(null, lista)).toBe("codex");
    expect(motorPadraoEfetivo("antigravity", null)).toBe("antigravity");
    expect(motorPadraoEfetivo(null, null)).toBe("claude-code");
  });

  it("sem preferência, vale o motor inicial do ambiente (se instalado); a preferência vence o inicial", () => {
    const lista = [pronto("claude-code"), pronto("codex"), ausente("antigravity")];
    expect(motorPadraoEfetivo(null, lista, "codex")).toBe("codex");
    expect(motorPadraoEfetivo("claude-code", lista, "codex")).toBe("claude-code");
    expect(motorPadraoEfetivo(null, lista, "antigravity")).toBe("claude-code");
    expect(motorPadraoEfetivo(null, null, "codex")).toBe("codex");
  });

  it("o motor inicial que o servidor manda em GET /preferencias passa a valer na tela", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ instrucoesPadrao: "", subagentesProntos: [], motorPadrao: null, motorInicial: "codex" }), {
        status: 200,
      }),
    );
    try {
      const preferencias = await api.lerPreferencias();
      expect(preferencias.motorPadrao).toBeNull();
      expect(motorInicialConhecido()).toBe("codex");
      expect(motorPadraoEfetivo(preferencias.motorPadrao ?? null, [pronto("claude-code"), pronto("codex")])).toBe("codex");
    } finally {
      lembrarMotorInicial(null);
      vi.restoreAllMocks();
    }
  });

  it("a configuração inicial no motor: os dois papéis nele; no Claude Code, a de sempre", () => {
    expect(configuracaoInicialNoMotor("claude-code")).toEqual(CONFIGURACAO_PADRAO_DO_ORQUESTRADOR);
    expect(configuracaoInicialNoMotor("codex")).toMatchObject({
      motorDoOrquestrador: "codex",
      modeloDoOrquestrador: "padrao",
      motorDosSubagentes: "codex",
      modeloDosSubagentes: "padrao",
      ordemDeReserva: [],
    });
  });

  it("troca só os motores ainda não mexidos e guarda o resto do que o usuário escolheu", () => {
    const anterior = CONFIGURACAO_PADRAO_DO_ORQUESTRADOR;
    const nova = configuracaoInicialNoMotor("codex");
    const comPermissao = { ...anterior, nivelDePermissao: "edicao" as const };

    expect(comMotorInicial(comPermissao, anterior, nova)).toMatchObject({ motorDoOrquestrador: "codex", nivelDePermissao: "edicao" });
    const mexido = { ...anterior, motorDosSubagentes: "antigravity", modeloDosSubagentes: "padrao" };
    expect(comMotorInicial(mexido, anterior, nova)).toBe(mexido);
  });
});
