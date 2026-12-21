import { situacaoDoToken } from "../equipes/AdaptadorDaEquipe";
import type { ConsumoDoDia } from "./ConsumoDoDia";

type Busca = typeof fetch;

/** Quantos dias vão em cada envio (o servidor substitui o total de cada dia: reenviar é idempotente). */
export const DIAS_POR_ENVIO = 7;
const TEMPO_LIMITE_MS = 15_000;

export type ResultadoDoEnvio =
  | "enviado"
  | "sem-servidor"
  | "sem-equipe"
  | "nada-a-enviar"
  | "sem-assento"
  | "falhou";

/**
 * Fachada do envio do resumo de uso ao serviço de licenças:
 * `POST {base}/v1/consumo` com o token da licença. Só envia se o token
 * tiver o campo `equipe`. Um 403 (sem assento) para os envios até o app
 * reiniciar; 401, 5xx e falha de rede ficam para o próximo ciclo (os dados
 * continuam no acumulador).
 */
export class EnviadorDoConsumoDaEquipe {
  private readonly base: string | null;
  private readonly busca: Busca;
  private semAssento = false;

  constructor(
    private readonly dependencias: {
      base: string | null | undefined;
      licenca: () => string | null;
      consumo: { ultimosDias(quantidade: number): ConsumoDoDia[] };
      busca?: Busca;
    },
  ) {
    const base = dependencias.base?.trim().replace(/\/+$/, "") ?? "";
    this.base = base === "" ? null : base;
    this.busca = dependencias.busca ?? fetch;
  }

  async enviar(): Promise<ResultadoDoEnvio> {
    if (this.semAssento) return "sem-assento";
    if (this.base === null) return "sem-servidor";
    const token = this.dependencias.licenca();
    if (token === null || situacaoDoToken(token).equipe === null) return "sem-equipe";
    const dias = this.dependencias.consumo.ultimosDias(DIAS_POR_ENVIO).map((c) => c.paraDados());
    if (dias.length === 0) return "nada-a-enviar";
    try {
      const resposta = await this.busca(`${this.base}/v1/consumo`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ dias }),
        signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
      });
      if (resposta.ok) return "enviado";
      if (resposta.status === 403) {
        this.semAssento = true;
        console.warn("[consumo-da-equipe] Sem assento na equipe: envios suspensos até o app reiniciar.");
        return "sem-assento";
      }
      console.warn(`[consumo-da-equipe] Envio recusado (HTTP ${resposta.status}); nova tentativa no próximo ciclo.`);
      return "falhou";
    } catch (erro) {
      console.warn("[consumo-da-equipe] Falha ao enviar o consumo; nova tentativa no próximo ciclo:", erro);
      return "falhou";
    }
  }
}
