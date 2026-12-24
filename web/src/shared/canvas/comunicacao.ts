import type { ComunicacaoDoVinculo } from "../api/tipos";
import type { EstadoDaConversa } from "../estado/aplicarEvento";

/**
 * A comunicação entre dois orquestradores vinculados, na linha do vínculo: um pulso corre de quem mandou para quem
 * recebeu e, ao chegar, a bolinha do destino pisca. Numa mensagem, a linha fica acesa enquanto o destino trabalha
 * no turno e apaga devagar quando ele termina (ou depois de `MAXIMO_ACESA_MS`). As notas regravadas só pulsam.
 *
 * O evento (`comunicacao_do_vinculo`) fica no histórico dos dois lados e volta ao reconectar: cada um vale uma
 * vez (`chaveDaComunicacao`) e só os recentes (`IDADE_MAXIMA_DA_COMUNICACAO_MS`) acendem.
 */

/** Comunicação mais velha que isto é do histórico reenviado: não acende nada. */
export const IDADE_MAXIMA_DA_COMUNICACAO_MS = 10_000;
/** Quanto o pulso leva de uma ponta à outra da linha. */
export const DURACAO_DO_PULSO_MS = 1_000;
/** Quanto o anel da bolinha do destino dura. */
export const DURACAO_DO_ANEL_MS = 900;
/** Quanto a linha espera o destino começar a trabalhar; sem começar, apaga. */
export const ESPERA_PELO_TRABALHO_MS = 15_000;
/** O máximo que a linha fica acesa, mesmo com o destino ainda trabalhando. */
export const MAXIMO_ACESA_MS = 10 * 60_000;
/** Quanto a linha leva para apagar (o brilho esfria e o fluxo some aos poucos). O mesmo do CSS. */
export const DURACAO_DO_APAGAR_MS = 1_400;

/** Os dois lados recebem o mesmo evento: a chave junta as duas cópias. */
export function chaveDaComunicacao(comunicacao: ComunicacaoDoVinculo): string {
  return `${comunicacao.vinculoId}|${comunicacao.quando}|${comunicacao.natureza}`;
}

/**
 * As comunicações das conversas que ainda não foram vistas (`vistas`, que esta função completa) e que são
 * recentes em relação a `agora`. As velhas também entram em `vistas`: não voltam a ser conferidas.
 */
export function comunicacoesNovas(
  conversas: ReadonlyMap<string, EstadoDaConversa>,
  vistas: Set<string>,
  agora: number,
): ComunicacaoDoVinculo[] {
  const novas: ComunicacaoDoVinculo[] = [];
  for (const conversa of conversas.values()) {
    for (const comunicacao of conversa.comunicacoes ?? []) {
      const chave = chaveDaComunicacao(comunicacao);
      if (vistas.has(chave)) {
        continue;
      }
      vistas.add(chave);
      const quando = Date.parse(comunicacao.quando);
      if (!Number.isNaN(quando) && agora - quando <= IDADE_MAXIMA_DA_COMUNICACAO_MS) {
        novas.push(comunicacao);
      }
    }
  }
  return novas;
}

/** A linha acesa por uma mensagem: quem mandou, quem trabalha e desde quando. */
export interface LuzDoVinculo {
  deId: string;
  paraId: string;
  /** `Date.now()` de quando acendeu. */
  desde: number;
  /** O destino já foi visto trabalhando desde que acendeu. */
  destinoTrabalhou: boolean;
}

/**
 * Se a linha acesa apaga agora: passou do máximo, o destino trabalhou e parou, ou não começou a trabalhar
 * dentro de `ESPERA_PELO_TRABALHO_MS`. `trabalhando`: os Orquestradores trabalhando agora.
 */
export function luzApaga(luz: LuzDoVinculo, trabalhando: ReadonlySet<string>, agora: number): boolean {
  if (agora - luz.desde >= MAXIMO_ACESA_MS) {
    return true;
  }
  if (trabalhando.has(luz.paraId)) {
    return false;
  }
  return luz.destinoTrabalhou || agora - luz.desde >= ESPERA_PELO_TRABALHO_MS;
}

/** O que a linha de um vínculo mostra agora: o pulso (com quem o mandou) e a luz (com quem mandou). */
export interface EfeitoNaLinhaDoVinculo {
  pulso?: { chave: string; deId: string };
  luz?: { fase: "acesa" | "apagando"; deId: string };
}
