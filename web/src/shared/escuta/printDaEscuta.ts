/**
 * O print da tela que acompanha a pergunta da escuta no modo invisível, sem
 * segurar o envio: a escuta avisa (`antecipar`) quando uma pergunta está para
 * sair, e o print começa em paralelo com a transcrição; no envio (`obter`), o
 * print antecipado ainda fresco é reaproveitado, ou um novo é pedido, e a
 * espera tem limite: se ele não chega a tempo, a pergunta sai sem ele.
 */

/** Quanto o envio espera pelo print antes de sair sem ele (o print costuma levar 0,7 a 1,2 s). */
export const LIMITE_DO_PRINT_DA_ESCUTA_MS = 1_500;

/** Um print antecipado vale para o envio até esta idade (depois, a tela pode ter mudado). */
export const VALIDADE_DO_PRINT_ANTECIPADO_MS = 5_000;

interface PrintPedido<T> {
  readonly promessa: Promise<T>;
  readonly pedidoEmMs: number;
}

export interface RelogioDoPrint {
  agora(): number;
  /** Agenda e devolve como cancelar. */
  agendar(acao: () => void, ms: number): () => void;
}

const relogioPadrao: RelogioDoPrint = {
  agora: () => Date.now(),
  agendar: (acao, ms) => {
    const id = setTimeout(acao, ms);
    return () => clearTimeout(id);
  },
};

export class AntecipadorDoPrint<T> {
  private pedido: PrintPedido<T> | null = null;

  constructor(
    private readonly capturar: () => Promise<T>,
    private readonly relogio: RelogioDoPrint = relogioPadrao,
  ) {}

  /** Começa um print agora, se não houver um fresco em andamento ou pronto. */
  antecipar(): void {
    if (this.pedidoFresco() !== null) return;
    this.pedido = this.pedir();
  }

  /**
   * O print para o envio: o antecipado fresco (consumido aqui) ou um novo.
   * Resolve com null se ele não chega em `LIMITE_DO_PRINT_DA_ESCUTA_MS`;
   * rejeita se a captura falha.
   */
  obter(): Promise<T | null> {
    const pedido = this.pedidoFresco() ?? this.pedir();
    this.pedido = null;
    return new Promise<T | null>((resolver, rejeitar) => {
      const cancelar = this.relogio.agendar(() => resolver(null), LIMITE_DO_PRINT_DA_ESCUTA_MS);
      pedido.promessa.then(
        (print) => {
          cancelar();
          resolver(print);
        },
        (erro: unknown) => {
          cancelar();
          rejeitar(erro);
        },
      );
    });
  }

  private pedidoFresco(): PrintPedido<T> | null {
    const pedido = this.pedido;
    if (pedido === null || this.relogio.agora() - pedido.pedidoEmMs > VALIDADE_DO_PRINT_ANTECIPADO_MS) return null;
    return pedido;
  }

  private pedir(): PrintPedido<T> {
    let promessa: Promise<T>;
    try {
      promessa = this.capturar();
    } catch (erro) {
      promessa = Promise.reject(erro instanceof Error ? erro : new Error(String(erro)));
    }
    // Um antecipado que falha e nunca é usado não vira rejeição solta.
    promessa.catch(() => undefined);
    return { promessa, pedidoEmMs: this.relogio.agora() };
  }
}
