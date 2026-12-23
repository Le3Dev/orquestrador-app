/**
 * Núcleo das Integrações (GitHub, Gmail, Google Agenda, Slack, Notion).
 *
 * API para as ferramentas MCP e para a fiação nos agentes (só no backend; nada
 * aqui devolve token para a tela):
 *
 *   registrarServicoDeIntegracoes(servico)           // chamado uma vez no root.ts
 *   integracoesLigadas(orquestradorId): IdDaIntegracao[]
 *       Integrações conectadas E ligadas a esse Orquestrador (ligação por Orquestrador).
 *   tokenValido(id: IdDaIntegracao): Promise<string>
 *       Access token vigente; renova sozinho (refresh_token) perto de expirar.
 *       Lança ErroDeIntegracao("nao_conectada" | "nao_configurada") com mensagem em português.
 *
 * Variáveis de ambiente: INTEGRACAO_{GITHUB,GOOGLE,SLACK,NOTION}_CLIENT_ID e
 * _CLIENT_SECRET (Google vale para Gmail e Agenda); ORQUESTRADOR_CHAVE_DO_COFRE
 * (64 hex, vinda do Electron via safeStorage); INTEGRACAO_REDIRECT_POPUP (opcional).
 */
import { ServicoDeIntegracoes } from "./servico";
import { IdDaIntegracao } from "./tipos";

export { CATALOGO, definicaoDe } from "./catalogo";
export { CofreDeTokens } from "./cofre";
export { RepositorioDeIntegracoes } from "./repositorio";
export { ServicoDeIntegracoes } from "./servico";
export { abrirNoNavegadorDoSistema } from "./abrirNavegador";
export * from "./tipos";
export * from "./confirmacoes";
export * from "./PermissaoDoApp";

let servicoAtual: ServicoDeIntegracoes | null = null;

export function registrarServicoDeIntegracoes(servico: ServicoDeIntegracoes | null): void {
  servicoAtual = servico;
}

export function integracoesLigadas(orquestradorId: string): IdDaIntegracao[] {
  return servicoAtual?.integracoesLigadas(orquestradorId) ?? [];
}

/** Integrações conectadas ainda não liberadas a este Orquestrador (o que ele pode pedir). */
export function integracoesParaPedir(orquestradorId: string): { id: IdDaIntegracao; nome: string }[] {
  return servicoAtual?.integracoesParaPedir(orquestradorId) ?? [];
}

/** Libera a integração ao Orquestrador (acesso permanente). Lança `ErroDeIntegracao` se não estiver conectada. */
export async function liberarIntegracao(id: IdDaIntegracao, orquestradorId: string): Promise<void> {
  if (servicoAtual === null) {
    throw new Error("As integrações ainda não foram iniciadas.");
  }
  await servicoAtual.ligar(id, orquestradorId, true);
}

/** O orquestrador foi apagado: tira-o de todas as integrações. */
export async function esquecerOrquestrador(orquestradorId: string): Promise<void> {
  await servicoAtual?.esquecerOrquestrador(orquestradorId);
}

export async function tokenValido(idIntegracao: IdDaIntegracao): Promise<string> {
  if (servicoAtual === null) {
    throw new Error("As integrações ainda não foram iniciadas.");
  }
  return servicoAtual.tokenValido(idIntegracao);
}
