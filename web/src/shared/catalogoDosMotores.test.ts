import { act, renderHook } from "@testing-library/react";

import { api } from "./api/cliente";
import type { DadosDaConfiguracao, SituacaoDoMotor } from "./api/tipos";
import {
  aceitaModelosClaude,
  carregarCatalogoDosMotores,
  descricaoDoMotor,
  ehMotor,
  motoresDoCatalogo,
  nomeCurtoDoMotor,
  registrarMotor,
  registrarMotores,
  restaurarCatalogoDosMotores,
  rotuloDoMotor,
  useMotoresDoCatalogo,
  useRotuloDoMotor,
} from "./catalogoDosMotores";
import { textoDaTrocaDeMotor } from "./estado/aplicarEvento";
import { descreverConfiguracao } from "./formatacao";
import { CONFIGURACAO_PADRAO_DO_ORQUESTRADOR, modeloPadraoDoMotor, nomeDoModeloDoMotor } from "./modelos";
import { resumoDaConfiguracao } from "./resumoDaConfiguracao";

function situacao(motor: string, extras: Partial<SituacaoDoMotor> = {}): SituacaoDoMotor {
  return {
    motor,
    rotulo: motor,
    nomeCurto: motor,
    tipo: "embutido",
    instalado: true,
    versao: null,
    caminho: null,
    logado: true,
    mensagem: null,
    comandoDeLogin: null,
    aceitaModelosClaude: false,
    ...extras,
  };
}

const QWEN = situacao("agente-qwen", { rotulo: "Qwen Code", nomeCurto: "Qwen", tipo: "acp", comandoDeLogin: "qwen" });

describe("catálogo dos motores", () => {
  afterEach(() => {
    restaurarCatalogoDosMotores();
    vi.restoreAllMocks();
  });

  it("antes do servidor valem os embutidos, na ordem; um motor desconhecido aparece pelo id", () => {
    expect(motoresDoCatalogo().map((item) => item.motor)).toEqual(["claude-code", "codex", "copilot", "antigravity"]);
    expect(rotuloDoMotor("antigravity")).toBe("Antigravity CLI");
    expect(nomeCurtoDoMotor("claude-code")).toBe("Claude");
    expect(rotuloDoMotor("agente-qwen")).toBe("agente-qwen");
    expect(aceitaModelosClaude("claude-code")).toBe(true);
    expect(aceitaModelosClaude("codex")).toBe(false);
    expect(aceitaModelosClaude("agente-qwen")).toBe(false);
  });

  it("registra a lista do servidor: embutidos primeiro (sempre), depois os cadastrados na ordem do servidor", () => {
    registrarMotores([situacao("claude-code", { rotulo: "Claude Code", aceitaModelosClaude: true }), QWEN, situacao("codex", { rotulo: "Codex" })]);

    expect(motoresDoCatalogo().map((item) => item.motor)).toEqual(["claude-code", "codex", "copilot", "antigravity", "agente-qwen"]);
    expect(rotuloDoMotor("agente-qwen")).toBe("Qwen Code");
    expect(nomeCurtoDoMotor("agente-qwen")).toBe("Qwen");
    expect(descricaoDoMotor("agente-qwen")?.tipo).toBe("acp");
    // O Antigravity não veio na lista: fica o que a tela já sabia dele.
    expect(rotuloDoMotor("antigravity")).toBe("Antigravity CLI");
  });

  it("um servidor antigo (sem nome curto, tipo nem aceitaModelosClaude) cai nos valores do embutido", () => {
    registrarMotores([
      { motor: "claude-code", rotulo: "Claude Code", instalado: true, versao: null, caminho: null, logado: true, mensagem: null },
      { motor: "goose", rotulo: "Goose", instalado: true, versao: null, caminho: null, logado: null, mensagem: null },
      { rotulo: "sem id" },
      null,
    ]);

    expect(descricaoDoMotor("claude-code")).toMatchObject({ nomeCurto: "Claude", tipo: "embutido", aceitaModelosClaude: true });
    expect(descricaoDoMotor("goose")).toMatchObject({ rotulo: "Goose", nomeCurto: "Goose", tipo: "acp", aceitaModelosClaude: false });
    expect(motoresDoCatalogo()).toHaveLength(5);
  });

  it("um motor testado de novo troca o que se sabia dele; um agente removido some na próxima lista", () => {
    registrarMotores([QWEN]);
    registrarMotor({ ...QWEN, rotulo: "Qwen Code 2" });
    expect(rotuloDoMotor("agente-qwen")).toBe("Qwen Code 2");

    registrarMotores([situacao("claude-code")]);
    expect(descricaoDoMotor("agente-qwen")).toBeNull();
  });

  it("carrega de GET /api/motores e, com erro, fica com o que já sabia", async () => {
    vi.spyOn(api, "listarMotores").mockResolvedValueOnce([QWEN]).mockRejectedValueOnce(new Error("fora do ar"));

    await carregarCatalogoDosMotores();
    expect(rotuloDoMotor("agente-qwen")).toBe("Qwen Code");

    await carregarCatalogoDosMotores();
    expect(rotuloDoMotor("agente-qwen")).toBe("Qwen Code");
  });

  it("os ganchos acompanham o catálogo: o nome de um agente chega depois e a tela troca", () => {
    const { result } = renderHook(() => ({ lista: useMotoresDoCatalogo(), rotulo: useRotuloDoMotor("agente-qwen"), curto: useRotuloDoMotor("agente-qwen", true) }));
    expect(result.current.rotulo).toBe("agente-qwen");

    act(() => registrarMotores([QWEN]));

    expect(result.current.rotulo).toBe("Qwen Code");
    expect(result.current.curto).toBe("Qwen");
    expect(result.current.lista.at(-1)?.motor).toBe("agente-qwen");
  });

  it("ehMotor aceita qualquer id não vazio (os agentes têm ids que a tela não conhece)", () => {
    expect(ehMotor("agente-qwen")).toBe(true);
    expect(ehMotor("  ")).toBe(false);
    expect(ehMotor(3)).toBe(false);
  });

  it("os textos da tela usam o nome do agente: troca de motor, resumo e modelo", () => {
    registrarMotores([QWEN]);
    const configuracao: DadosDaConfiguracao = {
      ...CONFIGURACAO_PADRAO_DO_ORQUESTRADOR,
      motorDoOrquestrador: "agente-qwen",
      modeloDoOrquestrador: "padrao",
      ordemDeReserva: ["codex"],
    };

    expect(
      textoDaTrocaDeMotor({ de: "agente-qwen", para: "claude-code", causa: "sobrecarga", em: "2026-11-30T10:00:00Z" }),
    ).toBe("Trocou para Claude Code: Qwen sobrecarregado");
    expect(textoDaTrocaDeMotor({ de: "claude-code", para: "agente-qwen", causa: "limite_de_uso", em: "2026-11-30T10:00:00Z" })).toBe(
      "Trocou para Qwen Code: limite do Claude atingido",
    );
    expect(descreverConfiguracao(configuracao)).toMatch(/^Qwen Code → Sonnet/);
    expect(resumoDaConfiguracao(configuracao)).toContain("Qwen Code com até 3 subagentes");
    expect(modeloPadraoDoMotor("agente-qwen", "orquestrador")).toBe("padrao");
    expect(nomeDoModeloDoMotor("agente-qwen", "qwen3-coder")).toBe("qwen3-coder");
  });
});
