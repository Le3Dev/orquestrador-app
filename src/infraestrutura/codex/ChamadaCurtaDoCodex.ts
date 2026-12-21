import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { ClassificadorDePergunta, PedidoAoClassificador, ResultadoDoClassificador } from "../../escuta/ClassificadorDePergunta";
import { MODELO_PADRAO_DO_CLI, ModeloDoMotor } from "../../orquestracao/ModeloDoMotor";
import type { MotorDeMelhoriaDePrompt, PedidoAoMotorDeMelhoria, ResultadoDoMotorDeMelhoria } from "../../prompts/MotorDeMelhoriaDePrompt";
import { MOTIVO_DO_CANCELAMENTO, ResultadoDaChamadaCurta } from "../claudecode/ChamadaCurtaDoClaudeCode";
import { DONO_DOS_PROCESSOS_DA_ESCUTA, montarMensagemDaClassificacao } from "../claudecode/ClassificadorDePerguntaClaudeCodeCli";
import { DONO_DOS_PROCESSOS_DA_MELHORIA } from "../claudecode/MotorDeMelhoriaDePromptClaudeCodeCli";
import { DetectorDeEnderecosLocais } from "../motores/DetectorDeEnderecosLocais";
import { texto } from "../motores/LeituraDeJson";
import { ErroJsonRpc, ERRO_METODO_INEXISTENTE } from "../motores/ProcessoJsonRpc";
import { AdaptadorDeEventosDoCodex } from "./AdaptadorDeEventosDoCodex";
import { POLITICA_DE_APROVACAO_DO_CODEX } from "./ArgumentosDoCodex";
import { FachadaCodex } from "./FachadaCodex";
import { DependenciasDoCodexNoChat, execucaoDoCodex, motivoDaFalhaDoCodex, motivoDoTurnoQueFalhou } from "./MotorDeChatCodex";

/** Quanto uma chamada curta pode levar antes de desistir: a melhoria e a escuta são de uma resposta só. */
export const TEMPO_LIMITE_DA_CHAMADA_CURTA_MS = 90_000;

/** Quanto esperar o Codex reagir ao `turn/interrupt` antes de derrubar o processo. */
const ESPERA_DA_INTERRUPCAO_MS = 2_000;

export interface OpcoesDaChamadaCurtaDoCodex extends DependenciasDoCodexNoChat {
  /** `padrao` (o modelo do próprio Codex) ou o id de um modelo. */
  modelo: ModeloDoMotor;
  tempoLimiteMs?: number;
  /** Onde cada chamada cria (e apaga) a pasta vazia em que o Codex roda. */
  pastaBase?: string;
}

/** O que muda de um uso da chamada para outro: o dono dos processos e o que se esperava. */
interface Finalidade {
  dono: string;
  resultadoEsperado: string;
}

function resolver(): { promessa: Promise<void>; resolver: () => void } {
  let resolverDaPromessa: () => void = () => undefined;
  const promessa = new Promise<void>((aoResolver) => {
    resolverDaPromessa = aoResolver;
  });
  return { promessa, resolver: resolverDaPromessa };
}

/**
 * Chamada curta ao Codex (`codex app-server`) para a melhoria de prompt e a
 * escuta: uma thread efêmera, uma pergunta e só o texto final.
 *
 * Sem ferramentas: o Codex roda numa pasta temporária vazia, com sandbox
 * `read-only` e `approvalPolicy: "untrusted"`, e todo pedido de aprovação
 * (comando, alteração, mais permissões, pergunta) é negado. A instrução vai em
 * `developerInstructions`. Com tempo limite (`tempoLimiteMs`) e cancelamento
 * (`turn/interrupt` e, sem reação, derruba o processo). Nunca rejeita.
 */
export class ChamadaCurtaDoCodex implements MotorDeMelhoriaDePrompt, ClassificadorDePergunta {
  constructor(private readonly opcoes: OpcoesDaChamadaCurtaDoCodex) {}

  melhorar(pedido: PedidoAoMotorDeMelhoria, sinal: AbortSignal): Promise<ResultadoDoMotorDeMelhoria> {
    return this.executar(pedido.texto, pedido.instrucoes, { dono: DONO_DOS_PROCESSOS_DA_MELHORIA, resultadoEsperado: "o pedido melhorado" }, sinal);
  }

  classificar(pedido: PedidoAoClassificador, sinal: AbortSignal): Promise<ResultadoDoClassificador> {
    return this.executar(
      montarMensagemDaClassificacao(pedido.trecho, pedido.contexto),
      pedido.instrucoes,
      { dono: DONO_DOS_PROCESSOS_DA_ESCUTA, resultadoEsperado: "a classificação do trecho" },
      sinal,
    );
  }

  private async executar(mensagem: string, instrucoes: string, finalidade: Finalidade, sinal: AbortSignal): Promise<ResultadoDaChamadaCurta> {
    if (sinal.aborted) {
      return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO };
    }
    const tempoLimiteMs = this.opcoes.tempoLimiteMs ?? TEMPO_LIMITE_DA_CHAMADA_CURTA_MS;
    const id = randomUUID();
    const pasta = path.join(this.opcoes.pastaBase ?? path.join(tmpdir(), "orquestrador-chamadas-curtas"), id);
    const adaptador = new AdaptadorDeEventosDoCodex({ detector: new DetectorDeEnderecosLocais() });
    const fim = resolver();
    let threadId: string | null = null;
    let turnoId: string | null = null;
    let esgotou = false;

    try {
      await mkdir(pasta, { recursive: true });
    } catch (erro) {
      return { sucesso: false, motivo: motivoDaFalhaDoCodex(erro, "") };
    }
    const fachada = new FachadaCodex(execucaoDoCodex(this.opcoes, pasta, { orquestradorId: finalidade.dono, sessaoId: id }), {
      aoNotificar: (metodo, parametros) => {
        const daThread = texto(parametros, "threadId");
        if (threadId !== null && daThread !== "" && daThread !== threadId) {
          return;
        }
        adaptador.traduzir(metodo, parametros);
        if (metodo === "turn/completed" || adaptador.faltaDeLogin) {
          fim.resolver();
        }
      },
      aoPedir: async (metodo) => negarTudo(metodo),
    }, this.opcoes.registro ?? null, this.opcoes.acompanhamento ?? null);
    void fachada.saida.then(() => fim.resolver());

    let temporizadorDaInterrupcao: NodeJS.Timeout | undefined;
    const parar = (): void => {
      if (threadId !== null && turnoId !== null && !fachada.terminou) {
        fachada.interromper(threadId, turnoId).catch(() => fachada.derrubar());
        temporizadorDaInterrupcao = setTimeout(() => fachada.derrubar(), ESPERA_DA_INTERRUPCAO_MS);
        temporizadorDaInterrupcao.unref();
      } else {
        fachada.derrubar();
      }
      fim.resolver();
    };
    const limite = setTimeout(() => {
      esgotou = true;
      parar();
    }, tempoLimiteMs);
    limite.unref();
    sinal.addEventListener("abort", parar, { once: true });

    try {
      await fachada.inicializar();
      const modelo = this.opcoes.modelo === MODELO_PADRAO_DO_CLI ? {} : { model: this.opcoes.modelo };
      const thread = await fachada.iniciarThread({
        cwd: pasta,
        approvalPolicy: POLITICA_DE_APROVACAO_DO_CODEX,
        sandbox: "read-only",
        developerInstructions: instrucoes,
        ephemeral: true,
        ...modelo,
      });
      threadId = thread.threadId;
      turnoId = await fachada.iniciarTurno(thread.threadId, {
        texto: mensagem,
        caminhosDeImagens: [],
        cwd: pasta,
        approvalPolicy: POLITICA_DE_APROVACAO_DO_CODEX,
        sandboxPolicy: { type: "readOnly" },
        ...modelo,
      });
      if (sinal.aborted || esgotou) {
        parar();
      }
      await fim.promessa;
      return this.resultado(adaptador, fachada.erroPadrao, finalidade, sinal, esgotou, tempoLimiteMs);
    } catch (erro) {
      if (sinal.aborted) {
        return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO };
      }
      if (esgotou) {
        return { sucesso: false, motivo: tempoEsgotado(tempoLimiteMs) };
      }
      return { sucesso: false, motivo: motivoDaFalhaDoCodex(erro, fachada.erroPadrao) };
    } finally {
      clearTimeout(limite);
      if (temporizadorDaInterrupcao !== undefined) {
        clearTimeout(temporizadorDaInterrupcao);
      }
      sinal.removeEventListener("abort", parar);
      await fachada.encerrarComCalma();
      await rm(pasta, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private resultado(
    adaptador: AdaptadorDeEventosDoCodex,
    erroPadrao: string,
    finalidade: Finalidade,
    sinal: AbortSignal,
    esgotou: boolean,
    tempoLimiteMs: number,
  ): ResultadoDaChamadaCurta {
    if (sinal.aborted) {
      return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO };
    }
    if (esgotou) {
      return { sucesso: false, motivo: tempoEsgotado(tempoLimiteMs) };
    }
    const desfecho = adaptador.fimDoTurno;
    if (desfecho?.status === "completed" && !adaptador.faltaDeLogin) {
      const { tokensDeEntrada, tokensDeSaida } = adaptador.uso;
      return {
        sucesso: true,
        texto: adaptador.respostaFinal,
        uso: { entrada: tokensDeEntrada, criacaoDeCache: 0, leituraDeCache: 0, saida: tokensDeSaida },
      };
    }
    if (desfecho === null && !adaptador.faltaDeLogin && erroPadrao.trim() === "") {
      return { sucesso: false, motivo: `O Codex encerrou sem devolver ${finalidade.resultadoEsperado}.` };
    }
    return { sucesso: false, motivo: motivoDoTurnoQueFalhou(adaptador, desfecho?.erro ?? adaptador.ultimoErro, erroPadrao) };
  }
}

function tempoEsgotado(tempoLimiteMs: number): string {
  return `O Codex não respondeu em ${Math.round(tempoLimiteMs / 1000)} s. Tente de novo.`;
}

/** Sem ferramentas: toda aprovação é negada e nenhuma pergunta é respondida (também na pergunta de lado). */
export function negarTudo(metodo: string): unknown {
  switch (metodo) {
    case "item/commandExecution/requestApproval":
    case "item/fileChange/requestApproval":
      return { decision: "decline" };
    case "execCommandApproval":
    case "applyPatchApproval":
      return { decision: { denied: { rejection: "Esta chamada não usa ferramentas." } } };
    case "item/permissions/requestApproval":
      return { permissions: {}, scope: "turn" };
    case "mcpServer/elicitation/request":
      return { action: "decline" };
    case "item/tool/requestUserInput":
      return { answers: {} };
    case "item/tool/call":
      return { contentItems: [], success: false };
    default:
      throw new ErroJsonRpc(`Método não suportado pelo app: ${metodo}`, ERRO_METODO_INEXISTENTE, undefined);
  }
}
