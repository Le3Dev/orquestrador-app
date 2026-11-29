import type { AcaoRegistrada, SubagenteNaTela, TurnoNaTela } from "./aplicarEvento";

/** Um passo do fio: uma fala do Orquestrador (ou o passo inicial, sem fala) e os Subagentes que nasceram nela. */
export interface PassoDoFio {
  chave: string;
  /** O texto completo da fala; nulo no passo inicial, anterior a qualquer fala. */
  texto: string | null;
  em: string | null;
  /** Subagentes que trabalharam de verdade (com tokens, ou ainda em execução). */
  subagentes: SubagenteNaTela[];
  /** Subagentes encerrados com 0 tokens: verificações rápidas. */
  verificacoes: SubagenteNaTela[];
}

export interface ModeloDoFio {
  passos: PassoDoFio[];
  /** Comandos de shell que o Orquestrador rodou ele mesmo. */
  comandosDeShell: AcaoRegistrada[];
}

const FERRAMENTAS_DE_SHELL = new Set(["Bash", "PowerShell"]);

function ehVerificacaoRapida(subagente: SubagenteNaTela): boolean {
  return subagente.tokens === 0 && subagente.situacao !== "executando";
}

/** A primeira linha, cortada: o que o Subagente "devolveu", para a linha dele no fio. */
export function devolucaoDoSubagente(subagente: SubagenteNaTela, limite = 140): string {
  const bruto = subagente.resumo.trim() !== "" ? subagente.resumo : (subagente.resultado ?? "");
  const linha = bruto.trim().split("\n")[0] ?? "";
  return linha.length > limite ? `${linha.slice(0, limite)}…` : linha;
}

/**
 * As falas do turno. Estados antigos podem não ter o texto completo: nesse caso, e só enquanto não houver resposta
 * (que repetiria a última fala), valem as primeiras linhas que o log guardou.
 */
function falasDoTurno(turno: TurnoNaTela): { texto: string; em: string | null }[] {
  if (turno.textosDoOrquestrador.length > 0) {
    const horas = turno.emDosTextos;
    const alinhadas = horas !== undefined && horas.length === turno.textosDoOrquestrador.length;
    return turno.textosDoOrquestrador.map((texto, indice) => ({ texto, em: alinhadas ? (horas[indice] ?? null) : null }));
  }
  if (turno.resposta !== null && turno.resposta !== "") {
    return [];
  }
  return turno.log
    .filter((linha) => linha.origem === "orquestrador" && linha.tipo === "texto")
    .map((linha) => ({ texto: linha.texto, em: linha.em }));
}

/** Monta o fio do turno: cada fala vira um passo, com os Subagentes que nasceram nela. */
export function modeloDoFio(turno: TurnoNaTela): ModeloDoFio {
  const falas = falasDoTurno(turno);
  const porPasso: SubagenteNaTela[][] = Array.from({ length: falas.length + 1 }, () => []);
  for (const subagente of turno.subagentes) {
    // Sem `passo` (estado antigo) ou antes de qualquer fala: passo inicial. Depois da última fala: fica nela.
    const indice = Math.min(Math.max(subagente.passo ?? 0, 0), falas.length);
    porPasso[indice]?.push(subagente);
  }
  const passos: PassoDoFio[] = porPasso.flatMap((subagentes, indice) => {
    const fala = indice === 0 ? null : (falas[indice - 1] ?? null);
    if (fala === null && subagentes.length === 0) {
      return [];
    }
    return [
      {
        chave: `passo-${indice}`,
        texto: fala?.texto ?? null,
        em: fala?.em ?? null,
        subagentes: subagentes.filter((subagente) => !ehVerificacaoRapida(subagente)),
        verificacoes: subagentes.filter(ehVerificacaoRapida),
      },
    ];
  });
  return {
    passos,
    comandosDeShell: turno.ferramentasDiretas.filter((acao) => FERRAMENTAS_DE_SHELL.has(acao.ferramenta)),
  };
}
