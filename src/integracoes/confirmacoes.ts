import { randomUUID } from "node:crypto";

import type { IdDaIntegracao } from "./tipos";

/** Uma escrita (enviar e-mail, abrir issue, postar...) que espera o "Confirmar" do usuário no app. */
export interface ConfirmacaoPendente {
  id: string;
  orquestradorId: string;
  integracao: IdDaIntegracao;
  titulo: string;
  detalhes: string;
  /** ISO 8601. */
  criadaEm: string;
}

export const EVENTO_DE_CONFIRMACAO = "confirmacao-de-integracao";
export const EVENTO_DE_CONFIRMACAO_RESOLVIDA = "confirmacao-de-integracao-resolvida";

/** O canal SSE do orquestrador, do ponto de vista deste serviço. */
export interface AvisadorDeEventos {
  avisar(orquestradorId: string, evento: string, dados: unknown): void;
}

export interface OpcoesDasConfirmacoes {
  avisador: AvisadorDeEventos;
  /** Padrão: 10 minutos. */
  expiraEmMs?: number;
  gerarId?: () => string;
  agora?: () => Date;
}

interface Espera {
  confirmacao: ConfirmacaoPendente;
  resolver: (aprovada: boolean) => void;
}

export const EXPIRACAO_PADRAO_EM_MS = 10 * 60 * 1000;

/**
 * Confirmações de escrita das integrações, só em memória: o agente fica parado
 * até o usuário aprovar ou recusar na tela; expirar ou abortar vale recusa.
 */
export class ServicoDeConfirmacoes {
  private readonly esperas = new Map<string, Espera>();
  private readonly expiraEmMs: number;
  private readonly gerarId: () => string;
  private readonly agora: () => Date;

  constructor(private readonly opcoes: OpcoesDasConfirmacoes) {
    this.expiraEmMs = opcoes.expiraEmMs ?? EXPIRACAO_PADRAO_EM_MS;
    this.gerarId = opcoes.gerarId ?? randomUUID;
    this.agora = opcoes.agora ?? (() => new Date());
  }

  /** Resolve `true` só se o usuário aprovar; `false` se recusar, expirar ou o sinal abortar. */
  confirmarEscrita(
    pedido: Omit<ConfirmacaoPendente, "id" | "criadaEm">,
    sinal: AbortSignal,
  ): Promise<boolean> {
    if (sinal.aborted) return Promise.resolve(false);
    const confirmacao: ConfirmacaoPendente = {
      id: this.gerarId(),
      orquestradorId: pedido.orquestradorId,
      integracao: pedido.integracao,
      titulo: pedido.titulo,
      detalhes: pedido.detalhes,
      criadaEm: this.agora().toISOString(),
    };
    return new Promise<boolean>((resolverPromessa) => {
      const temporizador = setTimeout(() => encerrar(false), this.expiraEmMs);
      temporizador.unref();
      const aoAbortar = (): void => encerrar(false);
      const encerrar = (aprovada: boolean): void => {
        if (!this.esperas.delete(confirmacao.id)) return;
        clearTimeout(temporizador);
        sinal.removeEventListener("abort", aoAbortar);
        this.opcoes.avisador.avisar(confirmacao.orquestradorId, EVENTO_DE_CONFIRMACAO_RESOLVIDA, {
          id: confirmacao.id,
          aprovada,
        });
        resolverPromessa(aprovada);
      };
      sinal.addEventListener("abort", aoAbortar, { once: true });
      this.esperas.set(confirmacao.id, { confirmacao, resolver: encerrar });
      this.opcoes.avisador.avisar(confirmacao.orquestradorId, EVENTO_DE_CONFIRMACAO, confirmacao);
    });
  }

  pendentes(orquestradorId: string): ConfirmacaoPendente[] {
    return [...this.esperas.values()]
      .map((espera) => espera.confirmacao)
      .filter((confirmacao) => confirmacao.orquestradorId === orquestradorId);
  }

  /** O usuário respondeu. `false` se a confirmação não existe mais (resolvida, expirada ou abortada). */
  responder(id: string, aprovada: boolean): boolean {
    const espera = this.esperas.get(id);
    if (espera === undefined) return false;
    espera.resolver(aprovada);
    return true;
  }

  /** O orquestrador foi apagado: recusa o que ele tinha pendente. */
  esquecerOrquestrador(orquestradorId: string): void {
    for (const espera of [...this.esperas.values()]) {
      if (espera.confirmacao.orquestradorId === orquestradorId) espera.resolver(false);
    }
  }
}
