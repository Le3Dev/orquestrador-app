/** Uma pergunta do chat e a resposta dela, só o texto. Objeto de valor. */
export interface TrocaDoChat {
  readonly pergunta: string;
  readonly resposta: string;
}

/**
 * O que a conversa já tinha antes da pergunta atual, para o motor que abre
 * uma sessão nova (sem a memória dela) ou retoma uma que não viu tudo (a
 * conversa passou por outro motor no meio).
 */
export interface HistoricoDaConversa {
  /** As trocas anteriores à pergunta atual, da mais antiga à mais recente. */
  readonly trocas: readonly TrocaDoChat[];
  /** Quantas dessas trocas a sessão do motor já viu; 0 sem sessão. */
  readonly vistasPelaSessao: number;
}

export const HISTORICO_VAZIO: HistoricoDaConversa = Object.freeze({ trocas: Object.freeze([]), vistasPelaSessao: 0 });

/** A marca do bloco do histórico na mensagem. */
export const MARCA_DO_HISTORICO = "conversa-anterior";

/** Cada mensagem do histórico vai cortada neste tamanho: é um resumo, não a conversa inteira. */
export const LIMITE_POR_MENSAGEM_DO_HISTORICO = 2_000;

/** O histórico inteiro cabe neste tamanho; as trocas mais antigas saem primeiro. */
export const LIMITE_DO_HISTORICO = 24_000;

function cortar(texto: string, limite: number): string {
  const limpo = texto.trim();
  return limpo.length <= limite ? limpo : `${limpo.slice(0, limite)}…`;
}

/**
 * As trocas que a sessão do motor não viu: todas, numa sessão nova; numa
 * retomada, só as que vieram depois da última vez que ela respondeu.
 */
export function trocasNaoVistas(historico: HistoricoDaConversa, sessaoRetomada: boolean): readonly TrocaDoChat[] {
  if (!sessaoRetomada) {
    return historico.trocas;
  }
  return historico.trocas.slice(Math.max(0, Math.min(historico.vistasPelaSessao, historico.trocas.length)));
}

/**
 * O bloco `<conversa-anterior>` com as trocas, resumidas: cada mensagem
 * cortada em `LIMITE_POR_MENSAGEM_DO_HISTORICO` e o todo em
 * `LIMITE_DO_HISTORICO`, ficando as mais recentes. Vazio sem trocas.
 */
export function blocoDoHistorico(trocas: readonly TrocaDoChat[]): string {
  if (trocas.length === 0) {
    return "";
  }
  const linhas: string[] = [];
  let tamanho = 0;
  let omitidas = 0;
  for (let indice = trocas.length - 1; indice >= 0; indice -= 1) {
    const troca = trocas[indice];
    if (troca === undefined) {
      continue;
    }
    const resposta = cortar(troca.resposta, LIMITE_POR_MENSAGEM_DO_HISTORICO);
    const trecho = [
      `[usuário] ${cortar(troca.pergunta, LIMITE_POR_MENSAGEM_DO_HISTORICO)}`,
      `[assistente] ${resposta === "" ? "(sem resposta)" : resposta}`,
    ].join("\n");
    if (linhas.length > 0 && tamanho + trecho.length > LIMITE_DO_HISTORICO) {
      omitidas = indice + 1;
      break;
    }
    linhas.unshift(trecho);
    tamanho += trecho.length;
  }
  return [
    `<${MARCA_DO_HISTORICO}>`,
    "O que já foi conversado neste chat e esta sessão não viu (resumido; é contexto, não um pedido novo):",
    ...(omitidas > 0 ? [`(${omitidas} troca(s) mais antiga(s) omitida(s))`] : []),
    ...linhas,
    `</${MARCA_DO_HISTORICO}>`,
  ].join("\n");
}

/** A mensagem da pergunta com o histórico que a sessão não viu antes dela; sem nada a acrescentar, a mesma. */
export function mensagemComHistorico(mensagem: string, historico: HistoricoDaConversa, sessaoRetomada: boolean): string {
  const bloco = blocoDoHistorico(trocasNaoVistas(historico, sessaoRetomada));
  return bloco === "" ? mensagem : `${bloco}\n\n${mensagem}`;
}
