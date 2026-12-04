/**
 * Falha de uma operação sobre as contas do Claude. A mensagem já vem pronta
 * para o usuário ler; `motivo` escolhe o status HTTP (`invalida`: 400; `falhou`: 502).
 */
export class ErroDeContaDoClaude extends Error {
  constructor(
    public readonly motivo: "invalida" | "falhou",
    mensagem: string,
  ) {
    super(mensagem);
    this.name = "ErroDeContaDoClaude";
  }
}
