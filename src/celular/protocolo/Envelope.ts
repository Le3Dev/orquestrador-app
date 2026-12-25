import { MensagemCifrada } from "./Cifra";
import { VERSAO_DO_PROTOCOLO, VersaoDoProtocolo } from "./Versao";
import { ehId, ehRegistro, ehUmDe, lerJson, opcional, semLancar } from "./validacao";

/** Para que lado o envelope vai. */
export type SentidoDoEnvelope = "ao-computador" | "ao-celular";

export const SENTIDOS_DO_ENVELOPE: readonly SentidoDoEnvelope[] = ["ao-computador", "ao-celular"];

/**
 * Tudo o que a ponte vê de uma mensagem: roteamento e a carga cifrada.
 * O conteúdo (uma `MensagemDoCelular` ou `MensagemDoComputador` em JSON) só se lê com `decifrar`.
 */
export interface Envelope extends MensagemCifrada {
  v: VersaoDoProtocolo;
  /** Id único do envelope, gerado por quem envia (para a ponte descartar repetidos). */
  id: string;
  /** Celular pareado de origem (sentido "ao-computador") ou de destino (sentido "ao-celular"). */
  dispositivoId: string;
  sentido: SentidoDoEnvelope;
  /** Data ISO 8601 em que quem enviou montou o envelope. */
  enviadoEm: string;
}

/** Limite do texto base64 da carga: 256 KB. Envelope maior é recusado. */
export const LIMITE_DA_CARGA = 256 * 1024;

const NONCE_EM_BASE64 = /^[A-Za-z0-9+/]{32}$/;
const CARGA_EM_BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** Diz se o valor é um envelope v1 bem formado (campos extras são tolerados). Nunca lança. */
export function envelopeValido(x: unknown): x is Envelope {
  return semLancar(
    () =>
      ehRegistro(x) &&
      x.v === VERSAO_DO_PROTOCOLO &&
      ehId(x.id) &&
      ehId(x.dispositivoId) &&
      ehUmDe(x.sentido, SENTIDOS_DO_ENVELOPE) &&
      typeof x.nonce === "string" &&
      NONCE_EM_BASE64.test(x.nonce) &&
      typeof x.carga === "string" &&
      x.carga.length <= LIMITE_DA_CARGA &&
      x.carga.length % 4 === 0 &&
      CARGA_EM_BASE64.test(x.carga) &&
      typeof x.enviadoEm === "string" &&
      x.enviadoEm.length > 0 &&
      x.enviadoEm.length <= 40,
  );
}

/** Eventos que a própria ponte avisa pelo WebSocket, sem cifra. */
export type EventoDeControle =
  | "computador-conectado"
  | "computador-desconectado"
  | "celular-conectado"
  | "celular-desconectado"
  /** O celular foi revogado (pelo computador ou por ele mesmo): a ponte fecha a conexão em seguida. */
  | "dispositivo-revogado";

export const EVENTOS_DE_CONTROLE: readonly EventoDeControle[] = [
  "computador-conectado",
  "computador-desconectado",
  "celular-conectado",
  "celular-desconectado",
  "dispositivo-revogado",
];

/** Frame de controle da ponte (não cifrado). */
export interface FrameDeControle {
  tipo: "controle";
  evento: EventoDeControle;
  /** Celular a que o evento se refere; ausente quando o evento é do computador. */
  dispositivoId?: string;
}

/** Diz se o valor é um frame de controle da ponte. Nunca lança. */
export function frameDeControleValido(x: unknown): x is FrameDeControle {
  return semLancar(
    () =>
      ehRegistro(x) &&
      x.tipo === "controle" &&
      ehUmDe(x.evento, EVENTOS_DE_CONTROLE) &&
      opcional(x.dispositivoId, ehId),
  );
}

/** Lê um frame de texto recebido pelo WebSocket da ponte: envelope, frame de controle ou `null`. */
export function lerFrameDaPonte(texto: string): Envelope | FrameDeControle | null {
  const valor = lerJson(texto);
  if (envelopeValido(valor)) return valor;
  if (frameDeControleValido(valor)) return valor;
  return null;
}
