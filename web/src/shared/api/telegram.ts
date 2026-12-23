import { ErroDaApi, requisitar } from "./cliente";

/** Espelha `EstadoDoTelegram` de `src/telegram/ServicoDoTelegram.ts`. Nunca traz o token. */
export type EstadoDoTelegram = {
  situacao: "desconectado" | "aguardando-pareamento" | "conectado" | "erro";
  nomeDoBot?: string;
  linkDePareamento?: string;
  codigo?: string;
  contaVinculada?: string;
  erro?: string;
};

/** Um áudio do Telegram esperando a tela transcrever. */
export interface AudioDoTelegram {
  id: string;
  tipoDeMidia: string;
}

const corpo = (dados: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(dados) });
const transcricao = (id: string) => `/telegram/transcricoes/${encodeURIComponent(id)}`;

export function obterEstadoDoTelegram(): Promise<EstadoDoTelegram> {
  return requisitar<EstadoDoTelegram>("/telegram");
}

/** Valida o token no Telegram, guarda cifrado e devolve o link de pareamento. */
export function salvarTokenDoBot(token: string): Promise<EstadoDoTelegram> {
  return requisitar<EstadoDoTelegram>("/telegram/token", corpo({ token }));
}

export function gerarNovoCodigo(): Promise<EstadoDoTelegram> {
  return requisitar<EstadoDoTelegram>("/telegram/codigo", { method: "POST" });
}

export async function desconectarTelegram(): Promise<void> {
  await requisitar<null>("/telegram/desconectar", { method: "POST" });
}

/** Manda um texto (e, se informado, um arquivo do computador) à conversa vinculada. */
export async function enviarAoTelegram(texto: string, caminhoDoArquivo?: string): Promise<void> {
  await requisitar<null>("/telegram/enviar", corpo(caminhoDoArquivo === undefined ? { texto } : { texto, caminhoDoArquivo }));
}

export async function listarAudiosParaTranscrever(): Promise<AudioDoTelegram[]> {
  return (await requisitar<{ pendentes: AudioDoTelegram[] }>("/telegram/transcricoes")).pendentes;
}

/** O áudio em bytes (OGG/Opus, em geral), para decodificar na tela. */
export async function baixarAudioDoTelegram(id: string): Promise<ArrayBuffer> {
  let resposta: Response;
  try {
    resposta = await fetch(`/api${transcricao(id)}/audio`);
  } catch {
    throw new Error("Não foi possível falar com o servidor para baixar o áudio.");
  }
  if (!resposta.ok) {
    throw new ErroDaApi(`O servidor não entregou o áudio (erro ${resposta.status}).`, resposta.status);
  }
  return resposta.arrayBuffer();
}

export async function devolverTranscricao(id: string, resultado: { texto: string } | { erro: string }): Promise<void> {
  await requisitar<null>(transcricao(id), corpo(resultado));
}
