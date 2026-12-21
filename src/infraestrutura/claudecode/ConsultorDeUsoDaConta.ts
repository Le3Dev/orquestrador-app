import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import https from "node:https";
import path from "node:path";
import tls from "node:tls";
import { certificadosDoSistema } from "../sistema/CertificadosDoSistema";
import type { JanelaDaCota } from "../../orquestracao/EventoDeOrquestracao";
import { NOMES_DAS_JANELAS } from "./AdaptadorDeEventosDoClaudeCode";

const ENDERECO_DO_USO = "https://api.anthropic.com/api/oauth/usage";
const LIMITE_DE_TEMPO_EM_MS = 10_000;
const LIMITE_DE_AVISO = 0.8;

export type LeitorDoToken = () => Promise<string | null>;
export type BuscadorHttp = (endereco: string, opcoes: { headers: Record<string, string>; limiteDeTempoEmMs: number }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

/**
 * Buscador padrão: `https.request` confiando nas raízes do Node e nas do sistema (redes com inspeção TLS
 * têm a raiz só no repositório do sistema; o `fetch` do Node 20 não a enxerga).
 */
export function buscadorHttpsComCertificadosDoSistema(
  obterCertificados: () => Promise<string[]> = certificadosDoSistema,
  requisitar: typeof https.request = https.request,
): BuscadorHttp {
  return async (endereco, opcoes) => {
    // A leitura dos certificados (lenta no Node 20) não conta no limite: o relógio só parte depois dela.
    const certificados = await obterCertificados();
    const signal = AbortSignal.timeout(opcoes.limiteDeTempoEmMs);
    return new Promise((resolver, rejeitar) => {
      const requisicao = requisitar(
        endereco,
        { method: "GET", headers: opcoes.headers, ca: [...tls.rootCertificates, ...certificados], signal },
        (resposta) => {
          const pedacos: Buffer[] = [];
          resposta.on("data", (pedaco: Buffer) => pedacos.push(pedaco));
          resposta.on("error", rejeitar);
          resposta.on("end", () => {
            const status = resposta.statusCode ?? 0;
            const texto = Buffer.concat(pedacos).toString("utf8");
            resolver({
              ok: status >= 200 && status < 300,
              status,
              json: () => Promise.resolve(JSON.parse(texto) as unknown),
            });
          });
        },
      );
      requisicao.on("error", rejeitar);
      requisicao.end();
    });
  };
}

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
  const lidaEm = new Date().toISOString();
  for (const [chave, nome] of Object.entries(NOMES_DAS_JANELAS)) {
    const janela = corpo[chave];
    if (!ehObjeto(janela) || typeof janela["utilization"] !== "number" || !Number.isFinite(janela["utilization"])) {
      continue;
    }
    const utilizacao = Math.min(1, Math.max(0, janela["utilization"] / 100));
    const renovacao = typeof janela["resets_at"] === "string" ? new Date(janela["resets_at"]) : null;
    janelas.push({
      motor: "claude-code",
      lidaEm,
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
  private avisou = false;

  /** Registra no log do servidor, uma vez só, por que a consulta falhou (nunca o token). */
  private avisarFalha(motivo: string): void {
    if (!this.avisou) {
      this.avisou = true;
      console.warn(`[cota] Não foi possível consultar o uso da assinatura: ${motivo}`);
    }
  }

  constructor(
    private readonly dependencias: {
      lerToken: LeitorDoToken;
      buscar?: BuscadorHttp;
      limiteDeTempoEmMs?: number;
    },
  ) {}

  async consultar(): Promise<ResultadoDoUso> {
    const { lerToken, buscar = buscadorHttpsComCertificadosDoSistema(), limiteDeTempoEmMs = LIMITE_DE_TEMPO_EM_MS } = this.dependencias;
    try {
      const token = await lerToken();
      if (token === null) {
        return { tipo: "indisponivel", limitado: false };
      }
      const resposta = await buscar(ENDERECO_DO_USO, {
        headers: { Authorization: `Bearer ${token}`, "anthropic-beta": "oauth-2025-04-20" },
        limiteDeTempoEmMs,
      });
      if (!resposta.ok) {
        this.avisarFalha(`HTTP ${resposta.status}`);
        return { tipo: "indisponivel", limitado: resposta.status === 429 };
      }
      const janelas = janelasDoEndpointDeUso(await resposta.json());
      return janelas === null || janelas.length === 0 ? { tipo: "indisponivel", limitado: false } : { tipo: "janelas", janelas };
    } catch (erro) {
      const codigo = (erro as { code?: unknown } | null)?.code;
      this.avisarFalha(typeof codigo === "string" ? codigo : erro instanceof Error ? erro.name : "erro desconhecido");
      return { tipo: "indisponivel", limitado: false };
    }
  }
}
