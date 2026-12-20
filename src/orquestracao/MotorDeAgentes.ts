import type { VinculadoNoPrompt } from "../vinculos/BlocosDeVinculo";
import { CategoriaDoAnexo } from "./Anexo";
import type { ComandoDoTurno } from "./ComandosDoMotor";
import type { EstadoDoBloco } from "./BlocoDeConfiguracaoIncremental";
import { ConfiguracaoDoOrquestrador } from "./ConfiguracaoDoOrquestrador";
import { EventoDoMotor, UsoDoTurno } from "./EventoDeOrquestracao";
import { ItemLigado } from "./InstrucoesDoOrquestrador";
import { InstrucoesAplicadas } from "./InstrucoesPersonalizadas";
import { ModoDoTurno } from "./ModoDoTurno";
import { Motor } from "./Motor";
import { PastaDeTrabalho } from "./PastaDeTrabalho";
import type { OrigemDoPedido } from "./PedidoNaFila";
import { DadosDoSubagentePronto } from "./SubagentesProntos";

/** Arquivo (imagem ou documento) anexado ao pedido, já guardado em disco. */
export interface AnexoDoPedido {
  caminho: string;
  nome: string;
  categoria: CategoriaDoAnexo;
  tipoDeMidia: string;
  /** Nome do formato para o usuário: "Imagem", "PDF", "Excel"... */
  rotulo: string;
  tamanhoEmBytes: number;
  /** Texto extraído (Word, Excel, PowerPoint modernos) gravado ao lado; nulo sem extração. */
  caminhoDoTexto: string | null;
  /** Formato binário antigo (.doc, .xls): sem texto extraído. */
  legado: boolean;
}

export interface PedidoDeTurno {
  orquestradorId: string;
  /**
   * A sessão do motor em uso (`motor`). No Claude Code é o id que o app
   * gerou; nos motores que criam a própria sessão, o id que eles devolveram
   * (`ResultadoDoTurno.sessaoDoMotor`), ou `""` enquanto não criaram nenhuma.
   */
  sessaoId: string;
  /** Falso no primeiro turno: o motor cria a sessão; verdadeiro nos seguintes: retoma. */
  sessaoIniciada: boolean;
  /**
   * O motor que executa o Orquestrador neste turno: o configurado ou, quando o
   * principal bateu no limite, um da reserva. `configuracao` já vem com os
   * papéis e os modelos desse motor (`ConfiguracaoDoOrquestrador.paraMotor`).
   */
  motor: Motor;
  /**
   * O que a sessão deste motor não viu da conversa (turnos de outro motor
   * desde a última participação dele), para ele assumir sem perder o fio;
   * nulo quando a sessão já sabe tudo. Ver `contextoDaTroca`.
   */
  contextoDaTroca: string | null;
  /**
   * A pasta de configuração da conta do Claude (principal ou secundária) que
   * atende este turno: vai ao processo do Claude Code em `CLAUDE_CONFIG_DIR`.
   * Nula ou ausente: o login padrão da máquina (`~/.claude`). Só o Claude Code usa.
   */
  pastaDeConfiguracaoDoClaude?: string | null;
  texto: string;
  configuracao: ConfiguracaoDoOrquestrador;
  /** No planejamento, os agentes só leem, seja qual for o nível da configuração. */
  modo: ModoDoTurno;
  pastaDeTrabalho: PastaDeTrabalho;
  /** Só as imagens vão inline para o Claude; os documentos ele abre pelo caminho. */
  anexos: readonly AnexoDoPedido[];
  /** Pasta dos anexos, liberada para leitura dos agentes; nula sem anexos. */
  pastaDosAnexos: string | null;
  /**
   * Pasta de entrada dos artefatos deste Orquestrador (caminho absoluto): o
   * Orquestrador e os Subagentes podem gravar nela em qualquer nível de
   * permissão e no planejamento. O motor a cria se não existir.
   */
  pastaDeArtefatos: string;
  /**
   * Instruções personalizadas que valem neste pedido (as do Orquestrador ou o
   * padrão global), resolvidas quando o turno começou; nulas sem nenhuma.
   */
  instrucoes: InstrucoesAplicadas | null;
  /**
   * Sem instruções neste pedido, mas a conversa já recebeu instruções em
   * pedidos anteriores (que seguem no histórico): avisar que deixaram de valer.
   */
  revogarInstrucoesAnteriores: boolean;
  /**
   * Subagentes prontos da biblioteca do usuário, capturados quando o turno
   * começou: vão no `agentes.json` ao lado do executor e são listados no bloco
   * do pedido. Lista vazia: tudo como antes.
   */
  subagentesProntos: readonly DadosDoSubagentePronto[];
  /**
   * Os itens que o usuário ligou ao Orquestrador no canvas (notas, prévias,
   * artefatos), mandados com o pedido: vão no bloco `<itens-ligados>` da
   * mensagem. Ausente ou vazio: nenhum.
   */
  itensLigados?: readonly ItemLigado[] | undefined;
  /**
   * Os endereços das prévias ao vivo abertas no canvas quando o pedido saiu:
   * entram numa linha da mensagem, para o Orquestrador fechar as que não
   * servem mais. Ausente ou vazio: nenhuma linha.
   */
  previasAbertas?: readonly string[] | undefined;
  /**
   * Os Orquestradores vinculados a este, com as notas compartilhadas, lidos
   * quando o turno começou: vão no bloco `<vinculos>` da mensagem. Ausente ou
   * vazio: nenhum.
   */
  vinculados?: readonly VinculadoNoPrompt[] | undefined;
  /** De quem veio o pedido, quando é a mensagem de um Orquestrador vinculado. Ausente: do usuário. */
  origemDaMensagem?: OrigemDoPedido | null | undefined;
  /**
   * O último bloco `<configuracao-do-pedido>` completo enviado à sessão do
   * Claude Code (ausente: manda completo). Só o Claude Code o usa; os outros
   * motores recebem sempre o bloco completo.
   */
  blocoDaSessao?: EstadoDoBloco | null | undefined;
  /** Guarda o estado do bloco depois do pedido; `null` apaga (histórico compactado): o próximo vai completo. */
  aoEnviarBloco?: ((estado: EstadoDoBloco | null) => void) | undefined;
  /**
   * O turno executa um comando de barra: `texto` vai cru ao motor (Claude
   * Code) ou vira a chamada do protocolo (Codex), sem o bloco de
   * configuração e sem mexer no estado dele (só o `/compact` o apaga, pela
   * fronteira de compactação). Ausente ou nulo nos pedidos normais.
   */
  comando?: ComandoDoTurno | null | undefined;
}

/** Por que um turno falhou, quando dá para saber. */
/** `login_expirado`: a sessão de login da conta expirou ou foi revogada; só um novo login resolve (o app não retoma sozinho). */
export type CausaDaFalha = "silencio" | "limite_de_uso" | "sobrecarga" | "rede" | "login_expirado" | "outro";

/**
 * `sessaoDoMotor`, em qualquer dos dois resultados: o id da sessão que o motor
 * criou neste turno (Codex, Copilot), que o agregado guarda para retomá-la nos
 * turnos seguintes desse motor. Ausente quando o motor não criou nenhuma; o
 * Claude Code nunca o informa (usa o id gerado pelo app).
 */
export type ResultadoDoTurno =
  | { sucesso: true; resposta: string; uso: UsoDoTurno; sessaoDoMotor?: string }
  | {
      sucesso: false;
      motivo: string;
      uso: UsoDoTurno | null;
      /** Ausente = "outro". */
      causa?: CausaDaFalha;
      /** Só em "limite_de_uso", quando o motor informa quando libera (ISO). */
      liberaEm?: string | null;
      sessaoDoMotor?: string;
    };

/** Razão do abort que pede ao motor um resultado de falha por silêncio (`causa: "silencio"`). */
export const ABORTO_POR_SILENCIO = "silencio";

/**
 * Quem de fato executa o Orquestrador e seus Subagentes.
 *
 * Porta do domínio: hoje é o Claude Code em modo headless, que usa o login da
 * assinatura do usuário; para oferecer o app a outras pessoas num servidor,
 * basta outro adaptador (Agent SDK com API key) sem mexer no domínio.
 *
 * Quando `sinal` é abortado, o motor encerra tudo o que lançou e resolve a
 * promessa — cabe ao chamador saber que foi um cancelamento. Com
 * `sinal.reason === "silencio"` (a autorrecuperação desistiu de esperar), o
 * motor resolve `{ sucesso: false, causa: "silencio", … }`.
 */
export interface MotorDeAgentes {
  executarTurno(
    pedido: PedidoDeTurno,
    aoObservar: (evento: EventoDoMotor) => void,
    sinal: AbortSignal,
    /** Chamado a cada linha que o processo escreve (stdout ou stderr), inclusive as que não viram evento; no máximo uma vez por segundo. */
    aoReceberLinha?: () => void,
  ): Promise<ResultadoDoTurno>;
}
