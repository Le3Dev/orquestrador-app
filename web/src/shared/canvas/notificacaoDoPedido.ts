import { CERCAS_DO_ORQUESTRADOR, semBlocosDoApp } from "../blocosDoApp";

/**
 * Ponte com a notificação do fim do pedido do app desktop (`window.electron.notificacoes`,
 * electron/preload.js). O app decide se mostra (só com a janela fora de foco, uma vez por
 * pedido); no navegador comum a ponte não existe e nada acontece.
 */

/** O tipo do aviso: término sem perguntas, pergunta pendente ou falha. */
export type TipoDaNotificacao = "termino" | "pergunta" | "erro";

export interface AvisoDoFimDoPedido {
  /** O id do pedido: o app nunca notifica o mesmo duas vezes. */
  chave: string;
  orquestradorId: string;
  tipo: TipoDaNotificacao;
  /** O nome do Orquestrador (o título da notificação). */
  nome: string;
  /** O começo da resposta, numa linha. */
  trecho: string;
}

export interface PonteDasNotificacoes {
  /** Resolve true se a notificação apareceu. */
  avisarFimDoPedido: (aviso: AvisoDoFimDoPedido) => Promise<boolean>;
  /** O usuário clicou numa notificação: a tela enquadra o Orquestrador. Devolve o cancelamento. */
  aoAbrirOrquestrador: (callback: (dados: { orquestradorId: string }) => void) => () => void;
}

/** A ponte das notificações, ou nulo fora do app desktop (e no app desktop antigo, que não a expõe). */
export function ponteDasNotificacoes(): PonteDasNotificacoes | null {
  if (typeof window === "undefined") {
    return null;
  }
  const ponte = (window as unknown as { electron?: { desktop?: boolean; notificacoes?: PonteDasNotificacoes } }).electron;
  return ponte?.desktop === true && ponte.notificacoes !== undefined ? ponte.notificacoes : null;
}

const TAMANHO_DO_TRECHO = 100;

type TurnoDaNotificacao = {
  resposta: string | null;
  motivoDaFalha: string | null;
  textosDoOrquestrador: readonly string[];
};

/**
 * O começo da resposta para a notificação: sem os blocos do app (```pergunta-do-app e
 * ```previa-do-app), sem cercas de código nem marcas de Markdown, numa linha de até 100
 * caracteres. Na falha, o motivo dela vem antes; sem resposta, a última fala do Orquestrador.
 */
export function trechoDaNotificacao(turno: TurnoDaNotificacao, tipo: TipoDaNotificacao): string {
  const fonte =
    (tipo === "erro" ? turno.motivoDaFalha : null) ?? turno.resposta ?? turno.textosDoOrquestrador.at(-1) ?? "";
  const linha = semBlocosDoApp(fonte, CERCAS_DO_ORQUESTRADOR, false)
    .replace(/```[^\n]*/g, " ")
    .replace(/^\s*(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return linha.length > TAMANHO_DO_TRECHO ? `${linha.slice(0, TAMANHO_DO_TRECHO - 1).trimEnd()}…` : linha;
}

/** Manda o aviso ao app desktop; fora dele não faz nada. Nunca lança: a notificação é um extra. */
export function avisarFimDoPedido(aviso: AvisoDoFimDoPedido): void {
  const ponte = ponteDasNotificacoes();
  if (ponte === null) {
    return;
  }
  const falhou = (falha: unknown) => console.error("Não foi possível notificar o fim do pedido.", falha);
  try {
    void Promise.resolve(ponte.avisarFimDoPedido(aviso)).catch(falhou);
  } catch (falha) {
    falhou(falha);
  }
}
