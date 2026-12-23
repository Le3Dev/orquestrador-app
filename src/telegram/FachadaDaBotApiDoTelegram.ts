/**
 * Fachada da Bot API do Telegram (https://core.telegram.org/bots/api): o
 * ÚNICO ponto do app que fala com o Telegram. Converte os tipos da API para
 * os do contexto e as falhas para `ErroDaBotApi`. O token nunca aparece em
 * mensagens de erro nem no log (ele vai no caminho da URL).
 */

/** Subconjunto dos objetos da Bot API que o app usa. Os nomes seguem a API (camada anticorrupção). */
export interface UsuarioDoTelegram {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
}

export interface ChatDoTelegram {
  id: number;
  type: string;
  first_name?: string;
  last_name?: string;
  username?: string;
}

export interface ArquivoDeVozDoTelegram {
  file_id: string;
  duration?: number;
  mime_type?: string;
  file_size?: number;
}

export interface MensagemDoTelegram {
  message_id: number;
  from?: UsuarioDoTelegram;
  chat: ChatDoTelegram;
  text?: string;
  voice?: ArquivoDeVozDoTelegram;
  audio?: ArquivoDeVozDoTelegram;
}

export interface ToqueNoBotaoDoTelegram {
  id: string;
  from: UsuarioDoTelegram;
  message?: MensagemDoTelegram;
  data?: string;
}

export interface AtualizacaoDoTelegram {
  update_id: number;
  message?: MensagemDoTelegram;
  callback_query?: ToqueNoBotaoDoTelegram;
}

export interface BotDoTelegram {
  id: number;
  /** O @ do bot, sem a arroba: vai no link t.me. */
  usuario: string;
  nome: string;
}

export interface BotaoDaMensagem {
  texto: string;
  /** `callback_data`: até 64 bytes. */
  acao: string;
}

/** Limites da Bot API (sem servidor local). */
export const TAMANHO_MAXIMO_DA_MENSAGEM = 4096;
export const TAMANHO_MAXIMO_DO_DOCUMENTO = 50 * 1024 * 1024;
export const TAMANHO_MAXIMO_DO_DOWNLOAD = 20 * 1024 * 1024;

export type TipoDaFalhaDaBotApi =
  /** Sem rede, tempo esgotado ou o Telegram fora do ar (5xx): vale tentar de novo. */
  | "rede"
  /** 401/404: o token não vale (revogado, digitado errado). */
  | "token_recusado"
  /** 409: outro programa lê as mensagens deste bot (outro getUpdates ou um webhook). */
  | "conflito"
  /** 429: muitas chamadas; `esperarSegundos` diz quanto esperar. */
  | "limite"
  /** Qualquer outra recusa da API (400, 403...). */
  | "recusado";

export class ErroDaBotApi extends Error {
  constructor(
    readonly tipo: TipoDaFalhaDaBotApi,
    mensagem: string,
    readonly status: number | null = null,
    readonly esperarSegundos: number | null = null,
  ) {
    super(mensagem);
    this.name = "ErroDaBotApi";
  }
}

interface RespostaDaApi<T> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
  parameters?: { retry_after?: number };
}

export interface OpcoesDaFachada {
  fetch?: typeof fetch;
  /** Padrão: https://api.telegram.org (os testes trocam). */
  base?: string;
}

const BASE_DA_API = "https://api.telegram.org";

/** Token no formato do @BotFather: `<número>:<35+ caracteres>`. Não garante que vale (isso é o getMe). */
export const FORMATO_DO_TOKEN = /^\d{5,20}:[A-Za-z0-9_-]{30,100}$/;

function ehAborto(erro: unknown): boolean {
  return erro instanceof Error && (erro.name === "AbortError" || erro.name === "TimeoutError");
}

export class FachadaDaBotApiDoTelegram {
  private readonly fetch: typeof fetch;
  private readonly base: string;
  private token: string | null = null;

  constructor(opcoes: OpcoesDaFachada = {}) {
    this.fetch = opcoes.fetch ?? ((entrada, init) => fetch(entrada, init));
    this.base = (opcoes.base ?? BASE_DA_API).replace(/\/+$/, "");
  }

  definirToken(token: string | null): void {
    this.token = token;
  }

  temToken(): boolean {
    return this.token !== null;
  }

  /** `getMe`. Com `token`, testa esse token (antes de salvá-lo) em vez do atual. */
  async obterBot(token?: string): Promise<BotDoTelegram> {
    const bot = await this.chamar<UsuarioDoTelegram>("getMe", {}, undefined, token);
    return { id: bot.id, usuario: bot.username ?? "", nome: bot.first_name ?? bot.username ?? "" };
  }

  /** `deleteWebhook`: com webhook ligado, o getUpdates é recusado (409). Mantém as mensagens pendentes. */
  async removerWebhook(token?: string): Promise<void> {
    await this.chamar<boolean>("deleteWebhook", { drop_pending_updates: false }, undefined, token);
  }

  /** `getUpdates` em long polling: espera até `timeoutSegundos` por novidades. */
  buscarAtualizacoes(deslocamento: number, timeoutSegundos: number, sinal: AbortSignal): Promise<AtualizacaoDoTelegram[]> {
    return this.chamar<AtualizacaoDoTelegram[]>(
      "getUpdates",
      { offset: deslocamento, timeout: timeoutSegundos, allowed_updates: ["message", "callback_query"] },
      sinal,
    );
  }

  /** `sendMessage` em texto simples (sem parse_mode: nada a escapar). Devolve o id da mensagem. */
  async enviarMensagem(chatId: number, texto: string, botoes: readonly BotaoDaMensagem[] = []): Promise<number> {
    const corpo: Record<string, unknown> = { chat_id: chatId, text: texto };
    if (botoes.length > 0) {
      corpo.reply_markup = { inline_keyboard: [botoes.map((botao) => ({ text: botao.texto, callback_data: botao.acao }))] };
    }
    const mensagem = await this.chamar<MensagemDoTelegram>("sendMessage", corpo);
    return mensagem.message_id;
  }

  /** `editMessageReplyMarkup` sem teclado: tira os botões de uma mensagem já decidida. */
  async removerBotoes(chatId: number, mensagemId: number): Promise<void> {
    await this.chamar<unknown>("editMessageReplyMarkup", {
      chat_id: chatId,
      message_id: mensagemId,
      reply_markup: { inline_keyboard: [] },
    });
  }

  /** `answerCallbackQuery`: obrigatório a cada toque, senão o botão fica "carregando" no celular. */
  async responderToque(toqueId: string, texto?: string): Promise<void> {
    await this.chamar<boolean>("answerCallbackQuery", texto === undefined ? { callback_query_id: toqueId } : { callback_query_id: toqueId, text: texto });
  }

  /** `sendChatAction` typing: dura ~5 s ou até a próxima mensagem. */
  async avisarDigitando(chatId: number): Promise<void> {
    await this.chamar<boolean>("sendChatAction", { chat_id: chatId, action: "typing" });
  }

  /** `sendDocument` em multipart/form-data. */
  async enviarDocumento(chatId: number, nome: string, conteudo: Uint8Array, legenda?: string): Promise<void> {
    if (conteudo.byteLength > TAMANHO_MAXIMO_DO_DOCUMENTO) {
      throw new ErroDaBotApi("recusado", "O arquivo passa de 50 MB, o limite do Telegram para bots.");
    }
    const formulario = new FormData();
    formulario.append("chat_id", String(chatId));
    if (legenda !== undefined && legenda !== "") {
      formulario.append("caption", legenda.slice(0, 1024));
    }
    const copia = new Uint8Array(conteudo.byteLength);
    copia.set(conteudo);
    formulario.append("document", new Blob([copia.buffer]), nome);
    await this.chamar<unknown>("sendDocument", formulario);
  }

  /** `getFile` + download de `/file/bot<token>/<file_path>` (até 20 MB). */
  async baixarArquivo(arquivoId: string, sinal?: AbortSignal): Promise<Uint8Array> {
    const arquivo = await this.chamar<{ file_path?: string; file_size?: number }>("getFile", { file_id: arquivoId }, sinal);
    if (arquivo.file_path === undefined || arquivo.file_path === "") {
      throw new ErroDaBotApi("recusado", "O Telegram não liberou o arquivo para download (pode passar de 20 MB).");
    }
    const token = this.tokenAtual();
    let resposta: Response;
    try {
      resposta = await this.fetch(`${this.base}/file/bot${token}/${arquivo.file_path}`, sinal === undefined ? {} : { signal: sinal });
    } catch (erro) {
      if (ehAborto(erro)) throw erro;
      throw new ErroDaBotApi("rede", "Sem conexão com o Telegram para baixar o arquivo.");
    }
    if (!resposta.ok) {
      throw new ErroDaBotApi(resposta.status >= 500 ? "rede" : "recusado", `O Telegram recusou o download (${resposta.status}).`, resposta.status);
    }
    const dados = new Uint8Array(await resposta.arrayBuffer());
    if (dados.byteLength > TAMANHO_MAXIMO_DO_DOWNLOAD) {
      throw new ErroDaBotApi("recusado", "O arquivo passa de 20 MB.");
    }
    return dados;
  }

  private tokenAtual(token?: string): string {
    const escolhido = token ?? this.token;
    if (escolhido === null || escolhido === "") {
      throw new ErroDaBotApi("token_recusado", "Nenhum bot do Telegram configurado.");
    }
    return escolhido;
  }

  private async chamar<T>(metodo: string, corpo: Record<string, unknown> | FormData, sinal?: AbortSignal, token?: string): Promise<T> {
    const endereco = `${this.base}/bot${this.tokenAtual(token)}/${metodo}`;
    const init: RequestInit =
      corpo instanceof FormData
        ? { method: "POST", body: corpo }
        : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) };
    if (sinal !== undefined) init.signal = sinal;

    let resposta: Response;
    try {
      resposta = await this.fetch(endereco, init);
    } catch (erro) {
      if (ehAborto(erro)) throw erro;
      throw new ErroDaBotApi("rede", `Sem conexão com o Telegram (${metodo}).`);
    }

    const json = (await resposta.json().catch(() => null)) as RespostaDaApi<T> | null;
    if (resposta.ok && json !== null && json.ok && json.result !== undefined) {
      return json.result;
    }
    const status = json?.error_code ?? resposta.status;
    const descricao = json?.description ?? `HTTP ${resposta.status}`;
    if (status === 401 || status === 404) {
      throw new ErroDaBotApi("token_recusado", `O Telegram não reconheceu o token do bot (${metodo}).`, status);
    }
    if (status === 409) {
      throw new ErroDaBotApi("conflito", `Outro programa está lendo as mensagens deste bot (${metodo}: ${descricao}).`, status);
    }
    if (status === 429) {
      throw new ErroDaBotApi("limite", `Muitas chamadas ao Telegram (${metodo}).`, status, json?.parameters?.retry_after ?? null);
    }
    if (status >= 500) {
      throw new ErroDaBotApi("rede", `O Telegram está instável (${metodo}: ${status}).`, status);
    }
    throw new ErroDaBotApi("recusado", `O Telegram recusou ${metodo}: ${descricao}`, status);
  }
}
