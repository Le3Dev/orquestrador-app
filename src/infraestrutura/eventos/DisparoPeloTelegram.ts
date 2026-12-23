import { EventoExterno } from "../../rotinas/EventoExterno";
import { DisparoPorEvento, ServicoDeRotinas } from "../../rotinas/ServicoDeRotinas";
import type { InterceptadorDeMensagens } from "../../telegram/ServicoDoTelegram";

export interface DependenciasDoDisparoPeloTelegram {
  servico: Pick<ServicoDeRotinas, "receberEvento">;
  /** Padrão: o relógio do sistema. */
  agora?: (() => Date) | undefined;
}

/** A resposta no Telegram, em linguagem simples, para cada automação que a mensagem acordou. */
export function respostaDosDisparos(disparos: readonly DisparoPorEvento[]): string {
  return disparos
    .map((disparo) =>
      disparo.comecou
        ? `Começando a automação '${disparo.rotinaNome}'…`
        : `A automação '${disparo.rotinaNome}' não começou agora: ${disparo.motivo ?? "motivo desconhecido."}`,
    )
    .join("\n");
}

/**
 * Camada entre o Telegram e as Rotinas (gatilho "eu mandar uma mensagem no
 * Telegram com a palavra…"): cada mensagem de texto da pessoa vira um evento
 * na hora, sem esperar a consulta de 2 minutos. Se alguma automação ativa tem
 * a palavra-chave, ela começa e a mensagem não vira pedido ao Assistente.
 */
export function criarDisparoPeloTelegram(dependencias: DependenciasDoDisparoPeloTelegram): InterceptadorDeMensagens {
  const agora = dependencias.agora ?? (() => new Date());
  return async (mensagem) => {
    const evento = EventoExterno.criar({
      fonte: "telegram",
      tipo: "mensagem",
      id: mensagem.id,
      titulo: null,
      texto: mensagem.texto,
      autor: mensagem.autor,
      url: null,
      ocorridoEm: agora().toISOString(),
      repositorio: null,
      canal: null,
    });
    const disparos = await dependencias.servico.receberEvento(evento);
    return disparos.length === 0 ? null : respostaDosDisparos(disparos);
  };
}
