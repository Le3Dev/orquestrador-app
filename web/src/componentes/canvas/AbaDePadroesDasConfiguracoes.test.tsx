import { act, fireEvent, render, screen, within } from "@testing-library/react";

import { api } from "../../shared/api/cliente";
import type { DadosDasPreferencias, SituacaoDoMotor } from "../../shared/api/tipos";
import { restaurarCatalogoDosMotores } from "../../shared/catalogoDosMotores";
import type { AjustesDoAplicativo } from "../../shared/hooks/useAjustesDoAplicativo";
import { esquecerAutorrecuperacao } from "../../shared/hooks/useAutorrecuperacao";
import { AbaDePadroesDasConfiguracoes } from "./AbaDePadroesDasConfiguracoes";

function preferencias(sobrescrever: Partial<DadosDasPreferencias> = {}): DadosDasPreferencias {
  return { instrucoesPadrao: "Responda curto.", subagentesProntos: [], perfisDeInstrucoes: [], motorPadrao: null, ...sobrescrever };
}

function situacao(motor: string, rotulo: string, instalado: boolean, logado: boolean | null): SituacaoDoMotor {
  return {
    motor,
    rotulo,
    nomeCurto: rotulo,
    tipo: motor === "qwen-code" ? "acp" : "embutido",
    instalado,
    versao: null,
    caminho: null,
    logado,
    mensagem: null,
    comandoDeLogin: null,
    aceitaModelosClaude: motor === "claude-code",
  };
}

const MOTORES: SituacaoDoMotor[] = [
  situacao("claude-code", "Claude Code", false, null),
  situacao("codex", "Codex", true, true),
  situacao("copilot", "GitHub Copilot CLI", true, false),
  situacao("antigravity", "Antigravity CLI", true, null),
  situacao("qwen-code", "Qwen Code", true, true),
];

const seletor = () => screen.getByRole("combobox", { name: "Motor padrão dos novos orquestradores" });
const opcoes = () => within(seletor()).getAllByRole("option").map((opcao) => opcao.textContent);
const esperar = () => act(async () => undefined);

describe("AbaDePadroesDasConfiguracoes — motor padrão dos novos", () => {
  beforeEach(() => {
    vi.spyOn(api, "lerPreferencias").mockResolvedValue(preferencias());
    vi.spyOn(api, "listarMotores").mockResolvedValue(MOTORES);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    restaurarCatalogoDosMotores();
  });

  it("oferece o Automático, com o primeiro pronto de hoje, e os motores do catálogo com o estado de cada um", async () => {
    render(<AbaDePadroesDasConfiguracoes />);
    await esperar();

    expect(seletor()).toHaveValue("");
    expect(opcoes()).toEqual([
      // O Claude Code não está instalado: o primeiro pronto é o Codex.
      "Automático (o primeiro pronto: hoje, Codex)",
      "Claude Code (não instalado)",
      "Codex (pronto)",
      "GitHub Copilot CLI (sem login)",
      "Antigravity CLI (instalado)",
      "Qwen Code (pronto)",
    ]);
  });

  it("escolher um motor mostra Salvar, que grava só o motor padrão; Descartar volta ao salvo", async () => {
    const alterar = vi.spyOn(api, "alterarPreferencias").mockResolvedValue(preferencias({ motorPadrao: "qwen-code" }));
    const aoSalvar = vi.fn();
    render(<AbaDePadroesDasConfiguracoes aoSalvar={aoSalvar} />);
    await esperar();

    fireEvent.change(seletor(), { target: { value: "antigravity" } });
    fireEvent.click(screen.getByRole("button", { name: "Descartar" }));
    expect(seletor()).toHaveValue("");

    fireEvent.change(seletor(), { target: { value: "qwen-code" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await esperar();

    expect(alterar).toHaveBeenCalledWith({ motorPadrao: "qwen-code" });
    expect(aoSalvar).toHaveBeenCalledTimes(1);
    expect(seletor()).toHaveValue("qwen-code");
    expect(screen.getByText("Alterações salvas.")).toBeInTheDocument();
  });

  it("voltar ao Automático grava null", async () => {
    vi.mocked(api.lerPreferencias).mockResolvedValue(preferencias({ motorPadrao: "codex" }));
    const alterar = vi.spyOn(api, "alterarPreferencias").mockResolvedValue(preferencias({ motorPadrao: null }));
    render(<AbaDePadroesDasConfiguracoes />);
    await esperar();
    expect(seletor()).toHaveValue("codex");

    fireEvent.change(seletor(), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await esperar();

    expect(alterar).toHaveBeenCalledWith({ motorPadrao: null });
  });

  it("um motor escolhido que não está instalado avisa que, até estar, vale o Automático", async () => {
    vi.mocked(api.lerPreferencias).mockResolvedValue(preferencias({ motorPadrao: "claude-code" }));
    render(<AbaDePadroesDasConfiguracoes />);
    await esperar();

    expect(
      screen.getByText("Claude Code não está instalado: até estar, os novos vão para o Automático (hoje, Codex)."),
    ).toBeInTheDocument();
  });

  it("sem a verificação dos motores, o Automático aparece sem o motor de hoje e os motores sem estado", async () => {
    vi.mocked(api.listarMotores).mockRejectedValue(new Error("sem servidor"));
    render(<AbaDePadroesDasConfiguracoes />);
    await esperar();

    expect(opcoes()).toEqual(["Automático (o primeiro pronto)", "Claude Code", "Codex", "GitHub Copilot CLI", "Antigravity CLI"]);
  });
});

describe("AbaDePadroesDasConfiguracoes — Funcionamento", () => {
  const ajustes = (disponivel: boolean): AjustesDoAplicativo => ({
    disponivel,
    abrir: vi.fn().mockResolvedValue(undefined),
    erro: null,
    descartarErro: vi.fn(),
  });

  beforeEach(() => {
    esquecerAutorrecuperacao();
    vi.spyOn(api, "lerPreferencias").mockResolvedValue(preferencias({ autorrecuperacao: true }));
    vi.spyOn(api, "listarMotores").mockResolvedValue(MOTORES);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    restaurarCatalogoDosMotores();
  });

  it("a Autorrecuperação vem da mesma leitura, com texto curto e o detalhe no (i), e grava na hora", async () => {
    const alterar = vi
      .spyOn(api, "alterarPreferencias")
      .mockImplementation(async (alteracao) => preferencias({ autorrecuperacao: alteracao.autorrecuperacao }));
    render(<AbaDePadroesDasConfiguracoes />);
    await esperar();

    const grupo = screen.getByRole("region", { name: "Funcionamento" });
    const chave = within(grupo).getByRole("switch", { name: "Autorrecuperação" });
    expect(chave).toHaveAttribute("aria-checked", "true");
    expect(within(grupo).getByText("Retoma sozinho quando o Claude trava.")).toBeInTheDocument();
    expect(within(grupo).getByRole("button", { name: "O que é Autorrecuperação" })).toBeInTheDocument();
    expect(api.lerPreferencias).toHaveBeenCalledTimes(1);

    fireEvent.click(chave);
    await esperar();
    expect(alterar).toHaveBeenCalledWith({ autorrecuperacao: false });
    expect(chave).toHaveAttribute("aria-checked", "false");
    // Grava sem a barra de Salvar: os botões dela seguem escondidos.
    expect(screen.getByRole("button", { name: "Salvar" }).parentElement).toHaveAttribute("data-oculto");
  });

  it("se a gravação falhar, volta ao valor anterior e mostra o erro no lugar do texto", async () => {
    vi.spyOn(api, "alterarPreferencias").mockRejectedValue(new Error("Sem conexão."));
    render(<AbaDePadroesDasConfiguracoes />);
    await esperar();

    fireEvent.click(screen.getByRole("switch", { name: "Autorrecuperação" }));
    await esperar();

    expect(screen.getByRole("switch", { name: "Autorrecuperação" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("Sem conexão.")).toHaveClass("cfgapp-erro");
  });

  it("a pasta dos projetos só aparece no app desktop e abre os Ajustes", async () => {
    const { rerender } = render(<AbaDePadroesDasConfiguracoes ajustes={ajustes(false)} />);
    await esperar();
    const nome = "Alterar a pasta dos projetos e o Claude Code";
    expect(screen.queryByRole("button", { name: nome })).not.toBeInTheDocument();

    const doDesktop = ajustes(true);
    rerender(<AbaDePadroesDasConfiguracoes ajustes={doDesktop} />);
    fireEvent.click(screen.getByRole("button", { name: nome }));
    expect(doDesktop.abrir).toHaveBeenCalledTimes(1);
  });

  it("não exibe a nota do topo nem o aviso de quem já existe", async () => {
    render(<AbaDePadroesDasConfiguracoes />);
    await esperar();
    expect(screen.queryByText(/Valem para todo orquestrador/)).toBeNull();
    expect(screen.queryByText(/Quem já existe não muda/)).toBeNull();
  });
});
