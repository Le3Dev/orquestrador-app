/** Quanto esperar a tela transcrever um áudio antes de pedir o texto à pessoa. */
export const PRAZO_DA_TRANSCRICAO_EM_MS = 3 * 60 * 1000;

export interface AudioParaTranscrever {
  id: string;
  tipoDeMidia: string;
}

interface Pedido {
  conteudo: Uint8Array;
  tipoDeMidia: string;
  resolver: (texto: string | null) => void;
}

/**
 * Os áudios do Telegram esperando transcrição. O Whisper local do app só é
 * alcançável pela tela (o motor nativo conversa com o renderer por
 * MessagePort): a tela consulta `pendentes`, baixa o `audio`, transcreve e
 * devolve o texto por `concluir` (ou avisa `falhar`). Só em memória.
 */
export class FilaDeTranscricoes {
  private readonly pedidos = new Map<string, Pedido>();
  private readonly prazoEmMs: number;

  constructor(
    private readonly gerarId: () => string,
    prazoEmMs = PRAZO_DA_TRANSCRICAO_EM_MS,
  ) {
    this.prazoEmMs = prazoEmMs;
  }

  /** Resolve com o texto, ou null se a tela não transcreveu no prazo, falhou ou o sinal abortou. Nunca rejeita. */
  transcrever(conteudo: Uint8Array, tipoDeMidia: string, sinal: AbortSignal): Promise<string | null> {
    const id = this.gerarId();
    return new Promise((resolver) => {
      const terminar = (texto: string | null) => {
        if (!this.pedidos.delete(id)) return;
        clearTimeout(prazo);
        sinal.removeEventListener("abort", aoAbortar);
        resolver(texto);
      };
      const aoAbortar = () => terminar(null);
      const prazo = setTimeout(() => terminar(null), this.prazoEmMs);
      prazo.unref?.();
      this.pedidos.set(id, { conteudo, tipoDeMidia, resolver: terminar });
      if (sinal.aborted) {
        terminar(null);
        return;
      }
      sinal.addEventListener("abort", aoAbortar, { once: true });
    });
  }

  pendentes(): AudioParaTranscrever[] {
    return [...this.pedidos.entries()].map(([id, pedido]) => ({ id, tipoDeMidia: pedido.tipoDeMidia }));
  }

  audio(id: string): { conteudo: Uint8Array; tipoDeMidia: string } | null {
    const pedido = this.pedidos.get(id);
    return pedido === undefined ? null : { conteudo: pedido.conteudo, tipoDeMidia: pedido.tipoDeMidia };
  }

  /** Devolve false se o áudio não espera mais (já resolvido ou expirado). */
  concluir(id: string, texto: string): boolean {
    const pedido = this.pedidos.get(id);
    if (pedido === undefined) return false;
    pedido.resolver(texto.trim() === "" ? null : texto.trim());
    return true;
  }

  falhar(id: string): boolean {
    const pedido = this.pedidos.get(id);
    if (pedido === undefined) return false;
    pedido.resolver(null);
    return true;
  }
}
