import { ErroDeReunioes } from "./ErroDeReunioes";

/** Quem falou: "voce" é o microfone da pessoa; "outras" é o som do computador (os outros participantes). */
export const ORIGENS_DA_FALA = ["voce", "outras"] as const;
export type OrigemDaFala = (typeof ORIGENS_DA_FALA)[number];

export const LIMITE_DO_TEXTO_DA_FALA = 5_000;

export interface DadosDaFala {
  readonly origem: OrigemDaFala;
  readonly texto: string;
  /** Desde o início da reunião, em ms. */
  readonly inicioMs: number;
  readonly fimMs: number;
}

/**
 * Objeto de valor: um trecho transcrito da reunião, de uma das duas fontes.
 * Imutável; definido só pelo estado.
 */
export class Fala implements DadosDaFala {
  private constructor(
    readonly origem: OrigemDaFala,
    readonly texto: string,
    readonly inicioMs: number,
    readonly fimMs: number,
  ) {
    Object.freeze(this);
  }

  static criar(dados: DadosDaFala): Fala {
    if (!ORIGENS_DA_FALA.includes(dados.origem)) {
      throw new ErroDeReunioes("dados_invalidos", 'A origem da fala deve ser "voce" ou "outras".');
    }
    const texto = dados.texto.trim();
    if (texto === "") {
      throw new ErroDeReunioes("dados_invalidos", "A fala precisa ter texto.");
    }
    if (texto.length > LIMITE_DO_TEXTO_DA_FALA) {
      throw new ErroDeReunioes("dados_invalidos", `Cada fala deve ter até ${LIMITE_DO_TEXTO_DA_FALA} caracteres.`);
    }
    if (!Number.isFinite(dados.inicioMs) || !Number.isFinite(dados.fimMs) || dados.inicioMs < 0) {
      throw new ErroDeReunioes("dados_invalidos", "Os tempos da fala devem ser números a partir de zero.");
    }
    if (dados.fimMs < dados.inicioMs) {
      throw new ErroDeReunioes("dados_invalidos", "A fala não pode terminar antes de começar.");
    }
    return new Fala(dados.origem, texto, Math.round(dados.inicioMs), Math.round(dados.fimMs));
  }

  /** A mesma fala chegando de novo (o envio foi repetido): mesma fonte e mesmo começo. */
  mesmaQue(outra: DadosDaFala): boolean {
    return this.origem === outra.origem && this.inicioMs === Math.round(outra.inicioMs);
  }

  paraDados(): DadosDaFala {
    return { origem: this.origem, texto: this.texto, inicioMs: this.inicioMs, fimMs: this.fimMs };
  }
}
