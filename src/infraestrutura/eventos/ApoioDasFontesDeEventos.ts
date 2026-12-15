import type { IdDaIntegracao } from "../../integracoes";

/** Quantos eventos, no máximo, uma consulta devolve. O que passar disso fica para a consulta seguinte. */
export const LIMITE_DE_EVENTOS_POR_CONSULTA = 50;
/** Prazo de cada chamada de rede: o vigia não corta uma chamada que não volta. */
export const PRAZO_DA_CHAMADA_EM_MS = 15_000;

/** O que as fontes de eventos precisam das Integrações: só o token da conta conectada. */
export interface DependenciasDaFonteDeEventos {
  /** Token de acesso válido (renovado se preciso). Lança `ErroDeIntegracao` se não conectada. */
  tokenValido(id: IdDaIntegracao): Promise<string>;
  /** Injetável nos testes; padrão: o `fetch` global. */
  fetch?: typeof fetch | undefined;
  /** Padrão: 15 segundos por chamada. */
  prazoEmMs?: number | undefined;
}

/** Falha ao consultar uma fonte de eventos, com mensagem pronta para o registro (nunca com o token). */
export class ErroDaFonteDeEventos extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "ErroDaFonteDeEventos";
  }
}

/**
 * Roda `chamada` com prazo próprio: ao estourar, aborta o sinal e falha com
 * mensagem clara, mesmo que a chamada ignore o sinal.
 */
export async function comPrazo<T>(
  nomeDaFonte: string,
  prazoEmMs: number,
  chamada: (sinal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controle = new AbortController();
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const estouro = new Promise<never>((_, rejeitar) => {
    temporizador = setTimeout(() => {
      controle.abort();
      rejeitar(
        new ErroDaFonteDeEventos(
          `${nomeDaFonte} não respondeu em ${Math.round(prazoEmMs / 1000)} s: a consulta foi cancelada.`,
        ),
      );
    }, prazoEmMs);
  });
  try {
    return await Promise.race([chamada(controle.signal), estouro]);
  } finally {
    clearTimeout(temporizador);
  }
}

/** Falha de rede (DNS, conexão, corpo ilegível) com o detalhe do erro, sem nunca repetir o token. */
export function falhaDeRede(nomeDaFonte: string, erro: unknown, token: string): ErroDaFonteDeEventos {
  const bruto = erro instanceof Error ? erro.message : String(erro);
  const detalhe = (token === "" ? bruto : bruto.split(token).join("***")).slice(0, 200);
  return new ErroDaFonteDeEventos(`Falha de rede ao consultar ${nomeDaFonte}${detalhe === "" ? "" : ` (${detalhe})`}.`);
}

/** "Tente de novo em cerca de ..." a partir de uma espera em segundos; vazio se a fonte não informou. */
export function esperaInformada(segundos: number | null): string {
  if (segundos === null || !Number.isFinite(segundos) || segundos <= 0) {
    return "";
  }
  return segundos < 90
    ? ` Nova tentativa possível em cerca de ${Math.ceil(segundos)} s.`
    : ` Nova tentativa possível em cerca de ${Math.ceil(segundos / 60)} min.`;
}

/** O cabeçalho `Retry-After` em segundos (a forma numérica; a forma de data não é usada por estas APIs). */
export function segundosDoRetryAfter(resposta: Response): number | null {
  const valor = Number(resposta.headers.get("retry-after") ?? "");
  return Number.isFinite(valor) && valor > 0 ? valor : null;
}

export function textoOuNulo(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() !== "" ? valor : null;
}

export function registroDe(valor: unknown): Record<string, unknown> {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor) ? (valor as Record<string, unknown>) : {};
}
