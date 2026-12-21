import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

import { gravarAtomicamente } from "../infraestrutura/arquivos/RepositorioDeNotasEmArquivo";
import type { ConsumoDoTurno } from "../orquestracao/ConsumoDoTurno";
import { ConsumoDoDia, DadosDoConsumoDoDia, diaLocal, diaLocalAntes } from "./ConsumoDoDia";

const NOME_DO_ARQUIVO = "consumo-da-equipe.json";
/** Quantos dias ficam guardados (o de hoje incluído). */
export const DIAS_GUARDADOS = 40;

/**
 * Soma o consumo de cada turno no seu dia e guarda os últimos 40 dias em
 * `<pastaDeDados>/consumo-da-equipe.json` (gravação atômica, uma de cada vez).
 * Mantém tudo em memória; o disco só recebe cópias.
 */
export class AcumuladorDeConsumoDoDia {
  private readonly dias = new Map<string, ConsumoDoDia>();
  private fila: Promise<void> = Promise.resolve();

  private constructor(
    private readonly arquivo: string,
    private readonly agora: () => Date,
  ) {}

  static async abrir(pastaDeDados: string, agora: () => Date = () => new Date()): Promise<AcumuladorDeConsumoDoDia> {
    await mkdir(pastaDeDados, { recursive: true });
    const acumulador = new AcumuladorDeConsumoDoDia(path.join(pastaDeDados, NOME_DO_ARQUIVO), agora);
    await acumulador.carregar();
    return acumulador;
  }

  /** Soma um turno no dia em que ele terminou e grava. */
  async somar(fimDoTurno: Date, turno: ConsumoDoTurno): Promise<void> {
    const dia = diaLocal(fimDoTurno);
    const atual = this.dias.get(dia) ?? ConsumoDoDia.vazio(dia);
    this.dias.set(dia, atual.somarTurno(turno));
    this.podar();
    await this.gravar();
  }

  /** O consumo dos últimos `quantidade` dias (hoje incluído), só os dias com registro, do mais antigo ao mais novo. */
  ultimosDias(quantidade: number): ConsumoDoDia[] {
    const desde = diaLocalAntes(this.agora(), quantidade - 1);
    return [...this.dias.values()].filter((c) => c.dia >= desde).sort((a, b) => a.dia.localeCompare(b.dia));
  }

  /** Esperar as gravações pendentes (testes e encerramento). */
  async gravacoesPendentes(): Promise<void> {
    await this.fila;
  }

  private podar(): void {
    const desde = diaLocalAntes(this.agora(), DIAS_GUARDADOS - 1);
    for (const dia of [...this.dias.keys()]) {
      if (dia < desde) this.dias.delete(dia);
    }
  }

  private gravar(): Promise<void> {
    const conteudo = JSON.stringify(
      { dias: [...this.dias.values()].sort((a, b) => a.dia.localeCompare(b.dia)).map((c) => c.paraDados()) },
      null,
      2,
    );
    const proxima = this.fila.then(() => gravarAtomicamente(this.arquivo, conteudo));
    this.fila = proxima.catch(() => undefined);
    return proxima;
  }

  private async carregar(): Promise<void> {
    let bruto: string;
    try {
      bruto = await readFile(this.arquivo, "utf8");
    } catch (erro) {
      if ((erro as NodeJS.ErrnoException).code === "ENOENT") return;
      throw erro;
    }
    try {
      const json = JSON.parse(bruto) as { dias?: unknown };
      if (!Array.isArray(json.dias)) return;
      for (const item of json.dias) {
        try {
          const consumo = ConsumoDoDia.criar(item as DadosDoConsumoDoDia);
          this.dias.set(consumo.dia, consumo);
        } catch {
          // Item corrompido: descarta só ele.
        }
      }
      this.podar();
    } catch (erro) {
      console.warn("[consumo-da-equipe] Arquivo do consumo ilegível; recomeçando do zero:", erro);
    }
  }
}
