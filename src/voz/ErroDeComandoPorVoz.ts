export type MotivoDoErroDeVoz = "texto-vazio" | "ocupado" | "dados-invalidos";

/** Regra do comando por voz violada; a mensagem já vem pronta para o usuário ler. */
export class ErroDeComandoPorVoz extends Error {
  constructor(
    public readonly motivo: MotivoDoErroDeVoz,
    mensagem: string,
  ) {
    super(mensagem);
    this.name = "ErroDeComandoPorVoz";
  }
}
