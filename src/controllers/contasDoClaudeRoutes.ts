import { Request, Response, Router } from "express";

import { ErroDeContaDoClaude } from "../contas-do-claude/ErroDeContaDoClaude";
import { ServicoDeContasDoClaude } from "../contas-do-claude/ServicoDeContasDoClaude";
import { criarRota, responderErroGenerico } from "./respostasHttp";

interface Dependencias {
  servico: Pick<ServicoDeContasDoClaude, "contaDe" | "listar" | "entrar" | "sair">;
}

function responderErro(resposta: Response, erro: unknown): void {
  if (erro instanceof ErroDeContaDoClaude) {
    resposta.status(erro.motivo === "invalida" ? 400 : 502).json({ erro: erro.message });
    return;
  }
  responderErroGenerico(resposta, erro, "[http] Erro inesperado nas contas do Claude:");
}

const rota = criarRota<{ conta: string }>(responderErro);

/**
 * Contas do Claude (principal e secundária):
 * - `GET  /contas-do-claude`: a situação das duas (conectada, e-mail, plano, esgotada até);
 * - `POST /contas-do-claude/:conta/entrar`: abre o login da assinatura (`claude auth login --claudeai`);
 *   responde 202 assim que o login foi disparado — a tela consulta a lista até a conta ficar conectada;
 * - `POST /contas-do-claude/:conta/sair`: `claude auth logout` da conta.
 */
export function criarContasDoClaudeRoutes({ servico }: Dependencias): Router {
  const rotas = Router();

  rotas.get(
    "/contas-do-claude",
    rota(async (_requisicao: Request<{ conta: string }>, resposta) => {
      resposta.json({ contas: await servico.listar() });
    }),
  );

  rotas.post(
    "/contas-do-claude/:conta/entrar",
    rota(async (requisicao, resposta) => {
      const conta = servico.contaDe(requisicao.params.conta);
      await servico.entrar(conta);
      resposta.status(202).json({ conta, iniciado: true });
    }),
  );

  rotas.post(
    "/contas-do-claude/:conta/sair",
    rota(async (requisicao, resposta) => {
      const conta = servico.contaDe(requisicao.params.conta);
      resposta.json({ conta: await servico.sair(conta) });
    }),
  );

  return rotas;
}
