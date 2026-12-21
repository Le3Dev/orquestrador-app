import { describe, expect, it } from "vitest";

import { abrirOrquestrador } from "./AcaoDoApp";
import { ConversaDoChat, DadosDaConversaDoChat, MOTIVO_DA_INTERRUPCAO, NovaPergunta } from "./ConversaDoChat";
import { ErroDoChat } from "./ErroDoChat";
import { UsoDaResposta } from "./MotorDeChat";
import { PreferenciasDoChat } from "./PreferenciasDoChat";

const agora = new Date("2026-11-04T12:00:00Z");
const uso: UsoDaResposta = { duracaoMs: 10, tokensDeEntrada: 100, tokensDeSaida: 20, modeloUsado: "claude-opus" };

const imagem = { arquivo: "a.png", nome: "x", tipoDeMidia: "image/png", categoria: "imagem", tamanhoEmBytes: 10 } as const;
const documento = {
  arquivo: "d.pdf",
  nome: "relatorio.pdf",
  tipoDeMidia: "application/pdf",
  categoria: "documento",
  tamanhoEmBytes: 1024,
} as const;

function pergunta(texto = "Qual a versão LTS do Node?", extras: Partial<NovaPergunta> = {}): NovaPergunta {
  return { mensagemDoUsuarioId: "u1", mensagemDoClaudeId: "c1", texto, anexos: [], agora, ...extras };
}

describe("ConversaDoChat", () => {
  it("perguntar cria a pergunta concluída e a resposta vazia em andamento", () => {
    const conversa = ConversaDoChat.nova("s1");
    const evento = conversa.perguntar(pergunta("  oi  "));

    expect(evento).toMatchObject({
      tipo: "pergunta_enviada",
      mensagemDoUsuario: { id: "u1", papel: "usuario", texto: "oi", situacao: "concluida", acoes: [] },
      mensagemDoClaude: { id: "c1", papel: "claude", texto: "", situacao: "respondendo" },
    });
    expect(conversa.situacao).toBe("respondendo");
    expect(conversa.perguntaEmAndamento?.texto).toBe("oi");
  });

  it("recusa outra pergunta enquanto há resposta em andamento", () => {
    const conversa = ConversaDoChat.nova("s1");
    conversa.perguntar(pergunta());

    expect(() => conversa.perguntar(pergunta("de novo", { mensagemDoUsuarioId: "u2", mensagemDoClaudeId: "c2" }))).toThrow(
      expect.objectContaining({ motivo: "em_andamento", message: "Já há uma resposta em andamento." }),
    );
  });

  it("recusa texto vazio sem anexos, mas aceita só anexo", () => {
    const conversa = ConversaDoChat.nova("s1");
    expect(() => conversa.perguntar(pergunta("   "))).toThrow("Escreva uma mensagem ou anexe um arquivo.");

    conversa.perguntar(
      pergunta("", { anexos: [{ arquivo: "a.png", nome: "print", tipoDeMidia: "image/png", categoria: "imagem", tamanhoEmBytes: 10 }] }),
    );
    expect(conversa.mensagens[0]?.anexos).toHaveLength(1);
  });

  it("aceita só um documento, sem texto", () => {
    const conversa = ConversaDoChat.nova("s1");

    conversa.perguntar(pergunta("", { anexos: [{ ...documento, tamanhoEmBytes: 2048 }] }));

    expect(conversa.mensagens[0]?.anexos).toEqual([{ ...documento, tamanhoEmBytes: 2048 }]);
    expect(conversa.mensagens[0]?.texto).toBe("");
  });

  it("recusa mais de 5 imagens", () => {
    expect(() =>
      ConversaDoChat.nova("s1").perguntar(pergunta("oi", { anexos: Array.from({ length: 6 }, () => imagem) })),
    ).toThrow(/até 5 imagens/);
  });

  it("recusa mais de 10 anexos e a soma acima de 100 MB", () => {
    expect(() =>
      ConversaDoChat.nova("s1").perguntar(pergunta("oi", { anexos: Array.from({ length: 11 }, () => documento) })),
    ).toThrow(/até 10 arquivos/);

    const grande = { ...documento, tamanhoEmBytes: 32 * 1024 * 1024 };
    expect(() =>
      ConversaDoChat.nova("s1").perguntar(pergunta("oi", { anexos: [grande, grande, grande, grande] })),
    ).toThrow(/100 MB/);
  });

  it("abre de novo uma conversa gravada quando só havia imagens, em `imagens`", () => {
    const gravadaAntes = {
      sessaoId: "s1",
      sessaoIniciada: true,
      mensagens: [
        {
          id: "u1",
          papel: "usuario",
          texto: "veja",
          imagens: [{ arquivo: "a.png", nome: "print", tipoDeMidia: "image/png" }],
          criadaEm: agora.toISOString(),
          situacao: "concluida",
          acoes: [],
          avisos: [],
          uso: null,
        },
      ],
    };

    const reaberta = ConversaDoChat.reconstituir(JSON.parse(JSON.stringify(gravadaAntes)));
    const dados = reaberta.mensagens[0];

    expect(dados?.anexos).toEqual([{ arquivo: "a.png", nome: "print", tipoDeMidia: "image/png", categoria: "imagem" }]);
    expect(dados).not.toHaveProperty("imagens");
  });

  it("acumula os trechos da resposta em andamento e ignora trechos sem resposta", () => {
    const conversa = ConversaDoChat.nova("s1");
    expect(conversa.acrescentarTrecho("perdido")).toBe(false);

    conversa.perguntar(pergunta());
    conversa.acrescentarTrecho("Node ");
    conversa.acrescentarTrecho("24");

    expect(conversa.mensagens[1]?.texto).toBe("Node 24");
  });

  it("concluir grava texto final, ações, avisos e uso, e marca a sessão como iniciada", () => {
    const conversa = ConversaDoChat.nova("s1");
    conversa.perguntar(pergunta());
    conversa.acrescentarTrecho("parcial");
    const acao = abrirOrquestrador("app", "/p/app", null);

    const evento = conversa.concluir("final", [acao], ["aviso"], uso);

    expect(evento).toEqual({
      tipo: "resposta_concluida",
      mensagemId: "c1",
      texto: "final",
      acoes: [acao],
      perguntas: [],
      avisos: ["aviso"],
      uso,
      autorizacaoPendente: null,
    });
    expect(conversa.mensagens[1]).toMatchObject({ texto: "final", situacao: "concluida", acoes: [acao], avisos: ["aviso"], uso });
    expect(conversa.sessaoIniciada).toBe(true);
    expect(conversa.situacao).toBe("ocioso");
  });

  it("resolverAcao guarda a resolução do cartão, não repete e sobrevive a reabrir", () => {
    const conversa = ConversaDoChat.nova("s1");
    conversa.perguntar(pergunta());
    conversa.concluir("final", [abrirOrquestrador("app", "/p/app", null), abrirOrquestrador("api", "/p/api", null)], [], uso);

    expect(conversa.mensagens[1]?.acoesResolvidas).toBeUndefined();
    expect(conversa.resolverAcao("c1", 1, "feita")).toEqual({ tipo: "acao_resolvida", mensagemId: "c1", indice: 1, resolucao: "feita" });
    expect(conversa.resolverAcao("c1", 1, "feita")).toBeNull();
    expect(() => conversa.resolverAcao("c1", 2, "feita")).toThrow();
    expect(() => conversa.resolverAcao("nao-existe", 0, "descartada")).toThrow();

    const reaberta = ConversaDoChat.reconstituir(conversa.paraDados());
    expect(reaberta.mensagens[1]?.acoesResolvidas).toEqual({ "1": "feita" });
  });

  it("concluir com perguntas as leva ao evento e à mensagem, e elas sobrevivem a reabrir", () => {
    const conversa = ConversaDoChat.nova("s1");
    conversa.perguntar(pergunta());
    const perguntas = [
      { pergunta: "Qual banco?", opcoes: [{ rotulo: "Postgres", descricao: "já usado" }, { rotulo: "SQLite", descricao: null }], multipla: false },
    ];

    const evento = conversa.concluir("Preciso decidir.", [], [], uso, null, perguntas);

    expect(evento).toMatchObject({ tipo: "resposta_concluida", perguntas });
    expect(conversa.mensagens[1]?.perguntas).toEqual(perguntas);
    expect(conversa.mensagens[0]?.perguntas).toEqual([]);
    expect(ConversaDoChat.reconstituir(conversa.paraDados()).mensagens[1]?.perguntas).toEqual(perguntas);
  });

  it("mensagem gravada antes do campo perguntas é lida com []", () => {
    const conversa = ConversaDoChat.nova("s1");
    conversa.perguntar(pergunta());
    conversa.concluir("ok", [], [], uso);
    const dados = conversa.paraDados();
    const semCampo = dados.mensagens.map(({ perguntas: _perguntas, ...resto }) => resto);

    const reaberta = ConversaDoChat.reconstituir({ ...dados, mensagens: semCampo as typeof dados.mensagens });

    expect(reaberta.mensagens.map((mensagem) => mensagem.perguntas)).toEqual([[], []]);
  });

  it("falhar guarda o motivo como aviso; com uso, a sessão conta como iniciada", () => {
    const semUso = ConversaDoChat.nova("s1");
    semUso.perguntar(pergunta());
    expect(semUso.falhar("caiu", null)).toEqual({ tipo: "resposta_falhou", mensagemId: "c1", motivo: "caiu", uso: null });
    expect(semUso.mensagens[1]).toMatchObject({ situacao: "falhou", avisos: ["caiu"] });
    expect(semUso.sessaoIniciada).toBe(false);

    const comUso = ConversaDoChat.nova("s2");
    comUso.perguntar(pergunta());
    comUso.falhar("erro do modelo", uso);
    expect(comUso.sessaoIniciada).toBe(true);
  });

  it("a falha por login expirado leva a causa no evento e na mensagem gravada", () => {
    const conversa = ConversaDoChat.nova("s1");
    conversa.perguntar(pergunta());
    const motivo = "Failed to authenticate: OAuth session expired and could not be refreshed";

    expect(conversa.falhar(motivo, null, "login_expirado")).toEqual({
      tipo: "resposta_falhou",
      mensagemId: "c1",
      motivo,
      uso: null,
      causa: "login_expirado",
    });
    const reaberta = ConversaDoChat.reconstituir(JSON.parse(JSON.stringify(conversa.paraDados())));
    // A pergunta continua lá, para repetir, e o motivo técnico fica no aviso.
    expect(reaberta.mensagens[0]).toMatchObject({ papel: "usuario" });
    expect(reaberta.paraDados().mensagens[1]).toMatchObject({ situacao: "falhou", avisos: [motivo], causaDaFalha: "login_expirado" });
  });

  it("registrarSessaoIniciada vale uma vez e sobrevive ao cancelamento", () => {
    const conversa = ConversaDoChat.nova("s1");
    conversa.perguntar(pergunta());
    expect(conversa.registrarSessaoIniciada()).toBe(true);
    expect(conversa.registrarSessaoIniciada()).toBe(false);

    conversa.acrescentarTrecho("meio");
    expect(conversa.cancelar()).toEqual({ tipo: "resposta_cancelada", mensagemId: "c1" });
    expect(conversa.mensagens[1]).toMatchObject({ situacao: "cancelada", texto: "meio" });
    expect(conversa.sessaoIniciada).toBe(true);
  });

  it("cancelar sem resposta em andamento é recusado", () => {
    expect(() => ConversaDoChat.nova("s1").cancelar()).toThrow(
      expect.objectContaining({ motivo: "sem_resposta_em_andamento" }),
    );
  });

  it("limpar troca a sessão, volta sessaoIniciada a falso e esvazia as mensagens", () => {
    const conversa = ConversaDoChat.nova("s1");
    conversa.perguntar(pergunta());
    conversa.concluir("ok", [], [], uso);

    expect(conversa.limpar("s2")).toEqual({ tipo: "conversa_limpa" });
    expect(conversa.sessaoId).toBe("s2");
    expect(conversa.sessaoIniciada).toBe(false);
    expect(conversa.totalDeMensagens).toBe(0);
  });

  it("limpar é recusado durante a resposta", () => {
    const conversa = ConversaDoChat.nova("s1");
    conversa.perguntar(pergunta());
    expect(() => conversa.limpar("s2")).toThrow(expect.objectContaining({ motivo: "em_andamento" }));
    expect(conversa.sessaoId).toBe("s1");
  });

  it("ao reabrir, a resposta que estava em andamento vira falha 'interrompida'", () => {
    const original = ConversaDoChat.nova("s1");
    original.perguntar(pergunta());
    original.acrescentarTrecho("pela metade");

    const reaberta = ConversaDoChat.reconstituir(JSON.parse(JSON.stringify(original.paraDados())));
    const evento = reaberta.interromperRespostaEmAndamento();

    expect(evento).toEqual({ tipo: "resposta_falhou", mensagemId: "c1", motivo: MOTIVO_DA_INTERRUPCAO, uso: null });
    expect(reaberta.mensagens[1]).toMatchObject({ situacao: "falhou", texto: "pela metade" });
    expect(reaberta.interromperRespostaEmAndamento()).toBeNull();
  });

  it("reconstituir recusa dados sem sessão ou sem mensagens", () => {
    expect(() =>
      ConversaDoChat.reconstituir({ sessaoId: "", sessaoIniciada: false, alteracoesAutorizadas: false, mensagens: [] }),
    ).toThrow();
  });
});

describe("ConversaDoChat — autorização para alterar", () => {
  it("nasce sem autorização", () => {
    const conversa = ConversaDoChat.nova("s1");

    expect(conversa.alteracoesAutorizadas).toBe(false);
    expect(conversa.paraDados().alteracoesAutorizadas).toBe(false);
  });

  it("autorizar e revogar geram os eventos; repetir o mesmo estado não gera", () => {
    const conversa = ConversaDoChat.nova("s1");

    expect(conversa.revogarAlteracoes()).toBeNull();
    expect(conversa.autorizarAlteracoes()).toEqual({ tipo: "alteracoes_autorizadas" });
    expect(conversa.alteracoesAutorizadas).toBe(true);
    expect(conversa.autorizarAlteracoes()).toBeNull();

    expect(conversa.revogarAlteracoes()).toEqual({ tipo: "autorizacao_revogada" });
    expect(conversa.alteracoesAutorizadas).toBe(false);
    expect(conversa.revogarAlteracoes()).toBeNull();
  });

  it("vale também durante uma resposta, sem mexer nela", () => {
    const conversa = ConversaDoChat.nova("s1");
    conversa.perguntar(pergunta());

    expect(conversa.autorizarAlteracoes()).toEqual({ tipo: "alteracoes_autorizadas" });
    expect(conversa.situacao).toBe("respondendo");
  });

  it("o /clear começa a conversa nova sem autorização", () => {
    const conversa = ConversaDoChat.nova("s1");
    conversa.autorizarAlteracoes();

    conversa.limpar("s2");

    expect(conversa.alteracoesAutorizadas).toBe(false);
  });

  it("a autorização é gravada com a conversa", () => {
    const conversa = ConversaDoChat.nova("s1");
    conversa.autorizarAlteracoes();

    const reaberta = ConversaDoChat.reconstituir(JSON.parse(JSON.stringify(conversa.paraDados())));

    expect(reaberta.alteracoesAutorizadas).toBe(true);
  });

  it("conversa gravada antes do campo carrega sem autorização, e as mensagens sem pendência", () => {
    const gravadaAntes = JSON.parse(
      JSON.stringify({
        sessaoId: "s1",
        sessaoIniciada: true,
        mensagens: [
          { id: "u1", papel: "usuario", texto: "oi", imagens: [], criadaEm: agora.toISOString(), situacao: "concluida", acoes: [], avisos: [], uso: null },
          { id: "c1", papel: "claude", texto: "olá", imagens: [], criadaEm: agora.toISOString(), situacao: "concluida", acoes: [], avisos: [], uso },
        ],
      }),
    );

    const reaberta = ConversaDoChat.reconstituir(gravadaAntes);

    expect(reaberta.alteracoesAutorizadas).toBe(false);
    expect(reaberta.mensagens.map((mensagem) => mensagem.autorizacaoPendente)).toEqual([null, null]);
  });

  it("concluir guarda a autorização pendente na resposta e no evento", () => {
    const conversa = ConversaDoChat.nova("s1");
    conversa.perguntar(pergunta());

    const evento = conversa.concluir("Preciso da autorização.", [], [], uso, { acao: "editar", detalhe: "src/x.ts" });

    expect(evento).toMatchObject({ tipo: "resposta_concluida", autorizacaoPendente: { acao: "editar", detalhe: "src/x.ts" } });
    expect(conversa.mensagens[1]?.autorizacaoPendente).toEqual({ acao: "editar", detalhe: "src/x.ts" });
    expect(conversa.mensagens[0]?.autorizacaoPendente).toBeNull();

    const reaberta = ConversaDoChat.reconstituir(JSON.parse(JSON.stringify(conversa.paraDados())));
    expect(reaberta.mensagens[1]?.autorizacaoPendente).toEqual({ acao: "editar", detalhe: "src/x.ts" });
  });

  it("concluir sem pendência grava nulo", () => {
    const conversa = ConversaDoChat.nova("s1");
    conversa.perguntar(pergunta());

    expect(conversa.concluir("ok", [], [], uso, null)).toMatchObject({ autorizacaoPendente: null });
    expect(conversa.mensagens[1]?.autorizacaoPendente).toBeNull();
  });
});

describe("ConversaDoChat — origem da pergunta", () => {
  it("pergunta da escuta leva a origem à mensagem e ao evento, e ela sobrevive a reabrir", () => {
    const conversa = ConversaDoChat.nova("s1");

    const evento = conversa.perguntar(pergunta("Qual o prazo do projeto?", { origem: "escuta" }));

    expect(evento).toMatchObject({ tipo: "pergunta_enviada", mensagemDoUsuario: { id: "u1", origem: "escuta" } });
    expect(evento.tipo === "pergunta_enviada" && "origem" in evento.mensagemDoClaude).toBe(false);
    expect(conversa.mensagens[0]?.origem).toBe("escuta");

    const reaberta = ConversaDoChat.reconstituir(JSON.parse(JSON.stringify(conversa.paraDados())));
    expect(reaberta.mensagens[0]?.origem).toBe("escuta");
    expect(reaberta.mensagens[1]).not.toHaveProperty("origem");
  });

  it("pergunta digitada não tem o campo origem", () => {
    const conversa = ConversaDoChat.nova("s1");

    const evento = conversa.perguntar(pergunta("oi"));

    expect(evento.tipo === "pergunta_enviada" && "origem" in evento.mensagemDoUsuario).toBe(false);
    expect(conversa.mensagens.every((mensagem) => !("origem" in mensagem))).toBe(true);
  });

  it("mensagens gravadas antes do campo continuam iguais ao reabrir", () => {
    const gravadaAntes = {
      sessaoId: "s1",
      sessaoIniciada: true,
      alteracoesAutorizadas: false,
      mensagens: [
        { id: "u1", papel: "usuario", texto: "oi", anexos: [], criadaEm: agora.toISOString(), situacao: "concluida", acoes: [], perguntas: [], avisos: [], uso: null, autorizacaoPendente: null },
        { id: "c1", papel: "claude", texto: "olá", anexos: [], criadaEm: agora.toISOString(), situacao: "concluida", acoes: [], perguntas: [], avisos: [], uso, autorizacaoPendente: null },
      ],
    } as const;

    const reaberta = ConversaDoChat.reconstituir(JSON.parse(JSON.stringify(gravadaAntes)));

    expect(reaberta.paraDados()).toEqual(gravadaAntes);
  });

  it("origem desconhecida no arquivo vira ausente", () => {
    const conversa = ConversaDoChat.nova("s1");
    conversa.perguntar(pergunta("oi"));
    conversa.concluir("ok", [], [], uso);
    const dados = JSON.parse(JSON.stringify(conversa.paraDados())) as Record<string, unknown> & {
      mensagens: Record<string, unknown>[];
    };
    const comOrigensInvalidas = {
      ...dados,
      mensagens: [
        { ...dados.mensagens[0], origem: "teclado" },
        { ...dados.mensagens[1], origem: 42 },
      ],
    };

    const reaberta = ConversaDoChat.reconstituir(comOrigensInvalidas as unknown as DadosDaConversaDoChat);

    expect(reaberta.mensagens[0]).not.toHaveProperty("origem");
    expect(reaberta.mensagens[1]).not.toHaveProperty("origem");
  });
});

describe("ConversaDoChat — pausa da resposta", () => {
  const depois = new Date("2026-11-04T12:05:00Z");

  it("pausar marca a resposta, que continua em andamento e bloqueia outra pergunta", () => {
    const conversa = ConversaDoChat.nova("s1");
    conversa.perguntar(pergunta());

    expect(conversa.pausar(depois)).toEqual({ tipo: "resposta_pausada", mensagemId: "c1", desde: depois.toISOString() });
    expect(conversa.respostaPausada).toBe(true);
    expect(conversa.situacao).toBe("respondendo");
    expect(conversa.mensagens[1]).toMatchObject({ situacao: "respondendo", pausadaDesde: depois.toISOString() });
    expect(() => conversa.perguntar(pergunta("outra", { mensagemDoUsuarioId: "u2", mensagemDoClaudeId: "c2" }))).toThrow(
      ErroDoChat,
    );
    expect(() => conversa.limpar("s2")).toThrow(ErroDoChat);
  });

  it("os trechos que chegam pausados ainda entram na resposta", () => {
    const conversa = ConversaDoChat.nova("s1");
    conversa.perguntar(pergunta());
    conversa.pausar(depois);

    expect(conversa.acrescentarTrecho("já saiu")).toBe(true);
    expect(conversa.mensagens[1]?.texto).toBe("já saiu");
  });

  it("continuar tira a pausa; sem pausa é recusado", () => {
    const conversa = ConversaDoChat.nova("s1");
    expect(() => conversa.continuar()).toThrow(expect.objectContaining({ motivo: "sem_pausa" }));
    conversa.perguntar(pergunta());
    expect(() => conversa.continuar()).toThrow(expect.objectContaining({ motivo: "sem_pausa" }));

    conversa.pausar(depois);
    expect(conversa.continuar()).toEqual({ tipo: "resposta_continuada", mensagemId: "c1" });
    expect(conversa.respostaPausada).toBe(false);
    expect(conversa.mensagens[1]).not.toHaveProperty("pausadaDesde");
  });

  it("pausar duas vezes ou sem resposta é recusado", () => {
    const conversa = ConversaDoChat.nova("s1");
    expect(() => conversa.pausar(depois)).toThrow(expect.objectContaining({ motivo: "sem_resposta_em_andamento" }));
    conversa.perguntar(pergunta());
    conversa.pausar(depois);
    expect(() => conversa.pausar(depois)).toThrow(expect.objectContaining({ motivo: "ja_pausada" }));
  });

  it("cancelar, concluir e falhar tiram a pausa", () => {
    for (const encerrar of [
      (conversa: ConversaDoChat) => conversa.cancelar(),
      (conversa: ConversaDoChat) => conversa.concluir("pronto", [], [], uso),
      (conversa: ConversaDoChat) => conversa.falhar("caiu", null),
    ]) {
      const conversa = ConversaDoChat.nova("s1");
      conversa.perguntar(pergunta());
      conversa.pausar(depois);
      encerrar(conversa);
      expect(conversa.respostaPausada).toBe(false);
      expect(conversa.mensagens[1]).not.toHaveProperty("pausadaDesde");
    }
  });

  it("a pausa é gravada; ao subir o servidor, a resposta pausada vira interrompida", () => {
    const conversa = ConversaDoChat.nova("s1");
    conversa.perguntar(pergunta());
    conversa.pausar(depois);

    const reaberta = ConversaDoChat.reconstituir(conversa.paraDados());
    expect(reaberta.respostaPausada).toBe(true);
    expect(reaberta.interromperRespostaEmAndamento()).toMatchObject({ tipo: "resposta_falhou", motivo: MOTIVO_DA_INTERRUPCAO });
    expect(reaberta.mensagens[1]).toMatchObject({ situacao: "falhou" });
    expect(reaberta.mensagens[1]).not.toHaveProperty("pausadaDesde");
  });

  it("pausadaDesde numa mensagem que não está respondendo é ignorado ao reabrir", () => {
    const conversa = ConversaDoChat.nova("s1");
    conversa.perguntar(pergunta());
    conversa.concluir("pronto", [], [], uso);
    const dados = conversa.paraDados();
    dados.mensagens[1] = { ...dados.mensagens[1]!, pausadaDesde: depois.toISOString() };

    expect(ConversaDoChat.reconstituir(dados).mensagens[1]).not.toHaveProperty("pausadaDesde");
  });
});

describe("PreferenciasDoChat", () => {
  it("nasce com sonnet e esforço médio", () => {
    expect(PreferenciasDoChat.padrao().paraDados()).toEqual({
      motor: null,
      modelo: "sonnet",
      esforco: "medio",
      permitirArtefatosOnline: false,
    });
  });

  it("com() cria outra e não altera a original", () => {
    const original = PreferenciasDoChat.padrao();
    const alterada = original.com({ modelo: "fable" });

    expect(alterada.paraDados()).toEqual({
      motor: null,
      modelo: "fable",
      esforco: "medio",
      permitirArtefatosOnline: false,
    });
    expect(original.modelo).toBe("sonnet");
    expect(Object.isFrozen(original)).toBe(true);
  });

  it("recusa modelo e esforço inválidos", () => {
    expect(() => PreferenciasDoChat.de({ modelo: "gpt", esforco: "alto" })).toThrow("Modelo inválido.");
    expect(() => PreferenciasDoChat.de({ modelo: "opus", esforco: "enorme" })).toThrow("Esforço inválido.");
  });

  it("aceita o esforço ultracode", () => {
    expect(PreferenciasDoChat.padrao().com({ esforco: "ultracode" }).paraDados()).toEqual({
      motor: null,
      modelo: "sonnet",
      esforco: "ultracode",
      permitirArtefatosOnline: false,
    });
  });

  it("a opção de artefatos online nasce desligada, liga com com() e recusa o que não é booleano", () => {
    expect(PreferenciasDoChat.padrao().permitirArtefatosOnline).toBe(false);
    expect(PreferenciasDoChat.padrao().com({ permitirArtefatosOnline: true }).permitirArtefatosOnline).toBe(true);
    expect(() => PreferenciasDoChat.de({ modelo: "opus", esforco: "alto", permitirArtefatosOnline: "sim" })).toThrow(
      "A opção de artefatos online deve ser verdadeira ou falsa.",
    );
  });

  it("dados gravados antes da opção (sem o campo) valem desligado", () => {
    expect(PreferenciasDoChat.de({ modelo: "opus", esforco: "alto" }).permitirArtefatosOnline).toBe(false);
  });
});
