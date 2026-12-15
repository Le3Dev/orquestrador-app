import type { FraseDaLegenda } from "../../shared/escuta/LegendaDaEscuta";

/** Sem nenhuma frase terminada em "?", a pergunta mostrada é o fim do enunciado, com até isto de palavras. */
export const PALAVRAS_SEM_INTERROGACAO = 20;

/** Uma pergunta de até isto de palavras ("Por quê?") leva junto a frase anterior, para fazer sentido sozinha. */
const PALAVRAS_DA_PERGUNTA_CURTA = 3;

/** Quantos enunciados fechados a legenda mostra antes da fala corrente (o resto fica em "ver falas"). */
export const FRASES_NA_LEGENDA = 3;

const contarPalavras = (texto: string): number => (texto === "" ? 0 : texto.split(" ").length);

/** Divide em frases pelo fim (". ", "! ", "? ", "… "), mantendo a pontuação. */
function frasesDe(texto: string): string[] {
  return texto
    .split(/(?<=[.!?…])\s+/u)
    .map((frase) => frase.trim())
    .filter((frase) => frase !== "");
}

/**
 * Só a pergunta, para caber numa linha de destaque: o enunciado detectado
 * costuma trazer o contexto inteiro ("Então, para pessoas que... Simples.
 * Qual é a capital da França?"). Fica a última frase terminada em "?" (com a
 * anterior, se a pergunta for curta demais para fazer sentido sozinha); sem
 * "?", as últimas `PALAVRAS_SEM_INTERROGACAO` palavras, com "…" na frente.
 */
export function perguntaParaExibir(texto: string): string {
  const limpo = texto.replace(/\s+/g, " ").trim();
  const frases = frasesDe(limpo);
  for (let i = frases.length - 1; i >= 0; i -= 1) {
    const frase = frases[i] ?? "";
    if (!frase.endsWith("?")) continue;
    const anterior = frases[i - 1];
    return contarPalavras(frase) <= PALAVRAS_DA_PERGUNTA_CURTA && anterior !== undefined ? `${anterior} ${frase}` : frase;
  }
  const palavras = limpo === "" ? [] : limpo.split(" ");
  return palavras.length <= PALAVRAS_SEM_INTERROGACAO
    ? limpo
    : `…${palavras.slice(-PALAVRAS_SEM_INTERROGACAO).join(" ")}`;
}

/** A pergunta que a escuta enviou ao chat (já reescrita pelo classificador), com o instante. */
export interface PerguntaEnviada {
  readonly pergunta: string;
  readonly enviadaEmMs: number;
}

/** A pergunta do destaque: o texto curto, o completo (para o balão) e o enunciado de onde veio. */
export interface PerguntaEmFoco {
  /** Chave estável: muda quando chega outra pergunta (anima a entrada). */
  readonly chave: string;
  readonly texto: string;
  readonly completo: string;
  /** O id do enunciado marcado como pergunta; null se ela veio só do envio. */
  readonly idDaFrase: string | null;
}

function ultimaFraseDePergunta(frases: readonly FraseDaLegenda[]): FraseDaLegenda | null {
  for (let i = frases.length - 1; i >= 0; i -= 1) {
    const frase = frases[i];
    if (frase?.pergunta === true) return frase;
  }
  return null;
}

/**
 * Qual pergunta vai para o destaque. Prefere a reescrita pelo classificador
 * (a enviada ao chat) quando ela é desta pergunta, isto é, foi enviada depois
 * de o último enunciado marcado começar; senão, o enunciado marcado, cortado
 * por `perguntaParaExibir`. Nenhuma das duas: null.
 */
export function escolherPerguntaEmFoco(
  frases: readonly FraseDaLegenda[],
  enviada: PerguntaEnviada | null | undefined,
): PerguntaEmFoco | null {
  const frase = ultimaFraseDePergunta(frases);
  const textoEnviado = enviada?.pergunta.replace(/\s+/g, " ").trim() ?? "";
  if (enviada != null && textoEnviado !== "" && (frase === null || enviada.enviadaEmMs >= frase.inicioMs)) {
    return {
      chave: `enviada-${enviada.enviadaEmMs}`,
      texto: perguntaParaExibir(textoEnviado),
      completo: textoEnviado,
      idDaFrase: frase?.id ?? null,
    };
  }
  if (frase === null) return null;
  const completo = frase.texto.replace(/\s+/g, " ").trim();
  return { chave: frase.id, texto: perguntaParaExibir(completo), completo, idDaFrase: frase.id };
}

/**
 * A pergunta detectada que ainda não virou mensagem (esperando o chat liberar)
 * nem foi para o campo: só ela ganha destaque no balão da transcrição. A que
 * já foi entregue (a enviada é desta pergunta) está na conversa, com o selo
 * "escuta", e não se repete. Também sai do destaque quando a fala seguiu e ela
 * já não está entre os últimos `FRASES_NA_LEGENDA` enunciados.
 */
export function perguntaAguardando(
  frases: readonly FraseDaLegenda[],
  enviada: PerguntaEnviada | null | undefined,
): PerguntaEmFoco | null {
  const foco = escolherPerguntaEmFoco(frases, enviada);
  if (foco === null || foco.idDaFrase === null || foco.chave !== foco.idDaFrase) return null;
  const posicao = frases.findIndex((frase) => frase.id === foco.idDaFrase);
  return frases.length - 1 - posicao < FRASES_NA_LEGENDA ? foco : null;
}

/**
 * Os enunciados fechados que a legenda mostra: só os que vieram depois da
 * pergunta em destaque (o texto dela não aparece duas vezes) e, desses, os
 * últimos `maximo`.
 */
export function frasesDaLegenda(
  frases: readonly FraseDaLegenda[],
  idDaPergunta: string | null,
  maximo: number = FRASES_NA_LEGENDA,
): readonly FraseDaLegenda[] {
  const posicao = idDaPergunta === null ? -1 : frases.findIndex((frase) => frase.id === idDaPergunta);
  const depois = posicao < 0 ? frases : frases.slice(posicao + 1);
  return maximo <= 0 ? [] : depois.slice(-maximo);
}
