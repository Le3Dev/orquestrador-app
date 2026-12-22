import { Request, Response, Router } from "express";

import { ErroDeOrquestracao } from "../orquestracao/ErroDeOrquestracao";
import { ErroDeComandoPorVoz } from "../voz/ErroDeComandoPorVoz";
import { ServicoDeComandoPorVoz } from "../voz/ServicoDeComandoPorVoz";
import { criarRota, responderErroGenerico, STATUS_DA_ORQUESTRACAO } from "./respostasHttp";

interface Dependencias {
  servico: Pick<ServicoDeComandoPorVoz, "enviarPedido" | "configuracao" | "alterarConfiguracao">;
}

const STATUS_DA_VOZ = { "texto-vazio": 400, "dados-invalidos": 400, ocupado: 409 } as const;

function responderErro(resposta: Response, erro: unknown): void {
  if (erro instanceof ErroDeComandoPorVoz) {
    resposta.status(STATUS_DA_VOZ[erro.motivo]).json({ erro: erro.message, motivo: erro.motivo });
    return;
  }
  if (erro instanceof ErroDeOrquestracao) {
    resposta.status(STATUS_DA_ORQUESTRACAO[erro.motivo]).json({ erro: erro.message, motivo: erro.motivo });
    return;
  }
  responderErroGenerico(resposta, erro, "[http] Erro inesperado no comando por voz:");
}

const rota = criarRota<Record<string, never>>(responderErro);

function corpoDe(requisicao: Request<Record<string, never>>): Record<string, unknown> {
  const corpo: unknown = requisicao.body;
  return corpo !== null && typeof corpo === "object" ? (corpo as Record<string, unknown>) : {};
}

/**
 * Comando por voz (painel do atalho global):
 * - `POST /voz/pedido` `{ texto }`: manda ao "Assistente do computador" (criado na 1ª vez) → `{ orquestradorId }`;
 *   400 `texto-vazio`, 409 `ocupado` com um pedido em andamento;
 * - `GET /voz/configuracao` → `{ respostaFalada, modelo, orquestradorId }`;
 * - `PUT /voz/configuracao` `{ respostaFalada?, modelo? }` → o mesmo formato.
 * Os eventos do turno vêm do canal de eventos dos Orquestradores.
 */
export function criarVozRoutes({ servico }: Dependencias): Router {
  const rotas = Router();

  rotas.post(
    "/voz/pedido",
    rota(async (requisicao, resposta) => {
      const texto = corpoDe(requisicao).texto;
      resposta.json(await servico.enviarPedido(typeof texto === "string" ? texto : ""));
    }),
  );

  rotas.get(
    "/voz/configuracao",
    rota(async (_requisicao, resposta) => {
      resposta.json(servico.configuracao());
    }),
  );

  rotas.put(
    "/voz/configuracao",
    rota(async (requisicao, resposta) => {
      const { respostaFalada, modelo } = corpoDe(requisicao);
      resposta.json(
        await servico.alterarConfiguracao({
          ...(respostaFalada !== undefined ? { respostaFalada: respostaFalada as boolean } : {}),
          ...(modelo !== undefined ? { modelo: modelo as string } : {}),
        }),
      );
    }),
  );

  return rotas;
}
