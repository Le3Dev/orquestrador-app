import { Request, Response, Router } from "express";

import { ErroDaEquipe } from "../equipes/Equipe";
import { ServicoDaEquipe } from "../equipes/ServicoDaEquipe";
import { criarRota, responderErroGenerico } from "./respostasHttp";

interface Dependencias {
  servico: Pick<ServicoDaEquipe, "situacao" | "minhaEquipe" | "consumo" | "faturas" | "vincular" | "desvincular" | "alterarAssentosContratados">;
}

function responderErro(resposta: Response, erro: unknown): void {
  if (erro instanceof ErroDaEquipe) {
    resposta.status(erro.status).json({ erro: erro.message, motivo: erro.motivo });
    return;
  }
  responderErroGenerico(resposta, erro, "[http] Erro inesperado na equipe:");
}

const rota = criarRota<{ id: string }>(responderErro);

function corpoDe(requisicao: Request<{ id: string }>): Record<string, unknown> {
  const corpo: unknown = requisicao.body;
  return typeof corpo === "object" && corpo !== null ? (corpo as Record<string, unknown>) : {};
}

/**
 * Minha equipe (venda por assentos), repassando ao serviço de licenças com o token da licença:
 * - `GET  /equipe/situacao`: `{ ehGestor, equipe: { id, nome } | null }`, do token, sem rede;
 * - `GET  /equipe`: `{ equipe, assentos }`;
 * - `GET  /equipe/consumo?mes=AAAA-MM`: `{ mes, pessoas: [{ email, assentoId, dias }] }` (400 `mes-invalido`);
 * - `GET  /equipe/faturas`: `{ faturas }` (502 `stripe-indisponivel` repassado);
 * - `POST /equipe/assentos/:id/vincular` `{ email }` → `{ assento }`;
 * - `POST /equipe/assentos/:id/desvincular` → `{ assento }`;
 * - `PUT  /equipe/assentos-contratados` `{ quantidade }` → `{ equipe }`.
 * Erros: `{ erro, motivo }` com o status do servidor; 401 `sem-licenca`; 503 `servidor-indisponivel`.
 */
export function criarEquipeRoutes({ servico }: Dependencias): Router {
  const rotas = Router();

  rotas.get(
    "/equipe/situacao",
    rota((_requisicao, resposta) => {
      resposta.json(servico.situacao());
    }),
  );

  rotas.get(
    "/equipe",
    rota(async (_requisicao, resposta) => {
      resposta.json(await servico.minhaEquipe());
    }),
  );

  rotas.get(
    "/equipe/consumo",
    rota(async (requisicao, resposta) => {
      const mes: unknown = requisicao.query.mes;
      resposta.json(await servico.consumo(mes === undefined || mes === "" ? undefined : mes));
    }),
  );

  rotas.get(
    "/equipe/faturas",
    rota(async (_requisicao, resposta) => {
      resposta.json(await servico.faturas());
    }),
  );

  rotas.post(
    "/equipe/assentos/:id/vincular",
    rota(async (requisicao, resposta) => {
      resposta.json({ assento: await servico.vincular(requisicao.params.id, corpoDe(requisicao).email) });
    }),
  );

  rotas.post(
    "/equipe/assentos/:id/desvincular",
    rota(async (requisicao, resposta) => {
      resposta.json({ assento: await servico.desvincular(requisicao.params.id) });
    }),
  );

  rotas.put(
    "/equipe/assentos-contratados",
    rota(async (requisicao, resposta) => {
      resposta.json({ equipe: await servico.alterarAssentosContratados(corpoDe(requisicao).quantidade) });
    }),
  );

  return rotas;
}
