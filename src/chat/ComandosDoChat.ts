import { ComandoDoPrompt, comandoBloqueadoNoChatDoClaude } from "../orquestracao/ComandosDoMotor";

/** O comando do próprio chat rápido: a tela o trata (arquiva a conversa e começa outra). */
export const COMANDO_CLEAR_DO_CHAT: ComandoDoPrompt = {
  nome: "clear",
  chaveDaDescricao: "app.clear",
  descricao: "Começa uma conversa nova (arquiva a atual)",
  grupo: "app",
  acao: "app",
  disponivel: true,
};

/**
 * Os comandos de barra que rodam no chat rápido agora, a partir da lista do Claude Code: o `/clear` e só o que vai
 * cru ao CLI (`comandoBloqueadoNoChatDoClaude` falso). Os do app do Orquestrador (`/model`, `/plan`, `/btw`...), os
 * indisponíveis e os que virariam texto ficam de fora: sem as alterações autorizadas, somem skills, personalizados,
 * de plugin e o `/init`.
 */
export function comandosDoChatRapido(lista: readonly ComandoDoPrompt[], alteracoesAutorizadas: boolean): ComandoDoPrompt[] {
  const doMotor = lista.filter(
    (comando) =>
      comando.disponivel &&
      comando.grupo !== "app" &&
      comando.acao === "turno" &&
      !comandoBloqueadoNoChatDoClaude(`/${comando.nome}`, alteracoesAutorizadas),
  );
  return [COMANDO_CLEAR_DO_CHAT, ...doMotor.filter((comando) => comando.nome !== COMANDO_CLEAR_DO_CHAT.nome)];
}
