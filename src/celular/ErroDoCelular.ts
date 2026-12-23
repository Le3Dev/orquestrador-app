/**
 * Erro do controle pelo celular, já com o status HTTP da rota local, o `motivo`
 * curto (contrato com a tela) e a mensagem em pt-BR para mostrar ao usuário.
 */
export class ErroDoCelular extends Error {
  constructor(
    public readonly status: number,
    public readonly motivo: string,
    mensagem: string,
  ) {
    super(mensagem);
    this.name = "ErroDoCelular";
  }
}

export const MENSAGEM_SEM_LICENCA = "Ative a licença do app para controlar o computador pelo celular.";
export const MENSAGEM_SEM_SERVICO =
  "O controle pelo celular precisa do serviço de licenças, que não está configurado nesta instalação.";
export const MENSAGEM_SERVIDOR_INDISPONIVEL =
  "Não foi possível falar com o serviço de licenças. Verifique a conexão e tente de novo.";
