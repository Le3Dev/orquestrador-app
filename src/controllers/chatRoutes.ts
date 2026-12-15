import { Response, Router } from "express";
import { z } from "zod";

import { TAMANHO_MAXIMO_DA_PERGUNTA } from "../chat/ConversaDoChat";
import { ErroDoChat, MotivoDoErroDoChat } from "../chat/ErroDoChat";
import { EventoDoChatRegistrado, PublicadorDoChat, SinalDoChat } from "../chat/EventoDoChat";
import { ORIGENS_DA_PERGUNTA } from "../chat/OrigemDaPergunta";
import { ID_DO_CHAT, ServicoDeChat } from "../chat/ServicoDeChat";
import { ArmazemDeAnexosEmArquivo, ehNomeDeAnexoValido } from "../infraestrutura/arquivos/ArmazemDeAnexosEmArquivo";
import { ErroDeOrquestracao } from "../orquestracao/ErroDeOrquestracao";
import { ESFORCOS_DE_RACIOCINIO } from "../orquestracao/EsforcoDeRaciocinio";
import { ehMotor, ehMotorEmbutido, Motor } from "../orquestracao/Motor";
import { esquemaDasPreviasAbertas } from "../previas/PreviaDoApp";
import { enviarAnexo, esquemaDosAnexosDaMensagem } from "./anexosHttp";
import { criarRota, responderErroGenerico } from "./respostasHttp";

export interface AssinanteDoChat {
  aoEvento: (evento: EventoDoChatRegistrado) => void;
  aoSinal: (sinal: SinalDoChat) => void;
}

/** Distribui os eventos (e os trechos passageiros) do chat para as telas conectadas. */
export class CanalDoChat implements PublicadorDoChat {
  private readonly assinantes = new Set<AssinanteDoChat>();

  /** Devolve a função que cancela a assinatura. */
  assinar(assinante: AssinanteDoChat): () => void {
    this.assinantes.add(assinante);
    return () => {
      this.assinantes.delete(assinante);
    };
  }

  publicar(evento: EventoDoChatRegistrado): void {
    this.entregar((assinante) => assinante.aoEvento(evento));
  }

  sinalizar(sinal: SinalDoChat): void {
    this.entregar((assinante) => assinante.aoSinal(sinal));
  }

  private entregar(entrega: (assinante: AssinanteDoChat) => void): void {
    for (const assinante of this.assinantes) {
      try {
        entrega(assinante);
      } catch (erro) {
        // Uma conexão com problema não pode impedir as outras de receberem.
        console.warn("[sse] Falha ao entregar evento do chat:", erro);
      }
    }
  }
}

interface Dependencias {
  servico: ServicoDeChat;
  canal: CanalDoChat;
  anexos: ArmazemDeAnexosEmArquivo;
  /** Se o motor existe (embutido ou agente cadastrado); sem a função, só os embutidos. */
  motorExiste?: (motor: Motor) => boolean;
}

const esquemaDaPergunta = z.object({
  texto: z
    .string({ error: "Escreva uma mensagem." })
    .trim()
    .max(TAMANHO_MAXIMO_DA_PERGUNTA, {
      error: `A mensagem deve ter até ${TAMANHO_MAXIMO_DA_PERGUNTA} caracteres.`,
    })
    .default(""),
  anexos: esquemaDosAnexosDaMensagem,
  /** Só nas perguntas que não foram digitadas: "escuta" vem do modo invisível. */
  origem: z.enum(ORIGENS_DA_PERGUNTA, { error: "Origem da mensagem inválida." }).optional(),
  previasAbertas: esquemaDasPreviasAbertas,
});

/**
 * O motor (id ou `null`, o Automático) e o modelo chegam como texto: quem
 * confere se o modelo serve ao motor é o domínio (`PreferenciasDoChat`), e se o
 * motor existe, a rota (`motorExiste`).
 */
const esquemaDasPreferencias = z.object({
  motor: z
    .string({ error: "Motor inválido." })
    .refine((valor) => ehMotor(valor), { error: "Motor inválido." })
    .nullable()
    .optional(),
  modelo: z.string({ error: "Modelo inválido." }).trim().min(1, { error: "Modelo inválido." }).optional(),
  esforco: z.enum(ESFORCOS_DE_RACIOCINIO, { error: "Esforço inválido." }).optional(),
  permitirArtefatosOnline: z
    .boolean({ error: 'A opção "Publicar artefatos no claude.ai" deve ser verdadeira ou falsa.' })
    .optional(),
});

const MENSAGEM_DA_RESOLUCAO_INVALIDA = 'A resolução da ação deve ser "feita" ou "descartada".';

const esquemaDaResolucao = z.object(
  { resolucao: z.enum(["feita", "descartada"], { error: MENSAGEM_DA_RESOLUCAO_INVALIDA }) },
  { error: MENSAGEM_DA_RESOLUCAO_INVALIDA },
);

const MENSAGEM_DA_AUTORIZACAO_INVALIDA = "A autorização deve ser verdadeira ou falsa.";

const esquemaDaAutorizacao = z.object(
  { autorizado: z.boolean({ error: MENSAGEM_DA_AUTORIZACAO_INVALIDA }) },
  { error: MENSAGEM_DA_AUTORIZACAO_INVALIDA },
);

const STATUS_POR_MOTIVO: Readonly<Record<MotivoDoErroDoChat, number>> = {
  dados_invalidos: 400,
  em_andamento: 409,
  sem_resposta_em_andamento: 409,
  ja_pausada: 409,
  sem_pausa: 409,
  pausa_indisponivel: 409,
  motor_indisponivel: 409,
};

function responderErro(resposta: Response, erro: unknown): void {
  if (erro instanceof ErroDoChat) {
    resposta.status(STATUS_POR_MOTIVO[erro.motivo]).json({ erro: erro.message });
    return;
  }
  if (erro instanceof ErroDeOrquestracao && erro.motivo === "dados_invalidos") {
    resposta.status(400).json({ erro: erro.message });
    return;
  }
  responderErroGenerico(resposta, erro, "[http] Erro inesperado no chat:");
}

const rota = criarRota<Record<string, string>>(responderErro);

export function criarChatRoutes({ servico, canal, anexos, motorExiste = ehMotorEmbutido }: Dependencias): Router {
  const rotas = Router();

  rotas.get(
    "/chat",
    rota((_requisicao, resposta) => {
      resposta.json(servico.estado());
    }),
  );

  /** Quem responde agora: o motor do Automático, o do chat e o da melhoria de prompt e da escuta. */
  rotas.get(
    "/chat/motores",
    rota(async (_requisicao, resposta) => {
      resposta.json(await servico.motores());
    }),
  );

  rotas.post(
    "/chat/mensagens",
    rota(async (requisicao, resposta) => {
      const { texto, anexos: anexosRecebidos, origem, previasAbertas } = esquemaDaPergunta.parse(requisicao.body ?? {});
      if (texto === "" && anexosRecebidos.length === 0) {
        throw new ErroDoChat("dados_invalidos", "Escreva uma mensagem ou anexe um arquivo.");
      }
      const { mensagemId } = await servico.perguntar({
        texto,
        anexos: anexosRecebidos.map((anexo) => ({
          nome: anexo.nome,
          tipoDeMidia: anexo.tipoDeMidia,
          conteudo: Buffer.from(anexo.base64, "base64"),
        })),
        ...(origem === undefined ? {} : { origem }),
        previasAbertas,
      });
      resposta.status(202).json({ mensagemId });
    }),
  );

  rotas.patch(
    "/chat/preferencias",
    rota(async (requisicao, resposta) => {
      const { motor, modelo, esforco, permitirArtefatosOnline } = esquemaDasPreferencias.parse(requisicao.body ?? {});
      if (typeof motor === "string" && !motorExiste(motor)) {
        throw new ErroDoChat("dados_invalidos", `Motor desconhecido: ${motor}.`);
      }
      const preferencias = await servico.alterarPreferencias({
        ...(motor === undefined ? {} : { motor }),
        ...(modelo === undefined ? {} : { modelo }),
        ...(esforco === undefined ? {} : { esforco }),
        ...(permitirArtefatosOnline === undefined ? {} : { permitirArtefatosOnline }),
      });
      resposta.json(preferencias);
    }),
  );

  /**
   * Autorização única para o chat editar arquivos e rodar comandos; vale até
   * o próximo /clear. Pode chegar durante uma resposta: vale na próxima pergunta.
   */
  rotas.patch(
    "/chat/autorizacao",
    rota(async (requisicao, resposta) => {
      const { autorizado } = esquemaDaAutorizacao.parse(requisicao.body ?? {});
      resposta.json(await servico.alterarAutorizacao(autorizado));
    }),
  );

  /** Registra como o usuário resolveu o cartão de ação `indice` da mensagem (`feita` ou `descartada`). */
  rotas.put(
    "/chat/mensagens/:mensagemId/acoes/:indice",
    rota<{ mensagemId: string; indice: string }>(async (requisicao, resposta) => {
      const { resolucao } = esquemaDaResolucao.parse(requisicao.body ?? {});
      await servico.resolverAcao(requisicao.params.mensagemId, Number(requisicao.params.indice), resolucao);
      resposta.json({ resolucao });
    }),
  );

  rotas.post(
    "/chat/cancelar",
    rota(async (_requisicao, resposta) => {
      await servico.cancelar();
      resposta.status(202).json({ cancelando: true });
    }),
  );

  /** Congela o processo da resposta em andamento; 409 se não há o que pausar (ou no Windows). */
  rotas.post(
    "/chat/pausar",
    rota(async (_requisicao, resposta) => {
      resposta.status(202).json(await servico.pausar());
    }),
  );

  /** Descongela a resposta pausada, que segue de onde parou; 409 se não está pausada. */
  rotas.post(
    "/chat/continuar",
    rota(async (_requisicao, resposta) => {
      resposta.status(202).json(await servico.continuar());
    }),
  );

  /** Conversa nova ("/clear"): arquiva o histórico; a próxima pergunta abre outra sessão. */
  rotas.post(
    "/chat/limpar",
    rota(async (_requisicao, resposta) => {
      resposta.json(await servico.limpar());
    }),
  );

  /** Escuta ligada: deixa um processo do motor do chat pronto para as perguntas ouvidas; 409 se o motor não pôde abri-lo. */
  rotas.post(
    "/chat/preparar",
    rota(async (_requisicao, resposta) => {
      await servico.prepararRespostaDaEscuta();
      resposta.status(204).end();
    }),
  );

  /** Escuta desligada: encerra o processo pronto; sem processo pronto, não faz nada. */
  rotas.post(
    "/chat/liberar",
    rota(async (_requisicao, resposta) => {
      await servico.liberarRespostaDaEscuta();
      resposta.status(204).end();
    }),
  );

  /**
   * O arquivo anexado a uma pergunta: a imagem inline, para as miniaturas do
   * chat; o documento sempre como download (`enviarAnexo`).
   */
  rotas.get(
    "/chat/anexos/:arquivo",
    rota<{ arquivo: string }>((requisicao, resposta) => {
      const { arquivo } = requisicao.params;
      // Só nomes gerados por nós: nada de "..\" escapando da pasta de anexos.
      if (!ehNomeDeAnexoValido(arquivo)) {
        resposta.status(404).json({ erro: "Anexo não encontrado." });
        return;
      }
      enviarAnexo(resposta, arquivo, anexos.caminhoDe(ID_DO_CHAT, arquivo));
    }),
  );

  /**
   * Eventos ao vivo (Server-Sent Events). Ao conectar, reenvia o histórico da
   * conversa atual a partir de `Last-Event-ID` ou de `?desde=`; sem nenhum dos
   * dois, envia tudo. Trechos e atividades vão como eventos nomeados e sem
   * id: não entram na sequência nem no Last-Event-ID da reconexão.
   */
  rotas.get(
    "/chat/eventos",
    rota((requisicao, resposta) => {
      const informado = Number(requisicao.get("Last-Event-ID") ?? requisicao.query.desde ?? 0);
      let ultimaSequencia = Number.isInteger(informado) && informado > 0 ? informado : 0;

      resposta.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      resposta.write("retry: 3000\n\n");

      const enviar = (evento: EventoDoChatRegistrado): void => {
        if (evento.sequencia <= ultimaSequencia) {
          return;
        }
        ultimaSequencia = evento.sequencia;
        resposta.write(`id: ${evento.sequencia}\ndata: ${JSON.stringify(evento)}\n\n`);
      };

      // Leitura do histórico e assinatura acontecem no mesmo tick: nenhum
      // evento novo consegue cair entre as duas.
      for (const evento of servico.eventosDepoisDe(ultimaSequencia)) {
        enviar(evento);
      }
      const cancelarAssinatura = canal.assinar({
        aoEvento: enviar,
        aoSinal: (sinal) => {
          const { tipo, ...dados } = sinal;
          resposta.write(`event: ${tipo}\ndata: ${JSON.stringify(dados)}\n\n`);
        },
      });

      // Comentário periódico: mantém a conexão viva através de proxies e antivírus.
      const batimento = setInterval(() => resposta.write(": ping\n\n"), 25_000);
      requisicao.on("close", () => {
        clearInterval(batimento);
        cancelarAssinatura();
      });
    }),
  );

  return rotas;
}
