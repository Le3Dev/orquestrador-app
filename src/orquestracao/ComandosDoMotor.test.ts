import { describe, expect, it } from "vitest";

import {
  classificarTexto,
  comandoBloqueadoNoChatDoClaude,
  ComandosDoInit,
  lerComando,
  listaDoClaude,
  listaDoCodex,
  MOTIVO_GRAVA_ARQUIVOS,
  MOTIVO_NAO_EXISTE_NO_CODEX,
  MOTIVO_SEM_COMANDOS,
  MOTIVO_SKILL_NO_PLANEJAMENTO,
  MOTIVO_SKILL_SEM_EDICAO,
  MOTIVO_SO_NO_TERMINAL,
  textoSeguroParaOChatDoClaude,
} from "./ComandosDoMotor";

const INIT: ComandosDoInit = {
  slashCommands: ["compact", "context", "config", "doctor", "advisor", "deploy", "revisar-pr", "superpowers:brainstorming", "pdf-viewer:open", "__remote-workflow"],
  skills: ["revisar-pr", "superpowers:brainstorming"],
  terminal: ["doctor"],
};

const DESCOBERTOS = [
  { nome: "deploy", descricao: "Sobe para homolog", tipo: "comando" as const },
  { nome: "revisar-pr", descricao: "Revisa o PR", tipo: "skill" as const },
];

function nomes(lista: readonly { nome: string }[]): string[] {
  return lista.map((comando) => comando.nome);
}

describe("lerComando", () => {
  it("separa o nome e o argumento aparado", () => {
    expect(lerComando("/compact  foco no plano  ")).toEqual({ nome: "compact", argumento: "foco no plano" });
    expect(lerComando("/superpowers:brainstorming")).toEqual({ nome: "superpowers:brainstorming", argumento: "" });
  });

  it("não trata como comando o texto comum, o espaço antes da barra nem um caminho", () => {
    expect(lerComando("rode /compact")).toBeNull();
    expect(lerComando(" /config")).toBeNull();
    expect(lerComando("/usr/bin está no PATH?")).toBeNull();
    expect(lerComando("/")).toBeNull();
  });
});

describe("listaDoClaude", () => {
  it("antes do primeiro turno: app, btw, embutidos (liberados e bloqueados) e o disco", () => {
    const lista = listaDoClaude({ init: null, descobertos: DESCOBERTOS, modo: "execucao", nivelDePermissao: "edicao" });

    expect(nomes(lista).slice(0, 5)).toEqual(["clear", "model", "effort", "plan", "btw"]);
    expect(lista.find((comando) => comando.nome === "clear")).toMatchObject({ grupo: "app", acao: "app", disponivel: true });
    expect(lista.find((comando) => comando.nome === "btw")).toMatchObject({ acao: "btw", disponivel: true });
    expect(lista.find((comando) => comando.nome === "compact")).toMatchObject({ grupo: "motor", acao: "turno", disponivel: true });
    expect(lista.find((comando) => comando.nome === "config")).toMatchObject({ disponivel: false });
    expect(lista.find((comando) => comando.nome === "deploy")).toMatchObject({ grupo: "personalizado", descricao: "Sobe para homolog" });
    expect(lista.find((comando) => comando.nome === "revisar-pr")).toMatchObject({ grupo: "skill", disponivel: true });
  });

  it("com o init: só os do motor, com a descrição do disco; embutido desconhecido e interno ficam de fora", () => {
    const lista = listaDoClaude({ init: INIT, descobertos: DESCOBERTOS, modo: "execucao", nivelDePermissao: "edicao" });

    expect(nomes(lista)).not.toContain("advisor");
    expect(nomes(lista)).not.toContain("__remote-workflow");
    expect(lista.find((comando) => comando.nome === "doctor")).toMatchObject({ disponivel: false, motivo: MOTIVO_SO_NO_TERMINAL });
    expect(lista.find((comando) => comando.nome === "superpowers:brainstorming")).toMatchObject({ grupo: "plugin", disponivel: true });
    expect(lista.find((comando) => comando.nome === "pdf-viewer:open")).toMatchObject({ grupo: "plugin", acao: "turno" });
    expect(lista.find((comando) => comando.nome === "revisar-pr")).toMatchObject({ grupo: "skill", descricao: "Revisa o PR" });
    expect(lista.find((comando) => comando.nome === "deploy")).toMatchObject({ grupo: "personalizado" });
    // Sem repetição: o compact do init é o embutido.
    expect(nomes(lista).filter((nome) => nome === "compact")).toHaveLength(1);
  });

  it("marca skills, personalizados e o /init indisponíveis no planejamento e no nível de leitura", () => {
    const planejamento = listaDoClaude({ init: INIT, descobertos: DESCOBERTOS, modo: "planejamento", nivelDePermissao: "edicao" });
    expect(planejamento.find((comando) => comando.nome === "revisar-pr")).toMatchObject({ disponivel: false, motivo: MOTIVO_SKILL_NO_PLANEJAMENTO });
    expect(planejamento.find((comando) => comando.nome === "init")).toMatchObject({ disponivel: false, motivo: MOTIVO_GRAVA_ARQUIVOS });
    // O `allowed-tools` de um comando personalizado grava fora da regra da pasta, como o de uma skill.
    expect(planejamento.find((comando) => comando.nome === "deploy")).toMatchObject({
      grupo: "personalizado",
      disponivel: false,
      motivo: MOTIVO_SKILL_NO_PLANEJAMENTO,
    });

    const leitura = listaDoClaude({ init: INIT, descobertos: DESCOBERTOS, modo: "execucao", nivelDePermissao: "leitura" });
    expect(leitura.find((comando) => comando.nome === "superpowers:brainstorming")).toMatchObject({
      disponivel: false,
      motivo: MOTIVO_SKILL_SEM_EDICAO,
    });
    expect(leitura.find((comando) => comando.nome === "deploy")).toMatchObject({ disponivel: false, motivo: MOTIVO_SKILL_SEM_EDICAO });

    // Sem o init (lista lida do disco) vale a mesma regra.
    const semInit = listaDoClaude({ init: null, descobertos: DESCOBERTOS, modo: "execucao", nivelDePermissao: "leitura" });
    expect(semInit.find((comando) => comando.nome === "deploy")).toMatchObject({ disponivel: false, motivo: MOTIVO_SKILL_SEM_EDICAO });

    const edicao = listaDoClaude({ init: INIT, descobertos: DESCOBERTOS, modo: "execucao", nivelDePermissao: "edicao" });
    expect(edicao.find((comando) => comando.nome === "deploy")).toMatchObject({ disponivel: true });
  });

  it("comando de plugin que o init não lista como skill segue a regra das skills", () => {
    // `pdf-viewer:open` vem só em `slash_commands` (2.1.322), não em `skills`.
    const leitura = listaDoClaude({ init: INIT, descobertos: DESCOBERTOS, modo: "execucao", nivelDePermissao: "leitura" });
    expect(leitura.find((comando) => comando.nome === "pdf-viewer:open")).toMatchObject({
      grupo: "plugin",
      disponivel: false,
      motivo: MOTIVO_SKILL_SEM_EDICAO,
    });

    const planejamento = listaDoClaude({ init: INIT, descobertos: DESCOBERTOS, modo: "planejamento", nivelDePermissao: "edicao" });
    expect(planejamento.find((comando) => comando.nome === "pdf-viewer:open")).toMatchObject({
      disponivel: false,
      motivo: MOTIVO_SKILL_NO_PLANEJAMENTO,
    });

    const edicao = listaDoClaude({ init: INIT, descobertos: DESCOBERTOS, modo: "execucao", nivelDePermissao: "edicao" });
    expect(edicao.find((comando) => comando.nome === "pdf-viewer:open")).toMatchObject({ disponivel: true });
  });
});

describe("códigos para a tela traduzir", () => {
  it("manda o código do motivo e a chave da descrição dos embutidos, bloqueados e do app, mantendo o texto", () => {
    const lista = listaDoClaude({ init: INIT, descobertos: DESCOBERTOS, modo: "planejamento", nivelDePermissao: "leitura" });
    const achar = (nome: string) => lista.find((comando) => comando.nome === nome);

    expect(achar("clear")).toMatchObject({ chaveDaDescricao: "app.clear", descricao: "Começa uma conversa nova (arquiva a atual)" });
    expect(achar("btw")).toMatchObject({ chaveDaDescricao: "app.btw" });
    expect(achar("compact")).toMatchObject({ chaveDaDescricao: "claude.compact" });
    expect(achar("init")).toMatchObject({ chaveDaDescricao: "claude.init", motivo: MOTIVO_GRAVA_ARQUIVOS, codigoDoMotivo: "grava-arquivos" });
    expect(achar("config")).toMatchObject({
      chaveDaDescricao: "claude.config",
      motivo: "Altera a configuração global do Claude Code",
      codigoDoMotivo: "altera-configuracao",
    });
    expect(achar("doctor")).toMatchObject({ chaveDaDescricao: "claude.terminal", codigoDoMotivo: "so-no-terminal" });
    expect(achar("revisar-pr")).toMatchObject({ motivo: MOTIVO_SKILL_NO_PLANEJAMENTO, codigoDoMotivo: "skill-no-planejamento" });
    // A descrição de skill, personalizado e plugin é do autor: sem chave.
    expect(achar("revisar-pr")?.chaveDaDescricao).toBeUndefined();
    expect(achar("deploy")?.chaveDaDescricao).toBeUndefined();
    expect(achar("superpowers:brainstorming")?.chaveDaDescricao).toBeUndefined();

    const leitura = listaDoClaude({ init: null, descobertos: DESCOBERTOS, modo: "execucao", nivelDePermissao: "leitura" });
    expect(leitura.find((comando) => comando.nome === "deploy")).toMatchObject({ motivo: MOTIVO_SKILL_SEM_EDICAO, codigoDoMotivo: "skill-sem-edicao" });
  });

  it("manda os códigos na lista do Codex", () => {
    const lista = listaDoCodex([{ nome: "pdf", descricao: "Lê PDFs", tipo: "skill" }]);
    const achar = (nome: string) => lista.find((comando) => comando.nome === nome);

    expect(achar("review")).toMatchObject({ chaveDaDescricao: "codex.review" });
    expect(achar("new")).toMatchObject({ chaveDaDescricao: "codex.new" });
    expect(achar("context")).toMatchObject({ chaveDaDescricao: "claude.context", codigoDoMotivo: "nao-existe-no-codex" });
    expect(achar("pdf")?.chaveDaDescricao).toBeUndefined();
  });
});

describe("listaDoCodex", () => {
  it("monta os do app, o btw, os do protocolo e as skills", () => {
    const lista = listaDoCodex([{ nome: "pdf", descricao: "Lê PDFs", tipo: "skill" }]);

    expect(lista.find((comando) => comando.nome === "new")).toMatchObject({ acao: "app" });
    expect(lista.find((comando) => comando.nome === "compact")).toMatchObject({ acao: "protocolo" });
    expect(lista.find((comando) => comando.nome === "review")).toMatchObject({ acao: "protocolo" });
    expect(lista.find((comando) => comando.nome === "goal")).toMatchObject({ acao: "protocolo" });
    expect(lista.find((comando) => comando.nome === "pdf")).toMatchObject({ grupo: "skill", acao: "turno", disponivel: true });
  });

  it("mostra os embutidos do Claude mais usados como indisponíveis, sem os outros", () => {
    const lista = listaDoCodex([]);
    for (const nome of ["context", "usage", "cost"]) {
      expect(lista.find((comando) => comando.nome === nome)).toMatchObject({
        grupo: "motor",
        disponivel: false,
        motivo: MOTIVO_NAO_EXISTE_NO_CODEX,
      });
    }
    expect(lista.find((comando) => comando.nome === "context")?.descricao).not.toBe("");
    expect(nomes(lista)).not.toContain("config");
    expect(nomes(lista)).not.toContain("security-review");
    // Uma skill do Codex com o mesmo nome vence.
    expect(listaDoCodex([{ nome: "usage", descricao: "Minha skill", tipo: "skill" }]).find((comando) => comando.nome === "usage")).toMatchObject({
      disponivel: true,
      descricao: "Minha skill",
    });
  });
});

describe("dicas de argumento", () => {
  it("são texto puro (a tela desenha <x> ou [x]) e só o /btw é obrigatório", () => {
    const todos = [
      ...listaDoClaude({ init: INIT, descobertos: DESCOBERTOS, modo: "execucao", nivelDePermissao: "edicao" }),
      ...listaDoCodex([{ nome: "pdf", descricao: "Lê PDFs", tipo: "skill" }]),
    ];
    for (const comando of todos) {
      expect(comando.dicaDeArgumento ?? "").not.toMatch(/[<>[\]]/);
    }
    expect(new Set(todos.filter((comando) => comando.argumentoObrigatorio === true).map((comando) => comando.nome))).toEqual(new Set(["btw"]));
    const doClaude = new Map(todos.map((comando) => [comando.nome, comando]));
    expect(doClaude.get("btw")).toMatchObject({ dicaDeArgumento: "pergunta", argumentoObrigatorio: true });
    expect(doClaude.get("model")).toMatchObject({ dicaDeArgumento: "modelo" });
    expect(doClaude.get("goal")).toMatchObject({ dicaDeArgumento: "objetivo" });
    expect(doClaude.get("goal")?.argumentoObrigatorio).toBeUndefined();
    // Os do init do Claude não trazem dica.
    expect(doClaude.get("superpowers:brainstorming")?.dicaDeArgumento).toBeUndefined();
  });
});

describe("classificarTexto", () => {
  const doClaude = listaDoClaude({ init: INIT, descobertos: DESCOBERTOS, modo: "execucao", nivelDePermissao: "edicao" });
  const doCodex = listaDoCodex([]);

  it("texto comum não é comando", () => {
    expect(classificarTexto("faça o deploy", doClaude, "claude-code")).toEqual({ tipo: "texto" });
  });

  it("app, btw, turno e protocolo", () => {
    expect(classificarTexto("/clear", doClaude, "claude-code")).toEqual({ tipo: "app", nome: "clear", argumento: "" });
    expect(classificarTexto("/model sonnet", doClaude, "claude-code")).toEqual({ tipo: "app", nome: "model", argumento: "sonnet" });
    expect(classificarTexto("/btw o que é isso?", doClaude, "claude-code")).toEqual({ tipo: "btw", nome: "btw", argumento: "o que é isso?" });
    expect(classificarTexto("/compact foco no plano", doClaude, "claude-code")).toEqual({
      tipo: "turno",
      comando: { nome: "compact", argumento: "foco no plano", acao: "turno", grupo: "motor" },
    });
    expect(classificarTexto("/review só o backend", doCodex, "codex")).toEqual({
      tipo: "protocolo",
      comando: { nome: "review", argumento: "só o backend", acao: "protocolo", grupo: "motor" },
    });
  });

  it("bloqueados e desconhecidos", () => {
    expect(classificarTexto("/config theme=dark", doClaude, "claude-code")).toMatchObject({ tipo: "bloqueado", nome: "config" });
    expect(classificarTexto("/login", doClaude, "claude-code")).toMatchObject({ tipo: "bloqueado" });
    expect(classificarTexto("/context", doCodex, "codex")).toMatchObject({ tipo: "bloqueado", motivo: MOTIVO_NAO_EXISTE_NO_CODEX });
    expect(classificarTexto("/nao-existe", doClaude, "claude-code")).toMatchObject({ tipo: "desconhecido", nome: "nao-existe" });
    expect(classificarTexto("/compact", [], "antigravity")).toMatchObject({ tipo: "desconhecido", motivo: MOTIVO_SEM_COMANDOS });
  });

  it("argumento obrigatório só no /btw; os outros rodam sem argumento", () => {
    expect(classificarTexto("/btw", doClaude, "claude-code")).toEqual({
      tipo: "sem_argumento",
      nome: "btw",
      motivo: "O /btw precisa de um argumento (pergunta).",
    });
    expect(classificarTexto("/btw   ", doCodex, "codex")).toMatchObject({ tipo: "sem_argumento" });
    expect(classificarTexto("/compact", doClaude, "claude-code")).toMatchObject({ tipo: "turno", comando: { nome: "compact", argumento: "" } });
    for (const nome of ["compact", "review", "goal"]) {
      expect(classificarTexto(`/${nome}`, doCodex, "codex")).toMatchObject({ tipo: "protocolo", comando: { nome, argumento: "" } });
    }
    for (const nome of ["model", "effort", "plan"]) {
      expect(classificarTexto(`/${nome}`, doClaude, "claude-code")).toEqual({ tipo: "app", nome, argumento: "" });
    }
  });

  it("skill indisponível no planejamento vira bloqueada", () => {
    const planejamento = listaDoClaude({ init: INIT, descobertos: DESCOBERTOS, modo: "planejamento", nivelDePermissao: "edicao" });
    expect(classificarTexto("/revisar-pr 12", planejamento, "claude-code")).toMatchObject({
      tipo: "bloqueado",
      motivo: MOTIVO_SKILL_NO_PLANEJAMENTO,
    });
  });
});

describe("chat rápido do Claude", () => {
  it("bloqueia o que altera configuração, a sessão ou não existe no -p", () => {
    for (const texto of ["/config", "/login", "/clear", "/btw oi", "/model opus", "/effort high", "/permissions"]) {
      expect(comandoBloqueadoNoChatDoClaude(texto, true)).toBe(true);
      expect(comandoBloqueadoNoChatDoClaude(texto, false)).toBe(true);
    }
    for (const texto of ["/compact", "/context", "/model", "/superpowers:brainstorming", "/deploy", "/init", "texto /config"]) {
      expect(comandoBloqueadoNoChatDoClaude(texto, true)).toBe(false);
    }
  });

  it("sem as alterações autorizadas, bloqueia skills, personalizados, de plugin e o /init", () => {
    for (const texto of ["/deploy", "/revisar-pr arg", "/superpowers:brainstorming", "/init", "/constructor"]) {
      expect(comandoBloqueadoNoChatDoClaude(texto, false)).toBe(true);
    }
    for (const texto of ["/compact", "/context", "/model", "olá", "texto /deploy"]) {
      expect(comandoBloqueadoNoChatDoClaude(texto, false)).toBe(false);
    }
  });

  it("escapa o bloqueado com um espaço na frente e deixa o resto como veio", () => {
    expect(textoSeguroParaOChatDoClaude("/config theme=dark", true)).toBe(" /config theme=dark");
    expect(textoSeguroParaOChatDoClaude("/compact", true)).toBe("/compact");
    expect(textoSeguroParaOChatDoClaude("olá", true)).toBe("olá");
    expect(textoSeguroParaOChatDoClaude("/deploy", true)).toBe("/deploy");
    expect(textoSeguroParaOChatDoClaude("/deploy", false)).toBe(" /deploy");
  });
});
