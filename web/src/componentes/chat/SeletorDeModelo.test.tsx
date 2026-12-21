import { createRef } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { api } from "../../shared/api/cliente";
import type { PreferenciasDoChat } from "../../shared/api/tipos";
import { SeletorDeModelo } from "./SeletorDeModelo";

function renderizar(preferencias: PreferenciasDoChat = { modelo: "opus", esforco: "alto", permitirArtefatosOnline: false }, modeloUsado: string | null = null) {
  const aoAlterar = vi.fn();
  const aoFalhar = vi.fn();
  const campo = createRef<HTMLTextAreaElement>();
  render(
    <>
      <textarea ref={campo} aria-label="campo" />
      <SeletorDeModelo
        preferencias={preferencias}
        modeloUsado={modeloUsado}
        desabilitado={false}
        campo={campo}
        aoAlterar={aoAlterar}
        aoFalhar={aoFalhar}
      />
    </>,
  );
  return { aoAlterar, aoFalhar, campo };
}

function botao() {
  return screen.getByRole("button", { name: /^Modelo:/ });
}

describe("SeletorDeModelo", () => {
  afterEach(() => vi.restoreAllMocks());

  it("mostra modelo, versão e esforço; abre a lista com descrições e o visto no escolhido", () => {
    renderizar();

    expect(botao()).toHaveTextContent("Opus 5.5Alto");
    expect(botao()).toHaveAttribute("aria-haspopup", "menu");
    fireEvent.click(botao());

    const menu = screen.getByRole("menu", { name: "Modelo do chat" });
    const itens = within(menu).getAllByRole("menuitemradio");
    expect(itens.map((item) => item.textContent)).toEqual([
      "Fable 5.2Para seus desafios mais difíceis",
      "Opus 5.5Para trabalhos complexos e tarefas do dia a dia",
      "Sonnet 5.5Mais eficiente para tarefas mais simples",
      "Haiku 5.5Mais rápido para respostas rápidas",
    ]);
    expect(itens[1]).toHaveAttribute("aria-checked", "true");
    expect(itens[1]?.querySelector(".marca-do-item svg")).not.toBeNull();
    expect(itens[0]?.querySelector(".marca-do-item svg")).toBeNull();
    expect(itens[0]).toHaveAttribute("aria-checked", "false");
  });

  it("escolher um modelo chama o PATCH e devolve o foco ao campo", async () => {
    const alterar = vi.spyOn(api, "alterarPreferenciasDoChat").mockResolvedValue({ modelo: "fable", esforco: "alto", permitirArtefatosOnline: false });
    const { aoAlterar, campo } = renderizar();

    fireEvent.click(botao());
    fireEvent.click(screen.getByRole("menuitemradio", { name: /Fable 5\.2/ }));

    expect(alterar).toHaveBeenCalledWith({ modelo: "fable" });
    await waitFor(() => expect(aoAlterar).toHaveBeenCalledWith({ modelo: "fable", esforco: "alto", permitirArtefatosOnline: false }));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(campo.current).toHaveFocus();
  });

  it("o submenu de esforço lista os níveis com o visto e escolher chama o PATCH", async () => {
    const alterar = vi.spyOn(api, "alterarPreferenciasDoChat").mockResolvedValue({ modelo: "opus", esforco: "maximo", permitirArtefatosOnline: false });
    const { aoAlterar } = renderizar();

    fireEvent.click(botao());
    fireEvent.click(screen.getByRole("menuitem", { name: /Esforço/ }));
    const submenu = screen.getByRole("menu", { name: "Esforço" });
    const niveis = within(submenu).getAllByRole("menuitemradio");
    expect(niveis.map((nivel) => nivel.textContent)).toEqual([
      "Padrão",
      "Baixo",
      "Médio",
      "Alto",
      "Extra alto",
      "Máximo",
      "Ultracode",
    ]);
    expect(within(submenu).getByRole("menuitemradio", { name: /Alto/, checked: true })).toHaveTextContent("Alto");
    expect(within(submenu).queryByText(/Ultracode dispara workflows/)).not.toBeInTheDocument();

    fireEvent.click(within(submenu).getByRole("menuitemradio", { name: /Máximo/ }));
    expect(alterar).toHaveBeenCalledWith({ esforco: "maximo" });
    await waitFor(() => expect(aoAlterar).toHaveBeenCalled());
  });

  it("Ultracode é a última opção do esforço e escolher chama o PATCH", async () => {
    const alterar = vi.spyOn(api, "alterarPreferenciasDoChat").mockResolvedValue({ modelo: "opus", esforco: "ultracode", permitirArtefatosOnline: false });
    const { aoAlterar } = renderizar();

    fireEvent.click(botao());
    fireEvent.click(screen.getByRole("menuitem", { name: /Esforço/ }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: /Ultracode/ }));
    expect(alterar).toHaveBeenCalledWith({ esforco: "ultracode" });
    await waitFor(() => expect(aoAlterar).toHaveBeenCalledWith({ modelo: "opus", esforco: "ultracode", permitirArtefatosOnline: false }));
  });

  it("com Ultracode escolhido, o botão mostra o nível e o submenu traz o aviso de custo", () => {
    renderizar({ modelo: "opus", esforco: "ultracode", permitirArtefatosOnline: false });

    expect(botao()).toHaveTextContent("Opus 5.5Ultracode");
    fireEvent.click(botao());
    fireEvent.click(screen.getByRole("menuitem", { name: /Esforço/ }));
    const submenu = screen.getByRole("menu", { name: "Esforço" });
    expect(within(submenu).getByRole("menuitemradio", { name: /Ultracode/, checked: true })).toBeInTheDocument();
    expect(within(submenu).getByText(/Ultracode dispara workflows com vários agentes em paralelo/)).toHaveClass(
      "hint-warning",
    );
  });

  it("o menu traz o interruptor de artefatos online e escolher chama o PATCH só com esse campo", async () => {
    const alterar = vi
      .spyOn(api, "alterarPreferenciasDoChat")
      .mockResolvedValue({ modelo: "opus", esforco: "alto", permitirArtefatosOnline: true });
    const { aoAlterar, campo } = renderizar();

    fireEvent.click(botao());
    const item = screen.getByRole("menuitemcheckbox", { name: /Publicar artefatos no claude\.ai/ });
    expect(item).toHaveAttribute("aria-checked", "false");
    expect(item).toHaveAttribute("title", expect.stringContaining("o conteúdo sai do computador"));
    fireEvent.click(item);

    expect(alterar).toHaveBeenCalledWith({ permitirArtefatosOnline: true });
    await waitFor(() =>
      expect(aoAlterar).toHaveBeenCalledWith({ modelo: "opus", esforco: "alto", permitirArtefatosOnline: true }),
    );
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(campo.current).toHaveFocus();
  });

  it("com a opção ligada, o item vem marcado e desligar chama o PATCH com false", () => {
    const alterar = vi
      .spyOn(api, "alterarPreferenciasDoChat")
      .mockResolvedValue({ modelo: "opus", esforco: "alto", permitirArtefatosOnline: false });
    renderizar({ modelo: "opus", esforco: "alto", permitirArtefatosOnline: true });

    fireEvent.click(botao());
    const item = screen.getByRole("menuitemcheckbox", { name: /Publicar artefatos no claude\.ai/ });
    expect(item).toHaveAttribute("aria-checked", "true");
    fireEvent.click(item);

    expect(alterar).toHaveBeenCalledWith({ permitirArtefatosOnline: false });
  });

  it("Esc e clique fora fecham o menu", () => {
    const { campo } = renderizar();

    fireEvent.click(botao());
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(campo.current).toHaveFocus();

    fireEvent.click(botao());
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("o rótulo usa a versão do modelo da última resposta, se for da mesma família", () => {
    renderizar({ modelo: "opus", esforco: "padrao", permitirArtefatosOnline: false }, "claude-opus-5-6");
    expect(botao()).toHaveTextContent("Opus 5.6Padrão");
  });

  describe("motor do chat", () => {
    function renderizarNoMotor(preferencias: PreferenciasDoChat, motorDoAutomatico?: string) {
      const aoAlterar = vi.fn();
      const campo = createRef<HTMLTextAreaElement>();
      render(
        <>
          <textarea ref={campo} aria-label="campo" />
          <SeletorDeModelo
            preferencias={preferencias}
            modeloUsado={null}
            {...(motorDoAutomatico === undefined ? {} : { motorDoAutomatico })}
            desabilitado={false}
            campo={campo}
            aoAlterar={aoAlterar}
            aoFalhar={vi.fn()}
          />
        </>,
      );
      return { aoAlterar };
    }

    it("o submenu lista o Automático (com o motor de agora) e os motores do catálogo; escolher chama o PATCH", async () => {
      const alterar = vi
        .spyOn(api, "alterarPreferenciasDoChat")
        .mockResolvedValue({ motor: "codex", modelo: "padrao", esforco: "alto", permitirArtefatosOnline: false });
      const { aoAlterar } = renderizarNoMotor({ motor: null, modelo: "opus", esforco: "alto", permitirArtefatosOnline: false });

      fireEvent.click(botao());
      const item = screen.getByRole("menuitem", { name: /Motor/ });
      expect(item).toHaveTextContent("Automático (Claude)");
      fireEvent.click(item);
      const submenu = screen.getByRole("menu", { name: "Motor do chat" });
      const opcoes = within(submenu).getAllByRole("menuitemradio");
      expect(opcoes.map((opcao) => opcao.textContent)).toEqual([
        "AutomáticoO padrão dos novos orquestradores: agora, Claude Code",
        "Claude Code",
        "Codex",
        "GitHub Copilot CLI",
        "Antigravity CLI",
      ]);
      expect(opcoes[0]).toHaveAttribute("aria-checked", "true");

      fireEvent.click(within(submenu).getByRole("menuitemradio", { name: "Codex" }));
      expect(alterar).toHaveBeenCalledWith({ motor: "codex" });
      await waitFor(() => expect(aoAlterar).toHaveBeenCalledWith(expect.objectContaining({ motor: "codex" })));
    });

    it("no Automático com outro motor, mostra o modelo do CLI, sem esforço nem artefatos online", () => {
      renderizarNoMotor({ motor: null, modelo: "opus", esforco: "alto", permitirArtefatosOnline: true }, "codex");

      expect(botao()).toHaveTextContent("Codex · Padrão do CLI");
      expect(botao()).toHaveAccessibleName("Modelo: Codex · Padrão do CLI");
      fireEvent.click(botao());
      const menu = screen.getByRole("menu", { name: "Modelo do chat" });
      expect(within(menu).getByRole("menuitem", { name: /Motor/ })).toHaveTextContent("Automático (Codex)");
      expect(within(menu).getByRole("menuitemradio", { name: /Padrão do CLI/ })).toBeDisabled();
      expect(within(menu).getByText(/Escolha o motor para trocar o modelo/)).toBeInTheDocument();
      expect(within(menu).queryByRole("menuitem", { name: /Esforço/ })).not.toBeInTheDocument();
      expect(within(menu).queryByRole("menuitemcheckbox")).not.toBeInTheDocument();
      expect(within(menu).queryByText(/Opus/)).not.toBeInTheDocument();
    });

    it("num motor escolhido fora do Claude Code, dá para usar o id de um modelo; um do Claude não vale", async () => {
      const alterar = vi
        .spyOn(api, "alterarPreferenciasDoChat")
        .mockResolvedValue({ motor: "codex", modelo: "gpt-5-codex", esforco: "alto", permitirArtefatosOnline: false });
      renderizarNoMotor({ motor: "codex", modelo: "padrao", esforco: "alto", permitirArtefatosOnline: false });

      fireEvent.click(botao());
      expect(screen.getByRole("menuitemradio", { name: /Padrão do CLI/ })).toHaveAttribute("aria-checked", "true");
      const campoDoModelo = screen.getByRole("textbox", { name: "Outro modelo do Codex" });
      const usar = screen.getByRole("button", { name: "Usar" });
      fireEvent.change(campoDoModelo, { target: { value: "opus" } });
      expect(usar).toBeDisabled();
      expect(campoDoModelo).toHaveAttribute("aria-invalid", "true");

      fireEvent.change(campoDoModelo, { target: { value: "gpt-5-codex" } });
      fireEvent.click(usar);
      expect(alterar).toHaveBeenCalledWith({ modelo: "gpt-5-codex" });
      await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    });

    it("com um modelo da lista, o botão mostra o nome dele e voltar ao Automático chama o PATCH com null", () => {
      const alterar = vi
        .spyOn(api, "alterarPreferenciasDoChat")
        .mockResolvedValue({ motor: null, modelo: "sonnet", esforco: "alto", permitirArtefatosOnline: false });
      renderizarNoMotor({ motor: "antigravity", modelo: "padrao", esforco: "alto", permitirArtefatosOnline: false });

      expect(botao()).toHaveTextContent("Antigravity · Padrão do CLI");
      fireEvent.click(botao());
      fireEvent.click(screen.getByRole("menuitem", { name: /Motor/ }));
      fireEvent.click(screen.getByRole("menuitemradio", { name: /Automático/ }));
      expect(alterar).toHaveBeenCalledWith({ motor: null });
    });

    it("no Codex, lista os modelos dele com o escolhido marcado, sem repetir o id à parte", () => {
      renderizarNoMotor({ motor: "codex", modelo: "gpt-6.2-sol", esforco: "alto", permitirArtefatosOnline: false });
      fireEvent.click(botao());
      expect(screen.getByRole("menuitemradio", { name: /GPT-6.2 Sol/ })).toHaveAttribute("aria-checked", "true");
      expect(screen.getByRole("menuitemradio", { name: /GPT-6.3 Astra/ })).toHaveAttribute("aria-checked", "false");
      expect(screen.queryByRole("menuitemradio", { name: /^gpt-6.2-sol/ })).toBeNull();
    });
  });

  it("falha ao gravar avisa com a mensagem", async () => {
    vi.spyOn(api, "alterarPreferenciasDoChat").mockRejectedValue(new Error("fora do ar"));
    const { aoFalhar } = renderizar();

    fireEvent.click(botao());
    fireEvent.click(screen.getByRole("menuitemradio", { name: /Haiku/ }));

    await waitFor(() => expect(aoFalhar).toHaveBeenCalledWith("Não foi possível salvar a escolha: fora do ar"));
  });
});
