import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { fixarIdiomaParaTestes, t } from "../../i18n";
import { api, ErroDaApi } from "../../shared/api/cliente";
import type { AgenteAcp, DadosDasPreferencias, ListagemDeAgentes, ModeloProntoDeAgente, SituacaoDoMotor } from "../../shared/api/tipos";
import { type AcoesDosShells, ProvedorDosShells } from "../../shared/canvas/shells";
import { restaurarCatalogoDosMotores, rotuloDoMotor } from "../../shared/catalogoDosMotores";
import { AbaDosAgentes } from "./AbaDosAgentes";

function situacao(motor: string, rotulo: string, extras: Partial<SituacaoDoMotor> = {}): SituacaoDoMotor {
  return {
    motor,
    rotulo,
    nomeCurto: rotulo,
    tipo: "embutido",
    instalado: true,
    versao: "1.0.0",
    caminho: `C:\\bin\\${motor}.exe`,
    logado: true,
    mensagem: null,
    comandoDeLogin: null,
    aceitaModelosClaude: false,
    ...extras,
  };
}

const EMBUTIDOS: SituacaoDoMotor[] = [
  situacao("claude-code", "Claude Code", { comandoDeLogin: "claude", aceitaModelosClaude: true }),
  situacao("codex", "Codex", { logado: false, comandoDeLogin: "codex login" }),
  situacao("copilot", "GitHub Copilot CLI", { instalado: false, versao: null, caminho: null, logado: null, mensagem: "Copilot não encontrado no PATH." }),
  situacao("antigravity", "Antigravity CLI", { logado: null, comandoDeLogin: "antigravity" }),
];

const MODELO_QWEN: ModeloProntoDeAgente = {
  chave: "qwen-code",
  nome: "Qwen Code",
  comando: "qwen",
  argumentos: ["--experimental-acp"],
  comoInstalar: "npm install -g @qwen-code/qwen-code",
  comoEntrar: "qwen",
  site: "https://example.com/qwen",
};

const MODELO_GOOSE: ModeloProntoDeAgente = {
  chave: "goose",
  nome: "Goose",
  comando: "goose",
  argumentos: ["acp"],
  comoInstalar: "pipx install goose-ai",
  comoEntrar: null,
  site: "https://example.com/goose",
};

const AGENTE_QWEN: AgenteAcp = {
  id: "agente-qwen",
  nome: "Qwen Code",
  comando: "qwen",
  argumentos: ["--experimental-acp"],
  comoInstalar: "npm install -g @qwen-code/qwen-code",
  comoEntrar: "qwen",
  modeloPronto: "qwen-code",
};

const SITUACAO_QWEN = situacao("agente-qwen", "Qwen Code", { tipo: "acp", caminho: null, comandoDeLogin: "qwen" });

function servidor({
  motores = EMBUTIDOS,
  agentes = [],
  modelosProntos = [MODELO_QWEN, MODELO_GOOSE],
  motorPadrao = null,
}: { motores?: SituacaoDoMotor[]; agentes?: AgenteAcp[]; modelosProntos?: ModeloProntoDeAgente[]; motorPadrao?: string | null } = {}) {
  const listarMotores = vi.spyOn(api, "listarMotores").mockResolvedValue(motores);
  const listarAgentes = vi.spyOn(api, "listarAgentes").mockResolvedValue({ agentes, modelosProntos } satisfies ListagemDeAgentes);
  const lerPreferencias = vi
    .spyOn(api, "lerPreferencias")
    .mockResolvedValue({ instrucoesPadrao: "", subagentesProntos: [], motorPadrao } satisfies DadosDasPreferencias);
  return { listarMotores, listarAgentes, lerPreferencias };
}

function shellsFalsos(): AcoesDosShells {
  return { abrirShell: vi.fn(), fecharShell: vi.fn(), minimizarOuRestaurarShell: vi.fn(), reabrirShell: vi.fn() };
}

function renderizar(shells: AcoesDosShells | null = null) {
  return render(shells === null ? <AbaDosAgentes /> : <ProvedorDosShells valor={shells}><AbaDosAgentes /></ProvedorDosShells>);
}

const cartao = (nome: string) => screen.getByRole("article", { name: nome });
const esperar = () => act(async () => undefined);

describe("AbaDosAgentes", () => {
  beforeEach(() => {
    // As contas do Claude (subgrupo no cartão do Claude Code) têm testes próprios; aqui só não podem atrapalhar os dos motores.
    vi.spyOn(api, "listarContasDoClaude").mockResolvedValue({ contas: [] });
  });
  afterEach(() => {
    restaurarCatalogoDosMotores();
    vi.restoreAllMocks();
  });

  it("enquanto lê, mostra a forma dos cartões; depois, os instalados em cartões com o estado em palavras", async () => {
    servidor();
    renderizar();

    expect(screen.getByRole("status", { name: "Verificando os motores…" })).toBeInTheDocument();
    expect(await screen.findByRole("article", { name: "Claude Code" })).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Verificando os motores…" })).not.toBeInTheDocument();

    expect(
      within(screen.getByRole("list", { name: "Prontos para usar" }))
        .getAllByRole("article")
        .filter((item) => item.dataset.motor !== undefined)
        .map((item) => item.dataset.motor),
    ).toEqual(["claude-code", "codex", "antigravity"]);
    expect(within(cartao("Claude Code")).getByText("Pronto")).toBeInTheDocument();
    expect(within(cartao("Claude Code")).getByText("v1.0.0 · C:\\bin\\claude-code.exe")).toBeInTheDocument();
    expect(within(cartao("Codex")).getByText("Falta entrar")).toBeInTheDocument();
    expect(within(cartao("Codex")).getByText("Clique em Entrar para rodar codex login num terminal.")).toBeInTheDocument();
    // Não instalado: vai para o grupo "Para instalar", com o comando e sem Entrar nem Testar conexão.
    const paraInstalar = within(screen.getByRole("list", { name: "Para instalar" }));
    expect(within(paraInstalar.getByRole("article", { name: "GitHub Copilot CLI" })).getByText("npm install -g @github/copilot")).toBeInTheDocument();
    expect(paraInstalar.getByRole("button", { name: "Copiar o comando de instalar o GitHub Copilot CLI" })).toBeInTheDocument();
    expect(paraInstalar.getByRole("button", { name: "Verificar o GitHub Copilot CLI" })).toBeInTheDocument();
    expect(paraInstalar.queryByRole("button", { name: /^Entrar|^Testar/ })).not.toBeInTheDocument();
    expect(within(cartao("Antigravity CLI")).getByText("Instalado")).toBeInTheDocument();
    // O que falta fazer ganha o destaque: o Entrar de quem está sem login.
    expect(within(cartao("Codex")).getByRole("button", { name: "Entrar no Codex" })).toHaveClass("btn-cta");
    expect(within(cartao("Claude Code")).getByRole("button", { name: "Entrar no Claude Code" })).toHaveClass("btn-outline");
  });

  it("sem agentes cadastrados, convida a adicionar", async () => {
    servidor();
    renderizar();

    expect(await screen.findByText("Nenhum ainda.")).toBeInTheDocument();
    // Discreto: o laranja fica para o que destrava o uso.
    expect(screen.getByRole("button", { name: "Adicionar motor (ACP)" })).toHaveClass("btn-outline");
  });

  it("a lista que não veio mostra o erro e tenta de novo", async () => {
    vi.spyOn(api, "listarMotores").mockRejectedValueOnce(new Error("Não foi possível falar com o servidor.")).mockResolvedValue(EMBUTIDOS);
    vi.spyOn(api, "listarAgentes").mockResolvedValue({ agentes: [], modelosProntos: [] });
    renderizar();

    expect(await screen.findByText("Não deu para verificar os motores: Não foi possível falar com o servidor.")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Tentar de novo" })[0]!);

    expect(await screen.findByRole("article", { name: "Codex" })).toBeInTheDocument();
  });

  it("servidor sem agentes ACP (404): avisa e não oferece o cadastro, mas mostra os embutidos", async () => {
    vi.spyOn(api, "listarMotores").mockResolvedValue(EMBUTIDOS);
    vi.spyOn(api, "listarAgentes").mockRejectedValue(new ErroDaApi("Rota não encontrada.", 404));
    renderizar();

    expect(
      await screen.findByText("Este servidor não aceita outros motores. Atualize o app."),
    ).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Codex" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Adicionar motor (ACP)" })).not.toBeInTheDocument();
  });

  it("Testar conexão verifica só aquele motor, anuncia o resultado e atualiza o cartão e o catálogo", async () => {
    servidor();
    const testar = vi
      .spyOn(api, "testarMotor")
      .mockResolvedValue(situacao("codex", "Codex", { versao: "0.6.0", logado: true, comandoDeLogin: "codex login" }));
    renderizar();

    fireEvent.click(await screen.findByRole("button", { name: "Testar a conexão do Codex" }));

    expect(testar).toHaveBeenCalledWith("codex");
    expect(within(cartao("Codex")).getByRole("status")).toHaveTextContent("Testando…");
    expect(cartao("Codex")).toHaveAttribute("aria-busy", "true");
    await waitFor(() =>
      expect(within(cartao("Codex")).getByRole("status")).toHaveTextContent("Funcionando."),
    );
    expect(within(cartao("Codex")).getByText("Pronto")).toBeInTheDocument();
    expect(cartao("Codex")).toHaveAttribute("aria-busy", "false");
  });

  it("Testar conexão de um motor que sumiu (404) diz o que fazer", async () => {
    servidor();
    vi.spyOn(api, "testarMotor").mockRejectedValue(new ErroDaApi("Motor não encontrado.", 404));
    renderizar();

    fireEvent.click(await screen.findByRole("button", { name: "Testar a conexão do Antigravity CLI" }));

    await waitFor(() =>
      expect(within(cartao("Antigravity CLI")).getByRole("status")).toHaveTextContent(
        "Não existe mais. Clique em Verificar de novo.",
      ),
    );
  });

  it("Entrar abre um terminal no canvas, na pasta dos projetos, que digita o login", async () => {
    servidor();
    vi.spyOn(api, "listarPastas").mockResolvedValue({ raiz: "C:\\projetos", pastas: [] });
    const shells = shellsFalsos();
    renderizar(shells);

    fireEvent.click(await screen.findByRole("button", { name: "Entrar no Codex" }));

    await waitFor(() => expect(shells.abrirShell).toHaveBeenCalledWith({ pasta: "C:\\projetos" }, { comandoInicial: "codex login" }));
    expect(within(cartao("Codex")).getByRole("status")).toHaveTextContent(
      "Terminal aberto com codex login. Termine o login lá e teste.",
    );
  });

  it("Entrar fora do canvas (sem terminais) ensina o comando", async () => {
    servidor();
    renderizar();

    fireEvent.click(await screen.findByRole("button", { name: "Entrar no Codex" }));

    expect(within(cartao("Codex")).getByRole("status")).toHaveTextContent(
      "Rode codex login num terminal e depois teste.",
    );
  });

  it("Entrar com a pasta dos projetos fora do ar mostra o erro no cartão", async () => {
    servidor();
    vi.spyOn(api, "listarPastas").mockRejectedValue(new Error("Não foi possível falar com o servidor."));
    const shells = shellsFalsos();
    renderizar(shells);

    fireEvent.click(await screen.findByRole("button", { name: "Entrar no Codex" }));

    await waitFor(() =>
      expect(within(cartao("Codex")).getByRole("status")).toHaveTextContent(
        "Não deu para abrir o terminal: Não foi possível falar com o servidor.",
      ),
    );
    expect(shells.abrirShell).not.toHaveBeenCalled();
  });

  describe("Entrar no Codex pelo app desktop (sem terminal)", () => {
    function ponteDesktop(entrar: ReturnType<typeof vi.fn>) {
      const alvo = window as unknown as { electron?: unknown };
      alvo.electron = { desktop: true, motoresDoComputador: { entrar, situacao: vi.fn(), instalar: vi.fn(), cancelarEntrada: vi.fn(), aoProgredir: vi.fn() } };
    }
    afterEach(() => {
      delete (window as unknown as { electron?: unknown }).electron;
    });

    it("entra pelo navegador, testa de novo e não abre terminal", async () => {
      servidor();
      const entrar = vi.fn().mockResolvedValue({ ok: true });
      ponteDesktop(entrar);
      const testarMotor = vi.spyOn(api, "testarMotor").mockResolvedValue({
        motor: "codex",
        instalado: true,
        logado: true,
        versao: "0.80.0",
        caminho: "C:\\bin\\codex.exe",
      } as SituacaoDoMotor);
      const shells = shellsFalsos();
      renderizar(shells);

      fireEvent.click(await screen.findByRole("button", { name: "Entrar no Codex" }));

      await waitFor(() => expect(entrar).toHaveBeenCalledWith("codex"));
      await waitFor(() => expect(testarMotor).toHaveBeenCalledWith("codex"));
      expect(shells.abrirShell).not.toHaveBeenCalled();
    });

    it("mostra a dica do navegador no botão e avisa que abriu o navegador enquanto espera", async () => {
      servidor();
      // A entrada fica pendente: o aviso do navegador é o que aparece enquanto a pessoa entra.
      ponteDesktop(vi.fn().mockReturnValue(new Promise(() => undefined)));
      renderizar(shellsFalsos());

      const botao = await screen.findByRole("button", { name: "Entrar no Codex" });
      expect(botao).toHaveAttribute("title", "Abre o navegador para você entrar na sua conta");
      fireEvent.click(botao);

      await waitFor(() =>
        expect(within(cartao("Codex")).getByRole("status")).toHaveTextContent(
          "Abrimos o navegador para você entrar no Codex. Termine por lá e volte aqui.",
        ),
      );
    });

    it("cancelado: avisa e não abre terminal", async () => {
      servidor();
      ponteDesktop(vi.fn().mockResolvedValue({ ok: false, codigo: "cancelado", mensagem: "Entrada cancelada." }));
      const shells = shellsFalsos();
      renderizar(shells);

      fireEvent.click(await screen.findByRole("button", { name: "Entrar no Codex" }));

      await waitFor(() => expect(within(cartao("Codex")).getByRole("status")).toHaveTextContent("Entrada cancelada."));
      expect(shells.abrirShell).not.toHaveBeenCalled();
    });

    it("falhou: abre o terminal como alternativa", async () => {
      servidor();
      vi.spyOn(api, "listarPastas").mockResolvedValue({ raiz: "C:\\projetos", pastas: [] });
      ponteDesktop(vi.fn().mockResolvedValue({ ok: false, codigo: "falha-no-login", mensagem: "Erro de rede." }));
      const shells = shellsFalsos();
      renderizar(shells);

      fireEvent.click(await screen.findByRole("button", { name: "Entrar no Codex" }));

      await waitFor(() => expect(shells.abrirShell).toHaveBeenCalledWith({ pasta: "C:\\projetos" }, { comandoInicial: "codex login" }));
    });
  });

  it("os textos do Entrar sem terminal existem em pt e en", () => {
    for (const idioma of ["pt-BR", "en"] as const) {
      fixarIdiomaParaTestes(idioma);
      expect(t("canvasConfiguracoes.agentes.conectadoAo", { motor: "Codex" })).toMatch(/Codex\.$/);
      expect(t("canvasConfiguracoes.agentes.terminalComoAlternativa", { motivo: "X." })).toMatch(/^X\. /);
      expect(t("canvasConfiguracoes.agentes.entrarNoNavegadorDica")).not.toBe("canvasConfiguracoes.agentes.entrarNoNavegadorDica");
    }
    expect(t("canvasConfiguracoes.agentes.conectadoAo", { motor: "Codex" })).toBe("Connected to Codex.");
    fixarIdiomaParaTestes("pt-BR");
  });

  it("as contas do Claude ficam dentro do cartão do Claude Code", async () => {
    servidor();
    vi.spyOn(api, "listarContasDoClaude").mockResolvedValue({
      contas: [{ id: "principal", rotulo: "Principal", conectada: true, email: "voce@exemplo.com", plano: "max", esgotadaAte: null }],
    });
    renderizar();

    const contas = await within(await screen.findByRole("article", { name: "Claude Code" })).findByRole("region", { name: "Contas do Claude" });
    expect(within(contas).getByRole("article", { name: "Conta principal do Claude" })).toHaveTextContent("voce@exemplo.com · plano Max");
    expect(within(cartao("Codex")).queryByRole("region", { name: "Contas do Claude" })).not.toBeInTheDocument();
  });

  it("Para instalar: Copiar comando copia e avisa; Verificar sobe o motor para os prontos quando ele aparece", async () => {
    servidor();
    const escrever = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText: escrever }, configurable: true });
    const testar = vi
      .spyOn(api, "testarMotor")
      .mockResolvedValueOnce(situacao("copilot", "GitHub Copilot CLI", { instalado: false, versao: null, caminho: null, logado: null }))
      .mockResolvedValueOnce(situacao("copilot", "GitHub Copilot CLI", { comandoDeLogin: "copilot login" }));
    try {
      renderizar();
      const linha = await screen.findByRole("article", { name: "GitHub Copilot CLI" });

      fireEvent.click(within(linha).getByRole("button", { name: "Copiar o comando de instalar o GitHub Copilot CLI" }));
      await waitFor(() => expect(within(linha).getByRole("status")).toHaveTextContent("Comando copiado."));
      expect(escrever).toHaveBeenCalledWith("npm install -g @github/copilot");

      fireEvent.click(within(linha).getByRole("button", { name: "Verificar o GitHub Copilot CLI" }));
      await waitFor(() => expect(within(linha).getByRole("status")).toHaveTextContent("Ainda não está instalado."));

      fireEvent.click(within(linha).getByRole("button", { name: "Verificar o GitHub Copilot CLI" }));
      await waitFor(() =>
        expect(within(screen.getByRole("list", { name: "Prontos para usar" })).getByRole("article", { name: "GitHub Copilot CLI" })).toBeInTheDocument(),
      );
      expect(screen.queryByRole("list", { name: "Para instalar" })).not.toBeInTheDocument();
      expect(testar).toHaveBeenCalledWith("copilot");
    } finally {
      Reflect.deleteProperty(navigator, "clipboard");
    }
  });

  describe("cadastro de agente ACP", () => {
    it("um modelo pronto preenche tudo, mostra o site e o aviso de segurança, e o agente aparece ao salvar", async () => {
      const { listarMotores } = servidor();
      const cadastrar = vi.spyOn(api, "cadastrarAgente").mockResolvedValue(AGENTE_QWEN);
      renderizar();

      fireEvent.click(await screen.findByRole("button", { name: "Adicionar motor (ACP)" }));
      const formulario = screen.getByRole("form", { name: "Adicionar motor (ACP)" });
      // Abre na escolha do modelo, com o foco nela.
      expect(within(formulario).getByRole("radio", { name: /Modelo pronto/ })).toBeChecked();
      expect(within(formulario).getByRole("radio", { name: /Modelo pronto/ })).toHaveFocus();
      expect(
        within(formulario).getByText(
          "A segurança deste agente depende de ele pedir permissão pelo ACP: o app só consegue barrar o que o agente pergunta antes de fazer.",
        ),
      ).toBeInTheDocument();

      fireEvent.click(within(formulario).getByRole("radio", { name: /Qwen Code/ }));

      expect(within(formulario).getByRole("textbox", { name: /^Nome/ })).toHaveValue("Qwen Code");
      expect(within(formulario).getByRole("textbox", { name: /^Comando/ })).toHaveValue("qwen");
      expect(within(formulario).getByRole("textbox", { name: /^Argumentos/ })).toHaveValue("--experimental-acp");
      expect(within(formulario).getByRole("link", { name: /Site do Qwen Code/ })).toHaveAttribute("href", "https://example.com/qwen");

      listarMotores.mockResolvedValue([...EMBUTIDOS, SITUACAO_QWEN]);
      vi.spyOn(api, "listarAgentes").mockResolvedValue({ agentes: [AGENTE_QWEN], modelosProntos: [MODELO_QWEN] });
      fireEvent.click(within(formulario).getByRole("button", { name: "Adicionar agente" }));

      await waitFor(() =>
        expect(cadastrar).toHaveBeenCalledWith({
          nome: "Qwen Code",
          comando: "qwen",
          argumentos: ["--experimental-acp"],
          comoInstalar: "npm install -g @qwen-code/qwen-code",
          comoEntrar: "qwen",
          modeloPronto: "qwen-code",
        }),
      );
      expect(await screen.findByRole("article", { name: "Qwen Code" })).toBeInTheDocument();
      expect(screen.queryByRole("form")).not.toBeInTheDocument();
      expect(screen.getByText("Qwen Code adicionado. Teste a conexão para ver se responde.")).toBeInTheDocument();
      // A lista do servidor chega: o nome vale na tela toda.
      await waitFor(() => expect(rotuloDoMotor("agente-qwen")).toBe("Qwen Code"));
      expect(within(cartao("Qwen Code")).getByText("ACP")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Editar Qwen Code" })).toHaveFocus();
    });

    it("comando livre: valida antes de mandar, marca os campos e leva o foco ao primeiro erro", async () => {
      servidor({ modelosProntos: [] });
      const cadastrar = vi.spyOn(api, "cadastrarAgente");
      renderizar();

      fireEvent.click(await screen.findByRole("button", { name: "Adicionar motor (ACP)" }));
      const formulario = screen.getByRole("form", { name: "Adicionar motor (ACP)" });
      // Sem modelos prontos, vai direto ao comando livre.
      expect(within(formulario).queryByRole("radio")).not.toBeInTheDocument();
      fireEvent.change(within(formulario).getByRole("textbox", { name: /^Nome/ }), { target: { value: "codex" } });
      fireEvent.change(within(formulario).getByRole("textbox", { name: /^Comando/ }), { target: { value: "meu-agente --acp" } });
      fireEvent.click(within(formulario).getByRole("button", { name: "Adicionar agente" }));

      const nome = within(formulario).getByRole("textbox", { name: /^Nome/ });
      expect(nome).toHaveAttribute("aria-invalid", "true");
      expect(nome).toHaveAccessibleDescription(/"codex" é o nome de um motor que já vem com o app \(Codex\)/);
      expect(nome).toHaveFocus();
      expect(within(formulario).getByText("Aqui vai só o programa; o resto vai em Argumentos.")).toBeInTheDocument();
      expect(cadastrar).not.toHaveBeenCalled();
    });

    it("o modelo pronto precisa ser escolhido (ou trocar para comando livre)", async () => {
      servidor();
      const cadastrar = vi.spyOn(api, "cadastrarAgente");
      renderizar();

      fireEvent.click(await screen.findByRole("button", { name: "Adicionar motor (ACP)" }));
      const formulario = screen.getByRole("form", { name: "Adicionar motor (ACP)" });
      fireEvent.click(within(formulario).getByRole("button", { name: "Adicionar agente" }));

      expect(within(formulario).getByText("Escolha um dos agentes ou passe para Comando livre.")).toBeInTheDocument();
      expect(cadastrar).not.toHaveBeenCalled();

      fireEvent.click(within(formulario).getByRole("radio", { name: /Comando livre/ }));
      expect(within(formulario).getByRole("textbox", { name: /^Comando/ })).toHaveValue("");
    });

    it("a recusa do servidor aparece no formulário, que continua aberto", async () => {
      servidor();
      vi.spyOn(api, "cadastrarAgente").mockRejectedValue(new ErroDaApi("O comando \"goose\" não foi encontrado no PATH.", 400));
      renderizar();

      fireEvent.click(await screen.findByRole("button", { name: "Adicionar motor (ACP)" }));
      const formulario = screen.getByRole("form", { name: "Adicionar motor (ACP)" });
      fireEvent.click(within(formulario).getByRole("radio", { name: /Goose/ }));
      fireEvent.click(within(formulario).getByRole("button", { name: "Adicionar agente" }));

      expect(await within(formulario).findByRole("alert")).toHaveTextContent('O comando "goose" não foi encontrado no PATH.');
      expect(within(formulario).getByRole("button", { name: "Adicionar agente" })).toBeEnabled();
    });

    it("enviada com Enter, a recusa do servidor vem à vista e recebe o foco", async () => {
      servidor();
      vi.spyOn(api, "cadastrarAgente").mockRejectedValue(
        new ErroDaApi("Esse nome gera o id qwen-code, que já é do agente Qwen Renomeado. Escolha outro nome.", 409),
      );
      const rolagem = vi.fn();
      // O jsdom não implementa scrollIntoView.
      Element.prototype.scrollIntoView = rolagem;
      try {
        renderizar();

        fireEvent.click(await screen.findByRole("button", { name: "Adicionar motor (ACP)" }));
        const formulario = screen.getByRole("form", { name: "Adicionar motor (ACP)" });
        fireEvent.click(within(formulario).getByRole("radio", { name: /Qwen Code/ }));
        fireEvent.submit(within(formulario).getByRole("textbox", { name: /^Nome/ }));

        const alerta = await within(formulario).findByRole("alert");
        expect(alerta).toHaveTextContent("Esse nome gera o id qwen-code, que já é do agente Qwen Renomeado.");
        await waitFor(() => expect(alerta).toHaveFocus());
        expect(rolagem).toHaveBeenCalledWith({ block: "nearest" });
      } finally {
        Reflect.deleteProperty(Element.prototype, "scrollIntoView");
      }
    });

    it("Esc fecha só o formulário e o foco volta ao Adicionar", async () => {
      servidor();
      const noPainel = vi.fn();
      document.addEventListener("keydown", noPainel);
      renderizar();

      fireEvent.click(await screen.findByRole("button", { name: "Adicionar motor (ACP)" }));
      fireEvent.keyDown(within(screen.getByRole("form")).getByRole("radio", { name: /Modelo pronto/ }), { key: "Escape" });

      expect(screen.queryByRole("form")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Adicionar motor (ACP)" })).toHaveFocus();
      expect(noPainel).not.toHaveBeenCalled();
      document.removeEventListener("keydown", noPainel);
    });
  });

  describe("agentes cadastrados", () => {
    it("editar abre o formulário no cartão, já preenchido, e salva com PUT", async () => {
      servidor({ motores: [...EMBUTIDOS, SITUACAO_QWEN], agentes: [AGENTE_QWEN] });
      const alterar = vi.spyOn(api, "alterarAgente").mockResolvedValue({ ...AGENTE_QWEN, nome: "Qwen" });
      renderizar();

      fireEvent.click(await screen.findByRole("button", { name: "Editar Qwen Code" }));
      expect(screen.getByRole("button", { name: "Editar Qwen Code" })).toHaveAttribute("aria-expanded", "true");
      const formulario = screen.getByRole("form", { name: "Editar Qwen Code" });
      expect(within(formulario).getByRole("textbox", { name: /^Nome/ })).toHaveValue("Qwen Code");
      // O próprio nome não conta como repetido.
      fireEvent.change(within(formulario).getByRole("textbox", { name: /^Nome/ }), { target: { value: "Qwen" } });
      fireEvent.click(within(formulario).getByRole("button", { name: "Salvar alterações" }));

      await waitFor(() =>
        expect(alterar).toHaveBeenCalledWith("agente-qwen", expect.objectContaining({ nome: "Qwen", comando: "qwen", modeloPronto: "qwen-code" })),
      );
      expect(await screen.findByText("Qwen salvo. Teste a conexão para ver se responde.")).toBeInTheDocument();
    });

    it("remover recusado (409) mostra quais Orquestradores usam o agente", async () => {
      servidor({ motores: [...EMBUTIDOS, SITUACAO_QWEN], agentes: [AGENTE_QWEN] });
      vi.spyOn(api, "removerAgente").mockRejectedValue(
        new ErroDaApi("O agente Qwen Code é usado pelos Orquestradores: Loja, Blog.", 409),
      );
      renderizar();

      fireEvent.click(await screen.findByRole("button", { name: "Remover Qwen Code" }));

      await waitFor(() =>
        expect(within(cartao("Qwen Code")).getByRole("status")).toHaveTextContent("O agente Qwen Code é usado pelos Orquestradores: Loja, Blog."),
      );
      expect(screen.getByRole("button", { name: "Remover Qwen Code" })).toBeEnabled();
    });

    it("remover tira o cartão já e oferece Desfazer, que cadastra de novo com o mesmo id", async () => {
      const { listarMotores, listarAgentes } = servidor({ motores: [...EMBUTIDOS, SITUACAO_QWEN], agentes: [AGENTE_QWEN] });
      vi.spyOn(api, "removerAgente").mockResolvedValue(null);
      const cadastrar = vi.spyOn(api, "cadastrarAgente").mockResolvedValue(AGENTE_QWEN);
      const alterarPreferencias = vi.spyOn(api, "alterarPreferencias");
      renderizar();

      listarMotores.mockResolvedValue(EMBUTIDOS);
      listarAgentes.mockResolvedValue({ agentes: [], modelosProntos: [] });
      fireEvent.click(await screen.findByRole("button", { name: "Remover Qwen Code" }));

      const desfazer = await screen.findByRole("button", { name: "Desfazer" });
      expect(screen.queryByRole("article", { name: "Qwen Code" })).not.toBeInTheDocument();
      expect(screen.getByText("Qwen Code removido.")).toBeInTheDocument();
      expect(desfazer).toHaveFocus();
      await esperar();

      fireEvent.click(desfazer);

      await waitFor(() =>
        expect(cadastrar).toHaveBeenCalledWith({
          nome: "Qwen Code",
          comando: "qwen",
          argumentos: ["--experimental-acp"],
          comoInstalar: "npm install -g @qwen-code/qwen-code",
          comoEntrar: "qwen",
          modeloPronto: "qwen-code",
          id: "agente-qwen",
        }),
      );
      expect(await screen.findByText("Qwen Code voltou.")).toBeInTheDocument();
      // Não era o motor padrão: a preferência não muda.
      expect(alterarPreferencias).not.toHaveBeenCalled();
    });

    it("remover o motor padrão avisa antes, volta a preferência para Automático, e o Desfazer a devolve", async () => {
      servidor({ motores: [...EMBUTIDOS, SITUACAO_QWEN], agentes: [AGENTE_QWEN], motorPadrao: "agente-qwen" });
      const remover = vi.spyOn(api, "removerAgente").mockResolvedValue(null);
      vi.spyOn(api, "cadastrarAgente").mockResolvedValue(AGENTE_QWEN);
      const alterarPreferencias = vi
        .spyOn(api, "alterarPreferencias")
        .mockResolvedValue({ instrucoesPadrao: "", subagentesProntos: [], motorPadrao: null });
      renderizar();

      fireEvent.click(await screen.findByRole("button", { name: "Remover Qwen Code" }));

      // Primeiro só avisa, sem remover.
      await waitFor(() =>
        expect(within(cartao("Qwen Code")).getByRole("status")).toHaveTextContent(
          "É o motor padrão. Removendo, o padrão volta para Automático.",
        ),
      );
      expect(remover).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: "Confirmar a remoção de Qwen Code" }));

      expect(
        await screen.findByText("Qwen Code removido. O padrão voltou para Automático."),
      ).toBeInTheDocument();
      expect(remover).toHaveBeenCalledWith("agente-qwen");
      expect(alterarPreferencias).toHaveBeenCalledWith({ motorPadrao: null });
      await esperar();

      fireEvent.click(screen.getByRole("button", { name: "Desfazer" }));

      expect(await screen.findByText("Qwen Code voltou. É de novo o motor padrão.")).toBeInTheDocument();
      expect(alterarPreferencias).toHaveBeenLastCalledWith({ motorPadrao: "agente-qwen" });
    });
  });
});
