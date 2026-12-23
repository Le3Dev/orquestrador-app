/** Quanto vale um código de pareamento depois de gerado. */
export const VALIDADE_DO_CODIGO_EM_MS = 15 * 60 * 1000;

export interface DadosDoBot {
  id: number;
  usuario: string;
  nome: string;
}

export interface DadosDoVinculo {
  bot: DadosDoBot;
  /** O código do `/start` que vincula a conversa; some ao ser usado (uso único). */
  pareamento: { codigo: string; expiraEm: string } | null;
  /** A ÚNICA conversa atendida, depois do pareamento. */
  chat: { id: number; nome: string } | null;
  /** O maior `update_id` já processado: o próximo getUpdates pede a partir dele + 1 (idempotência). */
  ultimaAtualizacao: number;
  /** O Orquestrador "Assistente do Telegram", criado no primeiro pedido. */
  assistenteId: string | null;
}

export type ResultadoDoPareamento =
  | "vinculado"
  | "ja_vinculado"
  | "outro_chat"
  | "codigo_invalido"
  | "codigo_expirado";

/**
 * Entidade (raiz do agregado): o bot que a pessoa criou no @BotFather e a
 * conversa do celular dela vinculada a ele. Guarda o pareamento por código de
 * uso único, quem pode falar com o bot e até onde as mensagens já foram lidas.
 * O token do bot não fica aqui: é segredo e vai cifrado pelo repositório.
 */
export class VinculoDoTelegram {
  private constructor(private estado: DadosDoVinculo) {}

  static novo(bot: DadosDoBot, codigo: string, agora: Date): VinculoDoTelegram {
    const vinculo = new VinculoDoTelegram({ bot, pareamento: null, chat: null, ultimaAtualizacao: 0, assistenteId: null });
    vinculo.gerarCodigo(codigo, agora);
    return vinculo;
  }

  static reconstituir(dados: DadosDoVinculo): VinculoDoTelegram {
    return new VinculoDoTelegram(structuredClone(dados));
  }

  get dados(): Readonly<DadosDoVinculo> {
    return structuredClone(this.estado);
  }

  get chatVinculado(): number | null {
    return this.estado.chat?.id ?? null;
  }

  get assistenteId(): string | null {
    return this.estado.assistenteId;
  }

  get ultimaAtualizacao(): number {
    return this.estado.ultimaAtualizacao;
  }

  /** O código ainda vale (existe e não expirou). */
  codigoValido(agora: Date): string | null {
    const pareamento = this.estado.pareamento;
    if (pareamento === null || Date.parse(pareamento.expiraEm) <= agora.getTime()) {
      return null;
    }
    return pareamento.codigo;
  }

  /** `https://t.me/<bot>?start=<codigo>` (deep linking), enquanto o código valer e não houver conversa vinculada. */
  linkDePareamento(agora: Date): string | null {
    const codigo = this.codigoValido(agora);
    if (codigo === null || this.estado.chat !== null) {
      return null;
    }
    return `https://t.me/${this.estado.bot.usuario}?start=${codigo}`;
  }

  /** Troca o código (o anterior deixa de valer). Só antes de haver uma conversa vinculada. */
  gerarCodigo(codigo: string, agora: Date): void {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(codigo)) {
      throw new Error("Código de pareamento fora do formato do Telegram.");
    }
    this.estado.pareamento = {
      codigo,
      expiraEm: new Date(agora.getTime() + VALIDADE_DO_CODIGO_EM_MS).toISOString(),
    };
  }

  /** O primeiro `/start <codigo>` certo vincula a conversa; o código é de uso único. */
  parear(chatId: number, nome: string, codigo: string, agora: Date): ResultadoDoPareamento {
    if (this.estado.chat !== null) {
      return this.estado.chat.id === chatId ? "ja_vinculado" : "outro_chat";
    }
    const pareamento = this.estado.pareamento;
    if (pareamento === null || pareamento.codigo !== codigo) {
      return "codigo_invalido";
    }
    if (Date.parse(pareamento.expiraEm) <= agora.getTime()) {
      this.estado.pareamento = null;
      return "codigo_expirado";
    }
    this.estado.chat = { id: chatId, nome };
    this.estado.pareamento = null;
    return "vinculado";
  }

  atende(chatId: number): boolean {
    return this.estado.chat !== null && this.estado.chat.id === chatId;
  }

  /** Registra o `update_id`; devolve false se ele já foi processado (o Telegram reenviou). */
  registrarAtualizacao(atualizacaoId: number): boolean {
    if (atualizacaoId <= this.estado.ultimaAtualizacao) {
      return false;
    }
    this.estado.ultimaAtualizacao = atualizacaoId;
    return true;
  }

  definirAssistente(orquestradorId: string): void {
    this.estado.assistenteId = orquestradorId;
  }
}
