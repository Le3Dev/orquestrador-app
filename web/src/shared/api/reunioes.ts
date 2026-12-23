import { requisitar } from "./cliente";

/**
 * Assistente de reuniões e ligações. A tela não importa do servidor: estes
 * tipos espelham o que `src/reunioes` devolve em `/api/reunioes`.
 */

export type OrigemDaFala = "voce" | "outras";
export type SituacaoDaReuniao = "gravando" | "organizando" | "pronta" | "erro";

export interface Fala {
  readonly origem: OrigemDaFala;
  readonly texto: string;
  /** Desde o início da reunião, em ms. */
  readonly inicioMs: number;
  readonly fimMs: number;
}

export interface Tarefa {
  readonly oque: string;
  readonly quem?: string;
  readonly quando?: string;
}

export interface Ata {
  readonly resumo: string;
  readonly decisoes: readonly string[];
  readonly tarefas: readonly Tarefa[];
  readonly emailDeRetorno: { readonly assunto: string; readonly corpo: string };
}

export interface Reuniao {
  readonly id: string;
  readonly titulo: string;
  /** ISO 8601. */
  readonly inicio: string;
  readonly fim?: string;
  readonly situacao: SituacaoDaReuniao;
  readonly falas: readonly Fala[];
  readonly ata?: Ata;
  /** Só na situação "erro": a mensagem para a pessoa. */
  readonly erro?: string;
}

export interface ResumoDaReuniao {
  readonly id: string;
  readonly titulo: string;
  readonly inicio: string;
  readonly fim?: string;
  readonly situacao: SituacaoDaReuniao;
  readonly quantidadeDeFalas: number;
  readonly temAta: boolean;
}

function caminhoDa(id: string): string {
  return `/reunioes/${encodeURIComponent(id)}`;
}

/** Mais recentes primeiro. */
export function listarReunioes(): Promise<ResumoDaReuniao[]> {
  return requisitar<ResumoDaReuniao[]>("/reunioes");
}

export function buscarReuniao(id: string): Promise<Reuniao> {
  return requisitar<Reuniao>(caminhoDa(id));
}

export async function apagarReuniao(id: string): Promise<void> {
  await requisitar<null>(caminhoDa(id), { method: "DELETE" });
}

/** Grava a ata legível (.md) em Documentos/Reuniões e devolve o caminho do arquivo. */
export function salvarAtaEmDocumentos(id: string): Promise<{ caminho: string }> {
  return requisitar<{ caminho: string }>(`${caminhoDa(id)}/salvar-ata`, { method: "POST" });
}

/** Cria a reunião na situação "gravando" (usado pelo `useGravacaoDaReuniao`). */
export function iniciarReuniao(titulo?: string): Promise<Reuniao> {
  return requisitar<Reuniao>("/reunioes", { method: "POST", body: JSON.stringify(titulo === undefined ? {} : { titulo }) });
}

/** Manda as falas transcritas aos poucos; reenviar a mesma fala não a duplica. */
export function enviarFalas(id: string, falas: readonly Fala[]): Promise<{ quantidadeDeFalas: number }> {
  return requisitar<{ quantidadeDeFalas: number }>(`${caminhoDa(id)}/falas`, { method: "POST", body: JSON.stringify({ falas }) });
}

/** Para a gravação; a ata é gerada em segundo plano (a reunião volta "organizando"). */
export function encerrarReuniao(id: string): Promise<Reuniao> {
  return requisitar<Reuniao>(`${caminhoDa(id)}/encerrar`, { method: "POST" });
}

/** Refaz a ata de uma reunião em erro (ou já pronta). */
export function organizarDeNovo(id: string): Promise<Reuniao> {
  return requisitar<Reuniao>(`${caminhoDa(id)}/organizar`, { method: "POST" });
}
