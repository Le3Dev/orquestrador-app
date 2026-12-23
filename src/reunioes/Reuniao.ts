import { Ata, DadosDaAta } from "./Ata";
import { ErroDeReunioes } from "./ErroDeReunioes";
import { DadosDaFala, Fala } from "./Fala";

export const SITUACOES_DA_REUNIAO = ["gravando", "organizando", "pronta", "erro"] as const;
export type SituacaoDaReuniao = (typeof SITUACOES_DA_REUNIAO)[number];

export const LIMITE_DO_TITULO = 200;
/** Umas 10 horas de conversa: passa disso, a gravação para de aceitar falas. */
export const MAXIMO_DE_FALAS = 20_000;

export interface DadosDaReuniao {
  readonly id: string;
  readonly titulo: string;
  /** ISO 8601. */
  readonly inicio: string;
  /** ISO 8601; só depois de encerrada. */
  readonly fim?: string;
  readonly situacao: SituacaoDaReuniao;
  readonly falas: readonly DadosDaFala[];
  readonly ata?: DadosDaAta;
  /** Só na situação "erro": o que deu errado, para a pessoa ler. */
  readonly erro?: string;
}

/** O que a lista de reuniões mostra, sem as falas. */
export interface ResumoDaReuniao {
  readonly id: string;
  readonly titulo: string;
  readonly inicio: string;
  readonly fim?: string;
  readonly situacao: SituacaoDaReuniao;
  readonly quantidadeDeFalas: number;
  readonly temAta: boolean;
}

export interface NovaReuniao {
  id: string;
  titulo?: string | undefined;
  inicio: Date;
}

function tituloPadrao(inicio: Date): string {
  const quando = inicio.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  return `Reunião de ${quando}`;
}

function minutosESegundos(ms: number): string {
  const totalDeSegundos = Math.floor(ms / 1000);
  const horas = Math.floor(totalDeSegundos / 3600);
  const minutos = Math.floor((totalDeSegundos % 3600) / 60);
  const segundos = totalDeSegundos % 60;
  const mmss = `${String(minutos).padStart(2, "0")}:${String(segundos).padStart(2, "0")}`;
  return horas > 0 ? `${horas}:${mmss}` : mmss;
}

/**
 * Raiz do agregado: uma reunião ou ligação gravada no computador, com as falas
 * transcritas das duas fontes e, depois de organizada, a ata.
 *
 * gravando → organizando → pronta
 *                       ↘ erro → organizando (organizar de novo)
 */
export class Reuniao {
  private constructor(
    readonly id: string,
    private _titulo: string,
    readonly inicio: Date,
    private _fim: Date | null,
    private _situacao: SituacaoDaReuniao,
    private readonly _falas: Fala[],
    private _ata: Ata | null,
    private _erro: string | null,
  ) {}

  static iniciar(nova: NovaReuniao): Reuniao {
    const titulo = (nova.titulo ?? "").trim();
    if (titulo.length > LIMITE_DO_TITULO) {
      throw new ErroDeReunioes("dados_invalidos", `O título deve ter até ${LIMITE_DO_TITULO} caracteres.`);
    }
    return new Reuniao(nova.id, titulo === "" ? tituloPadrao(nova.inicio) : titulo, nova.inicio, null, "gravando", [], null, null);
  }

  static reconstituir(dados: DadosDaReuniao): Reuniao {
    const inicio = new Date(dados.inicio);
    if (Number.isNaN(inicio.getTime())) {
      throw new ErroDeReunioes("dados_invalidos", "A data de início da reunião é inválida.");
    }
    return new Reuniao(
      dados.id,
      dados.titulo.trim().slice(0, LIMITE_DO_TITULO) || tituloPadrao(inicio),
      inicio,
      dados.fim === undefined ? null : new Date(dados.fim),
      dados.situacao,
      dados.falas.map((fala) => Fala.criar(fala)),
      dados.ata === undefined ? null : Ata.criar(dados.ata),
      dados.erro ?? null,
    );
  }

  get titulo(): string {
    return this._titulo;
  }

  get fim(): Date | null {
    return this._fim;
  }

  get situacao(): SituacaoDaReuniao {
    return this._situacao;
  }

  get falas(): readonly Fala[] {
    return [...this._falas];
  }

  get ata(): Ata | null {
    return this._ata;
  }

  get erro(): string | null {
    return this._erro;
  }

  /**
   * Junta as falas que chegaram da tela, em ordem de começo. A mesma fala
   * reenviada (mesma fonte e mesmo começo) é ignorada: o envio pode se repetir.
   * Devolve quantas entraram.
   */
  acrescentarFalas(novas: readonly DadosDaFala[]): number {
    if (this._situacao !== "gravando") {
      throw new ErroDeReunioes("situacao_invalida", "Esta reunião já foi encerrada: não recebe mais falas.");
    }
    const falas = novas.map((dados) => Fala.criar(dados));
    let acrescentadas = 0;
    for (const fala of falas) {
      if (this._falas.some((existente) => existente.mesmaQue(fala))) continue;
      if (this._falas.length >= MAXIMO_DE_FALAS) {
        throw new ErroDeReunioes("dados_invalidos", `A reunião chegou ao limite de ${MAXIMO_DE_FALAS} falas.`);
      }
      this._falas.push(fala);
      acrescentadas++;
    }
    this._falas.sort((a, b) => a.inicioMs - b.inicioMs || a.origem.localeCompare(b.origem));
    return acrescentadas;
  }

  encerrar(fim: Date): void {
    if (this._situacao !== "gravando") {
      throw new ErroDeReunioes("situacao_invalida", "Esta reunião já foi encerrada.");
    }
    this._fim = fim;
    this._situacao = "organizando";
  }

  registrarAta(ata: Ata): void {
    if (this._situacao !== "organizando") {
      throw new ErroDeReunioes("situacao_invalida", "A ata só é registrada enquanto a reunião está sendo organizada.");
    }
    this._ata = ata;
    this._erro = null;
    this._situacao = "pronta";
  }

  registrarFalha(mensagem: string): void {
    if (this._situacao !== "organizando" && this._situacao !== "gravando") {
      throw new ErroDeReunioes("situacao_invalida", "Esta reunião não está em andamento.");
    }
    this._fim ??= new Date(this.inicio.getTime() + this.duracaoMs());
    this._erro = mensagem.trim() || "Não foi possível organizar a reunião.";
    this._situacao = "erro";
  }

  /** Depois de um erro (ou para refazer a ata), volta a organizar com as mesmas falas. */
  organizarDeNovo(): void {
    if (this._situacao !== "erro" && this._situacao !== "pronta") {
      throw new ErroDeReunioes("situacao_invalida", "Só dá para organizar de novo uma reunião encerrada.");
    }
    this._erro = null;
    this._situacao = "organizando";
  }

  temFalas(): boolean {
    return this._falas.length > 0;
  }

  /** Até a última fala (ou até o fim, se já encerrada). */
  duracaoMs(): number {
    if (this._fim !== null) return Math.max(0, this._fim.getTime() - this.inicio.getTime());
    return this._falas.reduce((maior, fala) => Math.max(maior, fala.fimMs), 0);
  }

  /** A transcrição legível, uma fala por linha, para o modelo e para o arquivo da ata. */
  transcricao(): string {
    return this._falas
      .map((fala) => `[${minutosESegundos(fala.inicioMs)}] ${fala.origem === "voce" ? "Você" : "Outras pessoas"}: ${fala.texto}`)
      .join("\n");
  }

  resumo(): ResumoDaReuniao {
    return {
      id: this.id,
      titulo: this._titulo,
      inicio: this.inicio.toISOString(),
      ...(this._fim === null ? {} : { fim: this._fim.toISOString() }),
      situacao: this._situacao,
      quantidadeDeFalas: this._falas.length,
      temAta: this._ata !== null,
    };
  }

  paraDados(): DadosDaReuniao {
    return {
      id: this.id,
      titulo: this._titulo,
      inicio: this.inicio.toISOString(),
      ...(this._fim === null ? {} : { fim: this._fim.toISOString() }),
      situacao: this._situacao,
      falas: this._falas.map((fala) => fala.paraDados()),
      ...(this._ata === null ? {} : { ata: this._ata.paraDados() }),
      ...(this._erro === null ? {} : { erro: this._erro }),
    };
  }
}
