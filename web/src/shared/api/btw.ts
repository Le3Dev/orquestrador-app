import type { EventoDoBtw } from "./tipos";

// ---- Ponte dos eventos `btw_*` do SSE (ver ConexoesDeEventos) até a janela que perguntou ----
// Passageiros: não entram no histórico, na sequência nem na transcrição.

export type EventoDoBtwRecebido = EventoDoBtw & { orquestradorId: string };

type Ouvinte = (evento: EventoDoBtwRecebido) => void;
const ouvintes = new Set<Ouvinte>();
/** O último evento de cada pergunta: um evento que chega antes da resposta do `POST /btw` não se perde. */
const ultimos = new Map<string, EventoDoBtwRecebido>();
const LIMITE_DE_ULTIMOS = 20;

export function ouvirBtw(ouvinte: Ouvinte): () => void {
  ouvintes.add(ouvinte);
  return () => void ouvintes.delete(ouvinte);
}

export function publicarBtw(evento: EventoDoBtwRecebido): void {
  ultimos.delete(evento.btwId);
  ultimos.set(evento.btwId, evento);
  if (ultimos.size > LIMITE_DE_ULTIMOS) {
    const maisAntigo = ultimos.keys().next().value;
    if (maisAntigo !== undefined) ultimos.delete(maisAntigo);
  }
  for (const ouvinte of [...ouvintes]) ouvinte(evento);
}

export function ultimoEventoDoBtw(btwId: string): EventoDoBtwRecebido | undefined {
  return ultimos.get(btwId);
}

/** É um evento da pergunta de lado (pelo `tipo`), venha ele solto ou dentro de `{ evento }`. */
export function ehEventoDoBtw(evento: unknown): evento is EventoDoBtw {
  if (typeof evento !== "object" || evento === null) return false;
  const { tipo, btwId } = evento as Record<string, unknown>;
  return typeof btwId === "string" && (tipo === "btw_parcial" || tipo === "btw_concluido" || tipo === "btw_falhou");
}

/** Tolera `{ orquestradorId, evento }` (como os eventos da conversa) ou o evento solto com `orquestradorId`. */
export function lerEventoDoBtw(dados: unknown): EventoDoBtwRecebido | null {
  if (typeof dados !== "object" || dados === null) return null;
  const bruto = dados as Record<string, unknown>;
  const evento = ehEventoDoBtw(bruto.evento) ? bruto.evento : bruto;
  const orquestradorId = bruto.orquestradorId ?? (evento as Record<string, unknown>).orquestradorId;
  if (typeof orquestradorId !== "string" || !ehEventoDoBtw(evento)) return null;
  return { ...evento, orquestradorId };
}

/** A pergunta de lado da janela: uma por vez; a nova substitui a anterior. */
export interface EstadoDaPerguntaDeLado {
  btwId: string;
  pergunta: string;
  situacao: "carregando" | "pronta" | "erro";
  /** A resposta acumulada até agora. */
  texto: string;
  motivo: string | null;
  /** `Date.now()` de quando foi perguntada. */
  desde: number;
  /** O último pedido da conversa quando ela foi feita: em tela cheia, um pedido novo a fecha. */
  turnoAoPerguntar: string | null;
}

/** O estado depois do evento (que deve ser da mesma pergunta). */
export function aplicarEventoDoBtw(estado: EstadoDaPerguntaDeLado, evento: EventoDoBtw | undefined): EstadoDaPerguntaDeLado {
  if (evento === undefined || evento.btwId !== estado.btwId) {
    return estado;
  }
  switch (evento.tipo) {
    case "btw_parcial":
      return estado.situacao === "carregando" ? { ...estado, texto: evento.texto } : estado;
    case "btw_concluido":
      return { ...estado, situacao: "pronta", texto: evento.texto, motivo: null };
    case "btw_falhou":
      return { ...estado, situacao: "erro", motivo: evento.motivo };
  }
}
