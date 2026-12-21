import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { mensagemComHistorico } from "../../chat/HistoricoDoChat";
import type {
  EventoDoMotorDeChat,
  MotorDeChat,
  PerguntaAoMotorDeChat,
  ResultadoDaResposta,
} from "../../chat/MotorDeChat";
import { textoSeguroParaOChatDoClaude } from "../../orquestracao/ComandosDoMotor";
import { comoModeloClaude } from "../../orquestracao/ModeloDoMotor";
import { AdaptadorDeEventosDoChat } from "./AdaptadorDeEventosDoChat";
import { configuracoesDaSessaoDoChat, montarAmbienteDoChat, montarArgumentosDoChat } from "./ArgumentosDoChat";
import { linhaDeEntrada } from "./ArgumentosDoClaudeCode";
import { FachadaClaudeCodeCli, SaidaDoClaudeCode } from "./FachadaClaudeCodeCli";
import { prepararPastaDeArtefatos, sessaoJaGravada } from "./MotorClaudeCodeCli";
import { ehLoginExpirado } from "../motores/ClassificadorDeFalhasDosMotores";

/** Dono dos processos do chat no registro de processos (não é um Orquestrador). */
export const DONO_DOS_PROCESSOS_DO_CHAT = "chat";

const MOTIVO_DO_CANCELAMENTO = "Cancelada.";

function descreverSaidaSemResultado(saida: SaidaDoClaudeCode): string {
  const detalhe = saida.erroPadrao.slice(0, 600);
  const codigo = saida.codigoDeSaida === null ? "" : ` (código ${saida.codigoDeSaida})`;
  return detalhe === ""
    ? `O Claude Code encerrou sem devolver resposta${codigo}.`
    : `O Claude Code encerrou sem devolver resposta${codigo}: ${detalhe}`;
}

/**
 * `MotorDeChat` sobre o Claude Code em modo headless: um processo `claude -p`
 * por pergunta, com o login da assinatura do usuário.
 *
 * As instruções e a configuração da sessão (`--settings`, sem a atribuição
 * Co-authored-by) vão em arquivos temporários próprios da pergunta, apagados
 * ao final — no mesmo padrão dos turnos dos Orquestradores. Com o sinal
 * abortado, a fachada encerra a árvore do processo e a resposta resolve como
 * cancelada.
 */
export class MotorDeChatClaudeCodeCli implements MotorDeChat {
  constructor(
    private readonly fachada: FachadaClaudeCodeCli,
    private readonly ambienteBase: NodeJS.ProcessEnv = process.env,
  ) {}

  async responder(
    pergunta: PerguntaAoMotorDeChat,
    aoObservar: (evento: EventoDoMotorDeChat) => void,
    sinal: AbortSignal,
  ): Promise<ResultadoDaResposta> {
    if (sinal.aborted) {
      return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO, uso: null };
    }
    const pastaTemporaria = path.join(tmpdir(), "orquestrador-chat", randomUUID());
    const arquivos = {
      instrucoes: path.join(pastaTemporaria, "instrucoes.txt"),
      configuracoes: path.join(pastaTemporaria, "configuracoes.json"),
    };

    try {
      await mkdir(pastaTemporaria, { recursive: true });
      await writeFile(arquivos.instrucoes, pergunta.instrucoes, "utf8");
      await writeFile(arquivos.configuracoes, JSON.stringify(configuracoesDaSessaoDoChat()), "utf8");
      await mkdir(pergunta.pastaDaSessao, { recursive: true });
      // Criada antes do processo e pelo caminho real, para a regra de gravação casar.
      const pastaDeArtefatos = await prepararPastaDeArtefatos(pergunta.pastaDeArtefatos);

      // Só as imagens vão inline; os documentos o Claude abre pelo caminho, citado na mensagem.
      const imagens = await Promise.all(
        pergunta.anexos
          .filter((anexo) => anexo.categoria === "imagem")
          .map(async (imagem) => ({
            tipoDeMidia: imagem.tipoDeMidia,
            base64: (await readFile(imagem.caminho)).toString("base64"),
          })),
      );

      // Turno anterior que caiu depois de o Claude gravar a sessão e antes do `init`: retoma, não recria.
      const sessaoIniciada =
        pergunta.sessaoIniciada ||
        (await sessaoJaGravada({ sessaoId: pergunta.sessaoId, pastaDeTrabalho: { caminho: pergunta.pastaDaSessao } }, this.ambienteBase));

      const adaptador = new AdaptadorDeEventosDoChat(pergunta.alteracoesAutorizadas);
      const inicio = Date.now();
      const saida = await this.fachada.executar(
        {
          // Nunca um id estranho no `--model`: um modelo que não é do Claude cai no Sonnet.
          argumentos: montarArgumentosDoChat({ ...pergunta, modelo: comoModeloClaude(pergunta.modelo), pastaDeArtefatos, sessaoIniciada }, arquivos),
          pasta: pergunta.pastaDaSessao,
          ambiente: montarAmbienteDoChat(this.ambienteBase, pergunta.esforco, pergunta.permitirArtefatosOnline),
          // As trocas que a sessão não viu (a conversa passou por outro motor) vão antes da mensagem. Um comando de
          // barra bloqueado (`/config`, `/clear`, `/model X`; sem as alterações autorizadas, também skills,
          // personalizados e o `/init`) vai como texto comum, com um espaço na frente.
          entrada: linhaDeEntrada(
            mensagemComHistorico(
              textoSeguroParaOChatDoClaude(pergunta.mensagem, pergunta.alteracoesAutorizadas),
              pergunta.historico,
              sessaoIniciada,
            ),
            imagens,
          ),
          dono: { orquestradorId: DONO_DOS_PROCESSOS_DO_CHAT, sessaoId: pergunta.sessaoId },
        },
        (mensagem) => {
          for (const evento of adaptador.traduzir(mensagem)) {
            aoObservar(evento);
          }
        },
        sinal,
      );

      const resultado = adaptador.resultado;
      if (sinal.aborted) {
        return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO, uso: resultado?.uso ?? null };
      }
      if (resultado === null) {
        // Sem `result`, o motivo está no stderr (ex.: o login que expirou antes de a sessão começar).
        const motivo = descreverSaidaSemResultado(saida);
        return ehLoginExpirado(saida.erroPadrao)
          ? { sucesso: false, motivo, uso: null, causa: "login_expirado" }
          : { sucesso: false, motivo, uso: null };
      }
      // O tempo que interessa à tela é o de relógio, do início ao fim do processo.
      return resultado.uso === null
        ? resultado
        : { ...resultado, uso: { ...resultado.uso, duracaoMs: Date.now() - inicio } };
    } catch (erro) {
      if (sinal.aborted) {
        return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO, uso: null };
      }
      const detalhe = erro instanceof Error ? erro.message : String(erro);
      return { sucesso: false, motivo: `Não foi possível consultar o Claude Code: ${detalhe}`, uso: null };
    } finally {
      await rm(pastaTemporaria, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
