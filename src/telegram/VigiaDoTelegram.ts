import { ErroDaBotApi, FachadaDaBotApiDoTelegram } from "./FachadaDaBotApiDoTelegram";
import { ServicoDoTelegram } from "./ServicoDoTelegram";

/** O long polling do getUpdates: o Telegram segura a chamada até chegar algo ou passar este tempo. */
export const TIMEOUT_DO_LONG_POLLING_EM_S = 50;
export const ESPERA_INICIAL_APOS_FALHA_EM_MS = 1_000;
export const ESPERA_MAXIMA_APOS_FALHA_EM_MS = 60_000;

export interface DependenciasDaVigia {
  servico: Pick<ServicoDoTelegram, "temBot" | "deslocamento" | "receber" | "registrarFalhaDaBusca" | "aoMudarConexao">;
  bot: Pick<FachadaDaBotApiDoTelegram, "buscarAtualizacoes">;
  /** Padrão: `setTimeout` que acorda cedo se o sinal abortar. */
  esperar?: (ms: number, sinal: AbortSignal) => Promise<void>;
  timeoutEmSegundos?: number;
  esperaInicialEmMs?: number;
  esperaMaximaEmMs?: number;
}

function esperarDeVerdade(ms: number, sinal: AbortSignal): Promise<void> {
  return new Promise((resolver) => {
    if (sinal.aborted) {
      resolver();
      return;
    }
    const relogio = setTimeout(() => {
      sinal.removeEventListener("abort", acordar);
      resolver();
    }, ms);
    const acordar = () => {
      clearTimeout(relogio);
      resolver();
    };
    sinal.addEventListener("abort", acordar, { once: true });
  });
}

/**
 * O laço que busca as mensagens do bot (getUpdates em long polling, sem
 * servidor no meio) e as entrega ao `ServicoDoTelegram`. Em falha de rede,
 * espera e tenta de novo, dobrando a espera até 1 minuto; com o token
 * recusado, para até a pessoa colar outro. `parar` aborta a chamada em
 * andamento e espera o laço terminar.
 */
export class VigiaDoTelegram {
  private controlador: AbortController | null = null;
  private laco: Promise<void> = Promise.resolve();
  private pararDeOuvir: (() => void) | null = null;
  private readonly esperar: (ms: number, sinal: AbortSignal) => Promise<void>;

  constructor(private readonly dependencias: DependenciasDaVigia) {
    this.esperar = dependencias.esperar ?? esperarDeVerdade;
  }

  get ativa(): boolean {
    return this.controlador !== null;
  }

  /** Começa a buscar (se houver bot) e recomeça sozinha quando o bot muda. */
  iniciar(): void {
    this.pararDeOuvir ??= this.dependencias.servico.aoMudarConexao(() => {
      void this.reiniciar();
    });
    this.comecar();
  }

  async reiniciar(): Promise<void> {
    await this.interromper();
    this.comecar();
  }

  async parar(): Promise<void> {
    this.pararDeOuvir?.();
    this.pararDeOuvir = null;
    await this.interromper();
  }

  private comecar(): void {
    if (this.controlador !== null || !this.dependencias.servico.temBot()) return;
    const controlador = new AbortController();
    this.controlador = controlador;
    this.laco = this.rodar(controlador.signal).finally(() => {
      if (this.controlador === controlador) this.controlador = null;
    });
  }

  private async interromper(): Promise<void> {
    this.controlador?.abort();
    this.controlador = null;
    await this.laco;
  }

  private async rodar(sinal: AbortSignal): Promise<void> {
    const { servico, bot } = this.dependencias;
    const inicial = this.dependencias.esperaInicialEmMs ?? ESPERA_INICIAL_APOS_FALHA_EM_MS;
    const maxima = this.dependencias.esperaMaximaEmMs ?? ESPERA_MAXIMA_APOS_FALHA_EM_MS;
    const timeout = this.dependencias.timeoutEmSegundos ?? TIMEOUT_DO_LONG_POLLING_EM_S;
    let espera = inicial;

    while (!sinal.aborted && servico.temBot()) {
      try {
        const atualizacoes = await bot.buscarAtualizacoes(servico.deslocamento(), timeout, sinal);
        servico.registrarFalhaDaBusca(null);
        espera = inicial;
        if (atualizacoes.length > 0) {
          await servico.receber(atualizacoes);
        }
      } catch (erro) {
        if (sinal.aborted) break;
        if (erro instanceof ErroDaBotApi) {
          servico.registrarFalhaDaBusca(erro);
          console.warn(`[telegram] Falha ao buscar mensagens (${erro.tipo}): ${erro.message}`);
          if (erro.tipo === "token_recusado") break;
          const pedida = erro.esperarSegundos !== null ? erro.esperarSegundos * 1_000 : espera;
          await this.esperar(pedida, sinal);
        } else {
          console.warn("[telegram] Falha inesperada ao buscar mensagens:", erro instanceof Error ? erro.message : String(erro));
          await this.esperar(espera, sinal);
        }
        espera = Math.min(espera * 2, maxima);
      }
    }
  }
}
