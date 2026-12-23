/** O que o redator recebe: a transcrição da reunião e a instrução fixa (prompt de sistema). */
export interface PedidoAoRedator {
  readonly transcricao: string;
  readonly instrucoes: string;
}

export type ResultadoDoRedator =
  /** `texto` é a resposta crua do modelo (o JSON da ata, talvez com envoltório). */
  | { sucesso: true; texto: string }
  /** `motivo` já vem pronto para a pessoa ler. */
  | { sucesso: false; motivo: string };

/**
 * Porta: uma chamada única a um modelo, sem ferramentas, que redige a ata a
 * partir da transcrição. Com o sinal abortado, encerra e resolve sem sucesso.
 */
export interface RedatorDaAta {
  redigir(pedido: PedidoAoRedator, sinal: AbortSignal): Promise<ResultadoDoRedator>;
}

/** Porta: grava a ata legível (Markdown) numa pasta da pessoa e devolve o caminho completo. */
export interface GuardaDeAtas {
  salvar(nomeDoArquivo: string, conteudo: string): Promise<string>;
}
