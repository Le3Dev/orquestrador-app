export type MotivoDoErroDeAgente = "dados_invalidos" | "nao_encontrado" | "nome_repetido" | "em_uso";

/**
 * Violação de uma regra dos agentes cadastrados. O `motivo` é o que a camada
 * HTTP usa para escolher o status da resposta; a mensagem já vem pronta para o
 * usuário.
 */
export class ErroDeAgente extends Error {
  constructor(
    public readonly motivo: MotivoDoErroDeAgente,
    mensagem: string,
  ) {
    super(mensagem);
    this.name = "ErroDeAgente";
  }
}
