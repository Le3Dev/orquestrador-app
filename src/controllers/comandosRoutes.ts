import { Response, Router } from "express";
import { z } from "zod";

import { ErroDeOrquestracao } from "../orquestracao/ErroDeOrquestracao";
import { MODOS_DO_TURNO } from "../orquestracao/ModoDoTurno";
import { TAMANHO_MAXIMO_DA_MENSAGEM } from "../orquestracao/Orquestrador";
import { ErroDeComando, ServicoDeComandos } from "../orquestracao/ServicoDeComandos";
import { criarRota, responderErroGenerico, STATUS_DA_ORQUESTRACAO } from "./respostasHttp";

interface Dependencias {
  comandos: Pick<ServicoDeComandos, "executar" | "perguntarDeLado">;
}

const esquemaDoComando = z.object({
  texto: z
    .string({ error: "Escreva o comando." })
    .trim()
    .min(1, { error: "Escreva o comando." })
    .max(TAMANHO_MAXIMO_DA_MENSAGEM, { error: `O comando deve ter até ${TAMANHO_MAXIMO_DA_MENSAGEM} caracteres.` }),
  modo: z.enum(MODOS_DO_TURNO, { error: "Modo do pedido inválido." }).default("execucao"),
});

const esquemaDaPerguntaDeLado = z.object({
  pergunta: z
    .string({ error: "Escreva a pergunta." })
    .trim()
    .min(1, { error: "Escreva a pergunta." })
    .max(TAMANHO_MAXIMO_DA_MENSAGEM, { error: `A pergunta deve ter até ${TAMANHO_MAXIMO_DA_MENSAGEM} caracteres.` }),
});

function responderErro(resposta: Response, erro: unknown): void {
  if (erro instanceof ErroDeComando) {
    resposta.status(erro.status).json({ erro: erro.message, motivo: erro.motivo, codigo: erro.codigo });
    return;
  }
  if (erro instanceof ErroDeOrquestracao) {
    resposta.status(STATUS_DA_ORQUESTRACAO[erro.motivo]).json({ erro: erro.message, motivo: erro.message });
    return;
  }
  responderErroGenerico(resposta, erro, "[http] Erro inesperado nos comandos de barra:");
}

const rota = criarRota(responderErro);

/**
 * Os comandos de barra do prompt do Orquestrador (a lista fica em
 * `GET /orquestradores/:id/comandos`, nas rotas dos Orquestradores).
 *
 * - `POST /orquestradores/:id/comando` `{ texto, modo? }`: 202 `{ aceito: true,
 *   turnoId }`; 400 `{ erro, motivo, codigo }` para comando do app, `/btw`,
 *   bloqueado ou desconhecido; 409 com o Orquestrador ocupado (turno em
 *   andamento, pausado ou com retomada marcada: comandos não entram na fila).
 * - `POST /orquestradores/:id/btw` `{ pergunta }`: 202 `{ btwId }`; a resposta
 *   chega pelo evento SSE `btw` (`btw_parcial`, `btw_concluido`, `btw_falhou`).
 *   409 sem conversa começada ou com perguntas demais ao mesmo tempo.
 */
export function criarComandosRoutes({ comandos }: Dependencias): Router {
  const rotas = Router();

  rotas.post(
    "/orquestradores/:id/comando",
    rota(async (requisicao, resposta) => {
      const { texto, modo } = esquemaDoComando.parse(requisicao.body ?? {});
      const enviada = await comandos.executar(requisicao.params.id, texto, modo);
      resposta.status(202).json({ aceito: true, turnoId: enviada.turnoId });
    }),
  );

  rotas.post(
    "/orquestradores/:id/btw",
    rota((requisicao, resposta) => {
      const { pergunta } = esquemaDaPerguntaDeLado.parse(requisicao.body ?? {});
      const { btwId } = comandos.perguntarDeLado(requisicao.params.id, pergunta);
      resposta.status(202).json({ btwId });
    }),
  );

  return rotas;
}
