import { requisitar } from "./cliente";

/** Espelha `src/integracoes/tipos.ts`: o que a API mostra de cada integração (nunca há token). */
export type IdDaIntegracao = "github" | "gmail" | "agenda" | "slack" | "notion" | "drive" | "docs" | "planilhas" | "outlook" | "jira" | "confluence" | "netlify";

export interface EstadoDaIntegracao {
  id: IdDaIntegracao;
  nome: string;
  descricao: string;
  provedor: "github" | "google" | "slack" | "notion" | "microsoft" | "atlassian" | "netlify";
  modoDeLogin: "popup" | "navegador";
  escopos: readonly string[];
  configurada: boolean;
  conectada: boolean;
  conectando: boolean;
  conta: string | null;
  conectadaEm: string | null;
  erro: string | null;
  orquestradoresLigados: readonly string[];
}

export interface InicioDaConexao {
  modo: "popup" | "navegador";
  url: string;
  redirectUri: string;
}

/** Um pedido de escrita (e-mail, evento, issue...) que espera o ok do usuário. */
export interface ConfirmacaoDeIntegracao {
  id: string;
  orquestradorId: string;
  integracao: IdDaIntegracao | string;
  titulo: string;
  detalhes: string;
  criadaEm: string;
}

const base = (id: string) => `/integracoes/${encodeURIComponent(id)}`;
const corpo = (dados: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(dados) });

export const apiDeIntegracoes = {
  listar: async (): Promise<EstadoDaIntegracao[]> =>
    (await requisitar<{ integracoes: EstadoDaIntegracao[] }>("/integracoes")).integracoes,
  conectar: (id: string) => requisitar<InicioDaConexao>(`${base(id)}/conectar`, { method: "POST" }),
  concluir: (id: string, urlDeRetorno: string) =>
    requisitar<{ integracao: EstadoDaIntegracao }>(`${base(id)}/concluir`, corpo({ urlDeRetorno })),
  cancelar: (id: string) => requisitar<{ integracao: EstadoDaIntegracao }>(`${base(id)}/cancelar`, { method: "POST" }),
  desconectar: (id: string) => requisitar<{ integracao: EstadoDaIntegracao }>(`${base(id)}/desconectar`, { method: "POST" }),
  testar: (id: string) => requisitar<{ ok: boolean; conta?: string | null }>(`${base(id)}/testar`, { method: "POST" }),
  ligar: (id: string, orquestradorId: string, ligada: boolean) =>
    requisitar<{ integracao: EstadoDaIntegracao }>(`${base(id)}/orquestradores`, {
      method: "PUT",
      body: JSON.stringify({ orquestradorId, ligada }),
    }),
  confirmacoesPendentes: (orquestradorId: string) =>
    requisitar<{ confirmacoes: ConfirmacaoDeIntegracao[] }>(
      `/integracoes/confirmacoes?orquestradorId=${encodeURIComponent(orquestradorId)}`,
    ).then((resposta) => resposta.confirmacoes),
  responderConfirmacao: (id: string, aprovar: boolean) =>
    requisitar<unknown>(`/integracoes/confirmacoes/${encodeURIComponent(id)}`, corpo({ aprovar })),
};

// ---- Ponte dos eventos SSE (ver ConexoesDeEventos) até os cartões de confirmação ----

export type EventoDeConfirmacao =
  | { tipo: "nova"; orquestradorId: string; confirmacao: ConfirmacaoDeIntegracao }
  | { tipo: "resolvida"; orquestradorId: string; id: string; aprovada: boolean };

type Ouvinte = (evento: EventoDeConfirmacao) => void;
const ouvintes = new Set<Ouvinte>();

export function ouvirConfirmacoes(ouvinte: Ouvinte): () => void {
  ouvintes.add(ouvinte);
  return () => void ouvintes.delete(ouvinte);
}

export function publicarConfirmacao(evento: EventoDeConfirmacao): void {
  for (const ouvinte of [...ouvintes]) ouvinte(evento);
}

/** Tolera o formato `{orquestradorId, confirmacao}` ou a pendência solta no corpo do evento. */
export function lerEventoDeConfirmacao(dados: unknown, resolvida: boolean): EventoDeConfirmacao | null {
  if (typeof dados !== "object" || dados === null) return null;
  const bruto = dados as Record<string, unknown>;
  const interno = (typeof bruto.confirmacao === "object" && bruto.confirmacao !== null ? bruto.confirmacao : bruto) as Record<
    string,
    unknown
  >;
  const orquestradorId = bruto.orquestradorId ?? interno.orquestradorId;
  if (typeof orquestradorId !== "string" || typeof interno.id !== "string") return null;
  if (resolvida) {
    return { tipo: "resolvida", orquestradorId, id: interno.id, aprovada: bruto.aprovada === true };
  }
  return { tipo: "nova", orquestradorId, confirmacao: interno as unknown as ConfirmacaoDeIntegracao };
}
