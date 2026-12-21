import { randomUUID } from "node:crypto";

import {
  ComandoDoComputador,
  ControleDoComputador,
  ErroDoComputador,
  MotivoDoErroDoComputador,
  PERMISSOES_DO_COMPUTADOR,
  MENSAGEM_DE_COMANDO_DO_COMPUTADOR_CANCELADO,
  MENSAGEM_DO_COMPUTADOR_SO_NO_DESKTOP,
  ResultadoDoComputador,
} from "../../computador/ComandoDoComputador";
import { PortaParaOProcessoPai } from "../navegador/ControleDoNavegadorPeloElectron";

export const TEMPO_LIMITE_DO_COMANDO_DO_COMPUTADOR_EM_MS = 60_000;

export interface OpcoesDoControleDoComputadorPeloElectron {
  /** Nula fora do aplicativo desktop. */
  porta: PortaParaOProcessoPai | null;
  /** O usuário apertou Ctrl+Alt+Esc (no Mac, Ctrl+Option+Esc): `{ tipo: "computador:parar", orquestradorId }`. */
  aoParar?: (orquestradorId: string) => void;
  tempoLimiteEmMs?: number;
  gerarId?: () => string;
}

interface ComandoEmEspera {
  resolver: (resultado: ResultadoDoComputador) => void;
  rejeitar: (erro: ErroDoComputador) => void;
  encerrar: () => void;
}

/**
 * Executa os comandos do computador no Electron. Protocolo pela `parentPort`:
 * servidor -> app `{ tipo: "computador:comando", id, orquestradorId, comando }` (e `computador:cancelar`);
 * app -> servidor `{ tipo: "computador:resposta", id, ok, resultado | erro: { motivo?, mensagem } }`.
 * Do `motivo` do app só passa "sem_permissao" (permissão do macOS faltando, com a `permissao` que falta); o resto vira "falhou".
 */
export class ControleDoComputadorPeloElectron implements ControleDoComputador {
  private readonly emEspera = new Map<string, ComandoEmEspera>();
  private readonly porta: PortaParaOProcessoPai | null;
  private readonly tempoLimiteEmMs: number;
  private readonly gerarId: () => string;
  private readonly aoParar: ((orquestradorId: string) => void) | undefined;
  private encerrado = false;

  constructor(opcoes: OpcoesDoControleDoComputadorPeloElectron) {
    this.porta = opcoes.porta;
    this.aoParar = opcoes.aoParar;
    this.tempoLimiteEmMs = opcoes.tempoLimiteEmMs ?? TEMPO_LIMITE_DO_COMANDO_DO_COMPUTADOR_EM_MS;
    this.gerarId = opcoes.gerarId ?? randomUUID;
    this.porta?.on("message", (mensagem) => this.aoReceber(mensagem.data));
  }

  executar(orquestradorId: string, comando: ComandoDoComputador, sinal: AbortSignal): Promise<ResultadoDoComputador> {
    const { porta } = this;
    if (porta === null) return Promise.reject(new ErroDoComputador("indisponivel", MENSAGEM_DO_COMPUTADOR_SO_NO_DESKTOP));
    if (this.encerrado || sinal.aborted) {
      return Promise.reject(new ErroDoComputador("cancelado", MENSAGEM_DE_COMANDO_DO_COMPUTADOR_CANCELADO));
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
          // O app já não ouve.
        }
      };
      const aoAbortar = (): void => {
        finalizar();
        avisarCancelamento();
        rejeitar(new ErroDoComputador("cancelado", MENSAGEM_DE_COMANDO_DO_COMPUTADOR_CANCELADO));
      };
      const temporizador = setTimeout(() => {
        finalizar();
        avisarCancelamento();
        rejeitar(
          new ErroDoComputador(
            "tempo_esgotado",
            `O computador não respondeu em ${Math.round(this.tempoLimiteEmMs / 1000)} segundos.`,
          ),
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
          rejeitar(new ErroDoComputador("cancelado", MENSAGEM_DE_COMANDO_DO_COMPUTADOR_CANCELADO));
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

  /** Cancela os comandos em espera (o servidor está parando). */
  encerrar(): void {
    this.encerrado = true;
    for (const comando of [...this.emEspera.values()]) comando.encerrar();
  }

  private aoReceber(dados: unknown): void {
    if (typeof dados !== "object" || dados === null) return;
    const mensagem = dados as Record<string, unknown>;

    if (mensagem["tipo"] === "computador:parar") {
      if (typeof mensagem["orquestradorId"] === "string" && mensagem["orquestradorId"] !== "") {
        this.aoParar?.(mensagem["orquestradorId"]);
      }
      return;
    }
    if (mensagem["tipo"] !== "computador:resposta" || typeof mensagem["id"] !== "string") return;
    const espera = this.emEspera.get(mensagem["id"]);
    if (espera === undefined) return;

    if (mensagem["ok"] === true) {
      const resultado = mensagem["resultado"];
      espera.resolver(typeof resultado === "object" && resultado !== null ? (resultado as ResultadoDoComputador) : {});
      return;
    }
    const erro = typeof mensagem["erro"] === "object" && mensagem["erro"] !== null ? (mensagem["erro"] as Record<string, unknown>) : {};
    const texto = erro["mensagem"];
    const motivo: MotivoDoErroDoComputador = erro["motivo"] === "sem_permissao" ? "sem_permissao" : "falhou";
    const permissao = PERMISSOES_DO_COMPUTADOR.find((tipo) => tipo === erro["permissao"]);
    espera.rejeitar(
      new ErroDoComputador(
        motivo,
        typeof texto === "string" && texto !== "" ? texto : "O computador falhou.",
        motivo === "sem_permissao" ? permissao : undefined,
      ),
    );
  }
}
