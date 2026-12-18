import { existsSync } from "node:fs";

import { escolhaDoOrquestrador } from "../../orquestracao/EscolhaDeModelo";
import { comoModeloClaude } from "../../orquestracao/ModeloDoMotor";
import {
  ExecutorDePerguntaDeLado,
  PedidoDaPerguntaDeLado,
  ResultadoDaPerguntaDeLado,
} from "../../orquestracao/PerguntaDeLado";
import { mensagemDoErro } from "../motores/ApoioDosMotores";
import {
  ambienteSemSessaoPai,
  linhaDeEntrada,
  nivelDeEsforcoDoClaudeCode,
  VARIAVEL_DE_ESFORCO,
} from "./ArgumentosDoClaudeCode";
import { FachadaClaudeCodeCli } from "./FachadaClaudeCodeCli";

/** Só leitura: a pergunta de lado pode consultar o projeto, nunca mexer nele. */
export const FERRAMENTAS_DA_PERGUNTA_DE_LADO = ["Read", "Grep", "Glob"] as const;

export const INSTRUCAO_DA_PERGUNTA_DE_LADO =
  "Esta é uma pergunta de lado (/btw) sobre a conversa: responda direto e curto, em português, " +
  "sem alterar arquivos nem continuar o trabalho em andamento.";

/**
 * Os argumentos da pergunta de lado: retoma a sessão numa cópia
 * (`--fork-session`) que não é gravada (`--no-session-persistence`), com o
 * modelo e o esforço atuais do Orquestrador, só ferramentas de leitura e sem
 * servidores MCP. A sessão principal não muda e o id da cópia não vai a lugar
 * nenhum.
 */
export function argumentosDaPerguntaDeLado(pedido: PedidoDaPerguntaDeLado): string[] {
  const escolha = escolhaDoOrquestrador(pedido.configuracao, "execucao");
  const esforco = nivelDeEsforcoDoClaudeCode(escolha.esforco);
  return [
    "-p",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--verbose",
    "--include-partial-messages",
    "--resume",
    pedido.sessaoId,
    "--fork-session",
    "--no-session-persistence",
    "--model",
    comoModeloClaude(escolha.modelo, "opus"),
    ...(esforco === null ? [] : ["--effort", esforco]),
    "--append-system-prompt",
    INSTRUCAO_DA_PERGUNTA_DE_LADO,
    "--strict-mcp-config",
    "--permission-mode",
    "dontAsk",
    "--tools",
    ...FERRAMENTAS_DA_PERGUNTA_DE_LADO,
    "--allowedTools",
    ...FERRAMENTAS_DA_PERGUNTA_DE_LADO,
  ];
}

/** O texto que um `stream_event` acrescenta à resposta (`text_delta`); vazio nos outros. */
export function trechoDoStream(mensagem: unknown): string {
  if (typeof mensagem !== "object" || mensagem === null || (mensagem as { type?: unknown }).type !== "stream_event") {
    return "";
  }
  const evento = (mensagem as { event?: { type?: unknown; delta?: { type?: unknown; text?: unknown } } }).event;
  if (evento?.type !== "content_block_delta" || evento.delta?.type !== "text_delta") {
    return "";
  }
  return typeof evento.delta.text === "string" ? evento.delta.text : "";
}

/**
 * `/btw` no Claude Code: um processo `claude -p` à parte, que pode rodar com
 * o turno do Orquestrador em andamento. A pergunta que começa com "/" vai com
 * um espaço na frente: é texto, não comando.
 */
export class PerguntaDeLadoNoClaudeCode implements ExecutorDePerguntaDeLado {
  constructor(
    private readonly fachada: FachadaClaudeCodeCli,
    private readonly ambienteBase: NodeJS.ProcessEnv = process.env,
    private readonly existe: (caminho: string) => boolean = existsSync,
  ) {}

  async perguntar(
    pedido: PedidoDaPerguntaDeLado,
    aoParcial: (acumulado: string) => void,
    sinal: AbortSignal,
  ): Promise<ResultadoDaPerguntaDeLado> {
    const ambiente = ambienteSemSessaoPai(this.ambienteBase);
    if (pedido.pastaDeConfiguracaoDoClaude !== null && pedido.pastaDeConfiguracaoDoClaude !== "") {
      ambiente.CLAUDE_CONFIG_DIR = pedido.pastaDeConfiguracaoDoClaude;
    }
    if (pedido.configuracao.esforcoDoOrquestrador !== "padrao" || pedido.configuracao.modelosAutomaticos) {
      delete ambiente[VARIAVEL_DE_ESFORCO];
    }
    let acumulado = "";
    let resposta: { texto: string } | { motivo: string } | null = null;
    const pergunta = pedido.pergunta.startsWith("/") ? ` ${pedido.pergunta}` : pedido.pergunta;
    try {
      const saida = await this.fachada.executar(
        {
          argumentos: argumentosDaPerguntaDeLado(pedido),
          // O worktree pode ter sido removido depois do turno: aí, a pasta do projeto (o Claude acha a sessão do mesmo jeito).
          pasta: this.existe(pedido.pasta) ? pedido.pasta : pedido.pastaDoProjeto,
          ambiente,
          entrada: linhaDeEntrada(pergunta, []),
          dono: { orquestradorId: pedido.orquestradorId, sessaoId: pedido.btwId },
        },
        (mensagem) => {
          const trecho = trechoDoStream(mensagem);
          if (trecho !== "") {
            acumulado += trecho;
            aoParcial(acumulado);
            return;
          }
          if (typeof mensagem === "object" && mensagem !== null && (mensagem as { type?: unknown }).type === "result") {
            const { is_error: erro, result } = mensagem as { is_error?: unknown; result?: unknown };
            const texto = typeof result === "string" ? result : "";
            resposta = erro === true ? { motivo: texto || "O Claude Code não respondeu." } : { texto: texto || acumulado };
          }
        },
        sinal,
      );
      if (sinal.aborted) {
        return { sucesso: false, motivo: "A pergunta de lado demorou demais e foi encerrada." };
      }
      const final = resposta as { texto: string } | { motivo: string } | null;
      if (final === null) {
        const detalhe = saida.erroPadrao.slice(0, 300);
        return { sucesso: false, motivo: detalhe === "" ? "O Claude Code encerrou sem responder." : `O Claude Code encerrou sem responder: ${detalhe}` };
      }
      return "texto" in final ? { sucesso: true, texto: final.texto } : { sucesso: false, motivo: final.motivo };
    } catch (erro) {
      return { sucesso: false, motivo: `Não foi possível perguntar ao Claude Code: ${mensagemDoErro(erro)}` };
    }
  }
}
