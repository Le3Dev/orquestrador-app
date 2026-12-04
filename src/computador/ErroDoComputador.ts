export type MotivoDoErroDoComputador = "desligado" | "negado_pelo_usuario" | "interrompido" | "indisponivel" | "falha";

/**
 * Falha de um comando do controle do computador. O `motivo` diz o que
 * aconteceu; a mensagem já vem pronta, em português, para o agente ler.
 */
export class ErroDoComputador extends Error {
  constructor(
    public readonly motivo: MotivoDoErroDoComputador,
    mensagem: string,
  ) {
    super(mensagem);
    this.name = "ErroDoComputador";
  }
}

export const MENSAGEM_DO_COMPUTADOR_DESLIGADO =
  "O controle do computador não está ativado para este orquestrador. Peça ao usuário para ativá-lo.";
export const MENSAGEM_DE_ACAO_NEGADA = "O usuário negou esta ação. Não tente de novo sem perguntar.";
export const MENSAGEM_DE_ACAO_INTERROMPIDA =
  "O usuário interrompeu o controle do computador (botão de emergência). Pare e pergunte o que fazer.";
export const MENSAGEM_DO_COMPUTADOR_SO_NO_DESKTOP = "O controle do computador só funciona no aplicativo desktop.";
export const MENSAGEM_DE_FALHA_DO_COMPUTADOR = "O controle do computador falhou.";

const MOTIVOS: ReadonlySet<string> = new Set<MotivoDoErroDoComputador>([
  "desligado",
  "negado_pelo_usuario",
  "interrompido",
  "indisponivel",
  "falha",
]);

export function ehMotivoDoErroDoComputador(valor: unknown): valor is MotivoDoErroDoComputador {
  return typeof valor === "string" && MOTIVOS.has(valor);
}

/** A mensagem padrão do motivo, para quando o app não mandou uma. */
export function mensagemPadraoDoMotivo(motivo: MotivoDoErroDoComputador): string {
  switch (motivo) {
    case "desligado":
      return MENSAGEM_DO_COMPUTADOR_DESLIGADO;
    case "negado_pelo_usuario":
      return MENSAGEM_DE_ACAO_NEGADA;
    case "interrompido":
      return MENSAGEM_DE_ACAO_INTERROMPIDA;
    case "indisponivel":
      return MENSAGEM_DO_COMPUTADOR_SO_NO_DESKTOP;
    case "falha":
      return MENSAGEM_DE_FALHA_DO_COMPUTADOR;
  }
}
