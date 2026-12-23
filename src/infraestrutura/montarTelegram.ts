import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { Router } from "express";

import { criarTelegramRoutes } from "../controllers/telegramRoutes";
import { DadosDaConfiguracao } from "../orquestracao/ConfiguracaoDoOrquestrador";
import { Motor } from "../orquestracao/Motor";
import { modeloPadraoDoMotor } from "../orquestracao/ModeloDoMotor";
import { PastaDeTrabalho } from "../orquestracao/PastaDeTrabalho";
import { RepositorioDeOrquestradores } from "../orquestracao/RepositorioDeOrquestradores";
import { ServicoDeOrquestracao } from "../orquestracao/ServicoDeOrquestracao";
import { ArquivosGeradosEmPastas } from "../telegram/ArquivosGerados";
import { AssistenteDoTelegram, ResultadoDoAssistente } from "../telegram/AssistenteDoTelegram";
import { CanalDoCelular } from "../telegram/CanalDoCelular";
import { FachadaDaBotApiDoTelegram } from "../telegram/FachadaDaBotApiDoTelegram";
import { FilaDeTranscricoes } from "../telegram/FilaDeTranscricoes";
import { CofreDoToken, RepositorioDoVinculoEmArquivo } from "../telegram/RepositorioDoVinculoDoTelegram";
import { ServicoDoTelegram } from "../telegram/ServicoDoTelegram";
import { VigiaDoTelegram } from "../telegram/VigiaDoTelegram";
import { pastaDeEntradaDosArtefatos } from "./montarArtefatos";

export const NOME_DO_ASSISTENTE = "Assistente do Telegram";

/** O mínimo da porta das rotinas que o Assistente usa (o `ExecutorDePedidosDaOrquestracao` a cumpre). */
export interface ExecutorParaOAssistente {
  executar(
    pedido: { orquestradorId: string; texto: string; modo: "execucao" | "planejamento" },
    sinal: AbortSignal,
  ): Promise<ResultadoDoAssistente>;
  aprovarPlano(orquestradorId: string, sinal: AbortSignal): Promise<ResultadoDoAssistente>;
  descartarPlano(orquestradorId: string): Promise<void>;
}

export interface OpcoesDoTelegram {
  pastaDeDados: string;
  /** O mesmo cofre das integrações (`CofreDeTokens.abrir(pastaDeDados, process.env)`). */
  cofre: CofreDoToken;
  servico: Pick<ServicoDeOrquestracao, "criarOrquestrador">;
  repositorio: Pick<RepositorioDeOrquestradores, "buscarPorId" | "listar">;
  /** `new ExecutorDePedidosDaOrquestracao({ servico, repositorio, canal })`: manda o pedido e lê o fim do turno. */
  executor: ExecutorParaOAssistente;
  /** Onde criar o Assistente se não houver a pasta Documentos (a raiz dos projetos). */
  pastaRaiz: string;
  /** A pasta Documentos informada pelo app desktop (`ORQUESTRADOR_PASTA_DE_DOCUMENTOS`): a preferida para o Assistente. */
  pastaDeDocumentos?: string | undefined;
  /** O motor do Assistente ao ser criado (o motor padrão do app). */
  motorPadrao: () => Motor | Promise<Motor>;
  /** "planejamento" (padrão): o Assistente propõe um plano antes de mexer em arquivos; a pessoa decide pelos botões. */
  modoDosPedidos?: "execucao" | "planejamento";
  fetch?: typeof fetch;
}

export interface MontagemDoTelegram {
  /** Montar em `/api`: `aplicacao.use("/api", montagem.rotas)`. */
  rotas: Router;
  /** A porta para outros contextos ("me avisar no Telegram", resumo da reunião). */
  canal: CanalDoCelular;
  servico: ServicoDoTelegram;
  /** Começa a buscar as mensagens do bot (se houver um conectado). */
  iniciar(): void;
  /** Para a busca e os pedidos em andamento. */
  encerrar(): Promise<void>;
}

const INSTRUCOES_DO_ASSISTENTE =
  "Você atende pedidos que a pessoa manda do celular, pelo Telegram. Responda curto, em linguagem simples, " +
  "sem termos técnicos. Grave na pasta de trabalho os arquivos que gerar (planilhas, documentos, PDFs): " +
  "eles são enviados de volta pelo Telegram. Se faltar informação, pergunte em uma frase.";

/** A pasta Documentos informada pelo app; sem ela, a do usuário; sem nenhuma, a raiz dos projetos. */
export function pastaDoAssistente(pastaRaiz: string, inicio = os.homedir(), pastaDeDocumentos?: string): string {
  if (pastaDeDocumentos && existsSync(pastaDeDocumentos)) {
    return pastaDeDocumentos;
  }
  const documentos = path.join(inicio, "Documents");
  return existsSync(documentos) ? documentos : pastaRaiz;
}

export function configuracaoDoAssistente(motor: Motor): DadosDaConfiguracao {
  return {
    motorDoOrquestrador: motor,
    motorDosSubagentes: motor,
    modeloDoOrquestrador: modeloPadraoDoMotor(motor, "orquestrador"),
    modeloDosSubagentes: modeloPadraoDoMotor(motor, "subagentes"),
    quantidadeDeSubagentes: { modo: "automatica", limite: 3 },
    // "Pode criar e alterar arquivos", sem rodar comandos.
    nivelDePermissao: "edicao",
    instrucoesPersonalizadas: INSTRUCOES_DO_ASSISTENTE,
  };
}

/** Adaptador da porta `AssistenteDoTelegram` para os serviços da orquestração (só os usa; não os altera). */
export function criarAssistenteNaOrquestracao(opcoes: OpcoesDoTelegram): AssistenteDoTelegram {
  const modo = opcoes.modoDosPedidos ?? "planejamento";
  return {
    async garantir(idAtual) {
      if (idAtual !== null && opcoes.repositorio.buscarPorId(idAtual) !== null) {
        return idAtual;
      }
      const pasta = pastaDoAssistente(opcoes.pastaRaiz, os.homedir(), opcoes.pastaDeDocumentos);
      const existente = opcoes.repositorio
        .listar()
        .find((orquestrador) => orquestrador.nome === NOME_DO_ASSISTENTE && path.resolve(orquestrador.pastaDeTrabalho.caminho) === path.resolve(pasta));
      if (existente !== undefined) {
        return existente.id;
      }
      const criado = await opcoes.servico.criarOrquestrador({
        nome: NOME_DO_ASSISTENTE,
        pastaDeTrabalho: PastaDeTrabalho.qualquer(pasta),
        configuracao: configuracaoDoAssistente(await opcoes.motorPadrao()),
      });
      return criado.id;
    },
    pedir: (orquestradorId, texto, sinal) => opcoes.executor.executar({ orquestradorId, texto, modo }, sinal),
    aprovarPlano: (orquestradorId, sinal) => opcoes.executor.aprovarPlano(orquestradorId, sinal),
    descartarPlano: (orquestradorId) => opcoes.executor.descartarPlano(orquestradorId),
  };
}

/**
 * Composição dos pedidos pelo Telegram: fachada da Bot API, vínculo cifrado
 * em `telegram.json`, fila de transcrições (feita pela tela), o Assistente
 * (um Orquestrador), o serviço, a vigia de long polling e as rotas.
 */
export async function montarTelegram(opcoes: OpcoesDoTelegram): Promise<MontagemDoTelegram> {
  const bot = new FachadaDaBotApiDoTelegram(opcoes.fetch === undefined ? {} : { fetch: opcoes.fetch });
  const repositorio = await RepositorioDoVinculoEmArquivo.abrir(opcoes.pastaDeDados, opcoes.cofre);
  const transcricoes = new FilaDeTranscricoes(randomUUID);
  const entradaDosArtefatos = pastaDeEntradaDosArtefatos(opcoes.pastaDeDados);
  const arquivos = new ArquivosGeradosEmPastas(async (orquestradorId) => {
    const orquestrador = opcoes.repositorio.buscarPorId(orquestradorId);
    return [
      { caminho: path.join(entradaDosArtefatos, "orquestradores", orquestradorId), profundidade: 1 },
      ...(orquestrador === null ? [] : [{ caminho: orquestrador.pastaDeTrabalho.caminho, profundidade: 1 }]),
    ];
  });
  const servico = new ServicoDoTelegram({
    repositorio,
    bot,
    assistente: criarAssistenteNaOrquestracao(opcoes),
    arquivos,
    transcricoes,
  });
  const vigia = new VigiaDoTelegram({ servico, bot });

  return {
    rotas: criarTelegramRoutes({ servico, transcricoes }),
    canal: servico,
    servico,
    iniciar: () => vigia.iniciar(),
    encerrar: async () => {
      servico.encerrar();
      await vigia.parar();
    },
  };
}
