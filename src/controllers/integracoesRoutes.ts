import { Response, Router } from "express";
import { z } from "zod";

import { ErroDeIntegracao, ehIdDeIntegracao, IdDaIntegracao, MotivoDoErroDeIntegracao } from "../integracoes/tipos";
import { ServicoDeConfirmacoes } from "../integracoes/confirmacoes";
import { ServicoDeIntegracoes } from "../integracoes/servico";
import { criarRota, responderErroGenerico } from "./respostasHttp";

interface Dependencias {
  servico: ServicoDeIntegracoes;
  confirmacoes?: ServicoDeConfirmacoes;
}

const esquemaDaResposta = z.object(
  { aprovar: z.boolean({ error: "Informe se aprova a ação." }) },
  { error: "Envie a resposta." },
);

const STATUS_POR_MOTIVO: Readonly<Record<MotivoDoErroDeIntegracao, number>> = {
  dados_invalidos: 400,
  nao_encontrada: 404,
  nao_configurada: 409,
  nao_conectada: 409,
  falha_oauth: 502,
  licenca_invalida: 403,
};

function responderErro(resposta: Response, erro: unknown): void {
  if (erro instanceof ErroDeIntegracao) {
    resposta.status(STATUS_POR_MOTIVO[erro.motivo]).json({ erro: erro.message });
    return;
  }
  responderErroGenerico(resposta, erro, "[http] Erro inesperado:");
}

const rota = criarRota<{ id: string }>(responderErro);

const esquemaDaLigacao = z.object(
  {
    orquestradorId: z.string({ error: "Informe o orquestrador." }).min(1, { error: "Informe o orquestrador." }),
    ligada: z.boolean({ error: "Informe se a integração fica ligada." }),
  },
  { error: "Envie a ligação." },
);

const esquemaDoRetorno = z.object(
  { urlDeRetorno: z.string({ error: "Informe a URL de retorno." }).min(1, { error: "Informe a URL de retorno." }) },
  { error: "Envie a URL de retorno." },
);

function idDe(texto: string): IdDaIntegracao {
  if (!ehIdDeIntegracao(texto)) {
    throw new ErroDeIntegracao("nao_encontrada", "Integração não encontrada.");
  }
  return texto;
}

/** Integrações: estado, conexão OAuth, teste e ligação por orquestrador. Nenhuma resposta traz token. */
export function criarIntegracoesRoutes({ servico, confirmacoes }: Dependencias): Router {
  const rotas = Router();

  rotas.get("/integracoes", rota(async (_req, resposta) => void resposta.json({ integracoes: await servico.listarAtualizado() })));

  // Retorno do OAuth do popup, caso a janela chegue a carregá-lo (o app normalmente o intercepta antes).
  rotas.get(
    "/integracoes/retorno",
    rota(async (requisicao, resposta) => {
      try {
        await servico.concluir(`http://127.0.0.1${requisicao.originalUrl}`);
        resposta.type("html").send("<p>Pronto, pode voltar ao app.</p>");
      } catch (erro) {
        resposta.status(400).type("html").send("<p>Não foi possível conectar.</p>");
        if (!(erro instanceof ErroDeIntegracao)) throw erro;
      }
    }),
  );

  rotas.post(
    "/integracoes/:id/conectar",
    rota(async (requisicao, resposta) => {
      const resultado = await servico.iniciarConexao(idDe(requisicao.params.id));
      resposta.json(resultado);
    }),
  );

  rotas.post(
    "/integracoes/:id/concluir",
    rota(async (requisicao, resposta) => {
      idDe(requisicao.params.id);
      const { urlDeRetorno } = esquemaDoRetorno.parse(requisicao.body);
      resposta.json({ integracao: await servico.concluir(urlDeRetorno) });
    }),
  );

  rotas.post(
    "/integracoes/:id/cancelar",
    rota((requisicao, resposta) => {
      resposta.json({ integracao: servico.cancelarConexao(idDe(requisicao.params.id)) });
    }),
  );

  rotas.post(
    "/integracoes/:id/desconectar",
    rota(async (requisicao, resposta) => {
      resposta.json({ integracao: await servico.desconectar(idDe(requisicao.params.id)) });
    }),
  );

  rotas.post(
    "/integracoes/:id/testar",
    rota(async (requisicao, resposta) => {
      const { conta } = await servico.testar(idDe(requisicao.params.id));
      resposta.json({ ok: true, conta });
    }),
  );

  rotas.put(
    "/integracoes/:id/orquestradores",
    rota(async (requisicao, resposta) => {
      const { orquestradorId, ligada } = esquemaDaLigacao.parse(requisicao.body);
      resposta.json({ integracao: await servico.ligar(idDe(requisicao.params.id), orquestradorId, ligada) });
    }),
  );

  // Confirmação de escrita: o agente espera o usuário aprovar ou recusar na tela.
  rotas.get(
    "/integracoes/confirmacoes",
    rota((requisicao, resposta) => {
      const orquestradorId = requisicao.query.orquestradorId;
      if (typeof orquestradorId !== "string" || orquestradorId === "") {
        throw new ErroDeIntegracao("dados_invalidos", "Informe o orquestrador.");
      }
      resposta.json({ confirmacoes: confirmacoes?.pendentes(orquestradorId) ?? [] });
    }),
  );

  rotas.post(
    "/integracoes/confirmacoes/:id",
    rota((requisicao, resposta) => {
      const { aprovar } = esquemaDaResposta.parse(requisicao.body);
      if (confirmacoes?.responder(requisicao.params.id, aprovar) !== true) {
        throw new ErroDeIntegracao("nao_encontrada", "Confirmação não encontrada: ela já foi respondida ou expirou.");
      }
      resposta.json({ ok: true, aprovada: aprovar });
    }),
  );

  return rotas;
}
