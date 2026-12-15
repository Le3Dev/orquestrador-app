import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { mensagemComHistorico } from "../../chat/HistoricoDoChat";
import type {
  EventoDoMotorDeChat,
  MotorDeChat,
  PerguntaAoMotorDeChat,
  PreparoDoMotorDeChat,
  ResultadoDaResposta,
} from "../../chat/MotorDeChat";
import { comoModeloClaude } from "../../orquestracao/ModeloDoMotor";
import { AdaptadorDeEventosDoChat } from "./AdaptadorDeEventosDoChat";
import { type ArquivosDoChat, configuracoesDaSessaoDoChat, montarAmbienteDoChat, montarArgumentosDoChat } from "./ArgumentosDoChat";
import { linhaDeEntrada } from "./ArgumentosDoClaudeCode";
import { FachadaClaudeCodeCli, SaidaDoClaudeCode } from "./FachadaClaudeCodeCli";
import { ProcessoProntoDoClaudeCode } from "./ProcessoProntoDoClaudeCode";
import { prepararPastaDeArtefatos, sessaoJaGravada } from "./MotorClaudeCodeCli";

/** Dono dos processos do chat no registro de processos (não é um Orquestrador). */
export const DONO_DOS_PROCESSOS_DO_CHAT = "chat";

const MOTIVO_DO_CANCELAMENTO = "Cancelada.";

function descreverSaidaSemResultado(saida: SaidaDoClaudeCode): string {
  const detalhe = saida.erroPadrao.slice(0, 600);
  const codigo = saida.codigoDeSaida === null ? "" : ` (código ${saida.codigoDeSaida})`;
  return detalhe === ""
    ? `O Claude Code encerrou sem devolver resposta${codigo}.`
    : `O Claude Code encerrou sem devolver resposta${codigo}: ${detalhe}`;
}

type DadosDoProcessoPronto = Pick<
  PerguntaAoMotorDeChat,
  | "motor"
  | "sessaoId"
  | "sessaoDoMotor"
  | "modelo"
  | "esforco"
  | "alteracoesAutorizadas"
  | "permitirArtefatosOnline"
  | "pastaDaSessao"
  | "pastaDosProjetos"
  | "pastaDeArtefatos"
  | "instrucoes"
>;

/** O que, se mudar, impede de reaproveitar o processo pronto (as regras do contrato de `MotorDeChat.preparar`). */
function chaveDoProcessoPronto(dados: DadosDoProcessoPronto): string {
  return JSON.stringify([
    dados.motor,
    dados.sessaoId,
    dados.sessaoDoMotor,
    dados.modelo,
    dados.esforco,
    dados.alteracoesAutorizadas,
    dados.permitirArtefatosOnline,
    dados.pastaDaSessao,
    dados.pastaDosProjetos,
    dados.pastaDeArtefatos,
    dados.instrucoes,
  ]);
}

/** O processo deixado esperando por `preparar`, com os temporários que ele usa enquanto existir. */
interface EstadoDoProcessoPronto {
  processo: ProcessoProntoDoClaudeCode;
  chave: string;
  /** Falso: abriu com `--session-id` e ainda não recebeu mensagem; vira verdadeiro no primeiro turno. */
  sessaoIniciada: boolean;
  pastaTemporaria: string;
}

/**
 * `MotorDeChat` sobre o Claude Code em modo headless: um processo `claude -p`
 * por pergunta, com o login da assinatura do usuário.
 *
 * As instruções e a configuração da sessão (`--settings`, sem a atribuição
 * Co-authored-by) vão em arquivos temporários próprios da pergunta, apagados
 * ao final — no mesmo padrão dos turnos dos Orquestradores. Com o sinal
 * abortado, a fachada encerra a árvore do processo e a resposta resolve como
 * cancelada.
 *
 * Para a escuta, `preparar` abre um processo e o deixa esperando no stdin
 * (abrir custa 4 a 6 s); as perguntas da escuta (`usarProcessoPronto`) o usam,
 * várias seguidas, e as instruções e configurações temporárias vivem até ele ser
 * descartado. Pergunta digitada, preparo diferente, queda, cancelamento e
 * `liberar` o descartam.
 */
export class MotorDeChatClaudeCodeCli implements MotorDeChat {
  private pronto: EstadoDoProcessoPronto | null = null;
  /** Serializa os `preparar`: um só processo pronto. */
  private fila: Promise<void> = Promise.resolve();
  /** Sobe a cada descarte: um `preparar` que terminou de abrir depois dele se descarta sozinho. */
  private geracao = 0;

  constructor(
    private readonly fachada: FachadaClaudeCodeCli,
    private readonly ambienteBase: NodeJS.ProcessEnv = process.env,
    /** Pasta fixa dos anexos do chat; entra em `--add-dir` do processo pronto, para os documentos anexados à pergunta. */
    private readonly pastaDosAnexosDoChat: string | null = null,
  ) {}

  preparar(preparo: PreparoDoMotorDeChat): Promise<void> {
    const geracaoDoPedido = this.geracao;
    const preparando = this.fila.then(() => this.prepararUmaVez(preparo, geracaoDoPedido));
    this.fila = preparando.catch(() => undefined);
    return preparando;
  }

  async liberar(): Promise<void> {
    await this.descartar();
  }

  private async prepararUmaVez(preparo: PreparoDoMotorDeChat, geracaoDoPedido: number): Promise<void> {
    const atual = this.pronto;
    if (
      atual !== null &&
      atual.processo.vivo &&
      atual.chave === chaveDoProcessoPronto(preparo) &&
      (atual.sessaoIniciada || !preparo.sessaoIniciada)
    ) {
      return;
    }
    // Descartar para trocar não conta como descarte de fora: só `liberar` e a pergunta digitada invalidam o pedido.
    await this.descartar(false);
    const pastaTemporaria = path.join(tmpdir(), "orquestrador-chat", randomUUID());
    let processo: ProcessoProntoDoClaudeCode | null = null;
    try {
      const arquivos = await this.gravarTemporarios(pastaTemporaria, preparo.instrucoes);
      await mkdir(preparo.pastaDaSessao, { recursive: true });
      const pastaDeArtefatos = await prepararPastaDeArtefatos(preparo.pastaDeArtefatos);
      const sessaoIniciada =
        preparo.sessaoIniciada ||
        (await sessaoJaGravada({ sessaoId: preparo.sessaoId, pastaDeTrabalho: { caminho: preparo.pastaDaSessao } }, this.ambienteBase));
      processo = await this.fachada.abrir(
        {
          argumentos: montarArgumentosDoChat(
            {
              ...preparo,
              mensagem: "",
              anexos: [],
              pastaDosAnexos: this.pastaDosAnexosDoChat,
              modelo: comoModeloClaude(preparo.modelo),
              pastaDeArtefatos,
              sessaoIniciada,
            },
            arquivos,
            true,
          ),
          pasta: preparo.pastaDaSessao,
          ambiente: montarAmbienteDoChat(this.ambienteBase, preparo.esforco, preparo.permitirArtefatosOnline),
          dono: { orquestradorId: DONO_DOS_PROCESSOS_DO_CHAT, sessaoId: preparo.sessaoId },
        },
        new AbortController().signal,
      );
      const novo: EstadoDoProcessoPronto = { processo, chave: chaveDoProcessoPronto(preparo), sessaoIniciada, pastaTemporaria };
      if (geracaoDoPedido !== this.geracao) {
        // Um `liberar` ou uma pergunta digitada chegou enquanto abria: o processo nasceu velho.
        await this.encerrar(novo);
        return;
      }
      this.pronto = novo;
    } catch (erro) {
      await processo?.encerrar();
      await rm(pastaTemporaria, { recursive: true, force: true }).catch(() => undefined);
      const detalhe = erro instanceof Error ? erro.message : String(erro);
      throw new Error(`Não foi possível preparar o Claude Code para a próxima pergunta: ${detalhe}`);
    }
  }

  private async gravarTemporarios(pastaTemporaria: string, instrucoes: string): Promise<ArquivosDoChat> {
    const arquivos = {
      instrucoes: path.join(pastaTemporaria, "instrucoes.txt"),
      configuracoes: path.join(pastaTemporaria, "configuracoes.json"),
    };
    await mkdir(pastaTemporaria, { recursive: true });
    await writeFile(arquivos.instrucoes, instrucoes, "utf8");
    await writeFile(arquivos.configuracoes, JSON.stringify(configuracoesDaSessaoDoChat()), "utf8");
    return arquivos;
  }

  /** Tira o processo pronto de uso agora; devolve a limpeza (encerrar a árvore e apagar os temporários), que nunca rejeita. */
  private descartar(invalidarPedidos = true): Promise<void> {
    if (invalidarPedidos) {
      this.geracao += 1;
    }
    const pronto = this.pronto;
    this.pronto = null;
    return pronto === null ? Promise.resolve() : this.encerrar(pronto);
  }

  private async encerrar(pronto: EstadoDoProcessoPronto): Promise<void> {
    await pronto.processo.encerrar().catch(() => undefined);
    await rm(pronto.pastaTemporaria, { recursive: true, force: true }).catch(() => undefined);
  }

  /** O processo pronto serve a esta pergunta? (sessão, modelo, esforço, permissões, pastas e anexos.) */
  private servePara(pronto: EstadoDoProcessoPronto, pergunta: PerguntaAoMotorDeChat): boolean {
    if (!pronto.processo.vivo || pronto.chave !== chaveDoProcessoPronto(pergunta) || pronto.sessaoIniciada !== pergunta.sessaoIniciada) {
      return false;
    }
    // Só as imagens vão inline; um documento precisa da pasta dos anexos liberada no processo.
    const temDocumento = pergunta.anexos.some((anexo) => anexo.categoria !== "imagem");
    return !temDocumento || (this.pastaDosAnexosDoChat !== null && pergunta.pastaDosAnexos === this.pastaDosAnexosDoChat);
  }

  async responder(
    pergunta: PerguntaAoMotorDeChat,
    aoObservar: (evento: EventoDoMotorDeChat) => void,
    sinal: AbortSignal,
  ): Promise<ResultadoDaResposta> {
    if (sinal.aborted) {
      return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO, uso: null };
    }
    if (pergunta.usarProcessoPronto === true) {
      const doProcessoPronto = await this.responderPeloProcessoPronto(pergunta, aoObservar, sinal);
      if (doProcessoPronto !== null) {
        return doProcessoPronto;
      }
    } else {
      // Pergunta digitada: o histórico do processo pronto divergiria. Descarta sem esperar a limpeza.
      void this.descartar();
    }
    return this.responderPeloCaminhoNormal(pergunta, aoObservar, sinal);
  }

  /** Devolve nulo quando a pergunta deve seguir pelo caminho normal (sem processo que sirva, ou ele caiu antes de responder). */
  private async responderPeloProcessoPronto(
    pergunta: PerguntaAoMotorDeChat,
    aoObservar: (evento: EventoDoMotorDeChat) => void,
    sinal: AbortSignal,
  ): Promise<ResultadoDaResposta | null> {
    await this.fila; // um `preparar` em andamento termina antes (nunca rejeita)
    const pronto = this.pronto;
    if (pronto === null) {
      return null;
    }
    if (pronto.processo.ocupado) {
      return null;
    }
    if (!this.servePara(pronto, pergunta)) {
      void this.descartar();
      return null;
    }
    const inicio = Date.now();
    let emitiu = false;
    try {
      const imagens = await Promise.all(
        pergunta.anexos
          .filter((anexo) => anexo.categoria === "imagem")
          .map(async (imagem) => ({
            tipoDeMidia: imagem.tipoDeMidia,
            base64: (await readFile(imagem.caminho)).toString("base64"),
          })),
      );
      const adaptador = new AdaptadorDeEventosDoChat(pergunta.alteracoesAutorizadas);
      const entrada = linhaDeEntrada(mensagemComHistorico(pergunta.mensagem, pergunta.historico, pergunta.sessaoIniciada), imagens);
      // A sessão passa a existir com a primeira mensagem; daí em diante é retomada.
      pronto.sessaoIniciada = true;
      const desfecho = await pronto.processo.enviar(
        entrada,
        (mensagem) => {
          for (const evento of adaptador.traduzir(mensagem)) {
            emitiu = true;
            aoObservar(evento);
          }
        },
        sinal,
      );
      if (desfecho.tipo === "cancelado" || sinal.aborted) {
        void this.descartarSe(pronto);
        return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO, uso: adaptador.resultado?.uso ?? null };
      }
      if (desfecho.tipo === "caiu") {
        void this.descartarSe(pronto);
        if (!emitiu) {
          return null;
        }
        return {
          sucesso: false,
          motivo: descreverSaidaSemResultado({ codigoDeSaida: desfecho.codigoDeSaida, erroPadrao: desfecho.erroPadrao }),
          uso: null,
        };
      }
      const resultado = adaptador.resultado;
      if (resultado === null) {
        void this.descartarSe(pronto);
        return { sucesso: false, motivo: "O Claude Code terminou o turno sem devolver resposta.", uso: null };
      }
      return resultado.uso === null ? resultado : { ...resultado, uso: { ...resultado.uso, duracaoMs: Date.now() - inicio } };
    } catch (erro) {
      void this.descartarSe(pronto);
      if (sinal.aborted) {
        return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO, uso: null };
      }
      if (!emitiu) {
        return null;
      }
      const detalhe = erro instanceof Error ? erro.message : String(erro);
      return { sucesso: false, motivo: `Não foi possível consultar o Claude Code: ${detalhe}`, uso: null };
    }
  }

  /** Descarta só se ainda for este o processo pronto (outro `preparar` pode já ter aberto um novo). */
  private descartarSe(pronto: EstadoDoProcessoPronto): Promise<void> {
    if (this.pronto === pronto) {
      return this.descartar();
    }
    return this.encerrar(pronto);
  }

  private async responderPeloCaminhoNormal(
    pergunta: PerguntaAoMotorDeChat,
    aoObservar: (evento: EventoDoMotorDeChat) => void,
    sinal: AbortSignal,
  ): Promise<ResultadoDaResposta> {
    const pastaTemporaria = path.join(tmpdir(), "orquestrador-chat", randomUUID());
    const arquivos = {
      instrucoes: path.join(pastaTemporaria, "instrucoes.txt"),
      configuracoes: path.join(pastaTemporaria, "configuracoes.json"),
    };

    try {
      await mkdir(pastaTemporaria, { recursive: true });
      await writeFile(arquivos.instrucoes, pergunta.instrucoes, "utf8");
      await writeFile(arquivos.configuracoes, JSON.stringify(configuracoesDaSessaoDoChat()), "utf8");
      await mkdir(pergunta.pastaDaSessao, { recursive: true });
      // Criada antes do processo e pelo caminho real, para a regra de gravação casar.
      const pastaDeArtefatos = await prepararPastaDeArtefatos(pergunta.pastaDeArtefatos);

      // Só as imagens vão inline; os documentos o Claude abre pelo caminho, citado na mensagem.
      const imagens = await Promise.all(
        pergunta.anexos
          .filter((anexo) => anexo.categoria === "imagem")
          .map(async (imagem) => ({
            tipoDeMidia: imagem.tipoDeMidia,
            base64: (await readFile(imagem.caminho)).toString("base64"),
          })),
      );

      // Turno anterior que caiu depois de o Claude gravar a sessão e antes do `init`: retoma, não recria.
      const sessaoIniciada =
        pergunta.sessaoIniciada ||
        (await sessaoJaGravada({ sessaoId: pergunta.sessaoId, pastaDeTrabalho: { caminho: pergunta.pastaDaSessao } }, this.ambienteBase));

      const adaptador = new AdaptadorDeEventosDoChat(pergunta.alteracoesAutorizadas);
      const inicio = Date.now();
      const saida = await this.fachada.executar(
        {
          // Nunca um id estranho no `--model`: um modelo que não é do Claude cai no Sonnet.
          argumentos: montarArgumentosDoChat({ ...pergunta, modelo: comoModeloClaude(pergunta.modelo), pastaDeArtefatos, sessaoIniciada }, arquivos),
          pasta: pergunta.pastaDaSessao,
          ambiente: montarAmbienteDoChat(this.ambienteBase, pergunta.esforco, pergunta.permitirArtefatosOnline),
          // As trocas que a sessão não viu (a conversa passou por outro motor) vão antes da mensagem.
          entrada: linhaDeEntrada(mensagemComHistorico(pergunta.mensagem, pergunta.historico, sessaoIniciada), imagens),
          dono: { orquestradorId: DONO_DOS_PROCESSOS_DO_CHAT, sessaoId: pergunta.sessaoId },
        },
        (mensagem) => {
          for (const evento of adaptador.traduzir(mensagem)) {
            aoObservar(evento);
          }
        },
        sinal,
      );

      const resultado = adaptador.resultado;
      if (sinal.aborted) {
        return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO, uso: resultado?.uso ?? null };
      }
      if (resultado === null) {
        return { sucesso: false, motivo: descreverSaidaSemResultado(saida), uso: null };
      }
      // O tempo que interessa à tela é o de relógio, do início ao fim do processo.
      return resultado.uso === null
        ? resultado
        : { ...resultado, uso: { ...resultado.uso, duracaoMs: Date.now() - inicio } };
    } catch (erro) {
      if (sinal.aborted) {
        return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO, uso: null };
      }
      const detalhe = erro instanceof Error ? erro.message : String(erro);
      return { sucesso: false, motivo: `Não foi possível consultar o Claude Code: ${detalhe}`, uso: null };
    } finally {
      await rm(pastaTemporaria, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
