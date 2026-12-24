import type { CategoriaDoAnexo } from "../orquestracao/Anexo";
import { copiarPergunta, PerguntaDoApp } from "../perguntas/PerguntaDoApp";
import type { AcaoDoApp } from "./AcaoDoApp";
import type { CausaDaFalhaDaResposta, UsoDaResposta } from "./MotorDeChat";
import { ehOrigemDaPergunta, OrigemDaPergunta } from "./OrigemDaPergunta";

export type PapelNaConversa = "usuario" | "claude";

export type SituacaoDaMensagem = "respondendo" | "concluida" | "falhou" | "cancelada";

/** Imagem ou documento anexado a uma pergunta: o arquivo guardado e o nome original. */
export interface AnexoDaMensagem {
  arquivo: string;
  nome: string;
  tipoDeMidia: string;
  categoria: CategoriaDoAnexo;
  /** Ausente nos anexos gravados antes do campo (só imagens). */
  tamanhoEmBytes?: number;
}

/**
 * Dados gravados antes dos documentos: as imagens ficavam em `imagens`, sem
 * categoria. Só serve para reabrir conversas antigas.
 */
type ImagemAntigaDaMensagem = Omit<AnexoDaMensagem, "categoria">;

/** O que o Claude tentou fazer e precisa da autorização do usuário. */
export type AcaoQuePedeAutorizacao = "editar" | "rodar_comando";

/**
 * A primeira ação de uma resposta que não aconteceu por falta de
 * autorização: editar um arquivo ou rodar um comando. Objeto de valor.
 */
export interface AutorizacaoPendente {
  readonly acao: AcaoQuePedeAutorizacao;
  /** O caminho do arquivo (`editar`) ou o comando (`rodar_comando`). */
  readonly detalhe: string;
}

export interface DadosDaMensagemDoChat {
  id: string;
  papel: PapelNaConversa;
  texto: string;
  anexos: AnexoDaMensagem[];
  /** Só em mensagens gravadas antes dos documentos: o que hoje é `anexos`, só de imagens. Nunca é gravado. */
  imagens?: ImagemAntigaDaMensagem[];
  criadaEm: string;
  situacao: SituacaoDaMensagem;
  acoes: AcaoDoApp[];
  /** Perguntas com opções clicáveis da resposta; ausente nas mensagens gravadas antes do campo (vale []). */
  perguntas: PerguntaDoApp[];
  /** Avisos legíveis: ações ignoradas, ações bloqueadas, o motivo de uma falha. */
  avisos: string[];
  uso: UsoDaResposta | null;
  /** Só numa resposta concluída; nulo em mensagens gravadas antes do campo. */
  autorizacaoPendente: AutorizacaoPendente | null;
  /**
   * Só numa pergunta que não foi digitada (ex.: detectada pela escuta). Ausente
   * nas digitadas, nas respostas e nas mensagens gravadas antes do campo.
   */
  origem?: OrigemDaPergunta;
  /**
   * Desde quando a resposta em andamento está pausada (processo congelado),
   * em ISO. Só existe enquanto a pausa dura: ausente nas demais mensagens.
   */
  pausadaDesde?: string;
  /** Só numa resposta que falhou por uma causa que muda a tela (ex.: "login_expirado"); ausente nas demais. */
  causaDaFalha?: CausaDaFalhaDaResposta;
  /**
   * Como o usuário resolveu cada cartão de ação da resposta, pela posição em
   * `acoes` (texto). Só existe depois da primeira resolução: ausente nas
   * mensagens gravadas antes do campo.
   */
  acoesResolvidas?: Record<string, ResolucaoDaAcao>;
}

/** `feita`: o cartão foi executado (criada, aplicada...); `descartada`: o usuário o dispensou. */
export type ResolucaoDaAcao = "feita" | "descartada";

export function ehResolucaoDaAcao(valor: unknown): valor is ResolucaoDaAcao {
  return valor === "feita" || valor === "descartada";
}

/**
 * Uma fala da conversa do chat: a pergunta do usuário ou a resposta do
 * Claude. Objeto interno do agregado `ConversaDoChat` — só muda por ele.
 *
 * A pergunta já nasce concluída; a resposta nasce "respondendo", acumula o
 * texto que chega aos poucos e termina concluída, com falha ou cancelada.
 */
export class MensagemDoChat {
  private constructor(
    public readonly id: string,
    public readonly papel: PapelNaConversa,
    private textoAtual: string,
    public readonly anexos: readonly AnexoDaMensagem[],
    private readonly criadaEmMs: number,
    private situacaoAtual: SituacaoDaMensagem,
    private acoesAtuais: readonly AcaoDoApp[],
    private perguntasAtuais: readonly PerguntaDoApp[],
    private avisosAtuais: readonly string[],
    private usoAtual: UsoDaResposta | null,
    private autorizacaoPendenteAtual: AutorizacaoPendente | null,
    /** De onde veio a pergunta, quando não foi digitada; ausente nas demais mensagens. */
    public readonly origem?: OrigemDaPergunta,
    /** Desde quando a resposta está pausada (ms); nulo fora da pausa. */
    private pausadaDesdeMs: number | null = null,
    private acoesResolvidasAtuais: Readonly<Record<string, ResolucaoDaAcao>> = {},
    private causaDaFalhaAtual: CausaDaFalhaDaResposta | null = null,
  ) {}

  static pergunta(
    id: string,
    texto: string,
    anexos: readonly AnexoDaMensagem[],
    agora: Date,
    origem?: OrigemDaPergunta,
  ): MensagemDoChat {
    return new MensagemDoChat(
      id,
      "usuario",
      texto,
      anexos.map((anexo) => ({ ...anexo })),
      agora.getTime(),
      "concluida",
      [],
      [],
      [],
      null,
      null,
      ehOrigemDaPergunta(origem) ? origem : undefined,
    );
  }

  static resposta(id: string, agora: Date): MensagemDoChat {
    return new MensagemDoChat(id, "claude", "", [], agora.getTime(), "respondendo", [], [], [], null, null);
  }

  static reconstituir(dados: DadosDaMensagemDoChat): MensagemDoChat {
    return new MensagemDoChat(
      dados.id,
      dados.papel,
      dados.texto,
      // Conversas gravadas antes dos documentos guardavam só imagens, em `imagens`.
      dados.anexos ?? (dados.imagens ?? []).map((imagem) => ({ ...imagem, categoria: "imagem" as const })),
      Date.parse(dados.criadaEm),
      dados.situacao,
      dados.acoes ?? [],
      (dados.perguntas ?? []).map(copiarPergunta),
      dados.avisos ?? [],
      dados.uso ?? null,
      copiarAutorizacaoPendente(dados.autorizacaoPendente ?? null),
      // O arquivo pode trazer qualquer coisa: só uma origem conhecida sobrevive.
      ehOrigemDaPergunta(dados.origem) ? dados.origem : undefined,
      dados.situacao === "respondendo" && typeof dados.pausadaDesde === "string"
        ? Date.parse(dados.pausadaDesde)
        : null,
      copiarResolucoes(dados.acoesResolvidas),
      // Só uma causa conhecida sobrevive, e só numa resposta que falhou.
      dados.situacao === "falhou" && dados.causaDaFalha === "login_expirado" ? "login_expirado" : null,
    );
  }

  get texto(): string {
    return this.textoAtual;
  }

  get situacao(): SituacaoDaMensagem {
    return this.situacaoAtual;
  }

  get respondendo(): boolean {
    return this.situacaoAtual === "respondendo";
  }

  /** Se a resposta em andamento está pausada (o processo do Claude Code congelado). */
  get pausada(): boolean {
    return this.respondendo && this.pausadaDesdeMs !== null;
  }

  get autorizacaoPendente(): AutorizacaoPendente | null {
    return this.autorizacaoPendenteAtual;
  }

  get perguntas(): readonly PerguntaDoApp[] {
    return this.perguntasAtuais;
  }

  get quantidadeDeAcoes(): number {
    return this.acoesAtuais.length;
  }

  resolucaoDaAcao(indice: number): ResolucaoDaAcao | undefined {
    return this.acoesResolvidasAtuais[String(indice)];
  }

  /** Guarda como o usuário resolveu o cartão da ação `indice`. */
  resolverAcao(indice: number, resolucao: ResolucaoDaAcao): void {
    this.acoesResolvidasAtuais = { ...this.acoesResolvidasAtuais, [String(indice)]: resolucao };
  }

  acrescentar(trecho: string): void {
    this.textoAtual += trecho;
  }

  pausar(agora: Date): void {
    this.pausadaDesdeMs = agora.getTime();
  }

  continuar(): void {
    this.pausadaDesdeMs = null;
  }

  concluir(
    texto: string,
    acoes: readonly AcaoDoApp[],
    avisos: readonly string[],
    uso: UsoDaResposta,
    autorizacaoPendente: AutorizacaoPendente | null,
    perguntas: readonly PerguntaDoApp[] = [],
  ): void {
    this.textoAtual = texto;
    this.acoesAtuais = [...acoes];
    this.perguntasAtuais = perguntas.map(copiarPergunta);
    this.avisosAtuais = [...avisos];
    this.usoAtual = uso;
    this.autorizacaoPendenteAtual = copiarAutorizacaoPendente(autorizacaoPendente);
    this.situacaoAtual = "concluida";
    this.pausadaDesdeMs = null;
  }

  /** Guarda o texto que chegou até a falha; o motivo vira aviso, para a tela mostrar. */
  falhar(motivo: string, uso: UsoDaResposta | null, causa?: CausaDaFalhaDaResposta): void {
    this.avisosAtuais = [...this.avisosAtuais, motivo];
    this.causaDaFalhaAtual = causa ?? null;
    this.usoAtual = uso;
    this.situacaoAtual = "falhou";
    this.pausadaDesdeMs = null;
  }

  cancelar(): void {
    this.situacaoAtual = "cancelada";
    this.pausadaDesdeMs = null;
  }

  paraDados(): DadosDaMensagemDoChat {
    return {
      id: this.id,
      papel: this.papel,
      texto: this.textoAtual,
      anexos: this.anexos.map((anexo) => ({ ...anexo })),
      criadaEm: new Date(this.criadaEmMs).toISOString(),
      situacao: this.situacaoAtual,
      acoes: this.acoesAtuais.map((acao) => ({ ...acao })),
      perguntas: this.perguntasAtuais.map(copiarPergunta),
      avisos: [...this.avisosAtuais],
      uso: this.usoAtual === null ? null : { ...this.usoAtual },
      autorizacaoPendente: this.autorizacaoPendenteAtual === null ? null : { ...this.autorizacaoPendenteAtual },
      // Só quando existe: as mensagens sem origem continuam com o mesmo formato de antes.
      ...(this.origem === undefined ? {} : { origem: this.origem }),
      // Idem: só durante a pausa, as demais mensagens ficam como antes.
      ...(this.pausadaDesdeMs === null ? {} : { pausadaDesde: new Date(this.pausadaDesdeMs).toISOString() }),
      // Idem: só depois da primeira resolução de um cartão.
      ...(Object.keys(this.acoesResolvidasAtuais).length === 0 ? {} : { acoesResolvidas: { ...this.acoesResolvidasAtuais } }),
      // Idem: só na resposta que falhou por uma causa que muda a tela.
      ...(this.causaDaFalhaAtual === null ? {} : { causaDaFalha: this.causaDaFalhaAtual }),
    };
  }
}

/** O arquivo pode trazer qualquer coisa: só índices numéricos com resolução conhecida sobrevivem. */
function copiarResolucoes(dados: unknown): Record<string, ResolucaoDaAcao> {
  const copia: Record<string, ResolucaoDaAcao> = {};
  if (typeof dados === "object" && dados !== null) {
    for (const [chave, valor] of Object.entries(dados)) {
      if (/^\d+$/.test(chave) && ehResolucaoDaAcao(valor)) {
        copia[chave] = valor;
      }
    }
  }
  return copia;
}

/** Cópia congelada, só com os dois campos: o objeto de valor não muda depois de criado. */
function copiarAutorizacaoPendente(pendente: AutorizacaoPendente | null): AutorizacaoPendente | null {
  return pendente === null ? null : Object.freeze({ acao: pendente.acao, detalhe: pendente.detalhe });
}
