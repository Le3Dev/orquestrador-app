/**
 * Porta: o canal pelo qual o app fala com o celular da pessoa. Hoje é o
 * Telegram (`ServicoDoTelegram`); quem só precisa "avisar no celular" (rotinas,
 * resumo de reunião) depende desta porta, e não do Telegram, para o canal
 * poder ser trocado no futuro (WhatsApp, e-mail...) sem mexer nesses contextos.
 */
export interface CanalDoCelular {
  /** Nome do canal para mostrar à pessoa ("Telegram"). */
  readonly nome: string;
  /** Há uma conversa vinculada para onde mandar. */
  estaConectado(): boolean;
  /**
   * Manda um texto (dividido se for longo) e, se informado, um arquivo do
   * computador. Lança `ErroDoTelegram` com a mensagem para a pessoa se não
   * estiver conectado ou se o envio falhar.
   */
  enviarAoCelular(texto: string, caminhoDoArquivo?: string): Promise<void>;
}
