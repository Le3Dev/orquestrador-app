import { randomUUID } from "node:crypto";

import { ComandoDoComputador } from "../../computador/ComandoDoComputador";
import { ControleDoComputador } from "../../computador/ControleDoComputador";
import {
  ErroDoComputador,
  MENSAGEM_DO_COMPUTADOR_SO_NO_DESKTOP,
  ehMotivoDoErroDoComputador,
  mensagemPadraoDoMotivo,
} from "../../computador/ErroDoComputador";
import { ResultadoDoComputador, criarResultadoDoComputador } from "../../computador/ResultadoDoComputador";
import { PortaParaOProcessoPai } from "../navegador/ControleDoNavegadorPeloElectron";

export const TEMPO_LIMITE_DO_COMPUTADOR_EM_MS = 120_000;

const MENSAGEM_DE_CANCELADO = "A ação no computador foi cancelada.";

export interface OpcoesDoControleDoComputadorPeloElectron {
  /** Nula fora do aplicativo desktop. */
  porta: PortaParaOProcessoPai | null;
  /** Inclui o tempo de espera pela aprovação do usuário. */
  tempoLimiteEmMs?: number;
  gerarId?: () => string;
}

interface ComandoEmEspera {
  resolver: (resultado: ResultadoDoComputador) => void;
  rejeitar: (erro: ErroDoComputador) => void;
  encerrar: () => void;
}

/**
 * Executa as ações do computador no processo principal do Electron.
 *
 * Protocolo pela `parentPort` (mesmo padrão do navegador):
 * - servidor -> app: `{ tipo: "computador:comando", id, orquestradorId, comando: { acao, ... } }`
 *   e, se abandonado, `{ tipo: "computador:cancelar", id }`;
 * - app -> servidor: `{ tipo: "computador:resposta", id, ok: true, resultado }`
 *   ou `{ tipo: "computador:resposta", id, ok: false, erro: { codigo, mensagem } }`.
 */
export class ControleDoComputadorPeloElectron implements ControleDoComputador {
  private readonly emEspera = new Map<string, ComandoEmEspera>();
  private readonly porta: PortaParaOProcessoPai | null;
  private readonly tempoLimiteEmMs: number;
  private readonly gerarId: () => string;
  private encerrado = false;

  constructor(opcoes: OpcoesDoControleDoComputadorPeloElectron) {
    this.porta = opcoes.porta;
    this.tempoLimiteEmMs = opcoes.tempoLimiteEmMs ?? TEMPO_LIMITE_DO_COMPUTADOR_EM_MS;
    this.gerarId = opcoes.gerarId ?? randomUUID;
    this.porta?.on("message", (mensagem) => this.aoReceber(mensagem.data));
  }

  executar(orquestradorId: string, comando: ComandoDoComputador, sinal: AbortSignal): Promise<ResultadoDoComputador> {
    const { porta } = this;
    if (porta === null) {
      return Promise.reject(new ErroDoComputador("indisponivel", MENSAGEM_DO_COMPUTADOR_SO_NO_DESKTOP));
    }
    if (this.encerrado || sinal.aborted) {
      return Promise.reject(new ErroDoComputador("interrompido", MENSAGEM_DE_CANCELADO));
    }

    const id = this.gerarId();
    return new Promise<ResultadoDoComputador>((resolver, rejeitar) => {
      const finalizar = (): void => {
        clearTimeout(temporizador);
        sinal.removeEventListener("abort", aoAbortar);
        this.emEspera.delete(id);
      };
      const avisarCancelamento = (): void => {
        try {
          porta.postMessage({ tipo: "computador:cancelar", id });
        } catch {
          // O app já não ouve: nada a cancelar.
        }
      };
      const aoAbortar = (): void => {
        finalizar();
        avisarCancelamento();
        rejeitar(new ErroDoComputador("interrompido", MENSAGEM_DE_CANCELADO));
      };
      const temporizador = setTimeout(() => {
        finalizar();
        avisarCancelamento();
        rejeitar(
          new ErroDoComputador("falha", `O computador não respondeu em ${Math.round(this.tempoLimiteEmMs / 1000)} segundos.`),
        );
      }, this.tempoLimiteEmMs);
      sinal.addEventListener("abort", aoAbortar, { once: true });

      this.emEspera.set(id, {
        resolver: (resultado) => {
          finalizar();
          resolver(resultado);
        },
        rejeitar: (erro) => {
          finalizar();
          rejeitar(erro);
        },
        encerrar: () => {
          finalizar();
          rejeitar(new ErroDoComputador("interrompido", MENSAGEM_DE_CANCELADO));
        },
      });

      try {
        porta.postMessage({ tipo: "computador:comando", id, orquestradorId, comando });
      } catch (erro) {
        finalizar();
        rejeitar(
          new ErroDoComputador(
            "indisponivel",
            `Não consegui falar com o aplicativo: ${erro instanceof Error ? erro.message : String(erro)}`,
          ),
        );
      }
    });
  }

  /** Cancela as ações em espera (o servidor está parando). Respostas que chegarem depois são ignoradas. */
  encerrar(): void {
    this.encerrado = true;
    for (const comando of [...this.emEspera.values()]) comando.encerrar();
  }

  private aoReceber(dados: unknown): void {
    if (typeof dados !== "object" || dados === null) return;
    const mensagem = dados as Record<string, unknown>;
    if (mensagem["tipo"] !== "computador:resposta" || typeof mensagem["id"] !== "string") return;
    const espera = this.emEspera.get(mensagem["id"]);
    if (espera === undefined) return;

    if (mensagem["ok"] === true) {
      try {
        espera.resolver(criarResultadoDoComputador(mensagem["resultado"]));
      } catch (erro) {
        espera.rejeitar(
          erro instanceof ErroDoComputador ? erro : new ErroDoComputador("falha", "Resposta inválida do controle do computador."),
        );
      }
      return;
    }
    const erro = mensagem["erro"];
    const dadosDoErro = typeof erro === "object" && erro !== null ? (erro as Record<string, unknown>) : {};
    const motivo = ehMotivoDoErroDoComputador(dadosDoErro["codigo"]) ? dadosDoErro["codigo"] : "falha";
    const texto = dadosDoErro["mensagem"];
    espera.rejeitar(new ErroDoComputador(motivo, typeof texto === "string" && texto !== "" ? texto : mensagemPadraoDoMotivo(motivo)));
  }
}
