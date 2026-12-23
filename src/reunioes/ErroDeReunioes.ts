export type MotivoDoErroDeReunioes = "dados_invalidos" | "nao_encontrada" | "situacao_invalida" | "falha_do_motor";

/** Erro do contexto de reuniões; a mensagem já vem pronta para a pessoa ler. */
export class ErroDeReunioes extends Error {
  constructor(
    readonly motivo: MotivoDoErroDeReunioes,
    mensagem: string,
  ) {
    super(mensagem);
    this.name = "ErroDeReunioes";
  }
}
