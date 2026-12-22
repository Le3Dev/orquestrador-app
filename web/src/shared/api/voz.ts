import { requisitar } from "./cliente";

/** Os ajustes do comando por voz, guardados no servidor. `orquestradorId`: o Orquestrador que atende a voz (null até o primeiro pedido). */
export interface ConfiguracaoDaVoz {
  respostaFalada: boolean;
  modelo: string;
  orquestradorId: string | null;
}

/** O que dá para mudar nos ajustes do comando por voz. */
export type AlteracaoDaVoz = Partial<Pick<ConfiguracaoDaVoz, "respostaFalada" | "modelo">>;

/**
 * O comando por voz no servidor. Os erros chegam como `ErroDaApi` (ex.: 409
 * `ocupado` quando a voz ainda atende um pedido; 400 `texto-vazio`).
 */
export const apiDaVoz = {
  /** Manda o texto falado; devolve o Orquestrador que atende (para acompanhar pelos eventos). */
  enviarPedido: (texto: string) =>
    requisitar<{ orquestradorId: string }>("/voz/pedido", { method: "POST", body: JSON.stringify({ texto }) }),

  lerConfiguracao: () => requisitar<ConfiguracaoDaVoz>("/voz/configuracao"),

  salvarConfiguracao: (alteracao: AlteracaoDaVoz) =>
    requisitar<ConfiguracaoDaVoz>("/voz/configuracao", { method: "PUT", body: JSON.stringify(alteracao) }),
};
