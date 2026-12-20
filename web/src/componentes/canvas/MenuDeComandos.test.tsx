import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createRef } from "react";

import { fixarIdiomaParaTestes } from "../../i18n";
import { api } from "../../shared/api/cliente";
import type { ComandoDoPrompt, ListaDeComandos } from "../../shared/api/tipos";
import { esquecerComandosGuardados } from "../../shared/hooks/useComandosDoPrompt";
import { MenuDeComandos } from "./MenuDeComandos";
import { PromptDoTerminal } from "./PromptDoTerminal";

/** O contrato do `GET /orquestradores/:id/comandos`, como o servidor o devolveria (mock: o backend chega em paralelo). */
const DO_SERVIDOR: ComandoDoPrompt[] = [
  { nome: "clear", descricao: "começar uma conversa nova", grupo: "app", acao: "app", disponivel: true },
  { nome: "model", descricao: "escolher o modelo", grupo: "app", acao: "app", disponivel: true },
  { nome: "effort", descricao: "escolher o esforço", grupo: "app", acao: "app", disponivel: true },
  { nome: "plan", descricao: "ligar ou desligar o plan mode", grupo: "app", acao: "app", disponivel: true },
  {
    nome: "btw",
    descricao: "pergunta de lado",
    grupo: "app",
    acao: "btw",
    disponivel: true,
    dicaDeArgumento: "pergunta",
    argumentoObrigatorio: true,
  },
  { nome: "review", descricao: "revisar as alterações", grupo: "motor", acao: "turno", disponivel: true },
  {
    nome: "compact",
    descricao: "resumir a conversa",
    grupo: "motor",
    acao: "protocolo",
    disponivel: false,
    motivo: "o Codex não tem este comando",
  },
  { nome: "relatorio", descricao: "gera o relatório", grupo: "skill", acao: "turno", disponivel: true, dicaDeArgumento: "tema" },
  { nome: "deploy-check", descricao: "confere o deploy", grupo: "plugin", acao: "turno", disponivel: true },
];

function lista(comandos: ComandoDoPrompt[] = DO_SERVIDOR): ListaDeComandos {
  return { motor: "claude-code", comandos };
}

function renderizar({ trabalhando = false } = {}) {
  const props = {
    aoAlternarModo: vi.fn(),
    aoEnviar: vi.fn(async () => true),
    aoEnfileirar: vi.fn(async () => true),
    aoLimparConversa: vi.fn(async () => true),
    aoCancelar: vi.fn(),
    aoEnviarComando: vi.fn(async () => true),
    aoPerguntarDeLado: vi.fn(async () => true),
    aoAbrirModelo: vi.fn(),
  };
  render(
    <PromptDoTerminal
      pasta="painel"
      desconectado={false}
      trabalhando={trabalhando}
      cancelando={false}
      modo="execucao"
      campo={createRef<HTMLTextAreaElement>()}
      anexos={[]}
      aoAnexar={vi.fn()}
      aoRemoverAnexo={vi.fn()}
      fila={[]}
      aoRemoverDaFila={vi.fn()}
      aoEnviarDaFila={vi.fn()}
      aoPausar={vi.fn()}
      aoContinuar={vi.fn()}
      orquestradorId="o1"
      chaveDosComandos="claude-code:0"
      {...props}
    />,
  );
  return { ...props, campo: screen.getByRole("textbox", { name: "Mensagem para o orquestrador" }) };
}

function digitar(campo: HTMLElement, texto: string): void {
  fireEvent.change(campo, { target: { value: texto } });
}

const opcoes = () => screen.getAllByRole("option");
const nomes = () => opcoes().map((opcao) => opcao.querySelector(".menu-de-comandos-nome")?.textContent?.split(" ")[0]);

describe("Menu de comandos de barra", () => {
  beforeEach(() => {
    esquecerComandosGuardados();
    vi.spyOn(api, "listarComandos").mockResolvedValue(lista());
  });

  afterEach(() => vi.restoreAllMocks());

  it("a barra abre o menu com os grupos do app, do motor, das skills e dos plugins", async () => {
    const { campo } = renderizar();
    digitar(campo, "/");

    const menu = await screen.findByRole("listbox", { name: "Comandos" });
    await waitFor(() => expect(within(menu).getByRole("group", { name: "Plugins" })).toBeInTheDocument());
    expect(within(menu).getAllByRole("group").map((grupo) => grupo.getAttribute("aria-label"))).toEqual([
      "Do app",
      "Do motor",
      "Skills e personalizados",
      "Plugins",
    ]);
    expect(api.listarComandos).toHaveBeenCalledWith("o1");
    expect(campo).toHaveAttribute("aria-controls", menu.id);
  });

  it("filtra pelo que foi digitado e não busca de novo com a mesma chave", async () => {
    const { campo } = renderizar();
    digitar(campo, "/re");

    await waitFor(() => expect(nomes()).toEqual(["/review", "/relatorio"]));
    digitar(campo, "/rel");
    expect(nomes()).toEqual(["/relatorio"]);
    expect(screen.getByRole("status")).toHaveTextContent("/relatorio [tema] · gera o relatório · tab completa");
    expect(api.listarComandos).toHaveBeenCalledTimes(1);
  });

  it("quem começa pelo texto vem antes, mesmo de outro grupo, e o grupo volta numa faixa nova", async () => {
    vi.mocked(api.listarComandos).mockResolvedValue(
      lista([
        ...DO_SERVIDOR,
        { nome: "anthropic-skills:android-widget-builder", descricao: "widget", grupo: "skill", acao: "turno", disponivel: true },
        { nome: "anthropic-skills:built-in-browser", descricao: "navegador", grupo: "skill", acao: "turno", disponivel: true },
        { nome: "debug", descricao: "depurar", grupo: "motor", acao: "turno", disponivel: true },
      ]),
    );
    const { campo } = renderizar();
    digitar(campo, "/b");

    await waitFor(() => expect(nomes()).toContain("/anthropic-skills:built-in-browser"));
    expect(nomes()).toEqual(["/btw", "/anthropic-skills:built-in-browser", "/debug", "/anthropic-skills:android-widget-builder"]);
    const menu = screen.getByRole("listbox", { name: "Comandos" });
    expect(within(menu).getAllByRole("group").map((grupo) => grupo.getAttribute("aria-label"))).toEqual([
      "Do app",
      "Skills e personalizados",
      "Do motor",
      "Skills e personalizados",
    ]);
    expect(opcoes()[0]).toHaveAttribute("title", "/btw · pergunta de lado");
  });

  it("a dica fica numa linha: o comando, a descrição que pode cortar e o atalho à parte, o texto inteiro no title", async () => {
    const { campo } = renderizar();
    digitar(campo, "/rel");

    await waitFor(() => expect(nomes()).toEqual(["/relatorio"]));
    const dica = screen.getByRole("status");
    expect(dica).toHaveAttribute("title", "/relatorio [tema] · gera o relatório · tab completa");
    expect(dica.querySelector(".linha-de-dica-inicio")).toHaveTextContent("/relatorio [tema]");
    expect(dica.querySelector(".linha-de-dica-meio")).toHaveTextContent("gera o relatório");
    expect(dica.querySelector(".linha-de-dica-fim")).toHaveTextContent("tab completa");
  });

  it("setas movem o destaque, Enter completa o destacado, roda o nome exato e Esc fecha só o menu", async () => {
    const { campo, aoEnviarComando, aoCancelar } = renderizar({ trabalhando: true });
    digitar(campo, "/re");
    await waitFor(() => expect(nomes()).toEqual(["/review", "/relatorio"]));
    expect(opcoes()[0]).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(campo, { key: "ArrowDown" });
    expect(opcoes()[1]).toHaveAttribute("aria-selected", "true");
    expect(campo).toHaveAttribute("aria-activedescendant", opcoes()[1]?.id);
    fireEvent.keyDown(campo, { key: "ArrowDown" });
    expect(opcoes()[0]).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(campo, { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(aoCancelar).not.toHaveBeenCalled();

    digitar(campo, "/rev");
    fireEvent.keyDown(campo, { key: "Enter" });
    expect(campo).toHaveValue("/review");
    expect(aoEnviarComando).not.toHaveBeenCalled();
    fireEvent.keyDown(campo, { key: "Enter" });
    await waitFor(() => expect(aoEnviarComando).toHaveBeenCalledWith("/review"));
    await waitFor(() => expect(campo).toHaveValue(""));
  });

  it("Tab completa; num comando que pede texto, deixa o espaço para o argumento", async () => {
    const { campo, aoEnviarComando } = renderizar();
    digitar(campo, "/rel");
    await waitFor(() => expect(nomes()).toEqual(["/relatorio"]));

    fireEvent.keyDown(campo, { key: "Tab" });
    expect(campo).toHaveValue("/relatorio ");
    expect(aoEnviarComando).not.toHaveBeenCalled();
  });

  it("o indisponível aparece apagado com o motivo e não roda", async () => {
    const { campo, aoEnviarComando } = renderizar();
    digitar(campo, "/comp");

    const item = await screen.findByRole("option", { name: /compact/ });
    expect(item).toHaveAttribute("aria-disabled", "true");
    expect(item).toHaveTextContent("o Codex não tem este comando");

    fireEvent.keyDown(campo, { key: "Enter" });
    expect(aoEnviarComando).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("/compact · o Codex não tem este comando");
    expect(campo).toHaveValue("/comp");
  });

  it("ações do app: /plan alterna o modo, /model e /effort abrem o menu de modelo", async () => {
    const { campo, aoAlternarModo, aoAbrirModelo } = renderizar();

    digitar(campo, "/plan");
    fireEvent.keyDown(campo, { key: "Enter" });
    expect(aoAlternarModo).toHaveBeenCalledTimes(1);
    expect(campo).toHaveValue("");

    digitar(campo, "/model");
    fireEvent.keyDown(campo, { key: "Enter" });
    expect(aoAbrirModelo).toHaveBeenLastCalledWith("raiz");

    digitar(campo, "/effort");
    fireEvent.keyDown(campo, { key: "Enter" });
    expect(aoAbrirModelo).toHaveBeenLastCalledWith("esforco");
  });

  it("o clique num item só completa o comando no campo, como o Tab, sem rodar", async () => {
    const { campo, aoEnviarComando } = renderizar();
    digitar(campo, "/");

    fireEvent.click(await screen.findByRole("option", { name: /deploy-check/ }));

    expect(campo).toHaveValue("/deploy-check");
    expect(aoEnviarComando).not.toHaveBeenCalled();
  });

  it("comando do motor com argumento vai inteiro ao servidor; recusado, o texto fica", async () => {
    const { campo, aoEnviarComando, aoEnviar } = renderizar();
    aoEnviarComando.mockResolvedValueOnce(false);
    digitar(campo, "/review src/app.ts");
    await waitFor(() => expect(api.listarComandos).toHaveBeenCalled());
    await screen.findByText(/revisar as alterações/);

    fireEvent.keyDown(campo, { key: "Enter" });

    await waitFor(() => expect(aoEnviarComando).toHaveBeenCalledWith("/review src/app.ts"));
    expect(aoEnviar).not.toHaveBeenCalled();
    expect(campo).toHaveValue("/review src/app.ts");
  });

  it("desconhecido não envia: avisa, e Alt+Enter manda como texto comum", async () => {
    const { campo, aoEnviar, aoEnviarComando } = renderizar();
    digitar(campo, "/naoexiste");
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("/naoexiste não é um comando deste motor"));

    fireEvent.keyDown(campo, { key: "Enter" });
    expect(aoEnviar).not.toHaveBeenCalled();
    expect(aoEnviarComando).not.toHaveBeenCalled();

    fireEvent.keyDown(campo, { key: "Enter", altKey: true });
    await waitFor(() => expect(aoEnviar).toHaveBeenCalledWith("/naoexiste"));
  });

  it("um caminho que começa com barra não é comando: vai como pedido", async () => {
    const { campo, aoEnviar } = renderizar();
    digitar(campo, "/Users/ana/projeto está quebrado");

    fireEvent.keyDown(campo, { key: "Enter" });

    await waitFor(() => expect(aoEnviar).toHaveBeenCalledWith("/Users/ana/projeto está quebrado"));
  });

  it("com o orquestrador trabalhando, /btw troca o cancelar por perguntar e não vai para a fila", async () => {
    const { campo, aoPerguntarDeLado, aoEnfileirar } = renderizar({ trabalhando: true });
    expect(screen.getByRole("button", { name: "cancelar" })).toBeInTheDocument();

    digitar(campo, "/btw qual a diferença entre os dois arquivos?");
    await screen.findByRole("button", { name: "perguntar" });
    expect(screen.queryByRole("button", { name: "cancelar" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("pergunta de lado · não entra na conversa · enter pergunta");

    fireEvent.keyDown(campo, { key: "Enter" });

    await waitFor(() => expect(aoPerguntarDeLado).toHaveBeenCalledWith("qual a diferença entre os dois arquivos?"));
    expect(aoEnfileirar).not.toHaveBeenCalled();
    await waitFor(() => expect(campo).toHaveValue(""));
  });

  it("sem a lista do servidor, os comandos do app continuam no menu", async () => {
    vi.mocked(api.listarComandos).mockRejectedValue(new Error("fora do ar"));
    const { campo, aoEnviarComando } = renderizar();
    digitar(campo, "/");

    await waitFor(() => expect(nomes()).toEqual(["/clear", "/plan", "/model", "/effort", "/btw"]));
    digitar(campo, "/review");
    fireEvent.keyDown(campo, { key: "Enter" });
    expect(aoEnviarComando).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("não foi possível carregar os comandos do motor");
  });

  describe("argumento opcional e nome exato", () => {
    /** Como o Codex manda: /compact com instruções opcionais, /model com dica opcional e uma skill de nome parecido. */
    const DO_CODEX: ComandoDoPrompt[] = [
      ...DO_SERVIDOR.filter((comando) => !["model", "compact"].includes(comando.nome)),
      { nome: "model", descricao: "escolher o modelo", grupo: "app", acao: "app", disponivel: true, dicaDeArgumento: "modelo" },
      {
        nome: "compact",
        descricao: "resumir a conversa",
        grupo: "motor",
        acao: "protocolo",
        disponivel: true,
        dicaDeArgumento: "instruções",
      },
      { nome: "context7-mcp", descricao: "documentação de bibliotecas", grupo: "skill", acao: "turno", disponivel: true },
    ];

    beforeEach(() => {
      vi.spyOn(api, "listarComandos").mockResolvedValue(lista(DO_CODEX));
    });

    it("/compact sozinho envia no primeiro Enter; com instruções, vai inteiro", async () => {
      const { campo, aoEnviarComando } = renderizar();
      digitar(campo, "/compact");
      await screen.findByRole("option", { name: /compact/ });

      fireEvent.keyDown(campo, { key: "Enter" });
      await waitFor(() => expect(aoEnviarComando).toHaveBeenCalledWith("/compact"));

      digitar(campo, "/compact foco nos testes");
      fireEvent.keyDown(campo, { key: "Enter" });
      await waitFor(() => expect(aoEnviarComando).toHaveBeenLastCalledWith("/compact foco nos testes"));
    });

    it("/compact já completado com espaço também envia no Enter", async () => {
      const { campo, aoEnviarComando } = renderizar();
      digitar(campo, "/comp");
      await screen.findByRole("option", { name: /compact/ });
      fireEvent.keyDown(campo, { key: "Tab" });
      expect(campo).toHaveValue("/compact ");

      fireEvent.keyDown(campo, { key: "Enter" });
      await waitFor(() => expect(aoEnviarComando).toHaveBeenCalledWith("/compact"));
    });

    it("/model sem argumento abre o menu de modelo, e a dica mostra [modelo]", async () => {
      const { campo, aoAbrirModelo } = renderizar();
      digitar(campo, "/model");
      const item = await screen.findByRole("option", { name: /model/ });
      await waitFor(() => expect(item).toHaveTextContent("/model [modelo]"));
      expect(item).not.toHaveTextContent("<");

      fireEvent.keyDown(campo, { key: "Enter" });
      expect(aoAbrirModelo).toHaveBeenCalledWith("raiz");
      expect(campo).toHaveValue("");
    });

    it("/btw sem pergunta completa com espaço, mostra <pergunta> e não envia", async () => {
      const { campo, aoPerguntarDeLado } = renderizar();
      digitar(campo, "/btw");
      await screen.findByRole("option", { name: /btw/ });
      expect(screen.getByRole("status")).toHaveTextContent("/btw <pergunta> · pergunta de lado · tab completa");

      fireEvent.keyDown(campo, { key: "Enter" });
      expect(campo).toHaveValue("/btw ");
      fireEvent.keyDown(campo, { key: "Enter" });
      expect(campo).toHaveValue("/btw ");
      expect(aoPerguntarDeLado).not.toHaveBeenCalled();
    });

    it("/context com o /context7-mcp em destaque: o Enter completa e não roda a skill", async () => {
      const { campo, aoEnviarComando, aoEnviar } = renderizar();
      digitar(campo, "/context");
      await waitFor(() => expect(nomes()).toEqual(["/context7-mcp"]));
      expect(screen.getByRole("status")).toHaveTextContent("/context7-mcp · documentação de bibliotecas · tab completa");

      fireEvent.keyDown(campo, { key: "Enter" });
      expect(campo).toHaveValue("/context7-mcp");
      expect(aoEnviarComando).not.toHaveBeenCalled();
      expect(aoEnviar).not.toHaveBeenCalled();
    });

    it("o clique no item completa, mesmo com o nome incompleto, e não roda", async () => {
      const { campo, aoEnviarComando } = renderizar();
      digitar(campo, "/context");

      fireEvent.click(await screen.findByRole("option", { name: /context7-mcp/ }));

      expect(campo).toHaveValue("/context7-mcp");
      expect(aoEnviarComando).not.toHaveBeenCalled();
    });
  });
});

describe("Menu de comandos em inglês", () => {
  afterEach(() => fixarIdiomaParaTestes("pt-BR"));

  it("traduz a descrição e o motivo pelo código do servidor e cai no texto dele sem a chave", () => {
    fixarIdiomaParaTestes("en");
    const comandos: ComandoDoPrompt[] = [
      { nome: "compact", descricao: "Resume o histórico", chaveDaDescricao: "claude.compact", grupo: "motor", acao: "turno", disponivel: true },
      {
        nome: "init",
        descricao: "Cria um CLAUDE.md",
        chaveDaDescricao: "claude.init",
        grupo: "motor",
        acao: "turno",
        disponivel: false,
        motivo: "Grava arquivos: precisa de edição e fora do planejamento",
        codigoDoMotivo: "grava-arquivos",
      },
      { nome: "novo", descricao: "Comando novo do servidor", chaveDaDescricao: "claude.novo", grupo: "motor", acao: "turno", disponivel: true },
      { nome: "relatorio", descricao: "gera o relatório", grupo: "skill", acao: "turno", disponivel: false, motivo: "Motivo novo", codigoDoMotivo: "codigo-novo" },
    ];
    render(<MenuDeComandos id="m" comandos={comandos} ativo={0} carregando={false} aoEscolher={vi.fn()} aoApontar={vi.fn()} />);

    const descricoes = screen.getAllByRole("option").map((opcao) => opcao.querySelector(".menu-de-comandos-descricao")?.textContent);
    expect(descricoes).toEqual([
      "Summarizes the conversation history to free up context",
      "Writes files: needs editing and must be outside plan mode",
      "Comando novo do servidor",
      "Motivo novo",
    ]);
    expect(screen.getAllByRole("option")[1]).toHaveAttribute("title", "Writes files: needs editing and must be outside plan mode");
  });
});
