import { Response, Router } from "express";

import { CatalogoDeMotores } from "../infraestrutura/motores/CatalogoDeMotores";
import { criarRota, responderErroGenerico } from "./respostasHttp";

interface Dependencias {
  catalogo: Pick<CatalogoDeMotores, "listar" | "testar">;
}

function responderErro(resposta: Response, erro: unknown): void {
  responderErroGenerico(resposta, erro, "[http] Erro inesperado nos motores:");
}

const rota = criarRota<{ motor: string }>(responderErro);

/**
 * Os motores (os embutidos — Claude Code, Codex, GitHub Copilot CLI e Antigravity
 * CLI — e os agentes ACP cadastrados) e o estado de cada um nesta máquina,
 * para a tela de configuração e a de "Agentes de IA".
 *
 * `GET /motores` devolve uma lista com um item por motor (`SituacaoDoMotor`):
 * `{ motor, rotulo, nomeCurto, tipo, instalado, versao, caminho, logado,
 * mensagem, comandoDeLogin, aceitaModelosClaude }`, os embutidos primeiro, na
 * ordem, e depois os cadastrados, por nome. `logado` é `null` quando não dá
 * para saber sem gastar cota e `mensagem` diz ao usuário o que fazer
 * (instalar, entrar) ou é `null` com tudo certo. `?atualizar=1` ignora a
 * resposta guardada (o usuário acabou de instalar ou entrar).
 *
 * `POST /motores/:motor/testar` consulta só esse motor, agora (sem a resposta
 * guardada) e sem gastar cota; 404 se o motor não existe.
 */
export function criarMotoresRoutes({ catalogo }: Dependencias): Router {
  const rotas = Router();

  rotas.get(
    "/motores",
    rota(async (requisicao, resposta) => {
      const atualizar = requisicao.query["atualizar"];
      const situacoes = await catalogo.listar(atualizar === "1" || atualizar === "true");
      resposta.json(situacoes);
    }),
  );

  rotas.post(
    "/motores/:motor/testar",
    rota(async (requisicao, resposta) => {
      const { motor } = requisicao.params;
      const situacao = await catalogo.testar(motor);
      if (situacao === null) {
        resposta.status(404).json({ erro: `Motor não encontrado: ${motor}.` });
        return;
      }
      resposta.json(situacao);
    }),
  );

  return rotas;
}
