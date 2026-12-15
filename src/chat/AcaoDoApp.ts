/**
 * Algo que o Claude propõe fazer no app a partir do chat. Objeto de valor.
 *
 * O chat nunca executa a ação sozinho: ela vira um cartão na tela e só roda
 * quando o usuário clica. As mensagens gravadas antes das ações de subagente
 * só têm `abrir_orquestrador` e continuam válidas.
 *
 * - `abrir_orquestrador`: abrir (ou criar) um Orquestrador na pasta do
 *   projeto, opcionalmente já com um pedido para ele. Sem `novo`, reaproveita
 *   um orquestrador que já existe na pasta (o indicado em `orquestrador`, ou
 *   um que esteja livre) e só cria se não houver nenhum; com `novo: true`,
 *   cria outro orquestrador no mesmo projeto. `nome` é a função sugerida
 *   para o orquestrador que for criado (ex.: "Correção da memória"); quem
 *   reaproveita um existente o ignora.
 * - `criar_subagente`: acrescentar um subagente pronto à biblioteca global.
 * - `editar_subagente`: trocar campos de um subagente pronto existente, pelo
 *   nome; os campos nulos ficam como estão.
 *
 * - `pausar_orquestrador` e `continuar_orquestrador`: pausar o pedido em
 *   andamento de um Orquestrador existente, ou tirá-lo da pausa. Ele é
 *   identificado pelo `id`, já conferido pelo servidor (nome e pasta podem
 *   se repetir e vão para leitura); o estado (trabalhando, pausado) a tela
 *   confere de novo no clique. As gravadas antes do `id` não o têm: a tela
 *   resolve essas pelo nome exato e pela pasta, e recusa se houver mais de um.
 *
 * - `criar_rotina`: criar uma Rotina (nome, gatilho e de 1 a 10 etapas), no
 *   formato que `POST /api/rotinas` aceita. As etapas de pedido já vêm com o
 *   id de um Orquestrador existente, conferido pelo servidor, e com o modo
 *   resolvido: sem indicação é `execucao`, menos no primeiro pedido de uma
 *   Rotina por evento, que nasce em `planejamento` (o evento traz texto de
 *   terceiros). As regras de negócio (horas, limites, integração conectada)
 *   são conferidas ao gravar.
 *
 * As duas de subagente não são conferidas aqui contra a biblioteca: a tela
 * relê a lista no clique e o servidor valida ao gravar.
 */
export type AcaoDoApp =
  | AcaoDeAbrirOrquestrador
  | AcaoDeCriarSubagente
  | AcaoDeEditarSubagente
  | AcaoDePausaDoOrquestrador
  | AcaoDeCriarRotina;

export const MINIMO_DE_ETAPAS_DA_ROTINA_NO_CHAT = 1;
export const MAXIMO_DE_ETAPAS_DA_ROTINA_NO_CHAT = 10;

export const EVENTOS_DO_GITHUB_NO_CHAT = ["pr_aberto", "issue_nova", "ci_quebrado"] as const;
export type EventoDoGithubNoChat = (typeof EVENTOS_DO_GITHUB_NO_CHAT)[number];

export const MODOS_DO_PEDIDO_NO_CHAT = ["execucao", "planejamento"] as const;
export type ModoDoPedidoNoChat = (typeof MODOS_DO_PEDIDO_NO_CHAT)[number];

/**
 * Quando a Rotina proposta dispara: num horário ou por um evento de uma
 * integração (GitHub ou Slack). `palavraChave` só existe quando foi indicada.
 */
export type GatilhoDaRotinaNoChat =
  | { readonly tipo: "diario"; readonly hora: string }
  /** `dias`: de 0 (domingo) a 6 (sábado). */
  | { readonly tipo: "semanal"; readonly dias: readonly number[]; readonly hora: string }
  | { readonly tipo: "intervalo"; readonly minutos: number }
  /** `em`: ISO 8601. */
  | { readonly tipo: "uma_vez"; readonly em: string }
  | {
      readonly tipo: "evento";
      readonly fonte: "github";
      readonly evento: EventoDoGithubNoChat;
      /** "dono/nome". */
      readonly repositorio: string;
      readonly palavraChave?: string;
    }
  | {
      readonly tipo: "evento";
      readonly fonte: "slack";
      readonly evento: "mensagem";
      /** O id do canal. */
      readonly canal: string;
      readonly palavraChave?: string;
    };

export type EtapaDaRotinaNoChat =
  | {
      readonly tipo: "pedido";
      /** O id de um Orquestrador existente, já conferido pelo servidor. */
      readonly orquestradorId: string;
      /** O nome real dele, para leitura no cartão. */
      readonly orquestradorNome: string;
      readonly texto: string;
      readonly modo: ModoDoPedidoNoChat;
    }
  | { readonly tipo: "aprovacao"; readonly mensagem: string }
  | { readonly tipo: "espera"; readonly minutos: number };

export interface AcaoDeCriarRotina {
  readonly tipo: "criar_rotina";
  readonly nome: string;
  readonly gatilho: GatilhoDaRotinaNoChat;
  /** De 1 a 10, na ordem em que rodam. */
  readonly etapas: readonly EtapaDaRotinaNoChat[];
}

export function criarRotina(
  nome: string,
  gatilho: GatilhoDaRotinaNoChat,
  etapas: readonly EtapaDaRotinaNoChat[],
): AcaoDeCriarRotina {
  const gatilhoCopiado = gatilho.tipo === "semanal" ? { ...gatilho, dias: Object.freeze([...gatilho.dias]) } : { ...gatilho };
  return Object.freeze({
    tipo: "criar_rotina",
    nome,
    gatilho: Object.freeze(gatilhoCopiado),
    etapas: Object.freeze(etapas.map((etapa) => Object.freeze({ ...etapa }))),
  });
}

export interface AcaoDeAbrirOrquestrador {
  readonly tipo: "abrir_orquestrador";
  /** Nome da pasta do projeto, como aparece na pasta raiz. */
  readonly projeto: string;
  /** Caminho absoluto da pasta do projeto, resolvido pelo servidor. */
  readonly pasta: string;
  readonly pedido: string | null;
  /** Se cria outro orquestrador no projeto em vez de reaproveitar o existente. */
  readonly novo: boolean;
  /**
   * Nome de um orquestrador existente do projeto que o Claude escolheu para o
   * pedido, já conferido pelo servidor; nulo para a tela escolher.
   */
  readonly orquestrador: string | null;
  /** Nome sugerido (a função dele) para o orquestrador que a ação criar; nulo usa o nome do projeto. */
  readonly nome: string | null;
}

/** Os modelos que o chat pode sugerir: os mesmos que o painel Subagentes oferece. */
export const MODELOS_DO_SUBAGENTE_NO_CHAT = ["herdar", "opus", "sonnet", "haiku"] as const;
export type ModeloDoSubagenteNoChat = (typeof MODELOS_DO_SUBAGENTE_NO_CHAT)[number];

export interface AcaoDeCriarSubagente {
  readonly tipo: "criar_subagente";
  /** Como o Orquestrador o chamará (minúsculas, números e hífen; o servidor confere). */
  readonly nome: string;
  /** Quando usar, uma linha. */
  readonly descricao: string;
  readonly prompt: string;
  /** `herdar` quando o Claude não indicou. */
  readonly modelo: ModeloDoSubagenteNoChat;
}

export interface AcaoDeEditarSubagente {
  readonly tipo: "editar_subagente";
  /** Nome de um subagente pronto existente. */
  readonly nome: string;
  /** Os campos a trocar; nulo fica como está. Pelo menos um vem preenchido. */
  readonly descricao: string | null;
  readonly prompt: string | null;
  readonly modelo: ModeloDoSubagenteNoChat | null;
}

export interface AcaoDePausaDoOrquestrador {
  readonly tipo: "pausar_orquestrador" | "continuar_orquestrador";
  /** O id, o nome real e a pasta de trabalho de um Orquestrador existente. */
  readonly orquestrador: { readonly id: string; readonly nome: string; readonly pasta: string };
}

export function pausaDoOrquestrador(
  tipo: AcaoDePausaDoOrquestrador["tipo"],
  id: string,
  nome: string,
  pasta: string,
): AcaoDePausaDoOrquestrador {
  return Object.freeze({ tipo, orquestrador: Object.freeze({ id, nome, pasta }) });
}

export function abrirOrquestrador(
  projeto: string,
  pasta: string,
  pedido: string | null,
  novo = false,
  orquestrador: string | null = null,
  nome: string | null = null,
): AcaoDeAbrirOrquestrador {
  const pedidoLimpo = pedido === null ? null : pedido.trim();
  return Object.freeze({
    tipo: "abrir_orquestrador",
    projeto,
    pasta,
    pedido: pedidoLimpo === null || pedidoLimpo === "" ? null : pedidoLimpo,
    novo,
    orquestrador,
    nome,
  });
}

export function criarSubagente(
  nome: string,
  descricao: string,
  prompt: string,
  modelo: ModeloDoSubagenteNoChat = "herdar",
): AcaoDeCriarSubagente {
  return Object.freeze({ tipo: "criar_subagente", nome, descricao, prompt, modelo });
}

export function editarSubagente(
  nome: string,
  campos: { descricao?: string | null; prompt?: string | null; modelo?: ModeloDoSubagenteNoChat | null },
): AcaoDeEditarSubagente {
  return Object.freeze({
    tipo: "editar_subagente",
    nome,
    descricao: campos.descricao ?? null,
    prompt: campos.prompt ?? null,
    modelo: campos.modelo ?? null,
  });
}
