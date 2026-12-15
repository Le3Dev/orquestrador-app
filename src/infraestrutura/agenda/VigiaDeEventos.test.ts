import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ContextoDoServico,
  FonteFalsa,
  GATILHO_DE_EVENTO_DE_TESTE,
  esvaziarFilas,
  eventoDeTeste,
  montarContextoDoServico,
  rotinaDeTeste,
} from "../../rotinas/duplasDeTeste";
import { FonteDeEventos } from "../../rotinas/FonteDeEventos";
import { INTERVALO_DE_CONSULTA_DE_EVENTOS_EM_MS, VigiaDeEventos } from "./VigiaDeEventos";

const MINUTO = 60_000;
const GATILHO_DO_SLACK = { tipo: "evento", fonte: "slack", evento: "mensagem", canal: "C0123ABCD" } as const;

function vigiaDe(contexto: ContextoDoServico, ...fontes: FonteDeEventos[]): VigiaDeEventos {
  return new VigiaDeEventos({ servico: contexto.servico, temporizador: contexto.relogio, fontes });
}

async function criarPorEvento(contexto: ContextoDoServico, extras: Parameters<typeof rotinaDeTeste>[0] = {}): Promise<string> {
  return (await contexto.servico.criar(rotinaDeTeste({ gatilho: GATILHO_DE_EVENTO_DE_TESTE, ...extras }))).id;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("VigiaDeEventos", () => {
  it("consulta a cada 2 minutos", () => {
    expect(INTERVALO_DE_CONSULTA_DE_EVENTOS_EM_MS).toBe(2 * MINUTO);
  });

  it("a cada intervalo pergunta à fonte o que houve desde o marcador da rotina e entrega os eventos ao serviço", async () => {
    const contexto = montarContextoDoServico();
    const fonte = new FonteFalsa();
    const id = await criarPorEvento(contexto);
    const criadaEm = contexto.relogio.agora();
    const vigia = vigiaDe(contexto, fonte);

    vigia.iniciar();
    await contexto.relogio.avancar(MINUTO);
    fonte.publicar(eventoDeTeste({ id: "pr-1", ocorridoEm: contexto.relogio.agora() }));
    expect(fonte.consultas).toEqual([]);
    await contexto.relogio.avancar(MINUTO);

    expect(fonte.consultas).toEqual([{ gatilho: GATILHO_DE_EVENTO_DE_TESTE, desde: criadaEm }]);
    expect(contexto.servico.listarExecucoes(id).map((execucao) => [execucao.origem, execucao.evento?.id])).toEqual([["evento", "pr-1"]]);

    // Na consulta seguinte, o marcador já andou: o mesmo evento não volta nem dispara de novo.
    await contexto.relogio.avancar(2 * MINUTO);
    expect(fonte.consultas[1]?.desde).toEqual(new Date(criadaEm.getTime() + MINUTO));
    expect(contexto.servico.listarExecucoes(id)).toHaveLength(1);
    await vigia.encerrar();
  });

  it("só consulta as rotinas ativas com gatilho por evento, cada uma na fonte dela", async () => {
    const contexto = montarContextoDoServico();
    const github = new FonteFalsa("github");
    const slack = new FonteFalsa("slack");
    await criarPorEvento(contexto);
    await criarPorEvento(contexto, { nome: "Do Slack", gatilho: GATILHO_DO_SLACK });
    await criarPorEvento(contexto, { nome: "Desligada", ativa: false });
    await contexto.servico.criar(rotinaDeTeste({ gatilho: { tipo: "intervalo", minutos: 600 } }));

    await vigiaDe(contexto, github, slack).consultar();

    expect(github.consultas.map((consulta) => consulta.gatilho)).toEqual([GATILHO_DE_EVENTO_DE_TESTE]);
    expect(slack.consultas.map((consulta) => consulta.gatilho)).toEqual([GATILHO_DO_SLACK]);
  });

  it("sem fonte registrada para a fonte da rotina, só registra (uma vez) e segue para as outras", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const contexto = montarContextoDoServico();
    const github = new FonteFalsa("github");
    await criarPorEvento(contexto, { nome: "Do Slack", gatilho: GATILHO_DO_SLACK });
    const id = await criarPorEvento(contexto);
    await contexto.relogio.avancar(MINUTO);
    github.publicar(eventoDeTeste({ ocorridoEm: contexto.relogio.agora() }));
    const vigia = vigiaDe(contexto, github);

    await vigia.consultar();
    await vigia.consultar();

    expect(aviso).toHaveBeenCalledTimes(1);
    expect(aviso).toHaveBeenCalledWith(expect.stringContaining('não há fonte de eventos registrada para "slack"'));
    expect(contexto.servico.listarExecucoes(id)).toHaveLength(1);
  });

  it("a falha de uma fonte é registrada com a mensagem dela e não derruba o laço: a consulta seguinte funciona", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const contexto = montarContextoDoServico();
    const fonte = new FonteFalsa();
    const id = await criarPorEvento(contexto);
    const vigia = vigiaDe(contexto, fonte);
    fonte.falha = new Error("Conecte o GitHub em Integrações.");

    vigia.iniciar();
    await contexto.relogio.avancar(2 * MINUTO);
    expect(aviso).toHaveBeenCalledWith(expect.stringContaining("Conecte o GitHub em Integrações."));
    expect(contexto.servico.listarExecucoes(id)).toEqual([]);

    fonte.falha = null;
    fonte.publicar(eventoDeTeste({ ocorridoEm: contexto.relogio.agora() }));
    await contexto.relogio.avancar(2 * MINUTO);

    expect(fonte.consultas).toHaveLength(2);
    expect(contexto.servico.listarExecucoes(id)).toHaveLength(1);
    await vigia.encerrar();
  });

  it("as consultas não se sobrepõem: a próxima só é marcada quando a anterior termina", async () => {
    const contexto = montarContextoDoServico();
    const fonte = new FonteFalsa();
    await criarPorEvento(contexto);
    const vigia = vigiaDe(contexto, fonte);
    fonte.segurar = true;

    vigia.iniciar();
    await contexto.relogio.avancar(10 * MINUTO);
    expect(fonte.consultas).toHaveLength(1);

    fonte.segurar = false;
    fonte.liberar();
    await esvaziarFilas();
    await contexto.relogio.avancar(2 * MINUTO);

    expect(fonte.consultas).toHaveLength(2);
    await vigia.encerrar();
  });

  it("iniciar duas vezes não dobra o laço; encerrar para as consultas", async () => {
    const contexto = montarContextoDoServico();
    const fonte = new FonteFalsa();
    await criarPorEvento(contexto);
    const vigia = vigiaDe(contexto, fonte);

    vigia.iniciar();
    vigia.iniciar();
    await contexto.relogio.avancar(2 * MINUTO);
    expect(fonte.consultas).toHaveLength(1);

    await vigia.encerrar();
    await contexto.relogio.avancar(10 * MINUTO);

    expect(fonte.consultas).toHaveLength(1);
    expect(contexto.relogio.avisosPendentes).toBe(0);
  });

  it("encerrar não espera a fonte que demora, e o que ela devolver depois é descartado", async () => {
    const contexto = montarContextoDoServico();
    const fonte = new FonteFalsa();
    const id = await criarPorEvento(contexto);
    await criarPorEvento(contexto, { nome: "Outra" });
    const vigia = vigiaDe(contexto, fonte);
    await contexto.relogio.avancar(MINUTO);
    fonte.publicar(eventoDeTeste({ ocorridoEm: contexto.relogio.agora() }));
    fonte.segurar = true;

    vigia.iniciar();
    await contexto.relogio.avancar(2 * MINUTO);
    await vigia.encerrar();
    fonte.liberar();
    await esvaziarFilas();

    expect(fonte.consultas).toHaveLength(1);
    expect(contexto.servico.listarExecucoes(id)).toEqual([]);
  });
});
