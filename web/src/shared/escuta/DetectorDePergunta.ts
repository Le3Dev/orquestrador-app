import { normalizarTexto } from "./PerguntaDetectada";

/**
 * Regra local, barata, que separa da fala transcrita o que PODE ser um pedido
 * dirigido a quem usa o app. Só filtra: quem confirma é o servidor (Haiku).
 * Por isso a regra prefere deixar passar a mais do que perder um pedido.
 *
 * As listas abaixo são escritas como se fala (com acento e pontuação); a
 * comparação é feita na forma de `normalizarTexto` e sempre por palavra
 * inteira ("crie" não casa com "criei", "array" não casa com "arrayzinho").
 */

/** Verbos e expressões de pedido, em português e inglês. */
export const EXPRESSOES_DE_PEDIDO: readonly string[] = Object.freeze([
  // português
  "resolva", "resolve", "resolver", "resolvam", "como resolver", "como resolveria", "precisa resolver",
  "implemente", "implementa", "implementar",
  "explique", "explica", "explicar", "me explica", "me explique",
  "como faço", "como eu faço", "como fazer", "como faria", "como você faria", "como funciona",
  "qual é", "qual a", "qual o", "qual seria", "quais são", "quais os", "quais as",
  "o que é", "o que são", "o que significa", "pra que serve", "para que serve", "por que",
  "qual a diferença", "diferença entre",
  "me ajuda", "me ajude", "me diga", "me fala", "fale sobre", "descreva", "conte sobre",
  "escreva", "escreve", "escrever", "crie", "desenvolva", "otimize", "otimizar",
  "calcule", "encontre", "retorne", "dado um", "dada uma",
  "você pode", "você poderia", "você consegue",
  // inglês
  "solve", "implement", "explain", "describe", "design a", "optimize",
  "how do", "how does", "how to", "how would", "how can",
  "what is", "what's", "what are", "what does", "why is", "why does", "why do",
  "write a", "write an", "create a", "can you", "could you", "would you",
  "tell me about", "walk me through", "difference between", "given a", "given an", "return the", "find the",
]);

/** Termos que denunciam um problema de programação ou de entrevista técnica. */
export const TERMOS_TECNICOS: readonly string[] = Object.freeze([
  "leetcode", "hackerrank", "codility", "codewars",
  "algoritmo", "algoritmos", "algorithm", "algorithms",
  "complexidade", "complexity", "big o", "o de n", "o(n)", "o(n²)", "o(log n)", "n log n",
  "array", "arrays", "vetor", "vetores", "string", "strings", "substring", "subarray", "subsequence", "subsequência",
  "linked list", "lista ligada", "lista encadeada",
  "árvore binária", "árvores binárias", "binary tree", "binary search tree", "busca binária", "binary search",
  "grafo", "grafos", "graph", "graphs", "bfs", "dfs", "busca em largura", "busca em profundidade",
  "programação dinâmica", "dynamic programming", "memoization", "memoização", "backtracking",
  "recursão", "recursion", "recursivo", "recursiva", "recursive",
  "hash map", "hashmap", "hash table", "tabela hash", "heap", "stack", "queue", "trie",
  "two sum", "three sum", "sliding window", "janela deslizante", "two pointers", "dois ponteiros",
  "ordenação", "sorting", "quicksort", "quick sort", "merge sort", "mergesort", "bubble sort",
  "palíndromo", "palindrome", "anagrama", "anagram", "fibonacci",
]);

/**
 * Frases inteiras que o Whisper costuma inventar em silêncio ou música.
 * Casam só se forem o texto todo (depois de normalizado).
 */
export const ALUCINACOES_CONHECIDAS: readonly string[] = Object.freeze([
  "Obrigado.", "Obrigada.", "Muito obrigado.", "Muito obrigada.", "Obrigado por assistir.",
  "Tchau.", "Tchau, tchau.", "Até a próxima.", "Até mais.", "E aí.",
  "Inscreva-se.", "Inscreva-se no canal.", "Música.", "Aplausos.", "Risos.", "Silêncio.",
  "Legendas pela comunidade Amara.org",
  "Thank you.", "Thank you very much.", "Thanks.", "Thanks for watching!", "Thank you for watching.",
  "Bye.", "Bye bye.", "You.", "Music.", "Applause.", "Silence.",
  "Obrigado pela atenção.", "Obrigada pela atenção.", "Obrigado a todos.",
  "Se inscreva.", "Se inscreva no canal.", "Deixe seu like.", "Até o próximo vídeo.", "Nos vemos no próximo vídeo.",
  "Thank you so much.", "Thanks for listening.", "Please subscribe.", "See you next time.", "See you in the next video.",
  "Oh.", "Hmm.", "Uh.", "Um.",
]);

/**
 * Pedaços que, em qualquer ponto do texto, denunciam legenda inventada
 * (créditos de legendagem que vieram dos dados de treino do Whisper).
 */
export const MARCAS_DE_ALUCINACAO: readonly string[] = Object.freeze([
  "Amara.org",
  "Legendas pela comunidade",
  "Legenda Adriana Zanotto",
  "Subtitles by the Amara",
  "Inscreva-se no canal",
  "Thanks for watching",
  "Thank you for watching",
  "Obrigado por assistir",
  "Obrigada por assistir",
  "Legendado por",
  "Legendas por",
  "Tradução e legendas",
  "Se inscreva no canal",
  "Curta o vídeo",
  "Subtitles by",
  "Like and subscribe",
  "Please subscribe",
  "Nos vemos no próximo vídeo",
  "Até o próximo vídeo",
]);

/** Quantas vezes seguidas o mesmo trecho (de 1 a 4 palavras) precisa se repetir, sem mais nada, para ser laço do Whisper. */
export const REPETICOES_DO_LACO = 3;
const PALAVRAS_MAXIMAS_NO_TRECHO_DO_LACO = 4;

/**
 * true quando o texto todo é o mesmo trecho curto repetido em laço
 * ("Sim. Sim. Sim.", "e aí e aí e aí"): defeito conhecido do Whisper em áudio
 * sem fala. Não pega repetição no meio de uma fala de verdade.
 */
export function ehRepeticaoEmLaco(texto: string): boolean {
  const palavras = normalizarTexto(texto).split(" ").filter((palavra) => palavra !== "");
  for (let tamanho = 1; tamanho <= PALAVRAS_MAXIMAS_NO_TRECHO_DO_LACO; tamanho++) {
    if (palavras.length < tamanho * REPETICOES_DO_LACO || palavras.length % tamanho !== 0) continue;
    const trecho = palavras.slice(0, tamanho).join(" ");
    let repetido = true;
    for (let inicio = tamanho; inicio < palavras.length && repetido; inicio += tamanho) {
      repetido = palavras.slice(inicio, inicio + tamanho).join(" ") === trecho;
    }
    if (repetido) return true;
  }
  return false;
}

/** Menos palavras que isto é curto demais para ser um pedido (ou é alucinação). */
export const MINIMO_DE_PALAVRAS = 2;

/**
 * Palavras e expressões que abrem uma pergunta, em português e inglês. Uma
 * frase com "?" que começa por uma delas (e tem `MINIMO_DE_PALAVRAS_DO_SINAL_FORTE`)
 * é pergunta sem precisar do servidor. Em qualquer posição (com o mesmo mínimo
 * de palavras), a frase é candidata: o Whisper quase não pontua fala corrida,
 * e a pergunta pode vir no meio do enunciado ("pessoal, qual a melhor forma").
 */
export const PALAVRAS_INTERROGATIVAS: readonly string[] = Object.freeze([
  // português
  "como", "qual", "quais", "quando", "onde", "por que", "porque", "o que", "quem", "quanto", "quantos",
  "será", "pode", "consegue",
  // inglês
  "what", "how", "why", "when", "where", "which", "who", "can", "could", "should", "is", "are", "do", "does",
]);

/** Com menos palavras que isto, nem uma frase interrogativa é sinal forte (pode ser só "Como assim?"). */
export const MINIMO_DE_PALAVRAS_DO_SINAL_FORTE = 4;

/**
 * Expressões que, numa frase com "?" no fim (e `MINIMO_DE_PALAVRAS_DO_SINAL_FORTE`),
 * fazem dela pergunta com certeza em QUALQUER posição ("pessoal, qual a
 * complexidade do quicksort?", "me explica como funciona um heap?"). Só entram
 * locuções inequívocas, de duas ou mais palavras ou verbos no imperativo: as
 * interrogativas soltas e ambíguas ("como", "do", "is", "pode") só valem no
 * começo, e o resto continua indo ao servidor.
 */
export const EXPRESSOES_DE_PERGUNTA_FORTE: readonly string[] = Object.freeze([
  // português
  "qual é", "qual a", "qual o", "qual seria", "quais são", "quais os", "quais as",
  "o que é", "o que são", "o que significa", "pra que serve", "para que serve", "por que", "será que",
  "diferença entre", "como funciona", "como faço", "como eu faço", "como fazer", "como faria", "como você faria",
  "como resolver", "como resolveria", "como implementar",
  "me explica", "me explique", "explique", "você pode", "você poderia", "você consegue",
  // inglês
  "what is", "what's", "what are", "what does", "how do", "how does", "how to", "how would", "how can",
  "why is", "why does", "why do", "can you", "could you", "would you", "explain", "difference between",
  "walk me through", "tell me about",
]);

/**
 * Por que o texto é candidato: termina em "?" (`interrogacao`), tem uma
 * expressão de pedido, um termo técnico ou uma palavra interrogativa em
 * qualquer posição (`interrogativa`).
 */
export type MotivoDaCandidata = "interrogacao" | "pedido" | "termo_tecnico" | "interrogativa";

export interface AvaliacaoDoTexto {
  /** true quando vale perguntar ao servidor se é um pedido. */
  readonly candidata: boolean;
  /** Primeira regra que casou (nesta ordem: interrogacao, pedido, termo_tecnico, interrogativa). */
  readonly motivo: MotivoDaCandidata | null;
  /** true quando é pergunta com certeza (`sinalForte`): a escuta dispensa o servidor. */
  readonly sinalForte: boolean;
}

const NAO_CANDIDATA: AvaliacaoDoTexto = Object.freeze({ candidata: false, motivo: null, sinalForte: false });
const POR_INTERROGACAO: AvaliacaoDoTexto = Object.freeze({ candidata: true, motivo: "interrogacao", sinalForte: false });
const POR_INTERROGACAO_FORTE: AvaliacaoDoTexto = Object.freeze({ candidata: true, motivo: "interrogacao", sinalForte: true });
const POR_PEDIDO: AvaliacaoDoTexto = Object.freeze({ candidata: true, motivo: "pedido", sinalForte: false });
const POR_TERMO_TECNICO: AvaliacaoDoTexto = Object.freeze({ candidata: true, motivo: "termo_tecnico", sinalForte: false });
const POR_INTERROGATIVA: AvaliacaoDoTexto = Object.freeze({ candidata: true, motivo: "interrogativa", sinalForte: false });

const normalizarLista = (lista: readonly string[]): readonly string[] =>
  Object.freeze([...new Set(lista.map(normalizarTexto).filter((termo) => termo !== ""))]);

const PEDIDOS_NORMALIZADOS = normalizarLista(EXPRESSOES_DE_PEDIDO);
const TERMOS_NORMALIZADOS = normalizarLista(TERMOS_TECNICOS);
const ALUCINACOES_NORMALIZADAS = new Set(normalizarLista(ALUCINACOES_CONHECIDAS));
const MARCAS_NORMALIZADAS = normalizarLista(MARCAS_DE_ALUCINACAO);
const INTERROGATIVAS_NORMALIZADAS = normalizarLista(PALAVRAS_INTERROGATIVAS);
const PERGUNTAS_FORTES_NORMALIZADAS = normalizarLista(EXPRESSOES_DE_PERGUNTA_FORTE);

/** Termina com "?" (ou "？"), ignorando espaços e aspas no fim. */
const TERMINA_EM_INTERROGACAO = /[?？][\s"'“”‘’«»]*$/;

/** true quando o texto termina com "?" (ou "？"), ignorando espaços e aspas no fim. */
export function terminaEmInterrogacao(texto: string): boolean {
  return TERMINA_EM_INTERROGACAO.test(texto.trim());
}

/** Marcações que o Whisper põe no lugar de som que não é fala: "[Música]", "(risos)", "*aplausos*". */
const MARCACAO_DE_SOM = /\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g;

/** Procura um termo já normalizado como palavra(s) inteira(s) num texto já normalizado. */
function contemTermo(textoNormalizado: string, termos: readonly string[]): boolean {
  const alvo = ` ${textoNormalizado} `;
  return termos.some((termo) => alvo.includes(` ${termo} `));
}

/**
 * true para o que o Whisper costuma inventar em silêncio ou música
 * ("Obrigado.", "Legendas pela comunidade Amara.org", "♪", "[Música]",
 * "you", "..."), e para texto curto demais: menos de `MINIMO_DE_PALAVRAS`
 * palavras, só pontuação/símbolos ou a mesma palavra repetida ("la la la").
 */
export function ehAlucinacao(texto: string): boolean {
  if (ehAlucinacaoConhecida(texto)) return true;
  const palavras = normalizarTexto(texto.replace(MARCACAO_DE_SOM, " ")).split(" ");
  if (palavras.length < MINIMO_DE_PALAVRAS) return true;
  return new Set(palavras).size === 1;
}

/**
 * Só as invenções conhecidas do Whisper (frases da lista, créditos de
 * legenda, marcações de som, só pontuação), sem a regra do texto curto: serve
 * para descartar a hipótese de uma passada, em que "Bom dia" ainda pode estar
 * começando.
 */
export function ehAlucinacaoConhecida(texto: string): boolean {
  const semMarcacoes = normalizarTexto(texto.replace(MARCACAO_DE_SOM, " "));
  if (semMarcacoes === "") return true;
  if (ALUCINACOES_NORMALIZADAS.has(semMarcacoes)) return true;
  if (ehRepeticaoEmLaco(semMarcacoes)) return true;
  return contemTermo(semMarcacoes, MARCAS_NORMALIZADAS);
}

/**
 * Vocativo ou muleta curta no começo da frase ("Pessoal,", "Gente,", "E aí,"):
 * até duas palavras antes de uma vírgula.
 */
const VOCATIVO_NO_COMECO = /^\s*[^\s,.;:!?？]+(?:\s+[^\s,.;:!?？]+)?\s*,\s*/u;

/** A última frase do texto (as frases terminam em ".", "!", "?" ou "…"). */
function ultimaFrase(texto: string): string {
  const frases = texto.trim().split(/(?<=[.!?？…])\s+/u);
  return frases[frases.length - 1] ?? "";
}

/** Tem ao menos `MINIMO_DE_PALAVRAS_DO_SINAL_FORTE` palavras e começa por uma das `PALAVRAS_INTERROGATIVAS`. */
function comecaPorInterrogativa(texto: string): boolean {
  const normalizado = normalizarTexto(texto);
  if (normalizado.split(" ").length < MINIMO_DE_PALAVRAS_DO_SINAL_FORTE) return false;
  return INTERROGATIVAS_NORMALIZADAS.some((termo) => `${normalizado} `.startsWith(`${termo} `));
}

/**
 * Pergunta com certeza, sem precisar do servidor: termina em "?", tem ao
 * menos `MINIMO_DE_PALAVRAS_DO_SINAL_FORTE` palavras e começa por uma das
 * `PALAVRAS_INTERROGATIVAS` ("Qual a complexidade do quicksort?") ou tem, em
 * qualquer posição, uma das `EXPRESSOES_DE_PERGUNTA_FORTE` ("pessoal, me
 * explica como funciona um heap?"). Também vale a última frase do texto que
 * começa por uma interrogativa, com ou sem um vocativo curto antes ("Pessoal,
 * quantos planetas existem no sistema solar?"), com o mesmo mínimo de
 * palavras sem o vocativo. Alucinação nunca é sinal forte.
 */
export function sinalForte(texto: string): boolean {
  if (ehAlucinacao(texto) || !terminaEmInterrogacao(texto)) return false;
  const normalizado = normalizarTexto(texto);
  if (normalizado.split(" ").length < MINIMO_DE_PALAVRAS_DO_SINAL_FORTE) return false;
  if (comecaPorInterrogativa(texto)) return true;
  if (contemTermo(normalizado, PERGUNTAS_FORTES_NORMALIZADAS)) return true;
  const frase = ultimaFrase(texto);
  return comecaPorInterrogativa(frase) || comecaPorInterrogativa(frase.replace(VOCATIVO_NO_COMECO, ""));
}

/** Uma pergunta com sinal forte achada no meio de um texto que pode continuar. */
export interface PerguntaNoTexto {
  /** O texto do começo até o "?" da pergunta (o que vai ao chat). */
  readonly texto: string;
  /** Só a frase da pergunta, normalizada (para ver se ela se repete entre passadas). */
  readonly frase: string;
}

/**
 * As perguntas com sinal forte do texto, na ordem, mesmo que ele continue
 * depois delas (fala corrida: "… qual é a capital da França? E aí, vamos"):
 * cada frase que termina em "?" precisa, sozinha, ter o sinal forte.
 */
export function perguntasFortesNoTexto(texto: string): readonly PerguntaNoTexto[] {
  const limpo = texto.replace(/\s+/g, " ").trim();
  const perguntas: PerguntaNoTexto[] = [];
  for (const marca of limpo.matchAll(/[?？]/gu)) {
    const ateAPergunta = limpo.slice(0, marca.index + 1);
    const frase = ultimaFrase(ateAPergunta);
    if (sinalForte(frase)) perguntas.push(Object.freeze({ texto: ateAPergunta, frase: normalizarTexto(frase) }));
  }
  return Object.freeze(perguntas);
}

/**
 * Diz se um trecho transcrito pode ser um pedido, e se é pergunta com
 * certeza (`sinalForte`). É candidato o texto que termina em "?", tem uma
 * expressão de pedido, um termo técnico ou, com ao menos
 * `MINIMO_DE_PALAVRAS_DO_SINAL_FORTE` palavras, uma das
 * `PALAVRAS_INTERROGATIVAS` em qualquer posição (palavra inteira).
 * Alucinação nunca é candidata. Função pura: o mesmo texto dá sempre a mesma
 * resposta.
 */
export function avaliar(texto: string): AvaliacaoDoTexto {
  if (ehAlucinacao(texto)) return NAO_CANDIDATA;
  if (terminaEmInterrogacao(texto)) return sinalForte(texto) ? POR_INTERROGACAO_FORTE : POR_INTERROGACAO;
  const normalizado = normalizarTexto(texto);
  if (contemTermo(normalizado, PEDIDOS_NORMALIZADOS)) return POR_PEDIDO;
  if (contemTermo(normalizado, TERMOS_NORMALIZADOS)) return POR_TERMO_TECNICO;
  if (normalizado.split(" ").length >= MINIMO_DE_PALAVRAS_DO_SINAL_FORTE && contemTermo(normalizado, INTERROGATIVAS_NORMALIZADAS)) {
    return POR_INTERROGATIVA;
  }
  return NAO_CANDIDATA;
}

/** Serviço sem estado: as mesmas funções, agrupadas. */
export const DetectorDePergunta = Object.freeze({
  avaliar,
  ehAlucinacao,
  ehAlucinacaoConhecida,
  perguntasFortesNoTexto,
  sinalForte,
  terminaEmInterrogacao,
});
