import { useEffect } from "react";

import {
  baixarAudioDoTelegram,
  devolverTranscricao,
  listarAudiosParaTranscrever,
} from "../api/telegram";
import { motorDeTranscricao } from "../ditado/motor";
import { decodificarParaWhisper, TranscritorDoTelegram } from "./TranscritorDoTelegram";

/** De quanto em quanto tempo perguntar ao servidor se chegou áudio pelo Telegram. */
export const INTERVALO_DA_CONSULTA_MS = 3_000;

/**
 * Transcreve, com o Whisper local, as mensagens de voz que chegam pelo
 * Telegram. Montar uma vez na raiz da tela (enquanto o app estiver aberto).
 *
 * Consulta uma rota curta a cada poucos segundos em vez de abrir mais uma
 * conexão SSE: cada SSE ocupa para sempre uma das 6 conexões HTTP/1.1 que o
 * navegador abre com o servidor.
 */
export function useTranscricaoDoTelegram(ativo = true): void {
  useEffect(() => {
    if (!ativo) return;
    const transcritor = new TranscritorDoTelegram({
      listar: listarAudiosParaTranscrever,
      baixar: baixarAudioDoTelegram,
      decodificar: decodificarParaWhisper,
      transcrever: async (audio) =>
        (await motorDeTranscricao.transcrever(audio, { origem: "ditado", idioma: "portuguese" })).texto,
      devolver: devolverTranscricao,
    });
    let consultando = false;
    const consultar = () => {
      if (consultando) return;
      consultando = true;
      transcritor
        .verificar()
        .catch(() => undefined) // Servidor fora do ar: tenta na próxima consulta.
        .finally(() => {
          consultando = false;
        });
    };
    consultar();
    const relogio = setInterval(consultar, INTERVALO_DA_CONSULTA_MS);
    return () => clearInterval(relogio);
  }, [ativo]);
}
