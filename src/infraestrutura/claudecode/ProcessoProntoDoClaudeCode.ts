import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";

import { encerrarArvore } from "../sistema/Processos";

/** Como terminou um turno enviado a um processo pronto. */
export type DesfechoDoTurno =
  /** O `result` do turno chegou; o processo continua de pé. */
  | { tipo: "resultado" }
  /** O sinal foi abortado: o processo foi encerrado (não há como interromper só o turno). */
  | { tipo: "cancelado" }
  /** O processo terminou antes do `result`. */
  | { tipo: "caiu"; codigoDeSaida: number | null; erroPadrao: string };

const LIMITE_DO_ERRO_PADRAO = 20_000;
const ESPERA_PELO_ENCERRAMENTO_MS = 5_000;

interface TurnoEmAndamento {
  aoReceberMensagem: (mensagem: unknown) => void;
  concluir: (desfecho: DesfechoDoTurno) => void;
}

function ehResultado(mensagem: unknown): boolean {
  return typeof mensagem === "object" && mensagem !== null && (mensagem as { type?: unknown }).type === "result";
}

/**
 * Um `claude -p` aberto e deixado esperando no stdin, que atende VÁRIOS turnos
 * seguidos na mesma sessão: cada `enviar` escreve a mensagem e lê os eventos até
 * o `result` daquele turno. Quem o criou (a fachada) cuida de registrá-lo; o
 * `aoFechar` dela desfaz o registro quando o processo termina.
 *
 * Só um turno por vez: `enviar` com outro em andamento falha. O processo morre
 * com `encerrar()` (a árvore inteira) ou sozinho; depois disso `vivo` é falso.
 */
export class ProcessoProntoDoClaudeCode {
  private turno: TurnoEmAndamento | null = null;
  private erroPadrao = "";
  private fechado = false;
  private codigoDeSaida: number | null = null;
  private readonly aoTerminar: Promise<void>;

  constructor(
    private readonly filho: ChildProcessWithoutNullStreams,
    private readonly aoResultado: () => void,
    private readonly aoFechar: () => void,
  ) {
    createInterface({ input: filho.stdout }).on("line", (linha) => this.aoReceberLinha(linha));
    filho.stderr.setEncoding("utf8");
    filho.stderr.on("data", (parte: string) => {
      if (this.erroPadrao.length < LIMITE_DO_ERRO_PADRAO) {
        this.erroPadrao += parte;
      }
    });
    // Se o processo morrer antes de ler o stdin, a escrita falha com EPIPE; o motivo aparece no `close`.
    filho.stdin.on("error", () => undefined);
    this.aoTerminar = new Promise((resolver) => {
      filho.on("close", (codigo) => {
        this.fechado = true;
        this.codigoDeSaida = codigo;
        this.aoFechar();
        const turno = this.turno;
        this.turno = null;
        turno?.concluir({ tipo: "caiu", codigoDeSaida: codigo, erroPadrao: this.erroPadrao.trim() });
        resolver();
      });
    });
  }

  get pid(): number | undefined {
    return this.filho.pid;
  }

  get vivo(): boolean {
    return !this.fechado;
  }

  get ocupado(): boolean {
    return this.turno !== null;
  }

  /**
   * Escreve a mensagem do turno (`entrada`, em `stream-json`) e entrega cada
   * evento a `aoReceberMensagem` até o `result`. Com o sinal abortado, encerra
   * o processo: é o que o caminho normal faz hoje, e não há como cancelar só o turno.
   */
  enviar(entrada: string, aoReceberMensagem: (mensagem: unknown) => void, sinal: AbortSignal): Promise<DesfechoDoTurno> {
    if (this.fechado) {
      return Promise.resolve({ tipo: "caiu", codigoDeSaida: this.codigoDeSaida, erroPadrao: this.erroPadrao.trim() });
    }
    if (this.turno !== null) {
      return Promise.reject(new Error("O processo pronto do Claude Code já está respondendo outra pergunta."));
    }
    if (sinal.aborted) {
      void this.encerrar();
      return Promise.resolve({ tipo: "cancelado" });
    }
    return new Promise((resolver) => {
      const aoAbortar = (): void => {
        this.turno = null;
        resolver({ tipo: "cancelado" });
        void this.encerrar();
      };
      sinal.addEventListener("abort", aoAbortar, { once: true });
      this.turno = {
        aoReceberMensagem,
        concluir: (desfecho) => {
          sinal.removeEventListener("abort", aoAbortar);
          resolver(desfecho);
        },
      };
      try {
        this.filho.stdin.write(entrada);
      } catch (erro) {
        // O `close` vai chegar e concluir o turno como queda.
        console.warn("[claude-code] Falha ao escrever no processo pronto:", erro instanceof Error ? erro.message : erro);
      }
    });
  }

  /** Encerra a árvore do processo e espera o `close` (com limite). Idempotente; nunca rejeita. */
  async encerrar(): Promise<void> {
    if (!this.fechado) {
      encerrarArvore(this.filho.pid);
      this.filho.stdin.end();
    }
    let espera: NodeJS.Timeout | undefined;
    await Promise.race([
      this.aoTerminar,
      new Promise<void>((resolver) => {
        espera = setTimeout(resolver, ESPERA_PELO_ENCERRAMENTO_MS);
        espera.unref();
      }),
    ]);
    clearTimeout(espera);
  }

  private aoReceberLinha(linha: string): void {
    if (linha.trim() === "") {
      return;
    }
    let mensagem: unknown;
    try {
      mensagem = JSON.parse(linha);
    } catch {
      console.warn("[claude-code] Linha ignorada (não é JSON):", linha.slice(0, 200));
      return;
    }
    const turno = this.turno;
    if (ehResultado(mensagem)) {
      // O `result` fecha o turno com o processo ainda vivo: hora de ver o que ele deixou rodando.
      this.aoResultado();
    }
    if (turno === null) {
      return;
    }
    turno.aoReceberMensagem(mensagem);
    if (ehResultado(mensagem)) {
      this.turno = null;
      turno.concluir({ tipo: "resultado" });
    }
  }
}
