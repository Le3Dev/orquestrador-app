import { PermissaoDoComputador } from "../computador/ComandoDoComputador";
import { CausaDaTrocaDeConta, ContaDoClaude } from "../contas-do-claude/ContaDoClaude";
import { PedidoDePermissao } from "../integracoes/PermissaoDoApp";
import { PerguntaDoApp } from "../perguntas/PerguntaDoApp";
import { DadosDoAnexo } from "./Anexo";
import { DadosDaConfiguracao } from "./ConfiguracaoDoOrquestrador";
import { DadosDoConsumoDoTurno } from "./ConsumoDoTurno";
import { ModoDoTurno } from "./ModoDoTurno";
import { Motor } from "./Motor";
import { DadosDaPausa, ModoDaPausa } from "./Pausa";
import { DadosDoPedidoNaFila, MotivoDaRetiradaDaFila } from "./PedidoNaFila";
import { NomeDaPredefinicao } from "./PredefinicaoDeConfiguracao";

export interface UsoDoTurno {
  /** Tempo de relógio do turno inteiro, incluindo a espera pelos Subagentes. */
  duracaoMs: number;
  tokensDeEntrada: number;
  tokensDeSaida: number;
  subagentesLancados: number;
}

/** Uma janela de limite da assinatura (ex.: 5 horas, 7 dias) e quanto dela já foi usado. */
export interface JanelaDaCota {
  /** Leituras antigas sem motor são do Claude. */
  motor?: Motor;
  lidaEm?: string;
  nome: string;
  /** De 0 a 1. */
  utilizacao: number;
  renovaEm: string | null;
  situacao: string;
}

/** De onde veio um endereço local anunciado: da resposta final do Orquestrador ou da saída de uma ferramenta. */
export type OrigemDoEnderecoLocal = "resposta" | "ferramenta";

export type SituacaoFinalDoSubagente ="concluido" | "falhou" | "cancelado";

export type SituacaoDaTarefa = "pendente" | "em_andamento" | "concluida";

/** Um item da lista de tarefas que o Orquestrador mantém (`TodoWrite` do Claude Code). */
export interface TarefaDoOrquestrador {
  texto: string;
  situacao: SituacaoDaTarefa;
}

/** O que o motor observa enquanto executa um turno. */
export type EventoDoMotor =
  /**
   * A sessão do motor existe. Os motores que criam a própria sessão (Codex,
   * Copilot) já informam o id aqui, se o souberem, para a conversa poder ser
   * retomada mesmo que o app caia no meio do turno. O Claude Code usa o id
   * gerado pelo app e não o informa.
   */
  | { tipo: "sessao_iniciada"; sessaoDoMotor?: string }
  | { tipo: "texto_do_orquestrador"; texto: string }
  | { tipo: "ferramenta_do_orquestrador"; ferramenta: string; detalhe: string }
  | {
      tipo: "subagente_iniciado";
      subagenteId: string;
      descricao: string;
      tarefa: string;
      /**
       * Tipo do subagente: o "executor" ou o nome de um subagente pronto.
       * Ausente nos eventos gravados antes dos subagentes prontos.
       */
      papel?: string | undefined;
    }
  | {
      tipo: "progresso_do_subagente";
      subagenteId: string;
      atividade: string;
      ultimaFerramenta: string | null;
      tokens: number;
      ferramentasUsadas: number;
      duracaoMs: number;
    }
  | { tipo: "texto_do_subagente"; subagenteId: string; texto: string }
  | {
      tipo: "subagente_concluido";
      subagenteId: string;
      situacao: SituacaoFinalDoSubagente;
      resumo: string;
      tokens: number;
      duracaoMs: number;
    }
  | { tipo: "resultado_do_subagente"; subagenteId: string; resultado: string }
  | { tipo: "permissao_negada"; ferramenta: string; detalhe: string }
  | { tipo: "uso_da_cota"; janelas: JanelaDaCota[] }
  /**
   * Um endereço local (ex.: `http://localhost:5173`) apareceu na saída de uma
   * ferramenta, do Orquestrador ou de um Subagente: em geral, um servidor de
   * desenvolvimento que acabou de subir. Chega uma vez por endereço e por
   * origem em cada turno, já normalizado. Um endereço anunciado como
   * "ferramenta" e depois citado na resposta final chega de novo, como
   * "resposta".
   *
   * `origem`: "resposta" quando a resposta final do Orquestrador cita o
   * endereço (o agente quer que o usuário veja a página); "ferramenta" quando
   * ele veio da saída de uma ferramenta, de um comando ou do relatório de um
   * Subagente (em geral uma verificação técnica). Ausente nos eventos
   * gravados antes do campo: vale "ferramenta".
   */
  | { tipo: "endereco_local_detectado"; url: string; origem?: OrigemDoEnderecoLocal }
  /**
   * O Orquestrador atualizou a lista de tarefas do trabalho (`TodoWrite`):
   * a lista inteira, que substitui a anterior. Nunca vem vazia.
   */
  | { tipo: "tarefas_atualizadas"; tarefas: TarefaDoOrquestrador[] }
  /**
   * Um comando do controle do computador falhou porque falta uma permissão do
   * macOS: a conversa mostra o cartão que leva direto ao painel dos Ajustes.
   * Vem do servidor MCP do app (ferramentas `computador_*`), não do motor.
   */
  | { tipo: "permissao_do_computador_faltando"; permissao: PermissaoDoComputador }
  /** O Claude está raciocinando: não muda o turno, só mostra que há vida. */
  | { tipo: "sinal_de_vida"; tokensPensando: number };

/** Em que ponto está a autorrecuperação de um turno que travou ou falhou (ver ADR-36). */
export type EtapaDaRecuperacao = "encerrado" | "aguardando" | "retomando" | "cancelada" | "desistiu";

/** Por que o turno precisou ser retomado: as causas de falha que o app sabe recuperar. */
export type CausaDaRecuperacao = "silencio" | "limite_de_uso" | "sobrecarga" | "rede";

/** Por que o app passou o pedido para outro motor: só o que a reserva resolve, sem esperar. */
export type CausaDaTrocaDeMotor = Extract<CausaDaRecuperacao, "limite_de_uso" | "sobrecarga">;

/** Marcos do ciclo de vida de um turno, decididos pelo domínio. */
export type EventoDeTurno =
  | {
      tipo: "turno_iniciado";
      texto: string;
      configuracao: DadosDaConfiguracao;
      anexos: DadosDoAnexo[];
      modo: ModoDoTurno;
      /**
       * O turno foi aberto sozinho pelo app para retomar `deTurnoId`, que
       * travou ou falhou (ver ADR-36). Ausente nos turnos normais.
       */
      retomada?: { deTurnoId: string; tentativa: number };
      /**
       * O motor que executa o turno. Ausente nos eventos gravados antes dos
       * outros motores: vale `claude-code`.
       */
      motor?: Motor;
      /**
       * A conta do Claude (principal ou secundária) que atende o turno, quando
       * há contas conectadas. Ausente: o login padrão da máquina, ou outro motor.
       */
      contaDoClaude?: ContaDoClaude;
      /** "continuacao": mensagem automática do app que retoma o pedido após um cartão de permissão. Ausente: do usuário. */
      origem?: "usuario" | "continuacao";
      /**
       * O turno executa um comando de barra (nome sem a barra, ex.: "compact"):
       * o texto foi ao motor cru, sem o bloco de configuração. Ausente nos
       * turnos normais.
       */
      comando?: string;
    }
  | {
      tipo: "turno_concluido";
      resposta: string;
      uso: UsoDoTurno;
      /**
       * O turno terminou com um Plano aguardando a decisão do usuário: sempre
       * num planejamento, e numa execução em que o Orquestrador propôs um
       * Plano antes de mexer. Ausente nos eventos gravados antes do campo.
       */
      planoPendente: boolean;
      /**
       * Perguntas com opções clicáveis que o Orquestrador fez na resposta
       * final (blocos ```pergunta-do-app), já fora de `resposta`. Ausente nos
       * eventos gravados antes do campo: valem [].
       */
      perguntas: PerguntaDoApp[];
      /**
       * Pedidos de permissão para integrações que o Orquestrador fez na
       * resposta final (blocos ```permissao-do-app), já fora de `resposta` e
       * aceitos pelo servidor (integração conectada e ainda não liberada).
       * Ausente nos eventos gravados antes do campo: valem [].
       */
      permissoes: PedidoDePermissao[];
      /**
       * Endereços das prévias ao vivo que o Orquestrador pediu para fechar na
       * resposta final (bloco ```previa-do-app), normalizados e já fora de
       * `resposta`: até 10. Ausente ou vazio quando não pediu.
       */
      previasParaFechar?: string[];
    }
  | { tipo: "turno_cancelado" }
  /**
   * `causa`: só quando a tela age diferente por ela. "login_expirado": a sessão
   * da conta expirou ou foi revogada, a tela oferece entrar de novo e repetir o
   * pedido. Ausente nas demais falhas (e nas gravadas antes do campo).
   */
  | { tipo: "turno_falhou"; motivo: string; causa?: "login_expirado" }
  | { tipo: "turno_interrompido" }
  /** A decisão do usuário sobre o Plano pendente de um turno já concluído. */
  | { tipo: "plano_aprovado" }
  | { tipo: "plano_descartado" }
  /**
   * Quanto o turno gastou, lido das transcrições do Claude Code depois que
   * ele terminou. Vem sempre depois do evento de fim do turno; ausente quando
   * não houve transcrição para medir.
   */
  | { tipo: "consumo_do_turno_medido"; consumo: DadosDoConsumoDoTurno }
  /**
   * Um passo da autorrecuperação do turno (ver ADR-36): o app encerrou o
   * turno parado, espera para retomar, retoma, teve a retomada cancelada
   * ou desistiu. Vem sempre com o `turnoId` do turno que travou ou falhou.
   */
  | {
      tipo: "recuperacao_do_turno";
      etapa: EtapaDaRecuperacao;
      causa: CausaDaRecuperacao;
      /** 1 para a primeira tentativa. */
      tentativa: number;
      /** Máximo de tentativas para essa causa. */
      de: number;
      /**
       * Texto pronto para o log, em pt-BR (ex.: "sem saída há 5 min, sem CPU
       * e sem transcrição crescendo"; "limite de uso, libera às 14:30"). Em
       * "desistiu", o diagnóstico completo.
       */
      resumo: string;
      /** Em "aguardando": quando retoma (ISO). Nulo nas outras etapas. */
      retomaEm: string | null;
    }
  /**
   * O pedido passou para outro motor, em vez de esperar o limite liberar. Duas
   * situações: o turno `turnoId` falhou por `limite_de_uso` ou `sobrecarga` e o
   * app reenvia o mesmo pedido ao próximo motor da reserva (um turno novo vem
   * logo depois); ou o pedido novo já começa no motor de reserva porque o
   * limite do principal ainda não liberou (`turnoId` é o do turno que começou).
   */
  | {
      tipo: "motor_trocado";
      /** O motor que ficou para trás. */
      de: Motor;
      /** O motor que assume o pedido. */
      para: Motor;
      causa: CausaDaTrocaDeMotor;
      /** Quando o limite de `de` libera (ISO), se o motor informou. Ausente sem horário. */
      liberaEm?: string;
    }
  /**
   * O pedido passou de uma conta do Claude para a outra (o motor é o mesmo, o
   * Claude Code). Duas situações: a conta `de` bateu o limite de uso no turno
   * `turnoId` e o app reenvia o mesmo pedido pela outra, com o contexto da
   * conversa (um turno novo vem logo depois); ou um pedido novo começa em outra
   * conta (`causa` "limite_de_uso": a anterior ainda está esgotada;
   * "principal_liberada": a principal voltou) e `turnoId` é o do turno que começou.
   */
  | {
      tipo: "conta_do_claude_trocada";
      /** A conta que ficou para trás. */
      de: ContaDoClaude;
      /** A conta que assume o pedido. */
      para: ContaDoClaude;
      causa: CausaDaTrocaDeConta;
      /** Até quando `de` está esgotada (ISO), se o limite informou. Ausente sem horário. */
      esgotadaAte?: string;
    };

/** Uma entrega bem-sucedida entre dois Orquestradores vinculados (ver `comunicacao_do_vinculo`). */
export interface ComunicacaoDoVinculo {
  vinculoId: string;
  deId: string;
  paraId: string;
  natureza: "mensagem" | "notas";
  quando: string;
}

/**
 * Tudo o que acontece com um Orquestrador. É o que vai para o histórico
 * (`eventos.jsonl`) e, ao vivo, para a tela.
 */
export type EventoDeOrquestracao =
  | ((EventoDoMotor | EventoDeTurno) & { turnoId: string })
  | {
      tipo: "configuracao_alterada";
      configuracao: DadosDaConfiguracao;
      /** A alteração veio de uma predefinição (ex.: "Modo econômico"). Ausente nas alterações campo a campo. */
      predefinicao?: NomeDaPredefinicao;
    }
  /** O usuário trocou o nome do Orquestrador (já aparado). Não pertence a nenhum turno. */
  | { tipo: "orquestrador_renomeado"; nome: string }
  /** O usuário permitiu ou recusou um pedido de permissão para uma integração. Não pertence a nenhum turno. */
  | { tipo: "permissao_resolvida"; orquestradorId: string; pedido: PedidoDePermissao }
  /**
   * A conversa foi limpa ("/clear"): o histórico anterior foi arquivado e o
   * próximo turno começa uma sessão nova. É o primeiro evento da conversa
   * nova; a sequência continua a da anterior.
   */
  | {
      tipo: "conversa_limpa";
      turnosAnteriores: number;
      /** Havia um Plano aguardando decisão, que deixou de valer. */
      planoDescartado: boolean;
      /** O worktree do Orquestrador continua com alterações da conversa anterior. */
      worktreeComAlteracoes: boolean;
    }
  /**
   * Um pedido entrou no fim da fila do Orquestrador. Não pertence a nenhum
   * turno: espera a vez, com ou sem um turno em andamento.
   */
  | {
      tipo: "pedido_enfileirado";
      pedido: DadosDoPedidoNaFila;
      /**
       * O pedido entrou na frente da fila, e não no fim: a mensagem que o
       * usuário mandou com o Orquestrador congelado (ver ADR-51). Ausente no
       * caso normal.
       */
      naFrente?: true;
    }
  /**
   * Um pedido saiu da fila: `removido` pelo usuário, ou `enviado` — então vem
   * logo antes do `turno_iniciado` do turno que o atende.
   */
  | { tipo: "pedido_retirado_da_fila"; pedidoId: string; motivo: MotivoDaRetiradaDaFila }
  /**
   * Algo que este Orquestrador tentou fazer com um vinculado não valeu (bloco
   * inválido, destino sem vínculo, limite de saltos): aviso para o histórico
   * do remetente. Não pertence a nenhum turno.
   */
  | { tipo: "aviso_de_vinculo"; mensagem: string }
  /**
   * Dois Orquestradores vinculados se comunicaram: `deId` entregou uma
   * mensagem a `paraId` (pelo painel ou por bloco) ou regravou as notas do
   * vínculo por bloco. Vai para o histórico dos dois lados, um por entrega,
   * para a tela acender a linha do vínculo. `quando` em ISO 8601. Não
   * pertence a nenhum turno.
   */
  | ({ tipo: "comunicacao_do_vinculo" } & ComunicacaoDoVinculo)
  /**
   * O usuário pausou o Orquestrador, ou a pausa mudou de modo (o processo
   * congelado morreu, ou o app fechou com ele congelado: vira `retomada`).
   * `turnoId`: o turno pausado; no modo `retomada` ele terminou `pausado`.
   * Ver ADR-51.
   */
  | { tipo: "orquestrador_pausado"; orquestradorId: string; turnoId: string; pausa: DadosDaPausa }
  /**
   * O Orquestrador saiu da pausa: `congelado` seguiu o mesmo turno (SIGCONT);
   * `retomada` abriu um turno novo na mesma sessão (o `turno_iniciado` vem
   * logo depois). `cancelado`: saiu da pausa porque o usuário cancelou.
   */
  | { tipo: "orquestrador_continuado"; orquestradorId: string; modo: ModoDaPausa; cancelado?: true };

/**
 * A pergunta de lado (`/btw`): roda numa cópia descartável da sessão, sem
 * entrar na conversa. Passageiro: vai à tela ao vivo como o evento SSE `btw`
 * (`data` = { orquestradorId, ...evento }) e nunca entra no histórico nem no
 * contexto da conversa principal. `texto` é sempre o acumulado.
 */
export type EventoDoBtw =
  | { tipo: "btw_parcial"; btwId: string; texto: string }
  | { tipo: "btw_concluido"; btwId: string; texto: string }
  | { tipo: "btw_falhou"; btwId: string; motivo: string };

/** O nome do evento SSE que leva os `EventoDoBtw`. */
export const EVENTO_SSE_DO_BTW = "btw";

/** Evento já gravado no histórico, com a posição na sequência e o instante. */
export type EventoRegistrado = EventoDeOrquestracao & { sequencia: number; em: string };

/**
 * Sinal de que o Claude está trabalhando num turno. Passageiro: vai para a
 * tela ao vivo, mas não para o histórico — chega a cada segundo enquanto ele
 * raciocina e não muda nada no turno.
 */
export interface SinalDeVida {
  turnoId: string;
  em: string;
  /** Estimativa de tokens de raciocínio do ciclo atual. Zero nos sinais com `diagnostico`. */
  tokensPensando: number;
  /**
   * O que a vigia do turno viu quando o Claude ficou sem dar saída (ver
   * ADR-36), ex.: trabalhando "rodando `npm test` há 6 min"; suspeito "sem
   * saída há 3 min, sem CPU". Ausente nos sinais de raciocínio.
   * `semRetomadaAutomatica`: o sistema não deixa ver os processos (Windows),
   * e a vigia só avisa, sem encerrar nem retomar o turno.
   */
  diagnostico?: { situacao: "trabalhando" | "suspeito"; resumo: string; semRetomadaAutomatica?: true };
}
