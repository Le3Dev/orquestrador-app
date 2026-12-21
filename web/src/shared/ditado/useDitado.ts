import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { comecarGravacao, type Gravacao, TAXA_DO_WHISPER } from "./gravacao";
import { AMOSTRAS_MINIMAS, mensagemDoErroDeDitado } from "./texto";
import { motorDeTranscricao } from "./motor";

export type FaseDoDitado = "parado" | "pedindo-microfone" | "gravando" | "transcrevendo";

/**
 * O que a onda e o aviso de silêncio já mostraram nesta gravação. Fica com a
 * gravação (não com o painel), para a onda seguir de onde estava quando o
 * painel é montado de novo (ex.: entrar ou sair da tela cheia).
 */
export interface MemoriaDaOnda {
  /** Os últimos níveis desenhados, o mais novo no fim. */
  historico: number[];
  /** Quando a voz passou do limiar pela última vez (ms, `Date.now()`). */
  ultimaVoz: number;
}

export interface Ditado {
  fase: FaseDoDitado;
  /** Quando a gravação atual começou (ms, `Date.now()`), ou null sem gravação: o cronômetro conta a partir daqui. */
  gravandoDesde: number | null;
  /** A memória da onda da gravação atual (o mesmo objeto enquanto a sessão existir). */
  onda: MemoriaDaOnda;
  /** Progresso do primeiro download do modelo (0 a 100), ou null fora dele. */
  baixando: number | null;
  /** Duração do áudio que está sendo transcrito, em segundos (null até o áudio ficar pronto). */
  segundosDeAudio: number | null;
  erro: string | null;
  /** A transcrição falhou e o áudio continua guardado: dá para `transcreverDeNovo`. */
  temAudioGuardado: boolean;
  /** Nível da voz agora (0 a 1), lido do microfone que grava; null sem gravação ou se não dá para medir. */
  lerNivel: () => number | null;
  /** Começa a gravar; se já está gravando, para e transcreve. */
  alternar: () => void;
  /** Para a gravação e joga o áudio fora. */
  descartar: () => void;
  /** Tenta de novo a transcrição que falhou, com o áudio guardado. */
  transcreverDeNovo: () => void;
  /** Fecha o aviso de erro e joga fora o áudio guardado, se houver. */
  fecharErro: () => void;
}

interface EstadoDoDitado {
  fase: FaseDoDitado;
  gravandoDesde: number | null;
  baixando: number | null;
  segundosDeAudio: number | null;
  erro: string | null;
  temAudioGuardado: boolean;
}

const PARADO: EstadoDoDitado = { fase: "parado", gravandoDesde: null, baixando: null, segundosDeAudio: null, erro: null, temAudioGuardado: false };

/**
 * Uma gravação e a transcrição dela, fora do componente: com chave, sobrevive
 * ao botão ser desmontado e montado de novo (ex.: o terminal entrando ou
 * saindo da tela cheia muda a árvore e remonta o prompt).
 */
interface Sessao {
  estado: EstadoDoDitado;
  ouvintes: Set<() => void>;
  gravacao: Gravacao | null;
  onda: MemoriaDaOnda;
  /** O áudio original, guardado até o texto chegar (o motor recebe uma cópia). */
  audio: Float32Array | null;
  /** Quem recebe o texto agora (o campo montado), ou null sem campo. */
  entregar: ((texto: string) => void) | null;
  /** Texto que terminou sem campo montado: vai para o próximo campo com a mesma chave. */
  pendentes: string[];
  /** Sem chave, o botão desmontou: o que ainda chegar é jogado fora. */
  abandonada: boolean;
}

function novaSessao(): Sessao {
  return { estado: PARADO, ouvintes: new Set(), gravacao: null, onda: { historico: [], ultimaVoz: 0 }, audio: null, entregar: null, pendentes: [], abandonada: false };
}

const sessoesPorChave = new Map<string, Sessao>();

function sessaoDaChave(chave: string): Sessao {
  let sessao = sessoesPorChave.get(chave);
  if (sessao === undefined) {
    sessao = novaSessao();
    sessoesPorChave.set(chave, sessao);
  }
  return sessao;
}

function mudar(sessao: Sessao, parcial: Partial<EstadoDoDitado>): void {
  sessao.estado = { ...sessao.estado, ...parcial };
  for (const ouvinte of sessao.ouvintes) ouvinte();
}

function entregarTexto(sessao: Sessao, texto: string): void {
  if (sessao.abandonada) return;
  if (sessao.entregar !== null) sessao.entregar(texto);
  else sessao.pendentes.push(texto);
}

function descartarGravacao(sessao: Sessao): void {
  sessao.gravacao?.descartar();
  sessao.gravacao = null;
  if (sessao.estado.fase === "gravando") mudar(sessao, { fase: "parado", gravandoDesde: null });
}

async function transcrever(sessao: Sessao, audio: Float32Array): Promise<void> {
  sessao.audio = audio;
  mudar(sessao, {
    fase: "transcrevendo",
    erro: null,
    temAudioGuardado: false,
    segundosDeAudio: Math.max(1, Math.round(audio.length / TAXA_DO_WHISPER)),
  });
  // Só o download do modelo do ditado (o da escuta não é deste botão).
  const pararDeOuvir = motorDeTranscricao.aoBaixar((origem, progresso) => {
    if (origem !== "ditado") return;
    mudar(sessao, { baixando: progresso !== null && progresso.progresso < 100 ? progresso.progresso : null });
  });
  try {
    // Cópia: a reserva no navegador transfere o buffer ao worker, e o original fica para tentar de novo.
    const { texto } = await motorDeTranscricao.transcrever(audio.slice(), { origem: "ditado", idioma: "portuguese" });
    sessao.audio = null;
    if (texto !== "") entregarTexto(sessao, texto);
    mudar(sessao, PARADO);
  } catch (motivo) {
    mudar(sessao, {
      fase: "parado",
      baixando: null,
      segundosDeAudio: null,
      erro: mensagemDoErroDeDitado(motivo),
      temAudioGuardado: sessao.audio !== null,
    });
  } finally {
    pararDeOuvir();
  }
}

function alternarSessao(sessao: Sessao): void {
  const { fase } = sessao.estado;
  if (fase === "parado") {
    sessao.audio = null;
    mudar(sessao, { ...PARADO, fase: "pedindo-microfone" });
    comecarGravacao().then(
      (nova) => {
        if (sessao.abandonada || sessao.estado.fase !== "pedindo-microfone") {
          nova.descartar();
          return;
        }
        sessao.gravacao = nova;
        const agora = Date.now();
        sessao.onda.historico = [];
        sessao.onda.ultimaVoz = agora;
        mudar(sessao, { fase: "gravando", gravandoDesde: agora });
      },
      (motivo: unknown) => {
        mudar(sessao, { fase: "parado", erro: mensagemDoErroDeDitado(motivo) });
      },
    );
    return;
  }
  if (fase !== "gravando" || sessao.gravacao === null) return;

  const atual = sessao.gravacao;
  sessao.gravacao = null;
  mudar(sessao, { fase: "transcrevendo", gravandoDesde: null });
  void (async () => {
    let audio: Float32Array;
    try {
      audio = await atual.parar();
    } catch (motivo) {
      mudar(sessao, { ...PARADO, erro: mensagemDoErroDeDitado(motivo) });
      return;
    }
    if (audio.length < AMOSTRAS_MINIMAS) {
      mudar(sessao, PARADO);
      return;
    }
    await transcrever(sessao, audio);
  })();
}

/**
 * Ditado por voz: grava do microfone e transcreve com o Whisper local
 * (`motorDeTranscricao`: o nativo do app ou a reserva no navegador; o ditado
 * passa na frente da escuta). O texto chega por `aoTranscrever`, quando a
 * transcrição termina.
 *
 * Com `chave`, a gravação e a transcrição não param quando o componente
 * desmonta (nem ao fechar o terminal: segue gravando); o texto que terminar
 * sem campo montado fica pendente e entra no próximo campo com a mesma chave.
 * Sem chave, desmontar descarta tudo.
 *
 * O áudio nunca se perde numa falha: fica guardado até `transcreverDeNovo`
 * ou até o aviso ser fechado.
 */
export function useDitado(aoTranscrever: (texto: string) => void, chave?: string): Ditado {
  const [propria] = useState(novaSessao);
  const sessao = chave === undefined ? propria : sessaoDaChave(chave);
  // Sempre a função mais nova: a transcrição termina depois de vários renders.
  const entregar = useRef(aoTranscrever);
  entregar.current = aoTranscrever;

  const assinar = useCallback(
    (ouvinte: () => void) => {
      sessao.ouvintes.add(ouvinte);
      return () => {
        sessao.ouvintes.delete(ouvinte);
      };
    },
    [sessao],
  );
  const estado = useSyncExternalStore(assinar, () => sessao.estado);

  useEffect(() => {
    const receber = (texto: string) => entregar.current(texto);
    sessao.abandonada = false;
    sessao.entregar = receber;
    for (const texto of sessao.pendentes.splice(0)) receber(texto);
    return () => {
      if (sessao.entregar === receber) sessao.entregar = null;
      if (chave === undefined) {
        sessao.abandonada = true;
        sessao.gravacao?.descartar();
        sessao.gravacao = null;
        sessao.audio = null;
      }
    };
  }, [sessao, chave]);

  const lerNivel = useCallback(() => sessao.gravacao?.nivel() ?? null, [sessao]);
  const alternar = useCallback(() => alternarSessao(sessao), [sessao]);
  const descartar = useCallback(() => descartarGravacao(sessao), [sessao]);
  const transcreverDeNovo = useCallback(() => {
    if (sessao.estado.fase === "parado" && sessao.audio !== null) void transcrever(sessao, sessao.audio);
  }, [sessao]);
  const fecharErro = useCallback(() => {
    sessao.audio = null;
    mudar(sessao, { erro: null, temAudioGuardado: false });
  }, [sessao]);

  return { ...estado, onda: sessao.onda, lerNivel, alternar, descartar, transcreverDeNovo, fecharErro };
}
