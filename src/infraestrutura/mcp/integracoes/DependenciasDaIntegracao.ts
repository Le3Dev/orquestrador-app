import type { IdDaIntegracao } from "../../../integracoes";

/** Uma ação de escrita (enviar e-mail, criar evento, abrir issue, postar...) que espera o "Confirmar" do usuário no app. */
export interface PedidoDeConfirmacao {
  readonly orquestradorId: string;
  readonly integracao: IdDaIntegracao;
  /** Frase curta do que vai acontecer, ex.: "Enviar e-mail para ana@exemplo.com". */
  readonly titulo: string;
  /** O conteúdo que será enviado/criado, em texto legível (assunto, corpo, data, repositório...). */
  readonly detalhes: string;
}

/**
 * O que os grupos de ferramentas das integrações recebem (contrato entre os
 * provedores em `src/infraestrutura/mcp/integracoes/*` e a fiação em
 * `ServidorMcpDoApp`). Cada provedor exporta uma fábrica
 * `criarGrupoDe<Provedor>(deps: DependenciasDaIntegracao): GrupoDeFerramentasMcp`.
 */
export interface DependenciasDaIntegracao {
  /** Token de acesso válido (renovado se preciso). Lança `ErroDeIntegracao` se não conectada/configurada. */
  tokenValido(id: IdDaIntegracao): Promise<string>;
  /**
   * Pede confirmação ao usuário antes de uma escrita. Resolve `true` só se ele
   * confirmar; `false` se recusar ou se o `sinal` abortar. Toda ferramenta de
   * escrita DEVE chamar isto antes de escrever e, com `false`, não escrever.
   */
  confirmarEscrita(pedido: PedidoDeConfirmacao, sinal: AbortSignal): Promise<boolean>;
  /** Injetável nos testes; padrão: o `fetch` global. */
  readonly fetch: typeof fetch;
}
