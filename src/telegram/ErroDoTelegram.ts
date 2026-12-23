export type MotivoDoErroDoTelegram =
  | "dados_invalidos"
  | "token_recusado"
  | "nao_conectado"
  | "nao_encontrado"
  | "sem_conexao";

/** Erro dos casos de uso do Telegram, com a mensagem já pronta para a pessoa (sem jargão). */
export class ErroDoTelegram extends Error {
  constructor(
    readonly motivo: MotivoDoErroDoTelegram,
    mensagem: string,
  ) {
    super(mensagem);
    this.name = "ErroDoTelegram";
  }
}
