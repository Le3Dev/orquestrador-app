import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { ClassificadorDePergunta, PedidoAoClassificador, ResultadoDoClassificador } from "../../escuta/ClassificadorDePergunta";
import type { ModeloDoMotor } from "../../orquestracao/ModeloDoMotor";
import type { MotorDeMelhoriaDePrompt, PedidoAoMotorDeMelhoria, ResultadoDoMotorDeMelhoria } from "../../prompts/MotorDeMelhoriaDePrompt";
import { MOTIVO_DO_CANCELAMENTO, ResultadoDaChamadaCurta } from "../claudecode/ChamadaCurtaDoClaudeCode";
import { DONO_DOS_PROCESSOS_DA_ESCUTA, montarMensagemDaClassificacao } from "../claudecode/ClassificadorDePerguntaClaudeCodeCli";
import { DONO_DOS_PROCESSOS_DA_MELHORIA } from "../claudecode/MotorDeMelhoriaDePromptClaudeCodeCli";
import { objeto, texto } from "../motores/LeituraDeJson";
import { ContextoDePermissao } from "../motores/PoliticaDePermissao";
import { FachadaAcp } from "./FachadaAcp";
import { DependenciasDoAcpNoChat, montarExecucaoAcp, motivoDaFalhaAcp, motivoDaParadaAcp } from "./MotorDeChatAcp";

/** Quanto uma chamada curta pode levar antes de desistir: a melhoria e a escuta são de uma resposta só. */
export const TEMPO_LIMITE_DA_CHAMADA_CURTA_ACP_MS = 90_000;

/** Quanto esperar o agente reagir ao `session/cancel` antes de derrubar o processo. */
const ESPERA_DO_CANCELAMENTO_MS = 2_000;

/** A marca do bloco com a instrução da chamada no prompt (o ACP não tem prompt de sistema). */
export const MARCA_DA_INSTRUCAO_DA_CHAMADA = "instrucao";

export interface OpcoesDaChamadaCurtaAcp extends DependenciasDoAcpNoChat {
  /** `padrao` (o modelo do próprio CLI) ou o id de um modelo (num agente cadastrado, não é repassado). */
  modelo: ModeloDoMotor;
  tempoLimiteMs?: number;
  /** Onde cada chamada cria (e apaga) a pasta vazia em que o agente roda. */
  pastaBase?: string;
}

interface Finalidade {
  dono: string;
  resultadoEsperado: string;
}

/** O prompt da chamada: a instrução num bloco e, depois, a mensagem. */
export function promptDaChamadaCurta(instrucoes: string, mensagem: string): string {
  return `<${MARCA_DA_INSTRUCAO_DA_CHAMADA}>\n${instrucoes}\n</${MARCA_DA_INSTRUCAO_DA_CHAMADA}>\n\n${mensagem}`;
}

/**
 * Chamada curta a um agente ACP (Copilot, Antigravity ou um cadastrado) para a
 * melhoria de prompt e a escuta: uma sessão nova numa pasta temporária vazia,
 * um prompt (a instrução num bloco antes da mensagem) e só o texto da fala.
 *
 * Sem ferramentas: todo `session/request_permission` é recusado, e as
 * negações do próprio CLI vão com o nível de leitura (o Copilot sem shell, o
 * CLI com o shell excluído). A sessão é fechada no fim (`session/close`),
 * para não ficar na lista do CLI. Com tempo limite (`tempoLimiteMs`) e
 * cancelamento (`session/cancel` e, sem reação, derruba o processo). Nunca rejeita.
 */
export class ChamadaCurtaAcp implements MotorDeMelhoriaDePrompt, ClassificadorDePergunta {
  constructor(private readonly opcoes: OpcoesDaChamadaCurtaAcp) {}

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
    const { perfil } = this.opcoes;
    const tempoLimiteMs = this.opcoes.tempoLimiteMs ?? TEMPO_LIMITE_DA_CHAMADA_CURTA_ACP_MS;
    const id = randomUUID();
    const pasta = path.join(this.opcoes.pastaBase ?? path.join(tmpdir(), "orquestrador-chamadas-curtas"), id);
    // Só leitura, sem anexos: as negações do CLI deixam o agente sem como alterar nada.
    const contexto: ContextoDePermissao = {
      nivel: "leitura",
      modo: "execucao",
      pastaDeTrabalho: pasta,
      pastaDeArtefatos: pasta,
      pastaDosAnexos: null,
      permiteCommitEPush: false,
    };

    let montada: Awaited<ReturnType<typeof montarExecucaoAcp>>;
    try {
      await mkdir(pasta, { recursive: true });
      montada = await montarExecucaoAcp(this.opcoes, contexto, this.opcoes.modelo, pasta, { orquestradorId: finalidade.dono, sessaoId: id });
    } catch (erro) {
      await rm(pasta, { recursive: true, force: true }).catch(() => undefined);
      return { sucesso: false, motivo: motivoDaFalhaAcp(perfil, erro, "") };
    }

    let fala = "";
    let sessaoAtual: string | null = null;
    let esgotou = false;
    const fachada = new FachadaAcp(
      montada.execucao,
      {
        aoAtualizar: (_sessaoId, atualizacao) => {
          const pedaco = texto(objeto(atualizacao, "content"), "text");
          // "Info: <uma linha>" é aviso do Copilot CLI misturado com a fala, não do modelo.
          if (texto(atualizacao, "sessionUpdate") === "agent_message_chunk" && !/^Info: [^\r\n]{1,400}$/.test(pedaco)) {
            fala += pedaco;
          }
        },
        // Sem ferramentas: recusa sempre (sem opção de recusa, cancela a chamada da ferramenta).
        aoPedirPermissao: async (pedido) => {
          const recusa = pedido.opcoes.find((item) => item.tipo === "reject_once") ?? pedido.opcoes.find((item) => item.tipo === "reject_always");
          return recusa === undefined ? null : { opcaoId: recusa.id };
        },
      },
      this.opcoes.registro ?? null,
      this.opcoes.acompanhamento ?? null,
    );

    let temporizadorDoCancelamento: NodeJS.Timeout | undefined;
    const parar = (): void => {
      if (sessaoAtual === null) {
        fachada.derrubar();
        return;
      }
      fachada.cancelar(sessaoAtual);
      temporizadorDoCancelamento = setTimeout(() => fachada.derrubar(), ESPERA_DO_CANCELAMENTO_MS);
      temporizadorDoCancelamento.unref();
    };
    const limite = setTimeout(() => {
      esgotou = true;
      parar();
    }, tempoLimiteMs);
    limite.unref();
    sinal.addEventListener("abort", parar, { once: true });

    try {
      await fachada.inicializar();
      const sessao = await fachada.novaSessao(pasta, []);
      sessaoAtual = sessao.sessaoId;
      if (sinal.aborted || esgotou) {
        parar();
      }
      const resposta = await fachada.enviarPrompt(sessao.sessaoId, promptDaChamadaCurta(instrucoes, mensagem));
      fachada.resultadoChegou();
      if (sinal.aborted) {
        return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO };
      }
      if (esgotou) {
        return { sucesso: false, motivo: tempoEsgotado(perfil.nomeDoCli, tempoLimiteMs) };
      }
      if (resposta.motivoDeParada !== "end_turn") {
        return { sucesso: false, motivo: motivoDaParadaAcp(perfil, resposta.motivoDeParada) };
      }
      const textoFinal = fala.trim();
      if (textoFinal === "") {
        return { sucesso: false, motivo: `O ${perfil.nomeDoCli} encerrou sem devolver ${finalidade.resultadoEsperado}.` };
      }
      await fachada.fecharSessao(sessao.sessaoId);
      return {
        sucesso: true,
        texto: textoFinal,
        uso: { entrada: resposta.uso?.tokensDeEntrada ?? 0, criacaoDeCache: 0, leituraDeCache: 0, saida: resposta.uso?.tokensDeSaida ?? 0 },
      };
    } catch (erro) {
      if (sinal.aborted) {
        return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO };
      }
      if (esgotou) {
        return { sucesso: false, motivo: tempoEsgotado(perfil.nomeDoCli, tempoLimiteMs) };
      }
      return { sucesso: false, motivo: motivoDaFalhaAcp(perfil, erro, fachada.erroPadrao) };
    } finally {
      clearTimeout(limite);
      if (temporizadorDoCancelamento !== undefined) {
        clearTimeout(temporizadorDoCancelamento);
      }
      sinal.removeEventListener("abort", parar);
      await fachada.encerrarComCalma();
      await montada.limpar();
      await rm(pasta, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}

function tempoEsgotado(nomeDoCli: string, tempoLimiteMs: number): string {
  return `O ${nomeDoCli} não respondeu em ${Math.round(tempoLimiteMs / 1000)} s. Tente de novo.`;
}
