/**
 * Equipes (venda por assentos): a empresa contrata N assentos; o gestor vincula
 * o e-mail de cada membro a um assento e passa a ele o código de ativação.
 * Os dados vivem no serviço de licenças; aqui ficam só os tipos do app.
 */

export type PlanoDaEquipe = "mensal" | "anual";

export interface ConsumoDoMes {
  readonly pedidos: number;
  readonly subagentes: number;
  readonly tokens: number;
}

export interface Equipe {
  readonly id: string;
  readonly razaoSocial: string;
  readonly cnpj: string;
  readonly assentosContratados: number;
  readonly assentosOcupados: number;
  readonly plano: PlanoDaEquipe;
  readonly situacao: string;
  readonly pagaAte: number | null;
  /** Quantos assentos ocupados passam do contratado (0 = nenhum). */
  readonly assentosExcedentes: number;
}

export interface Assento {
  readonly id: string;
  readonly email: string | null;
  readonly gestor: boolean;
  readonly codigoDeAtivacao: string | null;
  readonly vinculadoEm: number | null;
  readonly ultimoUsoEm: number | null;
  readonly consumoDoMes: ConsumoDoMes | null;
}

export interface MinhaEquipe {
  readonly equipe: Equipe;
  readonly assentos: readonly Assento[];
}

/** O que a tela precisa saber sem ir à rede: mostrar ou não "Minha equipe". */
export interface SituacaoNaEquipe {
  readonly ehGestor: boolean;
  readonly equipe: { readonly id: string; readonly nome: string } | null;
}

/** Erro com o status HTTP e o `motivo` do contrato, repassados à tela. */
export class ErroDaEquipe extends Error {
  constructor(
    readonly status: number,
    readonly motivo: string,
    mensagem: string,
  ) {
    super(mensagem);
    this.name = "ErroDaEquipe";
  }
}
