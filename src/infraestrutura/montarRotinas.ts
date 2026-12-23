import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";

import { Router } from "express";

import { CanalDasRotinas, criarRotinasRoutes } from "../controllers/rotinasRoutes";
import { AvisoNoCelularDasRotinas } from "../rotinas/AvisoNoCelularDasRotinas";
import { ControleDeExecucoesDeRotinas } from "../rotinas/ControleDeExecucoesDeRotinas";
import { FonteDoEvento } from "../rotinas/EventoExterno";
import { ExecutorDePedidos } from "../rotinas/ExecutorDePedidos";
import { FontesDeEventos } from "../rotinas/FonteDeEventos";
import { ServicoDeRotinas } from "../rotinas/ServicoDeRotinas";
import { TEMPORIZADOR_DO_SISTEMA, Temporizador } from "../rotinas/Temporizador";
import type { CanalDoCelular } from "../telegram/CanalDoCelular";
import type { InterceptadorDeMensagens } from "../telegram/ServicoDoTelegram";
import { Agendador } from "./agenda/Agendador";
import { INTERVALO_DE_CONSULTA_DE_EVENTOS_EM_MS, VigiaDeEventos } from "./agenda/VigiaDeEventos";
import { RepositorioDeRotinasEmArquivo } from "./arquivos/RepositorioDeRotinasEmArquivo";
import { criarDisparoPeloTelegram } from "./eventos/DisparoPeloTelegram";
import { LeitorDePastas, VigiaDePastas } from "./eventos/VigiaDePastas";

export interface OpcoesDasRotinas {
  pastaDeDados: string;
  /** A porta para os Orquestradores: é a única ligação das Rotinas com a orquestração. */
  executorDePedidos: ExecutorDePedidos;
  /** Padrão: o relógio do sistema. */
  agora?: (() => Date) | undefined;
  /** Padrão: `setTimeout` de verdade. Serve ao agendador (a cada ~30 s) e às etapas de espera. */
  temporizador?: Temporizador | undefined;
  /** De onde vêm os eventos das rotinas por evento (GitHub, Slack). Sem a fonte, as rotinas dela ficam quietas. */
  fontesDeEventos?: FontesDeEventos | undefined;
  /** A integração dessa fonte está conectada? Alimenta `GET /rotinas/fontes-de-eventos`. */
  fonteConectada?: ((fonte: FonteDoEvento) => boolean) | undefined;
  /** Padrão: 2 minutos. */
  intervaloDeConsultaDeEventosEmMs?: number | undefined;
  /** Os arquivos que os orquestradores gravaram desde um instante (vão junto do aviso no celular). */
  arquivosNovos?: ((orquestradorIds: readonly string[], desde: Date) => Promise<readonly string[]>) | undefined;
  /** Padrão: o disco de verdade. */
  leitorDePastas?: LeitorDePastas | undefined;
  /** Confere a pasta do gatilho "arquivo novo numa pasta". Padrão: o disco de verdade. */
  pastaExiste?: ((caminho: string) => Promise<boolean>) | undefined;
}

/** A pasta existe e é uma pasta (não um arquivo). */
async function pastaExisteNoDisco(caminho: string): Promise<boolean> {
  try {
    return (await stat(caminho)).isDirectory();
  } catch {
    return false;
  }
}

export interface MontagemDasRotinas {
  /** Montar em `/api`: `aplicacao.use("/api", montagem.rotas)`. */
  rotas: Router;
  /**
   * Recupera o que o fechamento anterior deixou (o que rodava vira
   * `interrompida`; as horas perdidas seguem o `aoPerder`) e começa a
   * verificar as rotinas a cada ~30 s. A vigia de eventos leva o marcador das
   * rotinas por evento para "agora" (o que aconteceu com o app fechado não
   * dispara) e passa a consultar as fontes a cada 2 minutos.
   */
  iniciar(): Promise<void>;
  /** Para o agendador, aborta as execuções em andamento (ficam `interrompida`) e espera as gravações. */
  encerrar(): Promise<void>;
  /** Liga o canal do celular ("me avisar no Telegram"), montado depois das Rotinas. `null` desliga. */
  definirCanalDoCelular(canal: CanalDoCelular | null): void;
  /** Para registrar no Telegram: a mensagem com a palavra-chave de uma automação a dispara na hora. */
  interceptadorDoTelegram: InterceptadorDeMensagens;
}

/**
 * Composição do contexto de rotinas: repositório em arquivos, serviço, canal
 * SSE, agendador e rotas.
 */
export async function montarRotinas(opcoes: OpcoesDasRotinas): Promise<MontagemDasRotinas> {
  const repositorio = await RepositorioDeRotinasEmArquivo.abrir(opcoes.pastaDeDados);
  const canal = new CanalDasRotinas();
  const temporizador = opcoes.temporizador ?? TEMPORIZADOR_DO_SISTEMA;
  const aviso = new AvisoNoCelularDasRotinas({ publicador: canal, repositorioDeRotinas: repositorio, arquivosNovos: opcoes.arquivosNovos });
  const servico = new ServicoDeRotinas({
    repositorioDeRotinas: repositorio,
    repositorioDeExecucoes: repositorio,
    executor: opcoes.executorDePedidos,
    publicador: aviso,
    controle: new ControleDeExecucoesDeRotinas(),
    temporizador,
    gerarId: randomUUID,
    agora: opcoes.agora ?? (() => new Date()),
    fontesDeEventos: opcoes.fontesDeEventos,
    pastaExiste: opcoes.pastaExiste ?? pastaExisteNoDisco,
  });
  const agendador = new Agendador({ servico, temporizador });
  const intervaloDeEventos = opcoes.intervaloDeConsultaDeEventosEmMs ?? INTERVALO_DE_CONSULTA_DE_EVENTOS_EM_MS;
  const vigia = new VigiaDeEventos({ servico, temporizador, intervaloEmMs: intervaloDeEventos });
  const vigiaDePastas = new VigiaDePastas({ servico, temporizador, leitor: opcoes.leitorDePastas, agora: opcoes.agora });

  return {
    rotas: criarRotinasRoutes({
      servico,
      canal,
      fonteConectada: opcoes.fonteConectada,
      intervaloDeConsultaEmSegundos: Math.round(intervaloDeEventos / 1000),
    }),
    iniciar: async () => {
      await agendador.iniciar();
      await vigia.iniciar();
      await vigiaDePastas.iniciar();
    },
    encerrar: async () => {
      await vigiaDePastas.encerrar();
      await vigia.encerrar();
      await agendador.encerrar();
      await repositorio.aguardarGravacoes();
    },
    definirCanalDoCelular: (canalDoCelular) => aviso.definirCanal(canalDoCelular),
    interceptadorDoTelegram: criarDisparoPeloTelegram({ servico, agora: opcoes.agora }),
  };
}
