/**
 * Os avisos sonoros do fim do pedido, gerados na hora pelo Web Audio (sem
 * arquivo de áudio), curtos e baixos: a pergunta pendente (dois tons subindo),
 * o término (um acorde suave de três notas) e o erro (dois tons descendo). Só
 * tocam se a preferência de cada um estiver ligada; quem decide é o chamador.
 */

/** Volume (0 a 1) de referência: baixo de propósito. */
const VOLUME = 0.04;
/**
 * Entre dois avisos, pelo menos este intervalo (ms): vários Orquestradores
 * terminando juntos tocam um aviso só, em vez de virar barulho.
 */
export const INTERVALO_MINIMO_ENTRE_SONS_MS = 1000;

type Tom = {
  /** Hz. */
  frequencia: number;
  /** Quando começa (s). */
  atraso: number;
  /** Até sumir (s). */
  duracao: number;
  /** Fração de `VOLUME`. */
  volume: number;
  forma: OscillatorType;
};

/** Os dois tons da pergunta, subindo. */
const TONS_DA_PERGUNTA: readonly Tom[] = [
  { frequencia: 660, atraso: 0, duracao: 0.22, volume: 1, forma: "sine" },
  { frequencia: 880, atraso: 0.13, duracao: 0.22, volume: 1, forma: "sine" },
];
/** O acorde do término (dó, mi, sol), as notas entrando uma depois da outra. */
const TONS_DO_TERMINO: readonly Tom[] = [
  { frequencia: 523.25, atraso: 0, duracao: 0.5, volume: 0.8, forma: "sine" },
  { frequencia: 659.25, atraso: 0.07, duracao: 0.5, volume: 0.7, forma: "sine" },
  { frequencia: 783.99, atraso: 0.14, duracao: 0.6, volume: 0.7, forma: "sine" },
];
/** Os dois tons do erro, descendo. */
const TONS_DO_ERRO: readonly Tom[] = [
  { frequencia: 440, atraso: 0, duracao: 0.22, volume: 1, forma: "triangle" },
  { frequencia: 330, atraso: 0.16, duracao: 0.32, volume: 1, forma: "triangle" },
];

let contexto: AudioContext | null = null;
/** Quando o último aviso tocou (`performance.now()`); nulo, nenhum ainda. */
let ultimoSomEm: number | null = null;

/** Toca os tons uma vez. Sem Web Audio (ou com o áudio bloqueado), não faz nada. */
function tocar(tons: readonly Tom[]): void {
  const agora = performance.now();
  if (ultimoSomEm !== null && agora - ultimoSomEm < INTERVALO_MINIMO_ENTRE_SONS_MS) {
    return;
  }
  try {
    const Contexto =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Contexto === undefined) {
      return;
    }
    contexto ??= new Contexto();
    const audio = contexto;
    if (audio.state === "suspended") {
      void audio.resume().catch(() => undefined);
    }
    ultimoSomEm = agora;
    const t = audio.currentTime;
    for (const { frequencia, atraso, duracao, volume, forma } of tons) {
      const oscilador = audio.createOscillator();
      const ganho = audio.createGain();
      oscilador.type = forma;
      oscilador.frequency.value = frequencia;
      ganho.gain.setValueAtTime(0, t + atraso);
      ganho.gain.linearRampToValueAtTime(VOLUME * volume, t + atraso + 0.02);
      ganho.gain.exponentialRampToValueAtTime(0.0001, t + atraso + duracao);
      oscilador.connect(ganho).connect(audio.destination);
      oscilador.start(t + atraso);
      oscilador.stop(t + atraso + duracao + 0.03);
    }
  } catch {
    // O som é só um reforço: falhar em silêncio.
  }
}

/** O aviso da pergunta pendente. */
export function tocarSomDaPergunta(): void {
  tocar(TONS_DA_PERGUNTA);
}

/** O aviso do pedido concluído sem perguntas. */
export function tocarSomDoTermino(): void {
  tocar(TONS_DO_TERMINO);
}

/** O aviso do pedido que falhou ou foi interrompido. */
export function tocarSomDoErro(): void {
  tocar(TONS_DO_ERRO);
}
