import { Response, Router } from "express";
import { z } from "zod";

import { ErroDoTelegram, MotivoDoErroDoTelegram } from "../telegram/ErroDoTelegram";
import { FilaDeTranscricoes } from "../telegram/FilaDeTranscricoes";
import { ServicoDoTelegram } from "../telegram/ServicoDoTelegram";
import { criarRota, responderErroGenerico } from "./respostasHttp";

const STATUS_DO_TELEGRAM: Readonly<Record<MotivoDoErroDoTelegram, number>> = {
  dados_invalidos: 400,
  token_recusado: 400,
  nao_conectado: 409,
  nao_encontrado: 404,
  sem_conexao: 502,
};

const esquemaDoToken = z.object({
  token: z.string({ error: "Cole o token do bot." }).min(1, "Cole o token do bot.").max(200, "Token longo demais."),
});

const esquemaDoEnvio = z.object({
  texto: z.string().max(20_000, "A mensagem pode ter até 20.000 caracteres.").default(""),
  caminhoDoArquivo: z.string().max(4_000).optional(),
});

const esquemaDaTranscricao = z.union([
  z.object({ texto: z.string().max(20_000) }),
  z.object({ erro: z.string().max(2_000) }),
]);

interface Dependencias {
  servico: ServicoDoTelegram;
  transcricoes: FilaDeTranscricoes;
}

function responderErro(resposta: Response, erro: unknown): void {
  if (erro instanceof ErroDoTelegram) {
    resposta.status(STATUS_DO_TELEGRAM[erro.motivo]).json({ erro: erro.message });
    return;
  }
  responderErroGenerico(resposta, erro, "[telegram] Erro inesperado:");
}

const rota = criarRota(responderErro);

/**
 * Rotas do Telegram (montar em `/api`):
 * - `GET /telegram`: estado da conexão (nunca o token).
 * - `POST /telegram/token` `{ token }`: valida no Telegram, guarda cifrado e gera o código de pareamento.
 * - `POST /telegram/codigo`: novo código de pareamento.
 * - `POST /telegram/desconectar`: apaga o token e o vínculo.
 * - `POST /telegram/enviar` `{ texto, caminhoDoArquivo? }`: manda à conversa vinculada.
 * - `GET /telegram/transcricoes`: áudios que esperam a tela transcrever.
 * - `GET /telegram/transcricoes/:id/audio`: o áudio (OGG/Opus, em geral).
 * - `POST /telegram/transcricoes/:id` `{ texto } | { erro }`: o resultado da transcrição.
 */
export function criarTelegramRoutes({ servico, transcricoes }: Dependencias): Router {
  const rotas = Router();

  rotas.get(
    "/telegram",
    rota((_requisicao, resposta) => {
      resposta.json(servico.estado());
    }),
  );

  rotas.post(
    "/telegram/token",
    rota(async (requisicao, resposta) => {
      const { token } = esquemaDoToken.parse(requisicao.body ?? {});
      resposta.json(await servico.salvarToken(token));
    }),
  );

  rotas.post(
    "/telegram/codigo",
    rota(async (_requisicao, resposta) => {
      resposta.json(await servico.gerarNovoCodigo());
    }),
  );

  rotas.post(
    "/telegram/desconectar",
    rota(async (_requisicao, resposta) => {
      await servico.desconectar();
      resposta.status(204).end();
    }),
  );

  rotas.post(
    "/telegram/enviar",
    rota(async (requisicao, resposta) => {
      const { texto, caminhoDoArquivo } = esquemaDoEnvio.parse(requisicao.body ?? {});
      await servico.enviarAoTelegram(texto, caminhoDoArquivo);
      resposta.status(204).end();
    }),
  );

  rotas.get(
    "/telegram/transcricoes",
    rota((_requisicao, resposta) => {
      resposta.json({ pendentes: transcricoes.pendentes() });
    }),
  );

  rotas.get(
    "/telegram/transcricoes/:id/audio",
    rota((requisicao, resposta) => {
      const audio = transcricoes.audio(requisicao.params.id);
      if (audio === null) {
        throw new ErroDoTelegram("nao_encontrado", "Esse áudio não espera mais transcrição.");
      }
      resposta.setHeader("Content-Type", audio.tipoDeMidia);
      resposta.setHeader("Cache-Control", "no-store");
      resposta.send(Buffer.from(audio.conteudo));
    }),
  );

  rotas.post(
    "/telegram/transcricoes/:id",
    rota((requisicao, resposta) => {
      const resultado = esquemaDaTranscricao.parse(requisicao.body ?? {});
      const aceito =
        "texto" in resultado
          ? transcricoes.concluir(requisicao.params.id, resultado.texto)
          : transcricoes.falhar(requisicao.params.id);
      if ("erro" in resultado) {
        console.warn("[telegram] A tela não transcreveu o áudio:", resultado.erro);
      }
      if (!aceito) {
        throw new ErroDoTelegram("nao_encontrado", "Esse áudio não espera mais transcrição.");
      }
      resposta.status(204).end();
    }),
  );

  return rotas;
}
