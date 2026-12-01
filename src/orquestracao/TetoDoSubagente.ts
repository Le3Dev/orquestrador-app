import { ErroDeOrquestracao } from "./ErroDeOrquestracao";

/**
 * Teto de um subagente: o máximo de dinheiro (US$) e de turnos que ele pode
 * gastar antes de ser interrompido. Objeto de valor imutável. Evita os pedidos
 * de cauda (subagentes que giram sem fim e custam dezenas de dólares).
 */
export class TetoDoSubagente {
  static readonly CUSTO_MAXIMO_PADRAO_USD = 4;
  static readonly TURNOS_MAXIMOS_PADRAO = 80;

  private constructor(
    readonly custoMaximoUsd: number,
    readonly turnosMaximos: number,
  ) {}

  static padrao(): TetoDoSubagente {
    return new TetoDoSubagente(TetoDoSubagente.CUSTO_MAXIMO_PADRAO_USD, TetoDoSubagente.TURNOS_MAXIMOS_PADRAO);
  }

  static criar(custoMaximoUsd: number, turnosMaximos: number): TetoDoSubagente {
    if (!Number.isFinite(custoMaximoUsd) || custoMaximoUsd <= 0) {
      throw new ErroDeOrquestracao("dados_invalidos", "O custo máximo do subagente deve ser um valor positivo.");
    }
    if (!Number.isInteger(turnosMaximos) || turnosMaximos <= 0) {
      throw new ErroDeOrquestracao("dados_invalidos", "O máximo de turnos do subagente deve ser um inteiro positivo.");
    }
    return new TetoDoSubagente(custoMaximoUsd, turnosMaximos);
  }
}
