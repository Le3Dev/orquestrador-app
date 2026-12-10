import { ServicoDeConfirmacoes, AvisadorDeEventos } from "../integracoes/confirmacoes";
import { tokenValido } from "../integracoes";
import { registrarGruposDasIntegracoes, RegistroDosGrupos } from "./mcp/integracoes/registro";

export interface MontagemDasIntegracoes {
  confirmacoes: ServicoDeConfirmacoes;
}

export interface OpcoesDaMontagemDasIntegracoes {
  /** O servidor MCP do app (o mesmo do navegador): recebe um grupo de ferramentas por integração. */
  servidorMcp: RegistroDosGrupos;
  /** O canal SSE dos orquestradores. */
  avisador: AvisadorDeEventos;
  fetch?: typeof fetch;
}

/**
 * Composição das ferramentas das integrações (Gmail, Agenda, GitHub, Slack,
 * Notion): o serviço de confirmação de escrita e um grupo MCP por integração.
 * O turno liga cada grupo só para os orquestradores com a integração ligada
 * (`FERRAMENTAS_DO_APP_NO_TURNO`).
 */
export function montarIntegracoes(opcoes: OpcoesDaMontagemDasIntegracoes): MontagemDasIntegracoes {
  const confirmacoes = new ServicoDeConfirmacoes({ avisador: opcoes.avisador });
  registrarGruposDasIntegracoes(opcoes.servidorMcp, {
    tokenValido,
    confirmarEscrita: (pedido, sinal) => confirmacoes.confirmarEscrita(pedido, sinal),
    fetch: opcoes.fetch ?? ((entrada, init) => fetch(entrada, init)),
  });
  return { confirmacoes };
}
