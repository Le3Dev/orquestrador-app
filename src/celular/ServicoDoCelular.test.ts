import { describe, expect, it } from "vitest";

import {
  AGORA,
  CelularSimulado,
  esvaziarFilas,
  montarServico,
  orquestradorComPlano,
  parear,
  URL_DA_PONTE,
} from "./duplasDeTeste";
import { ErroDoCelular } from "./ErroDoCelular";
import { calcularCodigoDeConferencia, CATEGORIA_PLANO_PARA_APROVAR, lerQr, MensagemDoComputador } from "./protocolo";
import { EventoDeOrquestracao } from "../orquestracao/EventoDeOrquestracao";

const uso = { duracaoMs: 1, tokensDeEntrada: 1, tokensDeSaida: 1, subagentesLancados: 0 };
const planoConcluido: EventoDeOrquestracao = {
  tipo: "turno_concluido",
  turnoId: "t1",
  resposta: "Plano secreto: trocar a senha do banco.",
  uso,
  planoPendente: true,
  perguntas: [],
  permissoes: [],
};

async function capturar(acao: () => Promise<unknown>): Promise<ErroDoCelular> {
  try {
    await acao();
  } catch (erro) {
    if (erro instanceof ErroDoCelular) return erro;
    throw erro;
  }
  throw new Error("Era esperado um ErroDoCelular.");
}

describe("ServicoDoCelular — pareamento", () => {
  it("gera o QR com a ponte e a chave do computador, mostra o código no 'lido' e só pareia ao confirmar", async () => {
    const m = montarServico();
    const celular = new CelularSimulado();

    const criado = await m.servico.criarPareamento();
    const chaves = m.repositorio.ler().chaves;
    expect(chaves).not.toBeNull();
    const qr = lerQr(/data-qr="([^"]+)"/.exec(criado.qrSvg)?.[1] ?? "");
    expect(qr).toEqual({
      v: 1,
      ponte: URL_DA_PONTE,
      pareamentoId: criado.pareamentoId,
      segredo: "segredo-1",
      chavePublicaDoComputador: chaves?.chavePublica,
      nomeDoComputador: "PC-TESTE",
    });
    expect(await m.servico.consultarPareamento(criado.pareamentoId)).toEqual({ situacao: "aguardando" });

    m.ponte.situacaoDoPareamento = {
      situacao: "lido",
      celular: { nomeDoAparelho: "iPhone de Ana", plataforma: "ios", chavePublica: celular.chaves.chavePublica },
    };
    const lido = await m.servico.consultarPareamento(criado.pareamentoId);
    expect(lido).toEqual({
      situacao: "lido",
      celular: { nomeDoAparelho: "iPhone de Ana", plataforma: "ios" },
      codigoDeConferencia: calcularCodigoDeConferencia(chaves?.chavePublica ?? "", celular.chaves.chavePublica, "segredo-1"),
    });
    expect(m.repositorio.ler().celulares).toEqual([]);
    expect(m.conexoes).toHaveLength(0);

    expect(await m.servico.confirmarPareamento(criado.pareamentoId)).toEqual({ dispositivoId: "cel-1" });
    expect(m.ponte.confirmados).toEqual([criado.pareamentoId]);
    expect(m.repositorio.ler().celulares).toEqual([
      expect.objectContaining({ id: "cel-1", nomeDoAparelho: "iPhone de Ana", chavePublica: celular.chaves.chavePublica }),
    ]);
    expect(await m.servico.consultarPareamento(criado.pareamentoId)).toEqual({
      situacao: "confirmado",
      celular: { nomeDoAparelho: "iPhone de Ana", plataforma: "ios" },
    });
    // Com o primeiro celular pareado, a conexão com a ponte liga.
    expect(m.conexoes).toHaveLength(1);
    expect(m.conexoes[0]?.ligada).toBe(true);
  });

  it("gera o par de chaves do computador uma única vez", async () => {
    const m = montarServico();
    await m.servico.criarPareamento();
    const primeira = m.repositorio.ler().chaves;
    await m.servico.criarPareamento();
    expect(m.repositorio.ler().chaves).toBe(primeira);
  });

  it("recusa confirmar antes de o celular ler o QR", async () => {
    const m = montarServico();
    const { pareamentoId } = await m.servico.criarPareamento();
    const erro = await capturar(() => m.servico.confirmarPareamento(pareamentoId));
    expect([erro.status, erro.motivo]).toEqual([409, "pareamento-nao-lido"]);
    expect(m.ponte.confirmados).toEqual([]);
  });

  it("sem licença não pareia nem conecta, e a situação diz por quê", async () => {
    const m = montarServico();
    m.ponte.disponivel = "sem-licenca";
    const erro = await capturar(() => m.servico.criarPareamento());
    expect([erro.status, erro.motivo]).toEqual([401, "sem-licenca"]);
    const situacao = await m.servico.situacao();
    expect(situacao).toMatchObject({ disponivel: false, motivoIndisponivel: "sem-licenca", conectado: false, dispositivos: [] });
    expect(m.conexoes).toHaveLength(0);
  });

  it("remover revoga na ponte, esquece o celular e desliga a conexão", async () => {
    const m = montarServico();
    await parear(m, new CelularSimulado());
    await m.servico.removerDispositivo("cel-1");
    expect(m.ponte.revogados).toEqual(["cel-1"]);
    expect(m.repositorio.ler().celulares).toEqual([]);
    expect(m.conexoes[0]?.ligada).toBe(false);
  });

  it("falha de rede ao revogar mantém o celular para tentar de novo", async () => {
    const m = montarServico();
    await parear(m, new CelularSimulado());
    m.ponte.erroAoRevogar = new ErroDoCelular(503, "servidor-indisponivel", "sem rede");
    const erro = await capturar(() => m.servico.removerDispositivo("cel-1"));
    expect(erro.motivo).toBe("servidor-indisponivel");
    expect(m.repositorio.ler().celulares).toHaveLength(1);
  });
});

describe("ServicoDoCelular — mensagens do celular", () => {
  async function pareadoComPlano() {
    const m = montarServico();
    const celular = new CelularSimulado();
    const chaveDoComputador = await parear(m, celular);
    m.orquestracao.orquestradores.set("o1", orquestradorComPlano());
    const conexao = m.conexoes[0];
    if (conexao === undefined) throw new Error("sem conexão");
    const enviar = async (mensagem: Parameters<CelularSimulado["envelope"]>[0], dispositivoId?: string) => {
      conexao.enviados.length = 0;
      m.servico.aoReceber(celular.envelope(mensagem, chaveDoComputador, dispositivoId));
      await esvaziarFilas();
      return celular.ler(conexao.enviados, chaveDoComputador);
    };
    return { m, celular, conexao, enviar };
  }

  it("aprova o plano quando o turno é o do plano pendente", async () => {
    const { m, enviar } = await pareadoComPlano();
    const respostas = await enviar({ tipo: "aprovar-plano", pedidoId: "p1", orquestradorId: "o1", turnoId: "t1", observacoes: "pode ir" });
    expect(respostas).toEqual([{ tipo: "resultado", pedidoId: "p1", ok: true }]);
    expect(m.orquestracao.acoes).toEqual(["aprovar:o1:pode ir"]);
  });

  it("recusa aprovar com outro turno (aviso atrasado): responde plano-mudou e não aprova", async () => {
    const { m, enviar } = await pareadoComPlano();
    const respostas = await enviar({ tipo: "aprovar-plano", pedidoId: "p2", orquestradorId: "o1", turnoId: "t0" });
    expect(respostas).toEqual([
      { tipo: "resultado", pedidoId: "p2", ok: false, erro: { codigo: "plano-mudou", mensagem: expect.any(String) } },
    ]);
    expect(m.orquestracao.acoes).toEqual([]);
  });

  it("rejeita mensagem de celular desconhecido sem responder nem agir", async () => {
    const { m, conexao, celular } = await pareadoComPlano();
    const intruso = new CelularSimulado("cel-intruso");
    const chaveDoComputador = m.repositorio.ler().chaves?.chavePublica ?? "";
    conexao.enviados.length = 0;
    m.servico.aoReceber(intruso.envelope({ tipo: "cancelar", pedidoId: "p3", orquestradorId: "o1" }, chaveDoComputador));
    // Mesmo usando o id de um celular pareado, a chave errada não decifra.
    m.servico.aoReceber(intruso.envelope({ tipo: "cancelar", pedidoId: "p4", orquestradorId: "o1" }, chaveDoComputador, celular.id));
    await esvaziarFilas();
    expect(conexao.enviados).toEqual([]);
    expect(m.orquestracao.acoes).toEqual([]);
  });

  it("lista os Orquestradores com a pendência e as cotas, sem o texto inteiro do plano", async () => {
    const { enviar } = await pareadoComPlano();
    const [lista] = await enviar({ tipo: "listar-orquestradores", pedidoId: "p5" });
    expect(lista).toMatchObject({
      tipo: "orquestradores",
      pedidoId: "p5",
      lista: [
        {
          id: "o1",
          nome: "Painel",
          situacao: "precisa-de-voce",
          pendencia: { tipo: "plano", turnoId: "t1", resumo: "Plano secreto: trocar a senha do banco." },
          subagentesAtivos: 0,
          avisarNoCelular: true,
        },
      ],
      cotas: [{ motor: "claude-code", nome: "5 horas", utilizacao: 0.4, renovaEm: null }],
    });
  });

  it("abre a conversa com o plano resumido e devolve o plano completo em markdown", async () => {
    const { enviar } = await pareadoComPlano();
    const [conversa] = await enviar({ tipo: "abrir-conversa", pedidoId: "p6", orquestradorId: "o1" });
    expect(conversa).toMatchObject({
      tipo: "conversa",
      turnos: [{ id: "t1", pedido: "refatore o login", situacao: "concluido", sintese: null, plano: { pendente: true, topicos: ["passo 1", "passo 2"] } }],
    });
    const [plano] = await enviar({ tipo: "ver-plano-completo", pedidoId: "p7", orquestradorId: "o1", turnoId: "t1" });
    expect(plano).toMatchObject({ tipo: "plano-completo", markdown: expect.stringContaining("- passo 2") });
  });

  it("envia pedido, responde pergunta só do último turno e cancela", async () => {
    const { m, enviar } = await pareadoComPlano();
    await enviar({ tipo: "enviar-pedido", pedidoId: "p8", orquestradorId: "o1", texto: "faça" });
    const [velha] = await enviar({ tipo: "responder-pergunta", pedidoId: "p9", orquestradorId: "o1", turnoId: "t0", resposta: "sim" });
    await enviar({ tipo: "responder-pergunta", pedidoId: "p10", orquestradorId: "o1", turnoId: "t1", resposta: "sim" });
    await enviar({ tipo: "cancelar", pedidoId: "p11", orquestradorId: "o1" });
    expect(velha).toMatchObject({ ok: false, erro: { codigo: "pergunta-mudou" } });
    expect(m.orquestracao.acoes).toEqual(["enviar:o1:faça", "enviar:o1:sim", "cancelar:o1"]);
  });

  it("junta as mudanças de ~1 s e manda ao celular conectado", async () => {
    const { m, conexao, celular } = await pareadoComPlano();
    m.servico.aoReceber(JSON.stringify({ tipo: "controle", evento: "celular-conectado", dispositivoId: "cel-1" }));
    await esvaziarFilas();
    conexao.enviados.length = 0;
    await m.servico.aoEventoDaOrquestracao("o1", { tipo: "subagente_concluido", turnoId: "t1" } as unknown as EventoDeOrquestracao);
    await m.servico.aoEventoDaOrquestracao("o1", planoConcluido);
    expect(conexao.enviados).toEqual([]);
    expect(m.agendados).toHaveLength(1);
    m.agendados[0]?.();
    const mensagens = celular.ler(conexao.enviados, m.repositorio.ler().chaves?.chavePublica ?? "");
    expect(mensagens.map((mensagem: MensagemDoComputador) => mensagem.tipo)).toEqual(["orquestrador-mudou", "turno-atualizado"]);
  });
});

describe("ServicoDoCelular — avisos", () => {
  async function pareado(opcoes: { avisarNoCelular?: boolean } = {}) {
    const m = montarServico();
    await parear(m, new CelularSimulado());
    m.orquestracao.orquestradores.set("o1", orquestradorComPlano(opcoes));
    return m;
  }

  it("não avisa com a pessoa no computador (app em foco e mexendo)", async () => {
    const m = await pareado();
    m.servico.registrarPresenca({ emFoco: true, ociosoHaSegundos: 10 });
    await m.servico.aoEventoDaOrquestracao("o1", planoConcluido);
    expect(m.ponte.avisos).toEqual([]);
  });

  it("avisa com o app sem foco, com a categoria do botão Aprovar e sem o conteúdo do plano", async () => {
    const m = await pareado();
    m.servico.registrarPresenca({ emFoco: false, ociosoHaSegundos: 0 });
    await m.servico.aoEventoDaOrquestracao("o1", planoConcluido);
    expect(m.ponte.avisos).toEqual([
      {
        dispositivoIds: ["cel-1"],
        titulo: "Orquestrador Painel",
        corpo: "Tem um plano para você aprovar",
        dados: { tipo: "plano-para-aprovar", orquestradorId: "o1", nomeDoOrquestrador: "Painel", turnoId: "t1" },
        categoria: CATEGORIA_PLANO_PARA_APROVAR,
      },
    ]);
    expect(JSON.stringify(m.ponte.avisos)).not.toContain("secreto");
  });

  it("avisa com o computador parado há longeAposMinutos, e sem notícia do Electron há 2 min", async () => {
    const m = await pareado();
    m.servico.registrarPresenca({ emFoco: true, ociosoHaSegundos: 5 * 60 });
    await m.servico.aoEventoDaOrquestracao("o1", { ...planoConcluido, planoPendente: false });
    m.servico.registrarPresenca({ emFoco: true, ociosoHaSegundos: 0 });
    m.relogio.agora = new Date(AGORA.getTime() + 2 * 60_000 + 1);
    await m.servico.aoEventoDaOrquestracao("o1", { tipo: "turno_falhou", turnoId: "t1", motivo: "x" });
    expect(m.ponte.avisos.map((a) => [a.dados.tipo, a.categoria])).toEqual([
      ["pedido-concluido", undefined],
      ["pedido-falhou", undefined],
    ]);
  });

  it("sem ações rápidas, o aviso de plano vai sem a categoria; com avisarSempre, avisa mesmo presente", async () => {
    const m = await pareado();
    await m.servico.alterarPreferencias({ acoesRapidas: false, avisarSempre: true });
    m.servico.registrarPresenca({ emFoco: true, ociosoHaSegundos: 0 });
    await m.servico.aoEventoDaOrquestracao("o1", planoConcluido);
    expect(m.ponte.avisos).toHaveLength(1);
    expect(m.ponte.avisos[0]).not.toHaveProperty("categoria");
  });

  it("não avisa quando o Orquestrador está com avisarNoCelular desligado", async () => {
    const m = await pareado({ avisarNoCelular: false });
    m.servico.registrarPresenca({ emFoco: false, ociosoHaSegundos: 600 });
    await m.servico.aoEventoDaOrquestracao("o1", planoConcluido);
    expect(m.ponte.avisos).toEqual([]);
  });

  it("avisa de pergunta e não avisa sem celular pareado", async () => {
    const m = await pareado();
    await m.servico.aoEventoDaOrquestracao("o1", {
      ...planoConcluido,
      planoPendente: false,
      perguntas: [{ pergunta: "Qual banco?", opcoes: [{ rotulo: "A", descricao: null }, { rotulo: "B", descricao: null }], multipla: false }],
    });
    expect(m.ponte.avisos.map((a) => a.dados.tipo)).toEqual(["pergunta"]);
    const semCelular = montarServico();
    semCelular.orquestracao.orquestradores.set("o1", orquestradorComPlano());
    await semCelular.servico.aoEventoDaOrquestracao("o1", planoConcluido);
    expect(semCelular.ponte.avisos).toEqual([]);
  });

  it("valida as preferências e a presença", async () => {
    const m = montarServico();
    expect((await capturar(() => m.servico.alterarPreferencias({ longeAposMinutos: 0 }))).motivo).toBe("dados-invalidos");
    expect(() => m.servico.registrarPresenca({ emFoco: "sim", ociosoHaSegundos: 1 })).toThrow(ErroDoCelular);
    expect(await m.servico.alterarPreferencias({ longeAposMinutos: 10 })).toEqual({
      acoesRapidas: true,
      longeAposMinutos: 10,
      avisarSempre: false,
    });
  });
});
