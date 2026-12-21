import path from "node:path";

import { describe, expect, it } from "vitest";

import { ConfiguracaoDoOrquestrador } from "./ConfiguracaoDoOrquestrador";
import { ConsumoDoTurno } from "./ConsumoDoTurno";
import { ErroDeOrquestracao } from "./ErroDeOrquestracao";
import { ErroDeFilaCheia, LIMITE_DA_FILA, Orquestrador, TAMANHO_MAXIMO_DO_NOME } from "./Orquestrador";
import { PastaDeTrabalho } from "./PastaDeTrabalho";
import { PedidoNaFila } from "./PedidoNaFila";
import { PredefinicaoDeConfiguracao, predefinicaoPorNome } from "./PredefinicaoDeConfiguracao";
import { UsoDeTokens } from "./UsoDeTokens";

const raiz = path.resolve("/projetos");
const agora = new Date("2026-10-28T12:00:00Z");
const uso = { duracaoMs: 1000, tokensDeEntrada: 10, tokensDeSaida: 5, subagentesLancados: 2 };

function novoOrquestrador(): Orquestrador {
  return Orquestrador.criar({
    id: "o1",
    nome: "  Painel  ",
    pastaDeTrabalho: PastaDeTrabalho.dentroDe(raiz, "painel"),
    sessaoId: "s1",
    configuracao: ConfiguracaoDoOrquestrador.de({
      modeloDoOrquestrador: "opus",
      modeloDosSubagentes: "sonnet",
      quantidadeDeSubagentes: { modo: "automatica", limite: 3 },
      nivelDePermissao: "leitura",
    }),
    agora,
  });
}

function capturarErro(acao: () => unknown): ErroDeOrquestracao {
  try {
    acao();
  } catch (erro) {
    if (erro instanceof ErroDeOrquestracao) {
      return erro;
    }
  }
  throw new Error("Era esperado um ErroDeOrquestracao.");
}

describe("Orquestrador", () => {
  it("nasce ocioso, com o nome aparado e sem sessão iniciada", () => {
    const orquestrador = novoOrquestrador();

    expect(orquestrador.nome).toBe("Painel");
    expect(orquestrador.situacao).toBe("ocioso");
    expect(orquestrador.sessaoIniciada).toBe(false);
  });

  it("recusa nome vazio", () => {
    const erro = capturarErro(() =>
      Orquestrador.criar({
        id: "o1",
        nome: "   ",
        pastaDeTrabalho: PastaDeTrabalho.dentroDe(raiz, "painel"),
        sessaoId: "s1",
        configuracao: novoOrquestrador().configuracao,
        agora,
      }),
    );
    expect(erro.motivo).toBe("dados_invalidos");
  });

  it("recusa um segundo turno enquanto o primeiro está em andamento", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "analise o projeto", agora);

    const erro = capturarErro(() => orquestrador.iniciarTurno("t2", "outra coisa", agora));

    expect(erro.motivo).toBe("turno_em_andamento");
    expect(orquestrador.situacao).toBe("trabalhando");
  });

  it("aceita um novo turno depois que o anterior termina", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "analise o projeto", agora);
    orquestrador.concluirTurno("t1", "pronto", uso, agora);

    const evento = orquestrador.iniciarTurno("t2", "e agora?", agora);

    expect(evento).toMatchObject({ tipo: "turno_iniciado", turnoId: "t2", texto: "e agora?" });
    expect(orquestrador.totalDeTurnos).toBe(2);
  });

  it("marca a sessão como iniciada quando o motor avisa", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "oi", agora);

    orquestrador.registrarDoMotor("t1", { tipo: "sessao_iniciada" });

    expect(orquestrador.sessaoIniciada).toBe(true);
  });

  it("a origem do turno vai no evento e nos dados; ausente (turno antigo) lê como usuário", () => {
    const orquestrador = novoOrquestrador();
    const comum = orquestrador.iniciarTurno("t1", "oi", agora);
    expect(comum).not.toHaveProperty("origem");
    orquestrador.concluirTurno("t1", "pronto", uso, agora);
    const evento = orquestrador.iniciarTurno("t2", "Retome", agora, [], "execucao", undefined, false, null, null, "continuacao");
    expect(evento).toMatchObject({ tipo: "turno_iniciado", origem: "continuacao" });

    const dados = orquestrador.paraDados();
    expect(dados.turnos.map((turno) => turno.origem)).toEqual([undefined, "continuacao"]);
    const reaberto = Orquestrador.reconstituir(dados);
    expect(reaberto.ultimoTurno?.origem).toBe("continuacao");
    expect(reaberto.paraDados().turnos[0]?.origem).toBeUndefined();
  });

  it("o turno guarda se o motor anunciou a sessão nele; a marca sobrevive à gravação e falta (null) nos antigos", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "oi", agora);
    orquestrador.concluirTurno("t1", "pronto", uso, agora);
    orquestrador.iniciarTurno("t2", "de novo", agora);
    expect(orquestrador.ultimoTurno?.sessaoIniciada).toBe(false);

    orquestrador.registrarDoMotor("t2", { tipo: "sessao_iniciada" });

    const dados = orquestrador.paraDados();
    expect(dados.turnos.map((turno) => turno.sessaoIniciada)).toEqual([false, true]);
    expect(Orquestrador.reconstituir(dados).ultimoTurno?.sessaoIniciada).toBe(true);
    const { sessaoIniciada: _semMarca, ...antigo } = dados.turnos[1] as NonNullable<(typeof dados.turnos)[1]>;
    expect(Orquestrador.reconstituir({ ...dados, turnos: [antigo] }).ultimoTurno?.sessaoIniciada).toBeNull();
  });

  it("ao cancelar, encerra o turno e os subagentes que ainda rodavam", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "analise", agora);
    orquestrador.registrarDoMotor("t1", { tipo: "subagente_iniciado", subagenteId: "a", descricao: "A", tarefa: "" });
    orquestrador.registrarDoMotor("t1", { tipo: "subagente_iniciado", subagenteId: "b", descricao: "B", tarefa: "" });
    orquestrador.registrarDoMotor("t1", {
      tipo: "subagente_concluido",
      subagenteId: "a",
      situacao: "concluido",
      resumo: "feito",
      tokens: 100,
      duracaoMs: 2000,
    });

    const evento = orquestrador.cancelarTurno("t1", agora);

    const turno = orquestrador.paraDados().turnos[0];
    expect(evento).toEqual({ tipo: "turno_cancelado", turnoId: "t1" });
    expect(turno?.situacao).toBe("cancelado");
    expect(turno?.subagentes.map((subagente) => subagente.situacao)).toEqual(["concluido", "cancelado"]);
    expect(orquestrador.situacao).toBe("ocioso");
  });

  it("não aceita eventos de um turno que já terminou", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "analise", agora);
    orquestrador.falharTurno("t1", "sem cota", agora);

    const erro = capturarErro(() => orquestrador.registrarDoMotor("t1", { tipo: "texto_do_orquestrador", texto: "x" }));

    expect(erro.motivo).toBe("sem_turno_em_andamento");
  });

  it("alterar a configuração vale para o próximo turno e mantém o que não mudou", () => {
    const orquestrador = novoOrquestrador();

    orquestrador.alterarConfiguracao({ quantidadeDeSubagentes: { modo: "fixa", limite: 2 } });
    const evento = orquestrador.iniciarTurno("t1", "analise", agora);

    expect(evento).toMatchObject({
      configuracao: {
        modeloDoOrquestrador: "opus",
        quantidadeDeSubagentes: { modo: "fixa", limite: 2 },
      },
    });
  });

  it("interrompe o turno pendente ao reabrir o histórico", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "analise", agora);

    const reaberto = Orquestrador.reconstituir(orquestrador.paraDados());
    const evento = reaberto.interromperTurnoEmAndamento(agora);

    expect(evento).toEqual({ tipo: "turno_interrompido", turnoId: "t1" });
    expect(reaberto.situacao).toBe("ocioso");
    expect(reaberto.interromperTurnoEmAndamento(agora)).toBeNull();
  });
});

describe("Orquestrador ao renomear", () => {
  it("troca o nome aparado, registra orquestrador_renomeado e o nome sobrevive a reabrir", () => {
    const orquestrador = novoOrquestrador();

    const evento = orquestrador.renomear("  Backlog do app  ");

    expect(evento).toEqual({ tipo: "orquestrador_renomeado", nome: "Backlog do app" });
    expect(orquestrador.nome).toBe("Backlog do app");
    expect(Orquestrador.reconstituir(orquestrador.paraDados()).nome).toBe("Backlog do app");
  });

  it("recusa nome vazio ou acima do limite e mantém o anterior", () => {
    const orquestrador = novoOrquestrador();

    expect(capturarErro(() => orquestrador.renomear("   ")).motivo).toBe("dados_invalidos");
    expect(capturarErro(() => orquestrador.renomear("x".repeat(TAMANHO_MAXIMO_DO_NOME + 1))).motivo).toBe(
      "dados_invalidos",
    );
    expect(orquestrador.nome).toBe("Painel");
    expect(orquestrador.renomear("x".repeat(TAMANHO_MAXIMO_DO_NOME))).toMatchObject({ tipo: "orquestrador_renomeado" });
  });

  it("o mesmo nome não conta como alteração", () => {
    expect(novoOrquestrador().renomear(" Painel ")).toBeNull();
  });

  it("vale com um turno em andamento, sem mexer nele", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "analise", agora);

    orquestrador.renomear("Outro nome");

    expect(orquestrador.nome).toBe("Outro nome");
    expect(orquestrador.situacao).toBe("trabalhando");
    expect(orquestrador.turnoEmAndamento?.id).toBe("t1");
  });
});

describe("Orquestrador no modo de planejamento", () => {
  function comPlanoPendente(): Orquestrador {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "planeje a migração", agora, [], "planejamento");
    orquestrador.concluirTurno("t1", "1. ... 2. ...", uso, agora);
    return orquestrador;
  }

  it("um turno começa em execução por padrão e o evento leva o modo", () => {
    const orquestrador = novoOrquestrador();

    expect(orquestrador.iniciarTurno("t1", "analise", agora)).toMatchObject({ tipo: "turno_iniciado", modo: "execucao" });
    expect(orquestrador.paraDados().turnos[0]).toMatchObject({ modo: "execucao", decisaoDoPlano: null });
  });

  it("recusa aprovar ou descartar sem plano pendente", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "analise", agora);
    orquestrador.concluirTurno("t1", "pronto", uso, agora);

    const erro = capturarErro(() => orquestrador.aprovarPlano());

    expect(erro.motivo).toBe("sem_plano_pendente");
    expect(erro.message).toBe('"Painel" não tem plano aguardando aprovação.');
    expect(capturarErro(() => orquestrador.descartarPlano()).motivo).toBe("sem_plano_pendente");
  });

  it("o plano só fica pendente quando o turno de planejamento conclui", () => {
    const orquestrador = novoOrquestrador();
    const inicio = orquestrador.iniciarTurno("t1", "planeje", agora, [], "planejamento");

    expect(inicio).toMatchObject({ tipo: "turno_iniciado", turnoId: "t1", modo: "planejamento" });
    expect(orquestrador.turnoComPlanoPendente).toBeNull();

    orquestrador.concluirTurno("t1", "o plano", uso, agora);

    expect(orquestrador.turnoComPlanoPendente?.id).toBe("t1");
    expect(orquestrador.paraDados().turnos[0]).toMatchObject({ modo: "planejamento", decisaoDoPlano: "pendente" });
  });

  it("a falha por login expirado leva a causa no evento; as outras não", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "analise", agora);
    expect(orquestrador.falharTurno("t1", "sessão expirou", agora, "login_expirado")).toEqual({
      tipo: "turno_falhou",
      turnoId: "t1",
      motivo: "sessão expirou",
      causa: "login_expirado",
    });
    orquestrador.iniciarTurno("t2", "de novo", agora);
    expect(orquestrador.falharTurno("t2", "sem cota", agora, "limite_de_uso")).toEqual({ tipo: "turno_falhou", turnoId: "t2", motivo: "sem cota" });
  });

  it("um planejamento que falha não deixa plano pendente", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "planeje", agora, [], "planejamento");
    orquestrador.falharTurno("t1", "sem cota", agora);

    expect(orquestrador.turnoComPlanoPendente).toBeNull();
  });

  it("aprova o plano uma única vez", () => {
    const orquestrador = comPlanoPendente();

    expect(orquestrador.aprovarPlano()).toEqual({ tipo: "plano_aprovado", turnoId: "t1" });
    expect(orquestrador.paraDados().turnos[0]?.decisaoDoPlano).toBe("aprovado");
    expect(orquestrador.turnoComPlanoPendente).toBeNull();
    expect(capturarErro(() => orquestrador.aprovarPlano()).motivo).toBe("sem_plano_pendente");
    expect(capturarErro(() => orquestrador.descartarPlano()).motivo).toBe("sem_plano_pendente");
  });

  it("descarta o plano", () => {
    const orquestrador = comPlanoPendente();

    expect(orquestrador.descartarPlano()).toEqual({ tipo: "plano_descartado", turnoId: "t1" });
    expect(orquestrador.paraDados().turnos[0]?.decisaoDoPlano).toBe("descartado");
    expect(capturarErro(() => orquestrador.aprovarPlano()).motivo).toBe("sem_plano_pendente");
  });

  it("um pedido novo deixa o plano anterior para trás", () => {
    const orquestrador = comPlanoPendente();

    orquestrador.iniciarTurno("t2", "planeje de outro jeito", agora, [], "planejamento");

    expect(orquestrador.turnoComPlanoPendente).toBeNull();
    expect(capturarErro(() => orquestrador.aprovarPlano()).motivo).toBe("sem_plano_pendente");

    orquestrador.concluirTurno("t2", "plano novo", uso, agora);

    expect(orquestrador.aprovarPlano()).toEqual({ tipo: "plano_aprovado", turnoId: "t2" });
  });

  it("o turno de planejamento concluído publica o plano pendente no evento", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "planeje", agora, [], "planejamento");

    expect(orquestrador.concluirTurno("t1", "o plano", uso, agora)).toEqual({
      tipo: "turno_concluido",
      turnoId: "t1",
      resposta: "o plano",
      uso,
      planoPendente: true,
      perguntas: [],
      permissoes: [],
    });
  });

  it("um turno de execução que propôs plano deixa o plano pendente", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "refatore tudo", agora);

    const evento = orquestrador.concluirTurno("t1", "proponho: 1. ... 2. ...", uso, agora, true);

    expect(evento).toMatchObject({ tipo: "turno_concluido", turnoId: "t1", planoPendente: true });
    expect(orquestrador.turnoComPlanoPendente?.id).toBe("t1");
    expect(orquestrador.paraDados().turnos[0]).toMatchObject({ modo: "execucao", decisaoDoPlano: "pendente" });
    expect(orquestrador.aprovarPlano()).toEqual({ tipo: "plano_aprovado", turnoId: "t1" });
  });

  it("um turno de execução sem plano proposto conclui sem pendência", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "analise", agora);

    expect(orquestrador.concluirTurno("t1", "pronto", uso, agora)).toMatchObject({ planoPendente: false });
    expect(orquestrador.turnoComPlanoPendente).toBeNull();
  });

  it("mantém o plano pendente ao reabrir o histórico", () => {
    const reaberto = Orquestrador.reconstituir(comPlanoPendente().paraDados());

    expect(reaberto.turnoComPlanoPendente?.id).toBe("t1");
  });

  it("as perguntas da resposta vão ao evento e ao turno, convivem com o plano e sobrevivem a reabrir", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "refatore tudo", agora);
    const perguntas = [
      { pergunta: "Qual banco?", opcoes: [{ rotulo: "Postgres", descricao: "já usado" }, { rotulo: "SQLite", descricao: null }], multipla: false },
    ];

    const evento = orquestrador.concluirTurno("t1", "proponho", uso, agora, true, perguntas);

    expect(evento).toMatchObject({ tipo: "turno_concluido", planoPendente: true, perguntas });
    expect(orquestrador.paraDados().turnos[0]).toMatchObject({ decisaoDoPlano: "pendente", perguntas });
    expect(orquestrador.ultimoTurno?.perguntas).toEqual(perguntas);
    expect(Orquestrador.reconstituir(orquestrador.paraDados()).paraDados().turnos[0]?.perguntas).toEqual(perguntas);
  });

  describe("pedidos de permissão", () => {
    const pedido = { id: "p1", integracao: "gmail", nomeDaIntegracao: "Gmail", motivo: "ler e-mails", estado: "pendente" as const };

    function comPedido(): Orquestrador {
      const orquestrador = novoOrquestrador();
      orquestrador.iniciarTurno("t1", "leia meus e-mails", agora);
      orquestrador.concluirTurno("t1", "preciso de acesso", uso, agora, false, [], [], [pedido]);
      return orquestrador;
    }

    it("vão ao evento e ao turno e sobrevivem a reabrir; dados antigos valem []", () => {
      const orquestrador = novoOrquestrador();
      orquestrador.iniciarTurno("t1", "x", agora);
      const evento = orquestrador.concluirTurno("t1", "ok", uso, agora, false, [], [], [pedido]);

      expect(evento).toMatchObject({ tipo: "turno_concluido", permissoes: [pedido] });
      const reaberto = Orquestrador.reconstituir(orquestrador.paraDados());
      expect(reaberto.ultimoTurno?.permissoes).toEqual([pedido]);

      const dados = orquestrador.paraDados();
      delete dados.turnos[0]?.permissoes;
      expect(Orquestrador.reconstituir(dados).ultimoTurno?.permissoes).toEqual([]);
    });

    it("pedido de opção também é gravado, relido e resolvido; o de integração sem tipo continua lendo", () => {
      const daOpcao = { id: "p2", tipo: "opcao" as const, opcao: "edicao" as const, nomeDaOpcao: "Edição de arquivos", motivo: "editar", estado: "pendente" as const };
      const orquestrador = novoOrquestrador();
      orquestrador.iniciarTurno("t1", "x", agora);
      orquestrador.concluirTurno("t1", "ok", uso, agora, false, [], [], [pedido, daOpcao]);

      const reaberto = Orquestrador.reconstituir(orquestrador.paraDados());
      expect(reaberto.ultimoTurno?.permissoes).toEqual([pedido, daOpcao]);
      expect(reaberto.ultimoTurno?.permissoes[0]).not.toHaveProperty("tipo");
      expect(reaberto.resolverPermissao("p2", "recusada")).toMatchObject({ pedido: { ...daOpcao, estado: "recusada" } });
    });

    it("resolver grava o estado, emite permissao_resolvida e repetir a mesma resolução vale", () => {
      const orquestrador = comPedido();

      const evento = orquestrador.resolverPermissao("p1", "permitida");

      expect(evento).toEqual({
        tipo: "permissao_resolvida",
        orquestradorId: orquestrador.id,
        pedido: { ...pedido, estado: "permitida" },
      });
      expect(orquestrador.ultimoTurno?.permissoes[0]?.estado).toBe("permitida");
      expect(orquestrador.resolverPermissao("p1", "permitida")).toMatchObject({ pedido: { estado: "permitida" } });
      expect(() => orquestrador.resolverPermissao("p1", "recusada")).toThrow("já foi permitido");
    });

    it("pedido inexistente é nao_encontrado", () => {
      expect(() => comPedido().resolverPermissao("nada", "recusada")).toThrow("não encontrado");
    });
  });

  it("um turno sem perguntas fica com perguntas vazias", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "analise", agora);

    expect(orquestrador.concluirTurno("t1", "pronto", uso, agora)).toMatchObject({ perguntas: [] });
    expect(orquestrador.paraDados().turnos[0]?.perguntas).toEqual([]);
  });

  it("reabre turnos gravados antes do modo de planejamento como execução", () => {
    const dados = novoOrquestrador().paraDados();
    const turnoAntigo = {
      id: "t0",
      texto: "antigo",
      iniciadoEm: "2026-10-28T10:00:00.000Z",
      encerradoEm: "2026-10-28T10:01:00.000Z",
      situacao: "concluido" as const,
      resposta: "ok",
      motivoDaFalha: null,
      uso: null,
      subagentes: [],
      anexos: [],
    };

    const reaberto = Orquestrador.reconstituir({ ...dados, turnos: [turnoAntigo] });

    expect(reaberto.paraDados().turnos[0]).toMatchObject({ modo: "execucao", decisaoDoPlano: null, perguntas: [] });
    expect(reaberto.ultimoTurno?.modo).toBe("execucao");
    expect(reaberto.turnoComPlanoPendente).toBeNull();
  });
});

describe("Orquestrador ao limpar a conversa", () => {
  function comConversa(): Orquestrador {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "analise", agora);
    orquestrador.registrarDoMotor("t1", { tipo: "sessao_iniciada" });
    orquestrador.concluirTurno("t1", "pronto", uso, agora);
    return orquestrador;
  }

  it("troca a sessão, zera os turnos e volta a pedir uma sessão nova", () => {
    const orquestrador = comConversa();
    orquestrador.iniciarTurno("t2", "planeje", agora, [], "planejamento");
    orquestrador.concluirTurno("t2", "o plano", uso, agora);

    const evento = orquestrador.limparConversa("s2");

    expect(evento).toEqual({
      tipo: "conversa_limpa",
      turnosAnteriores: 2,
      planoDescartado: true,
      worktreeComAlteracoes: false,
    });
    expect(orquestrador.sessaoId).toBe("s2");
    expect(orquestrador.sessaoIniciada).toBe(false);
    expect(orquestrador.totalDeTurnos).toBe(0);
    expect(orquestrador.ultimoTurno).toBeNull();
    expect(orquestrador.turnoComPlanoPendente).toBeNull();
    expect(capturarErro(() => orquestrador.aprovarPlano()).motivo).toBe("sem_plano_pendente");
  });

  it("mantém nome, configuração e worktree, e avisa do worktree com alterações", () => {
    const orquestrador = comConversa();
    orquestrador.alterarConfiguracao({ nivelDePermissao: "edicao" });
    orquestrador.usarWorktree("orquestrador/o1", "/worktrees/o1");
    orquestrador.liberarWorktree();

    const evento = orquestrador.limparConversa("s2");

    expect(evento).toMatchObject({ planoDescartado: false, worktreeComAlteracoes: true, turnosAnteriores: 1 });
    expect(orquestrador.nome).toBe("Painel");
    expect(orquestrador.configuracao.nivelDePermissao).toBe("edicao");
    expect(orquestrador.worktree).toEqual({ branch: "orquestrador/o1", caminho: "/worktrees/o1", ativo: false });
  });

  it("recusa limpar com um turno em andamento", () => {
    const orquestrador = comConversa();
    orquestrador.iniciarTurno("t2", "outra", agora);

    const erro = capturarErro(() => orquestrador.limparConversa("s2"));

    expect(erro.motivo).toBe("turno_em_andamento");
    expect(erro.message).toBe('Cancele o pedido em andamento de "Painel" antes de limpar a conversa.');
    expect(orquestrador.sessaoId).toBe("s1");
    expect(orquestrador.totalDeTurnos).toBe(2);
  });

  it("a conversa limpa sobrevive a gravar e reabrir", () => {
    const orquestrador = comConversa();
    orquestrador.limparConversa("s2");

    const dados = orquestrador.paraDados();
    const reaberto = Orquestrador.reconstituir(dados);

    expect(dados).toMatchObject({ sessaoId: "s2", sessaoIniciada: false, turnos: [] });
    expect(reaberto.sessaoId).toBe("s2");
    expect(reaberto.sessaoIniciada).toBe(false);
    expect(reaberto.totalDeTurnos).toBe(0);
    expect(reaberto.paraDados()).toEqual(dados);
  });

  it("aceita um turno novo depois de limpar", () => {
    const orquestrador = comConversa();
    orquestrador.limparConversa("s2");

    orquestrador.iniciarTurno("t3", "do zero", agora);

    expect(orquestrador.totalDeTurnos).toBe(1);
    expect(orquestrador.ultimoTurno?.id).toBe("t3");
  });
});

describe("Orquestrador e a opção de commit e push", () => {
  it("reabre a configuração gravada antes da opção de commit e push como desligada", () => {
    const dados = novoOrquestrador().paraDados();
    const { permitirCommitEPush: _semOCampo, ...configuracaoAntiga } = dados.configuracao;

    const reaberto = Orquestrador.reconstituir({ ...dados, configuracao: configuracaoAntiga });

    expect(reaberto.configuracao.permitirCommitEPush).toBe(false);
    expect(reaberto.paraDados().configuracao.permitirCommitEPush).toBe(false);
  });

  it("o turno iniciado leva a cópia da configuração com a opção de commit e push", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.alterarConfiguracao({ permitirCommitEPush: true });

    const evento = orquestrador.iniciarTurno("t1", "commite", agora);

    expect(evento).toMatchObject({ tipo: "turno_iniciado", configuracao: { permitirCommitEPush: true } });
  });

  it("a alteração de configuração publica a opção de commit e push", () => {
    expect(novoOrquestrador().alterarConfiguracao({ nivelDePermissao: "edicao" })).toMatchObject({
      tipo: "configuracao_alterada",
      configuracao: { nivelDePermissao: "edicao", permitirCommitEPush: false },
    });
  });
});

describe("Orquestrador e o esforço de raciocínio", () => {
  it("reabre a configuração gravada antes do esforço existir com o esforço padrão", () => {
    const dados = novoOrquestrador().paraDados();
    const {
      esforcoDoOrquestrador: _semOrquestrador,
      esforcoDosSubagentes: _semSubagentes,
      ...configuracaoAntiga
    } = dados.configuracao;

    const reaberto = Orquestrador.reconstituir({ ...dados, configuracao: configuracaoAntiga });

    expect(reaberto.paraDados().configuracao).toMatchObject({
      esforcoDoOrquestrador: "padrao",
      esforcoDosSubagentes: "padrao",
    });
  });

  it("o turno iniciado e a alteração de configuração levam os dois esforços", () => {
    const orquestrador = novoOrquestrador();

    expect(orquestrador.alterarConfiguracao({ esforcoDoOrquestrador: "extra_alto" })).toMatchObject({
      tipo: "configuracao_alterada",
      configuracao: { esforcoDoOrquestrador: "extra_alto", esforcoDosSubagentes: "padrao" },
    });
    expect(orquestrador.iniciarTurno("t1", "analise", agora)).toMatchObject({
      tipo: "turno_iniciado",
      configuracao: { esforcoDoOrquestrador: "extra_alto", esforcoDosSubagentes: "padrao" },
    });
  });
});

describe("Orquestrador e a economia de tokens", () => {
  const consumo = ConsumoDoTurno.criar({
    principal: UsoDeTokens.criar({ entrada: 6, criacaoDeCache: 33062, leituraDeCache: 62885, saida: 383 }),
    subagentes: UsoDeTokens.vazio,
    subagentesMedidos: 0,
    parcial: false,
    modeloDoPrincipal: "claude-opus-5-5",
  });

  function economico(): PredefinicaoDeConfiguracao {
    const predefinicao = predefinicaoPorNome("economico");
    if (predefinicao === null) {
      throw new Error("predefinição econômica ausente");
    }
    return predefinicao;
  }

  it("aplicar a predefinição registra configuracao_alterada com o nome dela", () => {
    const orquestrador = novoOrquestrador();
    expect(orquestrador.predefinicaoCorrespondente).toBeNull();

    const evento = orquestrador.aplicarPredefinicao(economico());

    expect(evento).toEqual({
      tipo: "configuracao_alterada",
      configuracao: orquestrador.configuracao.paraDados(),
      predefinicao: "economico",
    });
    expect(orquestrador.configuracao.paraDados()).toMatchObject({
      modeloDosSubagentes: "sonnet",
      esforcoDoOrquestrador: "medio",
      nivelDePermissao: "leitura",
    });
    expect(orquestrador.predefinicaoCorrespondente).toBe("economico");

    orquestrador.alterarConfiguracao({ esforcoDoOrquestrador: "alto" });
    expect(orquestrador.predefinicaoCorrespondente).toBeNull();
  });

  it("registra o consumo de um turno concluído como veio", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "analise", agora);
    orquestrador.concluirTurno("t1", "ok", uso, agora);

    expect(orquestrador.registrarConsumoDoTurno("t1", consumo)).toEqual({
      tipo: "consumo_do_turno_medido",
      turnoId: "t1",
      consumo: consumo.paraDados(),
    });
  });

  it("marca como parcial o consumo de um turno cancelado ou com falha", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "analise", agora);
    orquestrador.cancelarTurno("t1", agora);
    orquestrador.iniciarTurno("t2", "de novo", agora);
    orquestrador.falharTurno("t2", "caiu", agora);

    expect(orquestrador.registrarConsumoDoTurno("t1", consumo)).toMatchObject({ consumo: { parcial: true } });
    expect(orquestrador.registrarConsumoDoTurno("t2", consumo)).toMatchObject({ consumo: { parcial: true } });
  });

  it("recusa registrar consumo de turno em andamento ou desconhecido", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "analise", agora);

    expect(capturarErro(() => orquestrador.registrarConsumoDoTurno("t1", consumo)).motivo).toBe(
      "sem_turno_em_andamento",
    );
    expect(capturarErro(() => orquestrador.registrarConsumoDoTurno("t9", consumo)).motivo).toBe(
      "sem_turno_em_andamento",
    );
  });
});

describe("Orquestrador e a fila de pedidos", () => {
  function pedido(id: string, texto = `pedido ${id}`): PedidoNaFila {
    return PedidoNaFila.criar({ id, texto, modo: "execucao", enfileiradoEm: agora });
  }

  it("enfileira até o limite, com ou sem turno em andamento, e recusa o seguinte", () => {
    const orquestrador = novoOrquestrador();

    expect(orquestrador.enfileirarPedido(pedido("p1"))).toEqual({
      tipo: "pedido_enfileirado",
      pedido: { id: "p1", texto: "pedido p1", modo: "execucao", enfileiradoEm: agora.toISOString() },
    });
    orquestrador.iniciarTurno("t1", "analise", agora);
    for (let numero = 2; numero <= LIMITE_DA_FILA; numero += 1) {
      orquestrador.enfileirarPedido(pedido(`p${numero}`));
    }

    let recusa: unknown = null;
    try {
      orquestrador.enfileirarPedido(pedido("p11"));
    } catch (erro) {
      recusa = erro;
    }

    expect(LIMITE_DA_FILA).toBe(10);
    expect(recusa).toBeInstanceOf(ErroDeFilaCheia);
    expect(recusa).toMatchObject({ motivo: "fila_cheia", message: 'A fila de "Painel" está cheia (máximo 10 pedidos).' });
    expect(orquestrador.fila.map((item) => item.id)).toEqual(["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "p9", "p10"]);
  });

  it("retira um pedido mantendo a ordem dos outros", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.enfileirarPedido(pedido("p1"));
    orquestrador.enfileirarPedido(pedido("p2"));
    orquestrador.enfileirarPedido(pedido("p3"));

    expect(orquestrador.retirarDaFila("p2", "removido")).toEqual({
      tipo: "pedido_retirado_da_fila",
      pedidoId: "p2",
      motivo: "removido",
    });
    expect(orquestrador.retirarDaFila("p1", "enviado")).toMatchObject({ motivo: "enviado" });
    expect(orquestrador.fila.map((item) => item.id)).toEqual(["p3"]);
  });

  it("recusa retirar ou buscar um pedido que não está na fila", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.enfileirarPedido(pedido("p1"));

    const erro = capturarErro(() => orquestrador.retirarDaFila("p9", "removido"));

    expect(erro.motivo).toBe("nao_encontrado");
    expect(erro.message).toBe("Pedido não encontrado na fila.");
    expect(capturarErro(() => orquestrador.pedidoDaFila("p9")).motivo).toBe("nao_encontrado");
    expect(orquestrador.fila).toHaveLength(1);
  });

  it("a fila exposta é uma cópia", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.enfileirarPedido(pedido("p1"));

    (orquestrador.fila as PedidoNaFila[]).pop();

    expect(orquestrador.fila).toHaveLength(1);
  });

  it("a fila sobrevive a gravar e reabrir", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.enfileirarPedido(pedido("p1"));
    orquestrador.enfileirarPedido(PedidoNaFila.criar({ id: "p2", texto: "planeje", modo: "planejamento", enfileiradoEm: agora }));

    const dados = orquestrador.paraDados();
    const reaberto = Orquestrador.reconstituir(dados);

    expect(dados.fila).toEqual([
      { id: "p1", texto: "pedido p1", modo: "execucao", enfileiradoEm: agora.toISOString() },
      { id: "p2", texto: "planeje", modo: "planejamento", enfileiradoEm: agora.toISOString() },
    ]);
    expect(reaberto.fila.map((item) => item.paraDados())).toEqual(dados.fila);
    expect(reaberto.paraDados()).toEqual(dados);
  });

  it("reabre um orquestrador.json gravado antes da fila com a fila vazia", () => {
    const { fila: _semOCampo, ...dadosAntigos } = novoOrquestrador().paraDados();

    const reaberto = Orquestrador.reconstituir(dadosAntigos);

    expect(reaberto.fila).toEqual([]);
    expect(reaberto.paraDados().fila).toEqual([]);
  });

  it("limpar a conversa mantém a fila", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "analise", agora);
    orquestrador.concluirTurno("t1", "pronto", uso, agora);
    orquestrador.enfileirarPedido(pedido("p1"));

    orquestrador.limparConversa("s2");

    expect(orquestrador.fila.map((item) => item.id)).toEqual(["p1"]);
  });

  describe("o próximo da fila depois de um turno", () => {
    function comFila(): Orquestrador {
      const orquestrador = novoOrquestrador();
      orquestrador.enfileirarPedido(pedido("p1"));
      orquestrador.enfileirarPedido(pedido("p2"));
      orquestrador.iniciarTurno("t1", "analise", agora);
      return orquestrador;
    }

    it("é o primeiro da fila quando o turno conclui sem plano pendente", () => {
      const orquestrador = comFila();
      orquestrador.concluirTurno("t1", "pronto", uso, agora);

      expect(orquestrador.proximoDaFilaApos("t1")?.id).toBe("p1");
    });

    it.each<[string, (orquestrador: Orquestrador) => void]>([
      ["cancelado", (orquestrador) => orquestrador.cancelarTurno("t1", agora)],
      ["com falha", (orquestrador) => orquestrador.falharTurno("t1", "sem cota", agora)],
      ["com plano pendente", (orquestrador) => orquestrador.concluirTurno("t1", "o plano", uso, agora, true)],
      ["interrompido", (orquestrador) => orquestrador.interromperTurnoEmAndamento(agora)],
      ["ainda em andamento", () => undefined],
    ])("não há próximo com o turno %s", (_situacao, encerrar) => {
      const orquestrador = comFila();
      encerrar(orquestrador);

      expect(orquestrador.proximoDaFilaApos("t1")).toBeNull();
      expect(orquestrador.fila).toHaveLength(2);
    });

    it("não há próximo se outro turno já começou depois dele", () => {
      const orquestrador = comFila();
      orquestrador.concluirTurno("t1", "pronto", uso, agora);
      orquestrador.iniciarTurno("t2", "do usuário", agora);

      expect(orquestrador.proximoDaFilaApos("t1")).toBeNull();
    });

    it("não há próximo com a fila vazia", () => {
      const orquestrador = novoOrquestrador();
      orquestrador.iniciarTurno("t1", "analise", agora);
      orquestrador.concluirTurno("t1", "pronto", uso, agora);

      expect(orquestrador.proximoDaFilaApos("t1")).toBeNull();
    });
  });
});

describe("Orquestrador e a retomada pendente (ADR-36)", () => {
  const retomada = { deTurnoId: "t1", causa: "silencio" as const, tentativa: 1, retomarEm: "2026-10-28T12:00:30.000Z" };

  function comFalha(): Orquestrador {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "analise", agora);
    orquestrador.falharTurno("t1", "travou", agora);
    return orquestrador;
  }

  it("nasce sem retomada; marcada, é exposta como cópia e sai ao limpar", () => {
    const orquestrador = comFalha();
    expect(orquestrador.retomadaPendente).toBeNull();
    expect(orquestrador.paraDados().retomadaPendente).toBeNull();

    orquestrador.agendarRetomada(retomada);
    const exposta = orquestrador.retomadaPendente as { tentativa: number };
    exposta.tentativa = 9;

    expect(orquestrador.retomadaPendente).toEqual(retomada);
    expect(orquestrador.limparRetomada()).toBe(true);
    expect(orquestrador.retomadaPendente).toBeNull();
    expect(orquestrador.limparRetomada()).toBe(false);
  });

  it("sobrevive a gravar e reabrir; dados antigos sem o campo reabrem sem retomada", () => {
    const orquestrador = comFalha();
    orquestrador.agendarRetomada(retomada);

    const dados = orquestrador.paraDados();
    expect(dados.retomadaPendente).toEqual(retomada);
    expect(Orquestrador.reconstituir(dados).retomadaPendente).toEqual(retomada);

    const { retomadaPendente: _semOCampo, ...dadosAntigos } = dados;
    expect(Orquestrador.reconstituir(dadosAntigos).retomadaPendente).toBeNull();
  });

  it("qualquer turno que começa e a conversa limpa tiram a retomada", () => {
    const orquestrador = comFalha();
    orquestrador.agendarRetomada(retomada);
    orquestrador.iniciarTurno("t2", "continue", agora);
    expect(orquestrador.retomadaPendente).toBeNull();

    orquestrador.falharTurno("t2", "travou de novo", agora);
    orquestrador.agendarRetomada({ ...retomada, deTurnoId: "t2", tentativa: 2 });
    orquestrador.limparConversa("s2");
    expect(orquestrador.retomadaPendente).toBeNull();
  });
});

describe("Orquestrador e os vários motores", () => {
  const depois = (minutos: number) => new Date(agora.getTime() + minutos * 60_000);

  function comReserva(motor: "claude-code" | "codex" = "claude-code"): Orquestrador {
    return Orquestrador.criar({
      id: "o1",
      nome: "Painel",
      pastaDeTrabalho: PastaDeTrabalho.dentroDe(raiz, "painel"),
      sessaoId: "s1",
      configuracao: ConfiguracaoDoOrquestrador.de({
        modeloDoOrquestrador: motor === "codex" ? "padrao" : "opus",
        modeloDosSubagentes: "sonnet",
        quantidadeDeSubagentes: { modo: "automatica", limite: 3 },
        nivelDePermissao: "leitura",
        motorDoOrquestrador: motor,
        ordemDeReserva: motor === "codex" ? ["claude-code", "copilot"] : ["codex", "copilot"],
      }),
      agora,
    });
  }

  it("o turno nasce no motor do Orquestrador, ou no que o pedido escolher, e o evento o registra com a configuração desse motor", () => {
    const orquestrador = comReserva();

    const evento = orquestrador.iniciarTurno("t1", "oi", agora);
    expect(evento).toMatchObject({ tipo: "turno_iniciado", motor: "claude-code" });
    expect(orquestrador.ultimoTurno?.motor).toBe("claude-code");
    orquestrador.concluirTurno("t1", "ok", uso, agora);

    const naReserva = orquestrador.iniciarTurno("t2", "e agora", agora, [], "execucao", "codex");
    expect(naReserva).toMatchObject({
      motor: "codex",
      configuracao: { motorDoOrquestrador: "codex", motorDosSubagentes: "codex", modeloDoOrquestrador: "padrao", ordemDeReserva: [] },
    });
    expect(orquestrador.paraDados().turnos.map((turno) => turno.motor)).toEqual(["claude-code", "codex"]);
  });

  it("um Orquestrador do Codex abre o turno no Codex sem ninguém pedir", () => {
    const orquestrador = comReserva("codex");

    expect(orquestrador.iniciarTurno("t1", "oi", agora)).toMatchObject({ motor: "codex" });
  });

  it("turnos gravados antes dos outros motores (sem o campo) reabrem como Claude Code", () => {
    const orquestrador = comReserva();
    orquestrador.iniciarTurno("t1", "oi", agora);
    orquestrador.concluirTurno("t1", "ok", uso, agora);
    const dados = orquestrador.paraDados();
    const antigos = { ...dados, turnos: dados.turnos.map(({ motor: _motor, ...turno }) => turno) };

    expect(Orquestrador.reconstituir(antigos).ultimoTurno?.motor).toBe("claude-code");
  });

  describe("sessão de cada motor", () => {
    it("o Claude Code usa a sessão que o app gerou, e só passa a existir quando ele avisa", () => {
      const orquestrador = comReserva();
      expect(orquestrador.sessaoDoMotor("claude-code")).toEqual({ id: "s1", iniciada: false });

      orquestrador.iniciarTurno("t1", "oi", agora);
      orquestrador.registrarDoMotor("t1", { tipo: "sessao_iniciada" });

      expect(orquestrador.sessaoDoMotor("claude-code")).toEqual({ id: "s1", iniciada: true });
      expect(orquestrador.sessaoIniciada).toBe(true);
    });

    it("os outros motores não têm sessão até devolverem o id da que criaram", () => {
      const orquestrador = comReserva();

      expect(orquestrador.sessaoDoMotor("codex")).toEqual({ id: "", iniciada: false });
      orquestrador.registrarSessaoDoMotor("codex", "  thread-123  ");

      expect(orquestrador.sessaoDoMotor("codex")).toEqual({ id: "thread-123", iniciada: true });
      // A sessão de um motor não aparece em outro, nem mexe na do Claude Code.
      expect(orquestrador.sessaoDoMotor("copilot")).toEqual({ id: "", iniciada: false });
      expect(orquestrador.sessaoDoMotor("claude-code")).toEqual({ id: "s1", iniciada: false });
    });

    it("ignora id vazio e nunca grava sessão do Claude Code por aqui", () => {
      const orquestrador = comReserva();

      orquestrador.registrarSessaoDoMotor("codex", "   ");
      orquestrador.registrarSessaoDoMotor("claude-code", "outra");

      expect(orquestrador.sessaoDoMotor("codex").iniciada).toBe(false);
      expect(orquestrador.sessaoDoMotor("claude-code").id).toBe("s1");
      expect(orquestrador.paraDados().sessoesDosMotores).toEqual({});
    });

    it("o `sessao_iniciada` de um turno do Codex grava o id que ele traz, sem marcar a sessão do Claude Code", () => {
      const orquestrador = comReserva();
      orquestrador.iniciarTurno("t1", "oi", agora, [], "execucao", "codex");

      orquestrador.registrarDoMotor("t1", { tipo: "sessao_iniciada", sessaoDoMotor: "thread-9" });

      expect(orquestrador.sessaoDoMotor("codex")).toEqual({ id: "thread-9", iniciada: true });
      expect(orquestrador.sessaoIniciada).toBe(false);
    });

    it("um `sessao_iniciada` do Codex sem id não cria sessão", () => {
      const orquestrador = comReserva();
      orquestrador.iniciarTurno("t1", "oi", agora, [], "execucao", "codex");

      orquestrador.registrarDoMotor("t1", { tipo: "sessao_iniciada" });

      expect(orquestrador.sessaoDoMotor("codex").iniciada).toBe(false);
    });

    it("sobrevive a gravar e reabrir; dados antigos (sem o campo) reabrem sem sessões; entradas inválidas são descartadas", () => {
      const orquestrador = comReserva();
      orquestrador.registrarSessaoDoMotor("codex", "thread-1");
      orquestrador.registrarSessaoDoMotor("copilot", "sessao-2");

      const dados = orquestrador.paraDados();
      expect(dados.sessoesDosMotores).toEqual({ codex: "thread-1", copilot: "sessao-2" });
      expect(Orquestrador.reconstituir(dados).sessaoDoMotor("copilot")).toEqual({ id: "sessao-2", iniciada: true });

      const { sessoesDosMotores: _semOCampo, ...antigos } = dados;
      expect(Orquestrador.reconstituir(antigos).sessaoDoMotor("codex").iniciada).toBe(false);

      const lixo = {
        ...dados,
        sessoesDosMotores: { "claude-code": "x", "Grok CLI!": "y", constructor: "z", codex: "  " } as unknown as Record<string, string>,
      };
      expect(Orquestrador.reconstituir(lixo).paraDados().sessoesDosMotores).toEqual({});
      // Um agente cadastrado (qualquer id com a forma certa) guarda a sessão como os embutidos.
      const doAgente = { ...dados, sessoesDosMotores: { "qwen-code": "sessao-q" } };
      expect(Orquestrador.reconstituir(doAgente).sessaoDoMotor("qwen-code")).toEqual({ id: "sessao-q", iniciada: true });
    });

    it("a conversa limpa perde as sessões dos outros motores, e o app volta a gerar a do Claude Code", () => {
      const orquestrador = comReserva();
      orquestrador.registrarSessaoDoMotor("codex", "thread-1");
      orquestrador.iniciarTurno("t1", "oi", agora);
      orquestrador.registrarDoMotor("t1", { tipo: "sessao_iniciada" });
      orquestrador.concluirTurno("t1", "ok", uso, agora);

      orquestrador.limparConversa("s2");

      expect(orquestrador.sessaoDoMotor("codex")).toEqual({ id: "", iniciada: false });
      expect(orquestrador.sessaoDoMotor("claude-code")).toEqual({ id: "s2", iniciada: false });
    });
  });

  describe("limite de uso de cada motor", () => {
    it("guarda o liberaEm do motor, e só vale enquanto não passou", () => {
      const orquestrador = comReserva();
      expect(orquestrador.liberaEmDoMotor("claude-code")).toBeNull();

      orquestrador.registrarLimiteDoMotor("claude-code", depois(90).toISOString());

      expect(orquestrador.liberaEmDoMotor("claude-code")).toBe(depois(90).toISOString());
      expect(orquestrador.limiteAtivoDoMotor("claude-code", depois(10))).toBe(depois(90).toISOString());
      expect(orquestrador.limiteAtivoDoMotor("claude-code", depois(90))).toBeNull();
      expect(orquestrador.limiteAtivoDoMotor("claude-code", depois(120))).toBeNull();
      expect(orquestrador.limiteAtivoDoMotor("codex", depois(10))).toBeNull();
    });

    it("sem horário, ou com horário ilegível, não há o que guardar", () => {
      const orquestrador = comReserva();

      orquestrador.registrarLimiteDoMotor("claude-code", null);
      orquestrador.registrarLimiteDoMotor("claude-code", "amanhã de manhã");

      expect(orquestrador.liberaEmDoMotor("claude-code")).toBeNull();
    });

    it("um novo liberaEm substitui o anterior, e o motor que responde bem o limpa", () => {
      const orquestrador = comReserva();
      orquestrador.registrarLimiteDoMotor("claude-code", depois(30).toISOString());
      orquestrador.registrarLimiteDoMotor("claude-code", depois(60).toISOString());
      expect(orquestrador.liberaEmDoMotor("claude-code")).toBe(depois(60).toISOString());

      orquestrador.liberarLimiteDoMotor("claude-code");
      orquestrador.liberarLimiteDoMotor("codex");

      expect(orquestrador.liberaEmDoMotor("claude-code")).toBeNull();
    });

    it("sobrevive a gravar e reabrir, e a conversa limpa não o apaga (o limite é da assinatura)", () => {
      const orquestrador = comReserva();
      orquestrador.registrarLimiteDoMotor("claude-code", depois(30).toISOString());

      const reaberto = Orquestrador.reconstituir(orquestrador.paraDados());
      expect(reaberto.liberaEmDoMotor("claude-code")).toBe(depois(30).toISOString());

      reaberto.limparConversa("s2");
      expect(reaberto.liberaEmDoMotor("claude-code")).toBe(depois(30).toISOString());

      const { liberaEmDosMotores: _semOCampo, ...antigos } = orquestrador.paraDados();
      expect(Orquestrador.reconstituir(antigos).liberaEmDoMotor("claude-code")).toBeNull();
    });
  });

  describe("motorParaComecar", () => {
    it("o do Orquestrador, enquanto o limite dele não é conhecido ou já liberou", () => {
      const orquestrador = comReserva();
      expect(orquestrador.motorParaComecar(agora)).toBe("claude-code");

      orquestrador.registrarLimiteDoMotor("claude-code", depois(30).toISOString());
      expect(orquestrador.motorParaComecar(depois(31))).toBe("claude-code");
    });

    it("com o limite do principal ainda de pé, começa direto no primeiro da reserva", () => {
      const orquestrador = comReserva();
      orquestrador.registrarLimiteDoMotor("claude-code", depois(30).toISOString());

      expect(orquestrador.motorParaComecar(depois(5))).toBe("codex");
    });

    it("pula na reserva também os motores no limite, e com todos no limite volta ao principal (a espera de sempre)", () => {
      const orquestrador = comReserva();
      orquestrador.registrarLimiteDoMotor("claude-code", depois(30).toISOString());
      orquestrador.registrarLimiteDoMotor("codex", depois(40).toISOString());
      expect(orquestrador.motorParaComecar(depois(5))).toBe("copilot");

      orquestrador.registrarLimiteDoMotor("copilot", depois(50).toISOString());
      expect(orquestrador.motorParaComecar(depois(5))).toBe("claude-code");
    });

    it("sem reserva, sempre o principal, mesmo no limite", () => {
      const orquestrador = novoOrquestrador();
      orquestrador.registrarLimiteDoMotor("claude-code", depois(30).toISOString());

      expect(orquestrador.motorParaComecar(depois(5))).toBe("claude-code");
    });

    it("o motor preferido (o que propôs o Plano) vale se está na ordem e fora do limite", () => {
      const orquestrador = comReserva();
      expect(orquestrador.motorParaComecar(agora, "codex")).toBe("codex");

      orquestrador.registrarLimiteDoMotor("codex", depois(30).toISOString());
      expect(orquestrador.motorParaComecar(depois(5), "codex")).toBe("claude-code");

      const semantigravity = novoOrquestrador();
      expect(semantigravity.motorParaComecar(agora, "codex")).toBe("claude-code");
    });
  });

  describe("contextoDaTroca", () => {
    function comHistorico(): Orquestrador {
      const orquestrador = comReserva();
      orquestrador.iniciarTurno("t1", "crie a tela", agora);
      orquestrador.concluirTurno("t1", "Tela criada.", uso, agora);
      orquestrador.iniciarTurno("t2", "ajuste a cor", agora, [], "execucao", "codex");
      orquestrador.concluirTurno("t2", "Cor ajustada.", uso, agora);
      return orquestrador;
    }

    it("traz os turnos que a sessão do motor não viu, e só depois da última participação dele", () => {
      const orquestrador = comHistorico();

      expect(orquestrador.contextoDaTroca("claude-code")).toContain("ajuste a cor");
      expect(orquestrador.contextoDaTroca("claude-code")).not.toContain("crie a tela");
      expect(orquestrador.contextoDaTroca("codex")).toBeNull();
      const paraOCopilot = orquestrador.contextoDaTroca("copilot");
      expect(paraOCopilot).toContain("crie a tela");
      expect(paraOCopilot).toContain("Cor ajustada.");
    });

    it("o turno em andamento não entra, e conversa só do mesmo motor não tem contexto", () => {
      const orquestrador = comHistorico();
      orquestrador.iniciarTurno("t3", "pedido de agora", agora, [], "execucao", "copilot");

      expect(orquestrador.contextoDaTroca("claude-code")).not.toContain("pedido de agora");
      expect(novoOrquestrador().contextoDaTroca("claude-code")).toBeNull();
    });

    it("um turno que falhou entra, com o motivo, para o próximo motor saber que pode haver trabalho pela metade", () => {
      const orquestrador = comReserva();
      orquestrador.iniciarTurno("t1", "migre o banco", agora);
      orquestrador.falharTurno("t1", "Limite de uso atingido", agora);

      expect(orquestrador.contextoDaTroca("codex")).toContain("o turno falhou (Limite de uso atingido)");
    });
  });
});

describe("Orquestrador e a pausa (ADR-51)", () => {
  it("pausa congelada: situação pausado, o turno segue em andamento e a pausa vai para os dados", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "faça", agora);

    const evento = orquestrador.pausar("congelado", agora);

    expect(evento).toEqual({
      tipo: "orquestrador_pausado",
      orquestradorId: "o1",
      turnoId: "t1",
      pausa: { desde: agora.toISOString(), modo: "congelado" },
    });
    expect(orquestrador.situacao).toBe("pausado");
    expect(orquestrador.turnoEmAndamento?.id).toBe("t1");
    const reaberto = Orquestrador.reconstituir(orquestrador.paraDados());
    expect(reaberto.pausa).toEqual({ desde: agora.toISOString(), modo: "congelado" });
    expect(Orquestrador.reconstituir({ ...orquestrador.paraDados(), pausa: undefined }).pausa).toBeNull();
  });

  it("recusa pausar sem turno em andamento ou já pausado, e continuar sem pausa", () => {
    const orquestrador = novoOrquestrador();
    expect(capturarErro(() => orquestrador.pausar("congelado", agora)).motivo).toBe("sem_turno_em_andamento");
    expect(capturarErro(() => orquestrador.continuar()).motivo).toBe("sem_pausa");

    orquestrador.iniciarTurno("t1", "faça", agora);
    orquestrador.pausar("congelado", agora);
    expect(capturarErro(() => orquestrador.pausar("retomada", agora)).motivo).toBe("orquestrador_pausado");
  });

  it("o turno pausado sem processo termina pausado; vindo do congelado, a pausa vira retomada com evento", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "faça", agora);
    orquestrador.pausar("congelado", agora);

    const evento = orquestrador.encerrarTurnoPausado("t1", new Date("2026-10-28T12:05:00Z"));

    expect(evento).toMatchObject({ tipo: "orquestrador_pausado", turnoId: "t1", pausa: { modo: "retomada", desde: agora.toISOString() } });
    expect(orquestrador.ultimoTurno?.situacao).toBe("pausado");
    expect(orquestrador.situacao).toBe("pausado");
    expect(orquestrador.proximoDaFilaApos("t1")).toBeNull();
  });

  it("pausado, só o turno de continuação começa, e ele tira a pausa; limpar a conversa é recusado", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "faça", agora);
    orquestrador.pausar("retomada", agora);
    expect(orquestrador.encerrarTurnoPausado("t1", agora)).toBeNull();

    expect(capturarErro(() => orquestrador.iniciarTurno("t2", "outro", agora)).motivo).toBe("orquestrador_pausado");
    expect(capturarErro(() => orquestrador.limparConversa("s2")).motivo).toBe("orquestrador_pausado");

    orquestrador.iniciarTurno("t2", "continue", agora, [], "execucao", "claude-code", true);
    expect(orquestrador.pausa).toBeNull();
    expect(orquestrador.situacao).toBe("trabalhando");
  });

  it("ao reabrir, o turno congelado não vira interrompido: termina pausado, com a pausa em retomada", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "faça", agora);
    orquestrador.pausar("congelado", agora);
    const reaberto = Orquestrador.reconstituir(orquestrador.paraDados());

    const evento = reaberto.interromperTurnoEmAndamento(agora);

    expect(evento).toMatchObject({ tipo: "orquestrador_pausado", pausa: { modo: "retomada" } });
    expect(reaberto.ultimoTurno?.situacao).toBe("pausado");
  });

  it("cancelar durante a pausa: sai da pausa com o evento marcado como cancelado", () => {
    const orquestrador = novoOrquestrador();
    orquestrador.iniciarTurno("t1", "faça", agora);
    orquestrador.pausar("congelado", agora);

    expect(orquestrador.limparPausa(true)).toEqual({
      tipo: "orquestrador_continuado",
      orquestradorId: "o1",
      modo: "congelado",
      cancelado: true,
    });
    expect(orquestrador.limparPausa(true)).toBeNull();
    expect(orquestrador.situacao).toBe("trabalhando");
  });

  it("um pedido pode entrar na frente da fila", () => {
    const orquestrador = novoOrquestrador();
    const pedido = (id: string): PedidoNaFila => PedidoNaFila.criar({ id, texto: id, modo: "execucao", enfileiradoEm: agora });
    orquestrador.enfileirarPedido(pedido("p1"));

    expect(orquestrador.enfileirarPedido(pedido("p2"), true)).toMatchObject({ tipo: "pedido_enfileirado", naFrente: true });
    expect(orquestrador.fila.map((item) => item.id)).toEqual(["p2", "p1"]);
  });
});
