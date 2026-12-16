import type { LeituraDeMemoria } from "./api/tipos";

export type NivelDaMemoria = "normal" | "baixa" | "critica";

const GB = 1024 ** 3;

/**
 * Quão apertada está a memória do computador. Vale o mais grave entre o
 * absoluto e o relativo: 1,5 GB livres é pouco em qualquer máquina, e 10%
 * livres é pouco mesmo numa com muita memória.
 */
export function nivelDaMemoria(leitura: LeituraDeMemoria): NivelDaMemoria {
  const fracaoLivre = leitura.livreBytes / leitura.totalBytes;
  if (leitura.livreBytes < 0.8 * GB || fracaoLivre < 0.05) {
    return "critica";
  }
  if (leitura.livreBytes < 1.5 * GB || fracaoLivre < 0.1) {
    return "baixa";
  }
  return "normal";
}

/*
 * Aviso de memória com histerese. O servidor mede a memória a cada 15 s
 * (`MonitorDeMemoria`); com a memória livre oscilando em volta de um limite,
 * o nível muda a cada leitura, e o cartão sumia e voltava. Aqui o nível do
 * aviso só sobe quando a queda se sustenta, só desce com folga sustentada, e
 * o X vale por um tempo. O tempo é o `lidaEm` das leituras, não o relógio da
 * tela: o estado só muda quando chega uma leitura nova.
 */

/** Tempo seguido abaixo do limite para o aviso aparecer (três leituras de 15 s). */
export const SUSTENTO_PARA_AVISAR_MS = 20_000;
/** Tempo seguido com folga para o aviso considerar a memória de volta. */
export const SUSTENTO_PARA_NORMALIZAR_MS = 60_000;
/** Quanto vale o X: nesse tempo, o mesmo nível (ou um menor) não volta. */
export const DURACAO_DA_DISPENSA_MS = 30 * 60_000;
/** Folga para sair do nível baixo: acima destes dois valores ao mesmo tempo. */
export const FOLGA_DA_BAIXA = { livreBytes: 2 * GB, fracaoLivre: 0.13 };
/** Folga para a crítica virar baixa: acima destes dois valores ao mesmo tempo. */
export const FOLGA_DA_CRITICA = { livreBytes: 1.1 * GB, fracaoLivre: 0.07 };

const GRAVIDADE: Record<NivelDaMemoria, number> = { normal: 0, baixa: 1, critica: 2 };

/** O nível para quem quer sair dele: mais exigente que `nivelDaMemoria`. */
function nivelComFolga(leitura: LeituraDeMemoria): NivelDaMemoria {
  const fracaoLivre = leitura.livreBytes / leitura.totalBytes;
  const acimaDe = (folga: { livreBytes: number; fracaoLivre: number }) =>
    leitura.livreBytes > folga.livreBytes && fracaoLivre > folga.fracaoLivre;
  if (!acimaDe(FOLGA_DA_CRITICA)) {
    return "critica";
  }
  return acimaDe(FOLGA_DA_BAIXA) ? "normal" : "baixa";
}

/** Uma mudança de nível esperando se sustentar: desde quando e para qual nível. */
interface Mudanca {
  desde: number;
  nivel: NivelDaMemoria;
}

export interface EstadoDoAvisoDeMemoria {
  /** `lidaEm` (ms) da última leitura considerada; a mesma leitura não conta duas vezes. */
  ultimaLeitura: number | null;
  /** O nível já sustentado, que decide o cartão. */
  nivel: NivelDaMemoria;
  subindo: Mudanca | null;
  descendo: Mudanca | null;
  /** O X: o nível dispensado, quando, e se a memória já voltou ao normal depois. */
  dispensa: { nivel: NivelDaMemoria; em: number; normalizou: boolean } | null;
}

export const AVISO_DE_MEMORIA_INICIAL: EstadoDoAvisoDeMemoria = {
  ultimaLeitura: null,
  nivel: "normal",
  subindo: null,
  descendo: null,
  dispensa: null,
};

/** Acompanha uma mudança: começa, segue (no nível mais brando visto) ou cai se a leitura não a confirma. */
function acompanhar(
  mudanca: Mudanca | null,
  confirma: boolean,
  nivel: NivelDaMemoria,
  agora: number,
  maisBrando: (a: NivelDaMemoria, b: NivelDaMemoria) => NivelDaMemoria,
): Mudanca | null {
  if (!confirma) {
    return null;
  }
  return mudanca === null ? { desde: agora, nivel } : { desde: mudanca.desde, nivel: maisBrando(mudanca.nivel, nivel) };
}

/** Considera uma leitura nova; devolve o mesmo estado se ela já foi considerada. */
export function registrarLeituraDeMemoria(
  estado: EstadoDoAvisoDeMemoria,
  leitura: LeituraDeMemoria,
): EstadoDoAvisoDeMemoria {
  const agora = Date.parse(leitura.lidaEm);
  if (Number.isNaN(agora) || agora === estado.ultimaLeitura) {
    return estado;
  }
  const atual = GRAVIDADE[estado.nivel];
  const bruto = nivelDaMemoria(leitura);
  const comFolga = nivelComFolga(leitura);
  const menosGrave = (a: NivelDaMemoria, b: NivelDaMemoria) => (GRAVIDADE[a] <= GRAVIDADE[b] ? a : b);
  const maisGrave = (a: NivelDaMemoria, b: NivelDaMemoria) => (GRAVIDADE[a] >= GRAVIDADE[b] ? a : b);

  // Subir vai ao nível mais brando visto na queda; descer, ao mais grave visto na folga.
  let subindo = acompanhar(estado.subindo, GRAVIDADE[bruto] > atual, bruto, agora, menosGrave);
  let descendo = acompanhar(estado.descendo, GRAVIDADE[comFolga] < atual, comFolga, agora, maisGrave);
  let nivel = estado.nivel;
  if (subindo !== null && agora - subindo.desde >= SUSTENTO_PARA_AVISAR_MS) {
    nivel = subindo.nivel;
    subindo = null;
  } else if (descendo !== null && agora - descendo.desde >= SUSTENTO_PARA_NORMALIZAR_MS) {
    nivel = descendo.nivel;
    descendo = null;
  }

  let dispensa = estado.dispensa;
  if (dispensa !== null) {
    const normalizou = dispensa.normalizou || nivel === "normal";
    dispensa =
      normalizou && agora - dispensa.em >= DURACAO_DA_DISPENSA_MS
        ? null
        : normalizou === dispensa.normalizou
          ? dispensa
          : { ...dispensa, normalizou };
  }
  return { ultimaLeitura: agora, nivel, subindo, descendo, dispensa };
}

/** O X do cartão: dispensa o nível de agora. */
export function dispensarAvisoDeMemoria(estado: EstadoDoAvisoDeMemoria): EstadoDoAvisoDeMemoria {
  if (estado.nivel === "normal") {
    return estado;
  }
  return { ...estado, dispensa: { nivel: estado.nivel, em: estado.ultimaLeitura ?? 0, normalizou: false } };
}

/** O nível do cartão, ou `null` sem cartão: normal, ou dispensado no mesmo nível ou num mais grave. */
export function avisoDaMemoriaVisivel(estado: EstadoDoAvisoDeMemoria): Exclude<NivelDaMemoria, "normal"> | null {
  if (estado.nivel === "normal") {
    return null;
  }
  if (estado.dispensa !== null && GRAVIDADE[estado.nivel] <= GRAVIDADE[estado.dispensa.nivel]) {
    return null;
  }
  return estado.nivel;
}
