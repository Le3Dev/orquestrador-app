import { MarcaDosArquivos, ArquivosGerados } from "./ArquivosGerados";
import { AssistenteDoTelegram, ResultadoDoAssistente } from "./AssistenteDoTelegram";
import { AtualizacaoDoTelegram, BotaoDaMensagem, BotDoTelegram, ErroDaBotApi } from "./FachadaDaBotApiDoTelegram";
import { RepositorioDoVinculoDoTelegram } from "./RepositorioDoVinculoDoTelegram";
import { BotApiDoTelegram } from "./ServicoDoTelegram";
import { DadosDoVinculo, VinculoDoTelegram } from "./VinculoDoTelegram";

export const TOKEN = "123456789:AAEhBOweik6ad9r_QXMENQjcrGbqCr4K-ab";
export const BOT: BotDoTelegram = { id: 123456789, usuario: "meu_assistente_bot", nome: "Meu Assistente" };

export type ChamadaDoBot =
  | { metodo: "enviarMensagem"; chatId: number; texto: string; botoes: readonly BotaoDaMensagem[] }
  | { metodo: "removerBotoes"; chatId: number; mensagemId: number }
  | { metodo: "responderToque"; toqueId: string; texto: string | undefined }
  | { metodo: "enviarDocumento"; chatId: number; nome: string; tamanho: number }
  | { metodo: "baixarArquivo"; arquivoId: string };

/** Bot API falsa: nada sai para o Telegram de verdade. */
export class BotFalso implements BotApiDoTelegram {
  token: string | null = null;
  chamadas: ChamadaDoBot[] = [];
  digitando = 0;
  bot: BotDoTelegram = BOT;
  falhaDoGetMe: ErroDaBotApi | null = null;
  audio = new Uint8Array([1, 2, 3]);
  private proximoId = 100;

  definirToken(token: string | null): void {
    this.token = token;
  }
  async obterBot(): Promise<BotDoTelegram> {
    if (this.falhaDoGetMe !== null) throw this.falhaDoGetMe;
    return this.bot;
  }
  async removerWebhook(): Promise<void> {}
  async enviarMensagem(chatId: number, texto: string, botoes: readonly BotaoDaMensagem[] = []): Promise<number> {
    this.chamadas.push({ metodo: "enviarMensagem", chatId, texto, botoes });
    return this.proximoId++;
  }
  async removerBotoes(chatId: number, mensagemId: number): Promise<void> {
    this.chamadas.push({ metodo: "removerBotoes", chatId, mensagemId });
  }
  async responderToque(toqueId: string, texto?: string): Promise<void> {
    this.chamadas.push({ metodo: "responderToque", toqueId, texto });
  }
  async avisarDigitando(): Promise<void> {
    this.digitando++;
  }
  async enviarDocumento(chatId: number, nome: string, conteudo: Uint8Array): Promise<void> {
    this.chamadas.push({ metodo: "enviarDocumento", chatId, nome, tamanho: conteudo.byteLength });
  }
  async baixarArquivo(arquivoId: string): Promise<Uint8Array> {
    this.chamadas.push({ metodo: "baixarArquivo", arquivoId });
    return this.audio;
  }

  textos(chatId?: number): string[] {
    return this.chamadas.flatMap((chamada) =>
      chamada.metodo === "enviarMensagem" && (chatId === undefined || chamada.chatId === chatId) ? [chamada.texto] : [],
    );
  }
  ultimaComBotoes(): Extract<ChamadaDoBot, { metodo: "enviarMensagem" }> | undefined {
    return this.chamadas.filter((c): c is Extract<ChamadaDoBot, { metodo: "enviarMensagem" }> => c.metodo === "enviarMensagem" && c.botoes.length > 0).at(-1);
  }
}

export class RepositorioEmMemoria implements RepositorioDoVinculoDoTelegram {
  dados: DadosDoVinculo | null = null;
  token: string | null = null;
  gravacoes = 0;

  buscar(): VinculoDoTelegram | null {
    return this.dados === null ? null : VinculoDoTelegram.reconstituir(this.dados);
  }
  lerToken(): string | null {
    return this.token;
  }
  async salvar(vinculo: VinculoDoTelegram, token?: string): Promise<void> {
    this.dados = structuredClone(vinculo.dados);
    if (token !== undefined) this.token = token;
    this.gravacoes++;
  }
  async remover(): Promise<void> {
    this.dados = null;
    this.token = null;
  }
}

type Roteiro = (texto: string) => Promise<ResultadoDoAssistente>;

export class AssistenteFalso implements AssistenteDoTelegram {
  pedidos: string[] = [];
  aprovados = 0;
  descartados = 0;
  criados = 0;
  roteiro: Roteiro = async (texto) => ({ situacao: "concluido", resposta: `Feito: ${texto}` });
  aoAprovar: () => Promise<ResultadoDoAssistente> = async () => ({ situacao: "concluido", resposta: "Plano feito." });

  async garantir(idAtual: string | null): Promise<string> {
    if (idAtual !== null) return idAtual;
    this.criados++;
    return "assistente-1";
  }
  pedir(_id: string, texto: string): Promise<ResultadoDoAssistente> {
    this.pedidos.push(texto);
    return this.roteiro(texto);
  }
  aprovarPlano(): Promise<ResultadoDoAssistente> {
    this.aprovados++;
    return this.aoAprovar();
  }
  async descartarPlano(): Promise<void> {
    this.descartados++;
  }
}

export class ArquivosFalsos implements ArquivosGerados {
  novos: string[] = [];
  async marcar(orquestradorId: string): Promise<MarcaDosArquivos> {
    return { orquestradorId, inicioEmMs: 0 };
  }
  async novosDesde(): Promise<readonly string[]> {
    const novos = this.novos;
    this.novos = [];
    return novos;
  }
}

let proximaAtualizacao = 1;
export function mensagem(chatId: number, texto: string, extras: { tipo?: string; nome?: string } = {}): AtualizacaoDoTelegram {
  return {
    update_id: proximaAtualizacao++,
    message: {
      message_id: proximaAtualizacao,
      from: { id: chatId, first_name: extras.nome ?? "Ana" },
      chat: { id: chatId, type: extras.tipo ?? "private" },
      text: texto,
    },
  };
}
export function voz(chatId: number, duracao = 5): AtualizacaoDoTelegram {
  return {
    update_id: proximaAtualizacao++,
    message: {
      message_id: proximaAtualizacao,
      from: { id: chatId, first_name: "Ana" },
      chat: { id: chatId, type: "private" },
      voice: { file_id: "voz-1", duration: duracao, mime_type: "audio/ogg" },
    },
  };
}
export function toque(chatId: number, acao: string): AtualizacaoDoTelegram {
  return {
    update_id: proximaAtualizacao++,
    callback_query: {
      id: `toque-${proximaAtualizacao}`,
      from: { id: chatId },
      message: { message_id: 1, chat: { id: chatId, type: "private" } },
      data: acao,
    },
  };
}
