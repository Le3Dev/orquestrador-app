import { PublicadorDeEventos } from "../../orquestracao/ControleDeExecucoes";
import { EventoRegistrado, SinalDeVida } from "../../orquestracao/EventoDeOrquestracao";

export interface Assinante {
  aoEvento: (evento: EventoRegistrado) => void;
  aoSinal: (sinal: SinalDeVida) => void;
  /** Avisos passageiros com nome próprio (ex.: `confirmacao-de-integracao`); fora do histórico. */
  aoAviso?: (nome: string, dados: unknown) => void;
}

/** Distribui os eventos (e os sinais de vida) de cada Orquestrador para as telas conectadas a ele. */
export class CanalDeEventos implements PublicadorDeEventos {
  private readonly assinantes = new Map<string, Set<Assinante>>();
  private readonly assinantesDeTodos = new Set<(orquestradorId: string, evento: EventoRegistrado) => void>();

  /**
   * Recebe os eventos (do histórico) de todos os Orquestradores, inclusive os criados depois
   * (ex.: o controle pelo celular). Devolve a função que cancela a assinatura.
   */
  assinarTodos(aoEvento: (orquestradorId: string, evento: EventoRegistrado) => void): () => void {
    this.assinantesDeTodos.add(aoEvento);
    return () => {
      this.assinantesDeTodos.delete(aoEvento);
    };
  }

  /** Devolve a função que cancela a assinatura. */
  assinar(orquestradorId: string, assinante: Assinante): () => void {
    const doOrquestrador = this.assinantes.get(orquestradorId) ?? new Set<Assinante>();
    doOrquestrador.add(assinante);
    this.assinantes.set(orquestradorId, doOrquestrador);

    return () => {
      doOrquestrador.delete(assinante);
      if (doOrquestrador.size === 0) {
        this.assinantes.delete(orquestradorId);
      }
    };
  }

  publicar(orquestradorId: string, evento: EventoRegistrado): void {
    this.entregar(orquestradorId, (assinante) => assinante.aoEvento(evento));
    for (const aoEvento of this.assinantesDeTodos) {
      try {
        aoEvento(orquestradorId, evento);
      } catch (erro) {
        console.warn("[sse] Falha ao entregar evento:", erro);
      }
    }
  }

  sinalizar(orquestradorId: string, sinal: SinalDeVida): void {
    this.entregar(orquestradorId, (assinante) => assinante.aoSinal(sinal));
  }

  /** Aviso passageiro: vai à tela ao vivo como evento SSE de nome `nome`, sem entrar no histórico. */
  avisar(orquestradorId: string, nome: string, dados: unknown): void {
    this.entregar(orquestradorId, (assinante) => assinante.aoAviso?.(nome, dados));
  }

  private entregar(orquestradorId: string, entrega: (assinante: Assinante) => void): void {
    for (const assinante of this.assinantes.get(orquestradorId) ?? []) {
      try {
        entrega(assinante);
      } catch (erro) {
        // Uma conexão com problema não pode impedir as outras de receberem.
        console.warn("[sse] Falha ao entregar evento:", erro);
      }
    }
  }
}
