import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { api } from "../../shared/api/cliente";
import type { DadosDoSubagentePronto } from "../../shared/api/tipos";
import { MOTORES_EMBUTIDOS, registrarMotores, restaurarCatalogoDosMotores } from "../../shared/catalogoDosMotores";
import { modelosDoCli } from "../../shared/modelos";
import { PainelDeSubagentes } from "./PainelDeSubagentes";

describe("PainelDeSubagentes", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const revisor: DadosDoSubagentePronto = {
    nome: "revisor",
    descricao: "Revisa código.",
    prompt: "Aponte bugs.",
    modelo: "sonnet",
  };
  const testador: DadosDoSubagentePronto = {
    nome: "testador",
    descricao: "Escreve testes.",
    prompt: "Rode npm test.",
    modelo: "herdar",
  };

  async function abrir(subagentesProntos: DadosDoSubagentePronto[] = [revisor, testador]) {
    vi.spyOn(api, "lerPreferencias").mockResolvedValue({ instrucoesPadrao: "Use pt-BR.", subagentesProntos });
    const aoFechar = vi.fn();
    const aoSalvar = vi.fn();
    render(<PainelDeSubagentes aoFechar={aoFechar} aoSalvar={aoSalvar} />);
    await screen.findByRole("heading", { name: "Subagentes prontos" });
    await waitFor(() => expect(screen.queryByText("carregando…")).not.toBeInTheDocument());
    return { aoFechar, aoSalvar };
  }

  const lista = () => screen.getByRole("list", { name: "Lista de subagentes" });
  const item = (nome: string | RegExp) => within(lista()).getByRole("button", { name: nome });
  const campo = (rotulo: string) => screen.getByRole("textbox", { name: rotulo });
  const salvar = () => screen.getByRole("button", { name: "Salvar" });

  it("lista os salvos, abre o primeiro e troca o escolhido ao clicar", async () => {
    await abrir();

    expect(within(lista()).getAllByRole("button")).toHaveLength(2);
    expect(item(/revisor/)).toHaveAttribute("aria-pressed", "true");
    expect(item(/revisor/)).toHaveTextContent("sonnet");
    expect(campo("Nome")).toHaveValue("revisor");
    expect(screen.getByRole("combobox", { name: "Modelo" })).toHaveValue("sonnet");

    fireEvent.click(item(/testador/));

    expect(item(/testador/)).toHaveAttribute("aria-pressed", "true");
    expect(item(/revisor/)).toHaveAttribute("aria-pressed", "false");
    expect(campo("Nome")).toHaveValue("testador");
    expect(campo("Quando usar")).toHaveValue("Escreve testes.");
    expect(salvar()).toBeDisabled();
  });

  it("oferece Fable entre os modelos do Claude e o chip mostra o modelo, com o texto todo no title", async () => {
    await abrir([{ ...revisor, modelo: "fable" }, { ...testador, motor: "codex", modelo: "gpt-6.2-sol" }]);

    const modelo = screen.getByRole("combobox", { name: "Modelo" });
    expect(within(modelo).getAllByRole("option").map((opcao) => opcao.textContent)).toEqual([
      "Herdar do orquestrador",
      "Fable",
      "Opus",
      "Sonnet",
      "Haiku",
    ]);
    expect(modelo).toHaveValue("fable");
    expect(within(item(/revisor/)).getByText("fable")).toHaveAttribute("title", "fable");
    const chipLongo = within(item(/testador/)).getByText("Codex · GPT-6.2 Sol");
    expect(chipLongo).toHaveClass("chip-de-modelo");
    expect(chipLongo).toHaveAttribute("title", "Codex · GPT-6.2 Sol");
  });

  it("o interruptor desliga o subagente: cartão apagado, selo Desativado, aviso de cancelamento e salva ativo false", async () => {
    const alterar = vi
      .spyOn(api, "alterarPreferencias")
      .mockResolvedValue({ instrucoesPadrao: "Use pt-BR.", subagentesProntos: [] });
    const { aoFechar } = await abrir();
    const interruptor = within(lista()).getByRole("switch", { name: "Desativar revisor" });

    expect(interruptor).toHaveAttribute("aria-checked", "true");
    expect(salvar()).toBeDisabled();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    fireEvent.click(interruptor);

    expect(interruptor).toHaveAttribute("aria-checked", "false");
    expect(interruptor).toHaveAccessibleName("Ativar revisor");
    expect(item(/revisor/)).toHaveClass("item-subagente-desativado");
    expect(item(/revisor/)).toHaveTextContent("Desativado");
    expect(item(/revisor/)).not.toHaveTextContent("sonnet");
    expect(screen.getByRole("status")).toHaveTextContent("Ao salvar, o que o revisor estiver rodando agora será cancelado.");

    fireEvent.click(within(lista()).getByRole("switch", { name: "Desativar testador" }));
    expect(screen.getByRole("status")).toHaveTextContent("o que o revisor e o testador estiverem rodando");

    fireEvent.click(salvar());
    await waitFor(() => expect(aoFechar).toHaveBeenCalled());
    expect(alterar).toHaveBeenCalledWith({
      subagentesProntos: [
        { ...revisor, ativo: false },
        { ...testador, ativo: false },
      ],
    });
  });

  it("um desligado salvo abre desligado, sem aviso, e religar salva ativo true", async () => {
    const alterar = vi
      .spyOn(api, "alterarPreferencias")
      .mockResolvedValue({ instrucoesPadrao: "Use pt-BR.", subagentesProntos: [] });
    await abrir([{ ...revisor, ativo: false }, testador]);
    const interruptor = within(lista()).getByRole("switch", { name: "Ativar revisor" });

    expect(interruptor).toHaveAttribute("aria-checked", "false");
    expect(item(/revisor/)).toHaveTextContent("Desativado");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(salvar()).toBeDisabled();

    fireEvent.click(interruptor);
    fireEvent.click(salvar());

    await waitFor(() =>
      expect(alterar).toHaveBeenCalledWith({
        subagentesProntos: [
          { ...revisor, ativo: true },
          { ...testador, ativo: true },
        ],
      }),
    );
  });

  it("cada campo tem a sua dica", async () => {
    await abrir();

    for (const rotulo of ["Nome", "Motor", "Modelo", "Quando usar", "Prompt"]) {
      expect(screen.getByRole("button", { name: `O que é ${rotulo}` })).toBeInTheDocument();
    }
  });

  describe("motor", () => {
    const motor = () => screen.getByRole("combobox", { name: "Motor" });
    const modelo = () => screen.getByRole("combobox", { name: "Modelo" });
    const opcoes = (select: HTMLElement) => within(select).getAllByRole("option").map((opcao) => opcao.textContent);

    afterEach(() => {
      cleanup();
      restaurarCatalogoDosMotores();
    });

    it("um subagente antigo, sem motor, herda o motor e mantém os modelos do Claude e o chip de hoje", async () => {
      await abrir();

      expect(motor()).toHaveValue("herdar");
      expect(modelo()).toHaveValue("sonnet");
      expect(item(/revisor/)).toHaveTextContent("sonnet");
      expect(item(/testador/)).toHaveTextContent("herda");
    });

    it("trocar para o Codex mostra os modelos dele, zera o modelo para herdar e salva motor e modelo", async () => {
      const alterar = vi
        .spyOn(api, "alterarPreferencias")
        .mockResolvedValue({ instrucoesPadrao: "Use pt-BR.", subagentesProntos: [] });
      await abrir([revisor]);

      fireEvent.change(motor(), { target: { value: "codex" } });

      expect(modelo()).toHaveValue("herdar");
      expect(item(/revisor/)).toHaveTextContent("Codex · herda");
      expect(opcoes(modelo())).toEqual([
        "Herdar do orquestrador",
        "Padrão do CLI",
        ...modelosDoCli("codex").map((item) => item.nome),
        "Outro modelo…",
      ]);

      fireEvent.change(modelo(), { target: { value: "gpt-6.2-sol" } });
      expect(item(/revisor/)).toHaveTextContent("Codex · GPT-6.2 Sol");
      fireEvent.click(salvar());

      await waitFor(() =>
        expect(alterar).toHaveBeenCalledWith({
          subagentesProntos: [{ ...revisor, motor: "codex", modelo: "gpt-6.2-sol", ativo: true }],
        }),
      );
    });

    it("Outro modelo abre o campo do id, que valida e bloqueia salvar enquanto inválido", async () => {
      await abrir([{ ...revisor, motor: "codex", modelo: "padrao" }]);

      fireEvent.change(modelo(), { target: { value: "__outro__" } });
      const id = screen.getByRole("textbox", { name: "Id do modelo" });
      expect(id).toHaveFocus();
      expect(id).toHaveAttribute("aria-invalid", "true");
      expect(salvar()).toBeDisabled();

      fireEvent.change(id, { target: { value: "gpt/7" } });
      expect(id).toHaveAttribute("aria-invalid", "true");
      fireEvent.change(id, { target: { value: "gpt-7-nova" } });
      expect(id).toHaveAttribute("aria-invalid", "false");
      expect(item(/revisor/)).toHaveTextContent("Codex · gpt-7-nova");
      expect(salvar()).toBeEnabled();
    });

    it("um id salvo fora da lista abre no Outro modelo com o id", async () => {
      await abrir([{ ...revisor, motor: "codex", modelo: "gpt-7-nova" }]);

      expect(modelo()).toHaveValue("__outro__");
      expect(screen.getByRole("textbox", { name: "Id do modelo" })).toHaveValue("gpt-7-nova");
    });

    it("um agente ACP só herda o modelo e explica", async () => {
      registrarMotores([
        ...MOTORES_EMBUTIDOS,
        { motor: "agente-qwen", rotulo: "Qwen Code", nomeCurto: "Qwen", tipo: "acp", aceitaModelosClaude: false },
      ]);
      await abrir([revisor]);

      fireEvent.change(motor(), { target: { value: "agente-qwen" } });

      expect(opcoes(modelo())).toEqual(["Herdar do orquestrador"]);
      expect(modelo()).toBeDisabled();
      expect(screen.getByText("Vale o modelo configurado no agente.")).toBeInTheDocument();
      expect(item(/revisor/)).toHaveTextContent("Qwen · herda");
    });

    it("voltar a herdar o motor volta aos modelos do Claude, com o modelo em herdar", async () => {
      await abrir([{ ...revisor, motor: "antigravity", modelo: "padrao" }]);

      expect(item(/revisor/)).toHaveTextContent("Antigravity · Padrão do CLI");
      fireEvent.change(motor(), { target: { value: "herdar" } });

      expect(modelo()).toHaveValue("herdar");
      expect(opcoes(modelo())).toEqual(["Herdar do orquestrador", "Fable", "Opus", "Sonnet", "Haiku"]);
      expect(item(/revisor/)).toHaveTextContent("herda");

      fireEvent.change(motor(), { target: { value: "claude-code" } });
      expect(opcoes(modelo())).toEqual(["Herdar do orquestrador", "Fable", "Opus", "Sonnet", "Haiku"]);
      fireEvent.change(modelo(), { target: { value: "opus" } });
      expect(item(/revisor/)).toHaveTextContent("Claude · Opus");
    });
  });

  it("cria um novo, normaliza o nome e salva só a lista de subagentes", async () => {
    const alterar = vi
      .spyOn(api, "alterarPreferencias")
      .mockResolvedValue({ instrucoesPadrao: "Use pt-BR.", subagentesProntos: [] });
    const { aoFechar, aoSalvar } = await abrir([revisor]);

    fireEvent.click(screen.getByRole("button", { name: "+ Novo subagente" }));
    expect(item(/sem-nome/)).toHaveAttribute("aria-pressed", "true");
    expect(campo("Nome")).toHaveFocus();
    expect(salvar()).toBeDisabled();

    fireEvent.change(campo("Nome"), { target: { value: "Testador de Ação" } });
    expect(campo("Nome")).toHaveValue("testador-de-acao");
    fireEvent.change(screen.getByRole("combobox", { name: "Modelo" }), { target: { value: "haiku" } });
    fireEvent.change(campo("Quando usar"), { target: { value: "Rodar testes." } });
    fireEvent.change(campo("Prompt"), { target: { value: "Rode npm test." } });
    fireEvent.click(salvar());

    await waitFor(() => expect(aoFechar).toHaveBeenCalled());
    expect(alterar).toHaveBeenCalledWith({
      subagentesProntos: [
        { ...revisor, ativo: true },
        { nome: "testador-de-acao", descricao: "Rodar testes.", prompt: "Rode npm test.", modelo: "haiku", ativo: true },
      ],
    });
    expect(aoSalvar).toHaveBeenCalled();
  });

  it("editar habilita salvar; nome repetido ou campo vazio desabilitam e explicam", async () => {
    await abrir();

    fireEvent.change(campo("Quando usar"), { target: { value: "Revisa o diff." } });
    expect(salvar()).toBeEnabled();

    fireEvent.change(campo("Nome"), { target: { value: "testador" } });
    expect(salvar()).toBeDisabled();
    expect(screen.getByText(/já existe um "testador"/)).toBeInTheDocument();

    fireEvent.change(campo("Nome"), { target: { value: "revisor" } });
    fireEvent.change(campo("Prompt"), { target: { value: "   " } });
    expect(salvar()).toBeDisabled();
    expect(screen.getByText(/escreva o prompt/)).toBeInTheDocument();
  });

  it("remover tira o escolhido e passa para o vizinho; sem nenhum, mostra o estado vazio", async () => {
    await abrir();

    fireEvent.click(screen.getByRole("button", { name: "Remover" }));
    expect(within(lista()).getAllByRole("button")).toHaveLength(1);
    expect(campo("Nome")).toHaveValue("testador");

    fireEvent.click(screen.getByRole("button", { name: "Remover" }));
    expect(screen.getByText("Nenhum subagente pronto")).toBeInTheDocument();
    expect(salvar()).toBeEnabled();
    expect(screen.getByRole("button", { name: "+ Novo subagente" })).toBeEnabled();
  });

  it("sem nenhum salvo, explica e deixa criar", async () => {
    await abrir([]);

    expect(screen.getByText("Nenhum subagente pronto")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "+ Novo subagente" }));
    expect(campo("Nome")).toHaveValue("");
  });

  it("com 30, não deixa criar outro e mostra 30 / 30", async () => {
    await abrir(Array.from({ length: 30 }, (_, i) => ({ ...revisor, nome: `r${i}` })));

    expect(screen.getByRole("button", { name: "+ Novo subagente" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "+ Novo subagente" })).toHaveAccessibleDescription("Limite de 30 atingido.");
    expect(screen.getByText("30 / 30")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Remover" }));
    expect(screen.getByRole("button", { name: "+ Novo subagente" })).toBeEnabled();
    expect(screen.queryByText("Limite de 30 atingido.")).not.toBeInTheDocument();
    expect(screen.getByText("29 / 30")).toBeInTheDocument();
  });

  it("o contador do prompt acompanha o texto e fica vermelho ao passar do limite", async () => {
    await abrir();

    expect(screen.getByText("12 / 4.000")).toHaveClass("text-muted");
    fireEvent.change(campo("Prompt"), { target: { value: "x".repeat(4_001) } });

    expect(screen.getByText("4.001 / 4.000")).toHaveClass("text-error");
    expect(campo("Prompt")).toHaveAttribute("aria-invalid", "true");
    expect(salvar()).toBeDisabled();
  });

  it("Esc e Cancelar fecham sem salvar", async () => {
    const alterar = vi.spyOn(api, "alterarPreferencias");
    const { aoFechar } = await abrir();

    fireEvent.change(campo("Quando usar"), { target: { value: "Outra." } });
    fireEvent.keyDown(campo("Quando usar"), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(aoFechar).toHaveBeenCalledTimes(2);
    expect(alterar).not.toHaveBeenCalled();
  });

  it("Esc de fora do painel, ou já tratado, não fecha nem perde a edição", async () => {
    const { aoFechar } = await abrir();
    const fora = document.createElement("textarea");
    document.body.append(fora);

    fireEvent.change(campo("Quando usar"), { target: { value: "Outra." } });
    fireEvent.keyDown(fora, { key: "Escape" });
    const tratado = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    tratado.preventDefault();
    campo("Quando usar").dispatchEvent(tratado);

    expect(aoFechar).not.toHaveBeenCalled();
    expect(campo("Quando usar")).toHaveValue("Outra.");
    fora.remove();
  });

  it("mostra o erro do servidor e continua aberto", async () => {
    vi.spyOn(api, "alterarPreferencias").mockRejectedValue(new Error('O nome "executor" é reservado; escolha outro.'));
    const { aoFechar } = await abrir();

    fireEvent.change(campo("Nome"), { target: { value: "executor" } });
    fireEvent.click(salvar());

    expect(await screen.findByText(/"executor" é reservado/)).toBeInTheDocument();
    expect(aoFechar).not.toHaveBeenCalled();
  });

  it("sem servidor, mostra o erro da leitura", async () => {
    vi.spyOn(api, "lerPreferencias").mockRejectedValue(new Error("Servidor fora do ar."));
    render(<PainelDeSubagentes aoFechar={vi.fn()} aoSalvar={vi.fn()} />);

    expect(await screen.findByText("Servidor fora do ar.")).toBeInTheDocument();
    expect(salvar()).toBeDisabled();
  });
});
