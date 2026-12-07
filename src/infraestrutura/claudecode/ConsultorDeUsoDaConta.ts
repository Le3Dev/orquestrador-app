import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { JanelaDaCota } from "../../orquestracao/EventoDeOrquestracao";
import { NOMES_DAS_JANELAS } from "./AdaptadorDeEventosDoClaudeCode";

const ENDERECO_DO_USO = "https://api.anthropic.com/api/oauth/usage";
const LIMITE_DE_TEMPO_EM_MS = 10_000;
const LIMITE_DE_AVISO = 0.8;

export type LeitorDoToken = () => Promise<string | null>;
export type BuscadorHttp = (endereco: string, opcoes: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

/** Resultado de uma consulta: janelas novas, ou o motivo de não haver (`limitado` pede recuo). */
export type ResultadoDoUso = { tipo: "janelas"; janelas: JanelaDaCota[] } | { tipo: "indisponivel"; limitado: boolean };

/** Lê o `accessToken` do Claude Code: `<CLAUDE_CONFIG_DIR ou ~/.claude>/.credentials.json`. Só em memória. */
export function leitorDoTokenDoClaudeCode(
  ambiente: NodeJS.ProcessEnv = process.env,
  pastaPessoal: string = homedir(),
): LeitorDoToken {
  return async () => {
    const configurada = ambiente["CLAUDE_CONFIG_DIR"];
    const pasta = configurada !== undefined && configurada.trim() !== "" ? configurada : path.join(pastaPessoal, ".claude");
    try {
      const dados: unknown = JSON.parse(await readFile(path.join(pasta, ".credentials.json"), "utf8"));
      const token = (dados as { claudeAiOauth?: { accessToken?: unknown } } | null)?.claudeAiOauth?.accessToken;
      return typeof token === "string" && token !== "" ? token : null;
    } catch {
      return null;
    }
  };
}

function ehObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor);
}

/**
 * Janelas do `GET /api/oauth/usage`: `{ five_hour: { utilization: 0-100, resets_at: ISO }, seven_day: ..., ... }`.
 * Janelas nulas ou sem `utilization` numérico são ignoradas; a utilização vira 0–1, a escala do `uso_da_cota`.
 */
export function janelasDoEndpointDeUso(corpo: unknown): JanelaDaCota[] | null {
  if (!ehObjeto(corpo)) {
    return null;
  }
  const janelas: JanelaDaCota[] = [];
  for (const [chave, nome] of Object.entries(NOMES_DAS_JANELAS)) {
    const janela = corpo[chave];
    if (!ehObjeto(janela) || typeof janela["utilization"] !== "number" || !Number.isFinite(janela["utilization"])) {
      continue;
    }
    const utilizacao = Math.min(1, Math.max(0, janela["utilization"] / 100));
    const renovacao = typeof janela["resets_at"] === "string" ? new Date(janela["resets_at"]) : null;
    janelas.push({
      nome,
      utilizacao,
      renovaEm: renovacao !== null && !Number.isNaN(renovacao.getTime()) ? renovacao.toISOString() : null,
      situacao: utilizacao >= 1 ? "rejected" : utilizacao >= LIMITE_DE_AVISO ? "allowed_warning" : "allowed",
    });
  }
  return janelas;
}

/** Consulta o uso da assinatura como o `/usage` do Claude Code. Nunca lança: falha em silêncio. */
export class ConsultorDeUsoDaConta {
  constructor(
    private readonly dependencias: {
      lerToken: LeitorDoToken;
      buscar?: BuscadorHttp;
      limiteDeTempoEmMs?: number;
    },
  ) {}

  async consultar(): Promise<ResultadoDoUso> {
    const { lerToken, buscar = fetch as unknown as BuscadorHttp, limiteDeTempoEmMs = LIMITE_DE_TEMPO_EM_MS } = this.dependencias;
    try {
      const token = await lerToken();
      if (token === null) {
        return { tipo: "indisponivel", limitado: false };
      }
      const resposta = await buscar(ENDERECO_DO_USO, {
        headers: { Authorization: `Bearer ${token}`, "anthropic-beta": "oauth-2025-04-20" },
        signal: AbortSignal.timeout(limiteDeTempoEmMs),
      });
      if (!resposta.ok) {
        return { tipo: "indisponivel", limitado: resposta.status === 429 };
      }
      const janelas = janelasDoEndpointDeUso(await resposta.json());
      return janelas === null || janelas.length === 0 ? { tipo: "indisponivel", limitado: false } : { tipo: "janelas", janelas };
    } catch {
      return { tipo: "indisponivel", limitado: false };
    }
  }
}
