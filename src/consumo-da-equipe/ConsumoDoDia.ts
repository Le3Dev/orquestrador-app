import type { ConsumoDoTurno } from "../orquestracao/ConsumoDoTurno";

export interface DadosDoConsumoDoDia {
  dia: string;
  pedidos: number;
  subagentes: number;
  tokensDeEntrada: number;
  tokensDeSaida: number;
}

const FORMATO_DO_DIA = /^\d{4}-\d{2}-\d{2}$/;

function inteiro(nome: string, valor: unknown): number {
  if (typeof valor !== "number" || !Number.isInteger(valor) || valor < 0) {
    throw new Error(`Consumo do dia inválido: "${nome}" deve ser um inteiro maior ou igual a zero.`);
  }
  return valor;
}

/** Data local no formato "AAAA-MM-DD" (o dia do usuário, não o UTC). */
export function diaLocal(data: Date): string {
  const ano = String(data.getFullYear()).padStart(4, "0");
  const mes = String(data.getMonth() + 1).padStart(2, "0");
  const dia = String(data.getDate()).padStart(2, "0");
  return `${ano}-${mes}-${dia}`;
}

/** O dia local `dias` dias antes de `data` (respeita o horário de verão). */
export function diaLocalAntes(data: Date, dias: number): string {
  return diaLocal(new Date(data.getFullYear(), data.getMonth(), data.getDate() - dias));
}

/**
 * Resumo de uso de um dia de quem ocupa um assento de equipe: quantos pedidos
 * (turnos medidos), quantos subagentes e quantos tokens de entrada e de saída.
 * Nunca guarda conteúdo. Objeto de valor (imutável).
 */
export class ConsumoDoDia {
  private constructor(
    public readonly dia: string,
    public readonly pedidos: number,
    public readonly subagentes: number,
    public readonly tokensDeEntrada: number,
    public readonly tokensDeSaida: number,
  ) {
    Object.freeze(this);
  }

  static criar(dados: DadosDoConsumoDoDia): ConsumoDoDia {
    if (typeof dados.dia !== "string" || !FORMATO_DO_DIA.test(dados.dia)) {
      throw new Error('Consumo do dia inválido: "dia" deve estar no formato AAAA-MM-DD.');
    }
    return new ConsumoDoDia(
      dados.dia,
      inteiro("pedidos", dados.pedidos),
      inteiro("subagentes", dados.subagentes),
      inteiro("tokensDeEntrada", dados.tokensDeEntrada),
      inteiro("tokensDeSaida", dados.tokensDeSaida),
    );
  }

  static vazio(dia: string): ConsumoDoDia {
    return ConsumoDoDia.criar({ dia, pedidos: 0, subagentes: 0, tokensDeEntrada: 0, tokensDeSaida: 0 });
  }

  /**
   * Um novo consumo com mais um turno: 1 pedido, os subagentes medidos e os
   * tokens do principal mais os dos subagentes. Tokens de entrada = entrada
   * sem cache + escrita no cache + leitura do cache (tudo o que o modelo leu);
   * tokens de saída = os gerados.
   */
  somarTurno(turno: ConsumoDoTurno): ConsumoDoDia {
    const total = turno.total();
    return new ConsumoDoDia(
      this.dia,
      this.pedidos + 1,
      this.subagentes + turno.subagentesMedidos,
      this.tokensDeEntrada + total.entrada + total.criacaoDeCache + total.leituraDeCache,
      this.tokensDeSaida + total.saida,
    );
  }

  paraDados(): DadosDoConsumoDoDia {
    return {
      dia: this.dia,
      pedidos: this.pedidos,
      subagentes: this.subagentes,
      tokensDeEntrada: this.tokensDeEntrada,
      tokensDeSaida: this.tokensDeSaida,
    };
  }
}
