import { fixarIdiomaParaTestes } from "../i18n";
import type { ComandoDoPrompt } from "./api/tipos";
import {
  comandoDoPrompt,
  comandosDoApp,
  completarComando,
  dicaDeComando,
  dicaDoComando,
  formatarDicaDeArgumento,
  dicaDePedidoGrande,
  filtrarComandos,
  juntarComandos,
  lerComandoDigitado,
  nomeSendoDigitado,
  pedeArgumento,
  pedidoGrande,
  textoCompletado,
} from "./comandosDoPrompt";

describe("comandosDoPrompt", () => {
  it("/clear sozinho é o comando de limpar, tolerando espaços e maiúsculas", () => {
    expect(comandoDoPrompt("/clear")).toBe("limpar");
    expect(comandoDoPrompt("  /CLEAR \n")).toBe("limpar");
    expect(comandoDoPrompt("/Clear")).toBe("limpar");
  });

  it("com mais texto, no meio do texto ou incompleto, é um pedido comum", () => {
    expect(comandoDoPrompt("/clear algo")).toBeNull();
    expect(comandoDoPrompt("texto /clear")).toBeNull();
    expect(comandoDoPrompt("/clea")).toBeNull();
    expect(comandoDoPrompt("")).toBeNull();
  });

  it("dá a dica enquanto o texto é o começo de /clear", () => {
    expect(dicaDeComando("/", false)).toBe("/clear — começar uma conversa nova · tab completa");
    expect(dicaDeComando("/cl", false)).toBe("/clear — começar uma conversa nova · tab completa");
    expect(dicaDeComando("/clear", false)).toBe("/clear — começar uma conversa nova · enter");
  });

  it("não dá dica para outros textos", () => {
    expect(dicaDeComando("/x", false)).toBeNull();
    expect(dicaDeComando("/clear algo", false)).toBeNull();
    expect(dicaDeComando("corrija o bug", false)).toBeNull();
    expect(dicaDeComando("", false)).toBeNull();
  });

  it("durante um pedido, a dica avisa que o comando está indisponível", () => {
    expect(dicaDeComando("/clear", true)).toBe("/clear — indisponível durante um pedido · esc cancela");
    expect(dicaDeComando("/cl", true)).toBe("/clear — indisponível durante um pedido · esc cancela");
    expect(dicaDeComando("/x", true)).toBeNull();
  });

  it("o Tab completa só o comando incompleto", () => {
    expect(completarComando("/cl")).toBe("/clear");
    expect(completarComando("/")).toBe("/clear");
    expect(completarComando("/clear")).toBeNull();
    expect(completarComando("/x")).toBeNull();
    expect(completarComando("texto")).toBeNull();
  });

  it("pedido longo ou com lista de 3+ itens é grande", () => {
    expect(pedidoGrande("a".repeat(401))).toBe(true);
    expect(pedidoGrande("a".repeat(400))).toBe(false);
    expect(pedidoGrande("faça:\n- uma coisa\n- outra\n- mais uma")).toBe(true);
    expect(pedidoGrande("faça:\n1. uma coisa\n2) outra\n3. mais uma")).toBe(true);
    expect(pedidoGrande("faça:\n- uma coisa\n- outra")).toBe(false);
  });

  it("sugere planejar o pedido grande só em execução", () => {
    const grande = "a".repeat(500);

    expect(dicaDePedidoGrande(grande, "execucao")).toBe("pedido grande? shift+tab para planejar antes");
    expect(dicaDePedidoGrande(grande, "planejamento")).toBeNull();
    expect(dicaDePedidoGrande("corrija o bug", "execucao")).toBeNull();
  });
});

describe("comandos de barra", () => {
  const comando = (nome: string, grupo: ComandoDoPrompt["grupo"]): ComandoDoPrompt => ({
    nome,
    descricao: nome,
    grupo,
    acao: "turno",
    disponivel: true,
  });

  it("lê o comando inteiro, mas não um caminho nem um texto que só cita a barra", () => {
    expect(lerComandoDigitado(" /Review  src/app.ts ")).toEqual({ nome: "Review", argumento: "src/app.ts" });
    expect(lerComandoDigitado("/btw")).toEqual({ nome: "btw", argumento: "" });
    expect(lerComandoDigitado("/Users/ana/x")).toBeNull();
    expect(lerComandoDigitado("veja /clear")).toBeNull();
    expect(nomeSendoDigitado("/re")).toBe("re");
    expect(nomeSendoDigitado("/review agora")).toBeNull();
  });

  it("filtra com quem começa pelo texto antes de quem só o contém, na ordem dos grupos em cada faixa", () => {
    const lista = [comando("deploy-review", "plugin"), comando("prereview", "motor"), comando("review", "skill"), comando("revisar", "motor")];

    expect(filtrarComandos(lista, "rev").map((item) => item.nome)).toEqual(["revisar", "review", "prereview", "deploy-review"]);
  });

  it("o começo vale também no nome sem o prefixo do plugin; no meio da palavra fica para depois", () => {
    const lista = [
      comando("anthropic-skills:android-widget-builder", "skill"),
      comando("anthropic-skills:built-in-browser", "skill"),
      comando("debug", "motor"),
      comando("btw", "app"),
    ];

    expect(filtrarComandos(lista, "b").map((item) => item.nome)).toEqual([
      "btw",
      "anthropic-skills:built-in-browser",
      "debug",
      "anthropic-skills:android-widget-builder",
    ]);
  });

  it("a lista do servidor vale, mas o /clear segue indisponível durante um pedido", () => {
    const doApp = comandosDoApp({ comPedido: true, comModelo: false, comBtw: false });
    const juntos = juntarComandos(doApp, [{ ...comando("clear", "app"), acao: "app" }, comando("review", "motor")]);

    expect(juntos.map((item) => item.nome)).toEqual(["clear", "review", "plan"]);
    expect(juntos[0]).toMatchObject({ disponivel: false, motivo: "indisponível durante um pedido" });
  });

  it("só o argumento obrigatório pede texto; o opcional ainda ganha o espaço no Tab", () => {
    const btw = comandosDoApp({ comPedido: false, comModelo: true, comBtw: true }).find((item) => item.nome === "btw");
    const compact = { ...comando("compact", "motor"), dicaDeArgumento: "instruções" };

    expect(btw).toMatchObject({ argumentoObrigatorio: true });
    expect(comandosDoApp({ comPedido: false, comModelo: true, comBtw: true }).filter(pedeArgumento).map((item) => item.nome)).toEqual(["btw"]);
    expect(pedeArgumento(compact)).toBe(false);
    expect(textoCompletado(compact)).toBe("/compact ");
    expect(textoCompletado(comando("review", "motor"))).toBe("/review");
  });

  it("a dica do argumento: <x> obrigatório, [x] opcional, sem sinal dobrado", () => {
    const modelo = { ...comando("model", "app"), dicaDeArgumento: "modelo" };
    const pergunta = { ...comando("btw", "app"), acao: "btw" as const, dicaDeArgumento: "pergunta", argumentoObrigatorio: true };

    expect(formatarDicaDeArgumento(modelo)).toBe("[modelo]");
    expect(formatarDicaDeArgumento(pergunta)).toBe("<pergunta>");
    expect(formatarDicaDeArgumento({ ...modelo, dicaDeArgumento: "[modelo]" })).toBe("[modelo]");
    expect(formatarDicaDeArgumento({ ...pergunta, dicaDeArgumento: "<pergunta>" })).toBe("<pergunta>");
    expect(formatarDicaDeArgumento(comando("review", "motor"))).toBeNull();
    expect(dicaDoComando(modelo, false)).toBe("/model [modelo] · model · enter");
    expect(dicaDoComando(pergunta, false)).toBe("/btw <pergunta> · btw · tab completa");
    expect(dicaDoComando(modelo, false, false)).toBe("/model [modelo] · model · tab completa");
  });
});

describe("textos do servidor no idioma da tela", () => {
  afterEach(() => fixarIdiomaParaTestes("pt-BR"));

  const doServidor: ComandoDoPrompt = {
    nome: "config",
    descricao: "Configurações do Claude Code",
    chaveDaDescricao: "claude.config",
    grupo: "motor",
    acao: "turno",
    disponivel: false,
    motivo: "Altera a configuração global do Claude Code",
    codigoDoMotivo: "altera-configuracao",
  };

  it("em inglês, a dica traduz o motivo e a descrição pelos códigos", () => {
    fixarIdiomaParaTestes("en");
    expect(dicaDoComando(doServidor, false)).toBe("/config · Changes the global Claude Code settings");
    expect(dicaDoComando({ ...doServidor, disponivel: true }, false)).toBe("/config · Claude Code settings · enter");
  });

  it("sem a chave no dicionário (ou sem código), fica o texto do servidor; a skill nunca se traduz", () => {
    fixarIdiomaParaTestes("en");
    expect(dicaDoComando({ ...doServidor, codigoDoMotivo: "outro" }, false)).toBe("/config · Altera a configuração global do Claude Code");
    expect(dicaDoComando({ ...doServidor, disponivel: true, chaveDaDescricao: "claude.outro" }, false)).toBe(
      "/config · Configurações do Claude Code · enter",
    );
    const skill: ComandoDoPrompt = { nome: "relatorio", descricao: "gera o relatório", grupo: "skill", acao: "turno", disponivel: true };
    expect(dicaDoComando(skill, false)).toBe("/relatorio · gera o relatório · enter");
  });

  it("o motivo da tela (o /clear durante um pedido) troca o código do servidor", () => {
    fixarIdiomaParaTestes("en");
    const local: ComandoDoPrompt = { nome: "clear", descricao: "x", grupo: "app", acao: "app", disponivel: false, motivo: "local" };
    const [junto] = juntarComandos([local], [{ ...doServidor, nome: "clear", disponivel: true }]);
    expect(junto?.codigoDoMotivo).toBeUndefined();
    expect(dicaDoComando(junto!, false)).toBe("/clear · local");
  });
});
