import type { JanelaDaCota } from "../orquestracao/EventoDeOrquestracao";
import type { PerguntaDoApp } from "../perguntas/PerguntaDoApp";
import type { AcaoDoApp } from "./AcaoDoApp";
import type { AutorizacaoPendente, DadosDaMensagemDoChat, ResolucaoDaAcao } from "./MensagemDoChat";
import type { CausaDaFalhaDaResposta, UsoDaResposta } from "./MotorDeChat";
import type { DadosDasPreferenciasDoChat } from "./PreferenciasDoChat";

/**
 * Tudo o que acontece no chat e muda o que a tela mostra depois de
 * recarregar. É o que vai para o histórico (`eventos.jsonl`) e, ao vivo, para
 * a tela.
 */
export type EventoDoChat =
  | {
      tipo: "pergunta_enviada";
      mensagemDoUsuario: DadosDaMensagemDoChat;
      /** A resposta do Claude, ainda vazia e "respondendo". */
      mensagemDoClaude: DadosDaMensagemDoChat;
    }
  | {
      tipo: "resposta_concluida";
      mensagemId: string;
      texto: string;
      acoes: AcaoDoApp[];
      /**
       * Perguntas com opções clicáveis (blocos ```pergunta-do-app), já fora do
       * texto. Ausente nos eventos gravados antes do campo: valem [].
       */
      perguntas: PerguntaDoApp[];
      /**
       * Endereços das prévias ao vivo que o Claude pediu para fechar (bloco
       * ```previa-do-app), normalizados e já fora do texto: até 10. Ausente
       * ou vazio quando não pediu.
       */
      previasParaFechar?: string[];
      avisos: string[];
      uso: UsoDaResposta;
      /** A primeira edição ou comando negado por falta de autorização; nulo se não houve. */
      autorizacaoPendente: AutorizacaoPendente | null;
    }
  /** `causa`: só a que muda a tela ("login_expirado": entrar de novo e repetir a pergunta). */
  | { tipo: "resposta_falhou"; mensagemId: string; motivo: string; uso: UsoDaResposta | null; causa?: CausaDaFalhaDaResposta }
  | { tipo: "resposta_cancelada"; mensagemId: string }
  /** A resposta em andamento foi pausada: o processo do Claude Code está congelado desde `desde` (ISO). */
  | { tipo: "resposta_pausada"; mensagemId: string; desde: string }
  /** A resposta pausada voltou a andar de onde parou. */
  | { tipo: "resposta_continuada"; mensagemId: string }
  /** Primeiro evento da conversa nova (que começa sem autorização); a sequência continua a da anterior. */
  | { tipo: "conversa_limpa" }
  /** O usuário autorizou o chat a editar arquivos e rodar comandos; vale a partir da próxima pergunta. */
  | { tipo: "alteracoes_autorizadas" }
  /** O usuário tirou a autorização; vale a partir da próxima pergunta. */
  | { tipo: "autorizacao_revogada" }
  /** O usuário resolveu o cartão da ação `indice` da resposta: executou-o (`feita`) ou o descartou. */
  | { tipo: "acao_resolvida"; mensagemId: string; indice: number; resolucao: ResolucaoDaAcao }
  | { tipo: "preferencias_alteradas"; preferencias: DadosDasPreferenciasDoChat }
  | { tipo: "uso_da_cota"; janelas: JanelaDaCota[] };

/** Evento já gravado no histórico, com a posição na sequência e o instante. */
export type EventoDoChatRegistrado = EventoDoChat & { sequencia: number; em: string };

/**
 * Passageiros: vão para a tela ao vivo, mas não para o histórico — o texto
 * final da resposta já chega inteiro em `resposta_concluida`.
 *
 * - `trecho`: um pedaço novo do texto da resposta (delta);
 * - `atividade`: uma ferramenta que o Claude está usando (pesquisa, leitura,
 *   edição, comando).
 */
export type SinalDoChat =
  | { tipo: "trecho"; mensagemId: string; texto: string }
  | { tipo: "atividade"; mensagemId: string; ferramenta: string; detalhe: string };

/** Quem recebe os eventos do chat à medida que acontecem (a tela, via SSE). */
export interface PublicadorDoChat {
  publicar(evento: EventoDoChatRegistrado): void;
  sinalizar(sinal: SinalDoChat): void;
}
