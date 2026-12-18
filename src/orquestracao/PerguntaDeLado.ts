import { ConfiguracaoDoOrquestrador } from "./ConfiguracaoDoOrquestrador";
import { Motor } from "./Motor";

/**
 * A pergunta de lado (`/btw`): uma cópia descartável da sessão do motor
 * responde a uma pergunta curta, só com leitura, sem entrar na conversa
 * principal. No Claude Code, `--resume <sessao> --fork-session` sem gravar a
 * cópia; no Codex, `thread/fork` efêmero.
 */
export interface PedidoDaPerguntaDeLado {
  orquestradorId: string;
  /** Identifica a pergunta nos eventos e no registro de processos. */
  btwId: string;
  motor: Motor;
  /** A sessão da conversa atual no motor (a cópia parte dela; ela mesma não muda). */
  sessaoId: string;
  /** Onde a conversa roda: o worktree do Orquestrador, se ainda existir. */
  pasta: string;
  /** A pasta do projeto, quando o worktree já foi removido. */
  pastaDoProjeto: string;
  /** A pasta da conta do Claude dona da sessão; nula no login padrão e nos outros motores. */
  pastaDeConfiguracaoDoClaude: string | null;
  /** Modelo e esforço atuais do Orquestrador. */
  configuracao: ConfiguracaoDoOrquestrador;
  pergunta: string;
}

export type ResultadoDaPerguntaDeLado = { sucesso: true; texto: string } | { sucesso: false; motivo: string };

export interface ExecutorDePerguntaDeLado {
  /**
   * `aoParcial` recebe o texto acumulado da resposta enquanto ela chega. Com
   * `sinal` abortado (tempo limite), encerra o processo e resolve com falha.
   * Nunca rejeita.
   */
  perguntar(
    pedido: PedidoDaPerguntaDeLado,
    aoParcial: (acumulado: string) => void,
    sinal: AbortSignal,
  ): Promise<ResultadoDaPerguntaDeLado>;
}
