import { Request, Response, Router } from "express";

import { ErroDoCelular } from "../celular/ErroDoCelular";
import { ServicoDoCelular } from "../celular/ServicoDoCelular";
import { criarRota, responderErroGenerico } from "./respostasHttp";

interface Dependencias {
  servico: Pick<
    ServicoDoCelular,
    | "situacao"
    | "criarPareamento"
    | "consultarPareamento"
    | "confirmarPareamento"
    | "removerDispositivo"
    | "alterarPreferencias"
    | "registrarPresenca"
  >;
}

function responderErro(resposta: Response, erro: unknown): void {
  if (erro instanceof ErroDoCelular) {
    resposta.status(erro.status).json({ erro: erro.message, motivo: erro.motivo });
    return;
  }
  responderErroGenerico(resposta, erro, "[http] Erro inesperado no controle pelo celular:");
}

const rota = criarRota<{ id: string }>(responderErro);

function corpoDe(requisicao: Request<{ id: string }>): unknown {
  return requisicao.body as unknown;
}

/**
 * Controle pelo celular (ver ADR-72), para a tela do computador e o Electron:
 * - `GET    /celular`: `{ disponivel, motivoIndisponivel?, conectado, dispositivos, preferencias }`;
 * - `POST   /celular/pareamentos`: `{ pareamentoId, qrSvg, expiraEm }`;
 * - `GET    /celular/pareamentos/:id`: `{ situacao, celular?, codigoDeConferencia? }`;
 * - `POST   /celular/pareamentos/:id/confirmacao`: `{ dispositivoId }`;
 * - `DELETE /celular/dispositivos/:id`: 204 (revoga também na ponte);
 * - `PUT    /celular/preferencias` (corpo parcial): as preferências inteiras;
 * - `PUT    /celular/presenca` `{ emFoco, ociosoHaSegundos }`: 204 (só o Electron).
 * Erros: `{ erro, motivo }`; 401 `sem-licenca`; 503 `sem-servico` ou `servidor-indisponivel`.
 */
export function criarCelularRoutes({ servico }: Dependencias): Router {
  const rotas = Router();

  rotas.get(
    "/celular",
    rota(async (_requisicao, resposta) => {
      resposta.json(await servico.situacao());
    }),
  );

  rotas.post(
    "/celular/pareamentos",
    rota(async (_requisicao, resposta) => {
      resposta.status(201).json(await servico.criarPareamento());
    }),
  );

  rotas.get(
    "/celular/pareamentos/:id",
    rota(async (requisicao, resposta) => {
      resposta.set("Cache-Control", "no-store").json(await servico.consultarPareamento(requisicao.params.id));
    }),
  );

  rotas.post(
    "/celular/pareamentos/:id/confirmacao",
    rota(async (requisicao, resposta) => {
      resposta.json(await servico.confirmarPareamento(requisicao.params.id));
    }),
  );

  rotas.delete(
    "/celular/dispositivos/:id",
    rota(async (requisicao, resposta) => {
      await servico.removerDispositivo(requisicao.params.id);
      resposta.status(204).end();
    }),
  );

  rotas.put(
    "/celular/preferencias",
    rota(async (requisicao, resposta) => {
      resposta.json(await servico.alterarPreferencias(corpoDe(requisicao)));
    }),
  );

  rotas.put(
    "/celular/presenca",
    rota((requisicao, resposta) => {
      servico.registrarPresenca(corpoDe(requisicao));
      resposta.status(204).end();
    }),
  );

  return rotas;
}
