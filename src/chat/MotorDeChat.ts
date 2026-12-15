import type { CategoriaDoAnexo } from "../orquestracao/Anexo";
import type { EsforcoDeRaciocinio } from "../orquestracao/EsforcoDeRaciocinio";
import type { JanelaDaCota } from "../orquestracao/EventoDeOrquestracao";
import type { ModeloDoMotor } from "../orquestracao/ModeloDoMotor";
import type { Motor } from "../orquestracao/Motor";
import type { HistoricoDaConversa } from "./HistoricoDoChat";
import type { AutorizacaoPendente } from "./MensagemDoChat";

/** Arquivo (imagem ou documento) anexado à pergunta, já guardado em disco. */
export interface AnexoDaPergunta {
  /** Caminho absoluto do arquivo; do que é imagem, o motor lê e envia o conteúdo junto com o texto. */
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

/** Tudo o que o motor precisa para responder uma pergunta do chat rápido. */
export interface PerguntaAoMotorDeChat {
  /** O motor que responde (o escolhido no chat ou, no Automático, o motor padrão efetivo). */
  motor: Motor;
  /** Identificador da conversa; no Claude Code, o da sessão; o mesmo em todas as perguntas da conversa. */
  sessaoId: string;
  /** Claude Code: falso na primeira pergunta (cria a sessão com `--session-id`); verdadeiro nas seguintes (`--resume`). */
  sessaoIniciada: boolean;
  /**
   * Nos outros motores, a sessão que este motor já abriu nesta conversa (a
   * thread do Codex, a sessão ACP), para retomar; nula: abrir uma nova. O
   * motor informa a sessão aberta no evento `sessao_aberta`.
   */
  sessaoDoMotor: string | null;
  /**
   * As trocas anteriores da conversa: o motor que abre sessão nova (ou retoma
   * uma que não viu tudo) as leva, resumidas, no início da mensagem.
   */
  historico: HistoricoDaConversa;
  /** Texto final enviado pelo stdin, já com o bloco `<contexto-do-app>`. */
  mensagem: string;
  /** Instruções fixas do chat, acrescentadas ao prompt de sistema (`--append-system-prompt-file`). */
  instrucoes: string;
  /** Só as imagens vão inline para o Claude; os documentos ele abre pelo caminho. */
  anexos: readonly AnexoDaPergunta[];
  /** Pasta onde os anexos estão, liberada para leitura; nula quando não há anexos. */
  pastaDosAnexos: string | null;
  /** Pasta de trabalho do processo (cwd); criada se não existir. */
  pastaDaSessao: string;
  /**
   * Raiz dos projetos: leitura sempre; edição e comandos só com
   * `alteracoesAutorizadas` (arquivos `.env*` continuam negados).
   */
  pastaDosProjetos: string;
  /**
   * Pasta de entrada dos artefatos do chat (caminho absoluto): gravar nela é
   * sempre permitido, com ou sem `alteracoesAutorizadas`, e nunca pede
   * autorização. O motor a cria se não existir.
   */
  pastaDeArtefatos: string;
  /** No Claude Code, um apelido do Claude; nos outros motores, `padrao` ou o id de um modelo. */
  modelo: ModeloDoMotor;
  /** Só vale no Claude Code. */
  esforco: EsforcoDeRaciocinio;
  /** Se o chat pode publicar artefatos online no claude.ai (ferramenta `Artifact`). */
  permitirArtefatosOnline: boolean;
  /**
   * Se o usuário autorizou editar arquivos e rodar comandos nesta conversa.
   * Sem autorização, a tentativa é negada e volta como `autorizacaoPendente`.
   */
  alteracoesAutorizadas: boolean;
  /**
   * A pasta do projeto de que a pergunta fala (dentro da raiz), para achar o
   * `CLAUDE.md` e as skills dele; nula ou ausente: só as instruções globais.
   */
  pastaDoProjeto?: string | null;
  /**
   * Fora do Claude Code (que lê os próprios arquivos), o bloco
   * `<instrucoes-do-usuario>` com o `CLAUDE.md` e as skills; vazio ou ausente:
   * nada a levar. Preenchido pelo roteador do chat, e o motor o leva ao abrir
   * a sessão.
   */
  instrucoesDoUsuario?: string;
  /**
   * Verdadeiro nas perguntas da escuta (`origem: "escuta"`): o motor deve
   * respondê-las pelo processo deixado pronto por `preparar`, se ele ainda
   * valer (ver `MotorDeChat.preparar`). Ausente ou falso (pergunta digitada):
   * a resposta NÃO vem do processo pronto, e o motor o descarta.
   */
  usarProcessoPronto?: boolean;
}

/**
 * O que `MotorDeChat.preparar` recebe: o mesmo que `responder`, menos o que é
 * da pergunta em si (mensagem, anexos e a pasta do projeto de que ela fala).
 * `modelo` e `esforco` já são os da resposta da escuta (`modeloDaRespostaDaEscuta`).
 */
export type PreparoDoMotorDeChat = Omit<
  PerguntaAoMotorDeChat,
  "mensagem" | "anexos" | "pastaDosAnexos" | "pastaDoProjeto" | "usarProcessoPronto"
>;

/** O que acontece enquanto o motor responde, para a tela acompanhar ao vivo. */
export type EventoDoMotorDeChat =
  /**
   * A sessão foi aberta (já existe em disco), mesmo antes de qualquer texto.
   * `sessaoDoMotor`: o id que o motor deu a ela (thread do Codex, sessão ACP);
   * ausente no Claude Code, cuja sessão é a `sessaoId` da conversa.
   */
  | { tipo: "sessao_aberta"; sessaoDoMotor?: string }
  /** Pedaço de texto da resposta, na ordem em que é gerado. */
  | { tipo: "trecho_da_resposta"; texto: string }
  /** O motor usou uma ferramenta (pesquisa na web, leitura, edição, comando…); `detalhe` é um resumo curto da entrada. */
  | { tipo: "ferramenta_do_chat"; ferramenta: string; detalhe: string }
  /** Situação da cota da assinatura do Claude. */
  | { tipo: "uso_da_cota"; janelas: JanelaDaCota[] };

/** Consumo de uma resposta. */
export interface UsoDaResposta {
  /** Tempo de relógio, do início do processo ao fim. */
  duracaoMs: number;
  /** Entrada + criação de cache + leitura de cache. */
  tokensDeEntrada: number;
  tokensDeSaida: number;
  /** ID do modelo que mais gerou saída (ex.: `claude-opus-5-5`); nulo se o motor não informou. */
  modeloUsado: string | null;
}

export type ResultadoDaResposta =
  | {
      sucesso: true;
      resposta: string;
      uso: UsoDaResposta;
      /** A primeira edição ou comando negado por falta de autorização; nulo se não houve. */
      autorizacaoPendente: AutorizacaoPendente | null;
      /** Outras ações bloqueadas (leitura de `.env*`, regra fixa do app), já legíveis. */
      avisos: string[];
    }
  | { sucesso: false; motivo: string; uso: UsoDaResposta | null };

/** Porta do chat rápido para o motor que gera as respostas. */
export interface MotorDeChat {
  /** Com `sinal` abortado, encerra o processo e resolve; o chamador sabe que foi cancelamento. */
  responder(
    pergunta: PerguntaAoMotorDeChat,
    aoObservar: (evento: EventoDoMotorDeChat) => void,
    sinal: AbortSignal,
  ): Promise<ResultadoDaResposta>;

  /**
   * OPCIONAL. Abre (ou retoma a sessão em) um processo do motor e o deixa
   * "pronto" para as próximas perguntas da escuta, que então respondem sem
   * pagar a abertura (`PerguntaAoMotorDeChat.usarProcessoPronto`). Resolve
   * quando o processo está pronto; rejeita com mensagem clara se não deu.
   * Chamar de novo com os mesmos dados não faz nada; com dados que não batem
   * com o processo atual, o descarta e reabre. Há no máximo UM processo pronto.
   *
   * Regras de validade que o motor deve respeitar:
   * - o processo pronto só serve a uma pergunta cuja sessão (`sessaoId` e
   *   `sessaoDoMotor`), `modelo`, `esforco`, `alteracoesAutorizadas`,
   *   `permitirArtefatosOnline` e pastas (`pastaDaSessao`, `pastaDosProjetos`,
   *   `pastaDeArtefatos`) batam com as do `preparar` que o abriu; se algo não
   *   bate, o motor o descarta e responde pelo caminho normal (processo novo);
   * - toda resposta que NÃO vem do processo pronto (pergunta digitada, isto é,
   *   sem `usarProcessoPronto`) o invalida: o motor o descarta e só o reabre
   *   num novo `preparar`;
   * - morte do processo, timeout ou erro nele: o motor o descarta e a pergunta
   *   segue pelo caminho normal (nunca falha só por isso); o `preparar` seguinte
   *   reabre;
   * - cancelar uma resposta (`sinal`) interrompe só o turno, ou descarta o
   *   processo se não houver como interromper só o turno.
   *
   * Motor que não implementa: nada é preparado e as perguntas seguem como sempre.
   */
  preparar?(preparo: PreparoDoMotorDeChat): Promise<void>;

  /**
   * OPCIONAL. Encerra o processo pronto, se houver. Idempotente: sem processo
   * pronto, ou chamado várias vezes, não faz nada e nunca rejeita.
   */
  liberar?(): Promise<void>;
}
