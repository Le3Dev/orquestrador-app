import type { AudioDoTelegram } from "../api/telegram";

/** O Whisper trabalha com áudio mono a 16 kHz. */
export const TAXA_DO_WHISPER = 16_000;

export interface DependenciasDoTranscritor {
  listar(): Promise<AudioDoTelegram[]>;
  baixar(id: string): Promise<ArrayBuffer>;
  /** Decodifica (OGG/Opus, MP3...) para mono a 16 kHz. */
  decodificar(dados: ArrayBuffer): Promise<Float32Array>;
  transcrever(audio: Float32Array): Promise<string>;
  devolver(id: string, resultado: { texto: string } | { erro: string }): Promise<void>;
}

function descrever(erro: unknown): string {
  return erro instanceof Error ? erro.message : String(erro);
}

/** Média dos canais: o Whisper quer um canal só. */
export function paraMono(canais: readonly Float32Array[]): Float32Array {
  const [primeiro] = canais;
  if (primeiro === undefined) return new Float32Array(0);
  if (canais.length === 1) return primeiro;
  const mono = new Float32Array(primeiro.length);
  for (const canal of canais) {
    for (let i = 0; i < mono.length; i++) {
      mono[i] = (mono[i] ?? 0) + (canal[i] ?? 0) / canais.length;
    }
  }
  return mono;
}

/**
 * Decodifica no próprio Chromium (`decodeAudioData` aceita OGG/Opus, o
 * formato das mensagens de voz do Telegram). O `OfflineAudioContext` a
 * 16 kHz já devolve o áudio reamostrado para essa taxa.
 */
export async function decodificarParaWhisper(dados: ArrayBuffer): Promise<Float32Array> {
  const contexto = new OfflineAudioContext(1, 1, TAXA_DO_WHISPER);
  const buffer = await contexto.decodeAudioData(dados);
  const canais = Array.from({ length: buffer.numberOfChannels }, (_, indice) => buffer.getChannelData(indice));
  return paraMono(canais);
}

/**
 * Transcreve, com o Whisper local da tela, os áudios que chegaram pelo
 * Telegram: o servidor não alcança o motor nativo (ele fala com a tela por
 * MessagePort). Cada áudio é tratado uma vez; a falha volta ao servidor, que
 * pede à pessoa para mandar o pedido por texto.
 */
export class TranscritorDoTelegram {
  private readonly emAndamento = new Set<string>();

  constructor(private readonly dependencias: DependenciasDoTranscritor) {}

  async verificar(): Promise<void> {
    const audios = await this.dependencias.listar();
    await Promise.all(audios.filter((audio) => !this.emAndamento.has(audio.id)).map((audio) => this.transcrever(audio.id)));
  }

  private async transcrever(id: string): Promise<void> {
    this.emAndamento.add(id);
    try {
      const dados = await this.dependencias.baixar(id);
      const audio = await this.dependencias.decodificar(dados);
      const texto = await this.dependencias.transcrever(audio);
      await this.dependencias.devolver(id, { texto });
    } catch (erro) {
      await this.dependencias.devolver(id, { erro: descrever(erro) }).catch(() => undefined);
    } finally {
      this.emAndamento.delete(id);
    }
  }
}
