import { Motor } from "./Motor";

/** Um processo lançado (direta ou indiretamente) pelo motor de um turno. */
export interface ProcessoFilho {
  pid: number;
  comando: string;
  /** % de CPU no momento do diagnóstico. */
  cpu: number;
  /** Há quanto tempo o processo está rodando. */
  haMs: number;
}

/**
 * Retrato do motor de um turno que ficou em silêncio (o Claude Code, o Codex,
 * o Copilot, o Antigravity ou um agente ACP cadastrado): se o processo dele ainda
 * vive, se está ocupado (ele ou um comando que lançou) e, no Claude Code, se
 * as transcrições da sessão continuam crescendo. Com isso o serviço distingue
 * "trabalhando calado" (um `npm test` longo) de "travado".
 *
 * Os nomes (`DiagnosticoDoClaude`, `cpuDoClaude`) vêm de quando só o Claude
 * Code era vigiado; valem para o processo do motor do turno.
 */
export interface DiagnosticoDoClaude {
  processoVivo: boolean;
  /**
   * Se o sistema deixa ver os processos (CPU e filhos). Falso no Windows: aí
   * `cpuDoClaude` e `filhos` vêm zerados sem querer dizer "parado".
   */
  processosConhecidos: boolean;
  /** % de CPU do processo do motor (ele e o binário que o lançador dele abriu, sem os comandos). */
  cpuDoClaude: number;
  /**
   * Os comandos do motor, do mais ocupado ao menos: os descendentes do
   * processo dele e as subtarefas que o app delegou a outro motor neste
   * Orquestrador. `comando` encurtado (até ~80 caracteres, sem caminhos longos de node_modules).
   */
  filhos: ProcessoFilho[];
  /**
   * Tamanho ou data das transcrições da sessão e dos subagentes mudou desde o
   * diagnóstico anterior do mesmo alvo. Só o Claude Code tem transcrições
   * lidas pelo app: nos outros motores, sempre falso.
   */
  transcricoesCrescendo: boolean;
  /** ISO da escrita mais recente nas transcrições; nulo se não achou nenhuma (ou fora do Claude Code). */
  ultimaEscritaEm: string | null;
}

export interface AlvoDoDiagnostico {
  orquestradorId: string;
  /** A sessão do motor do turno, a mesma com que o processo dele entrou no registro. */
  sessaoId: string;
  /** Pasta onde o turno roda (o worktree, se houver): é ela que nomeia as transcrições. */
  pastaDoTurno: string;
  /** O motor do turno. Ausente: o Claude Code. */
  motor?: Motor;
  /** Pasta de configuração da conta do Claude do turno, onde ficam as transcrições dela; ausente: a padrão. */
  pastaDeConfiguracao?: string | undefined;
}

/**
 * Porta do domínio: examina o motor de um turno no sistema operacional.
 * Nunca lança; o que não der para saber vem com valores neutros.
 */
export interface DiagnosticadorDoClaude {
  diagnosticar(alvo: AlvoDoDiagnostico): Promise<DiagnosticoDoClaude>;
  /** Esquece o estado guardado do alvo (tamanhos anteriores) ao fim do turno. */
  esquecer(orquestradorId: string): void;
}
