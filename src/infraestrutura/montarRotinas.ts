import { randomUUID } from "node:crypto";

import { Router } from "express";

import { CanalDasRotinas, criarRotinasRoutes } from "../controllers/rotinasRoutes";
import { ControleDeExecucoesDeRotinas } from "../rotinas/ControleDeExecucoesDeRotinas";
import { ExecutorDePedidos } from "../rotinas/ExecutorDePedidos";
import { FonteDeEventos } from "../rotinas/FonteDeEventos";
import { ServicoDeRotinas } from "../rotinas/ServicoDeRotinas";
import { TEMPORIZADOR_DO_SISTEMA, Temporizador } from "../rotinas/Temporizador";
import { Agendador } from "./agenda/Agendador";
import { VigiaDeEventos } from "./agenda/VigiaDeEventos";
import { RepositorioDeRotinasEmArquivo } from "./arquivos/RepositorioDeRotinasEmArquivo";

export interface OpcoesDasRotinas {
  pastaDeDados: string;
  /** A porta para os Orquestradores: é a única ligação das Rotinas com a orquestração. */
  executorDePedidos: ExecutorDePedidos;
  /** Padrão: o relógio do sistema. */
  agora?: (() => Date) | undefined;
  /** Padrão: `setTimeout` de verdade. Serve ao agendador (a cada ~30 s), ao vigia de eventos (a cada 2 min) e às etapas de espera. */
  temporizador?: Temporizador | undefined;
  /**
   * De onde vêm os eventos das rotinas por evento, uma por fonte (GitHub,
   * Slack). Padrão: nenhuma, e as rotinas por evento ficam sem disparar.
   */
  fontesDeEventos?: readonly FonteDeEventos[] | undefined;
}

export interface MontagemDasRotinas {
  /** Montar em `/api`: `aplicacao.use("/api", montagem.rotas)`. */
  rotas: Router;
  /**
   * Recupera o que o fechamento anterior deixou (o que rodava vira
   * `interrompida`; as horas perdidas seguem o `aoPerder`; as rotinas por
   * evento recomeçam a contar os eventos de agora) e começa a verificar as
   * rotinas a cada ~30 s e os eventos externos a cada 2 min.
   */
  iniciar(): Promise<void>;
  /** Para o vigia de eventos e o agendador, aborta as execuções em andamento (ficam `interrompida`) e espera as gravações. */
  encerrar(): Promise<void>;
}

/**
 * Composição do contexto de rotinas: repositório em arquivos, serviço, canal
 * SSE, agendador, vigia de eventos e rotas.
 */
export async function montarRotinas(opcoes: OpcoesDasRotinas): Promise<MontagemDasRotinas> {
  const repositorio = await RepositorioDeRotinasEmArquivo.abrir(opcoes.pastaDeDados);
  const canal = new CanalDasRotinas();
  const temporizador = opcoes.temporizador ?? TEMPORIZADOR_DO_SISTEMA;
  const servico = new ServicoDeRotinas({
    repositorioDeRotinas: repositorio,
    repositorioDeExecucoes: repositorio,
    executor: opcoes.executorDePedidos,
    publicador: canal,
    controle: new ControleDeExecucoesDeRotinas(),
    temporizador,
    gerarId: randomUUID,
    agora: opcoes.agora ?? (() => new Date()),
  });
  const agendador = new Agendador({ servico, temporizador });
  const vigia = new VigiaDeEventos({ servico, temporizador, fontes: opcoes.fontesDeEventos ?? [] });

  return {
    rotas: criarRotinasRoutes({ servico, canal }),
    // O vigia só começa depois da recuperação: é ela que põe o marcador dos eventos em "agora".
    iniciar: async () => {
      await agendador.iniciar();
      vigia.iniciar();
    },
    encerrar: async () => {
      await vigia.encerrar();
      await agendador.encerrar();
      await repositorio.aguardarGravacoes();
    },
  };
}
