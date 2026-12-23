import { z } from "zod";

import { ErroDeReunioes } from "./ErroDeReunioes";

export const LIMITES_DA_ATA = {
  resumo: 10_000,
  item: 1_000,
  itens: 100,
  assunto: 300,
  corpo: 20_000,
} as const;

export interface DadosDaTarefa {
  readonly oque: string;
  readonly quem?: string;
  readonly quando?: string;
}

export interface DadosDoEmailDeRetorno {
  readonly assunto: string;
  readonly corpo: string;
}

export interface DadosDaAta {
  readonly resumo: string;
  readonly decisoes: readonly string[];
  readonly tarefas: readonly DadosDaTarefa[];
  readonly emailDeRetorno: DadosDoEmailDeRetorno;
}

/** O formato pedido ao modelo; "quem" e "quando" podem vir nulos quando a reunião não disse. */
const esquemaDaRespostaDoModelo = z.object({
  resumo: z.string(),
  decisoes: z.array(z.string()).default([]),
  tarefas: z
    .array(
      z.object({
        oque: z.string(),
        quem: z.string().nullable().optional(),
        quando: z.string().nullable().optional(),
      }),
    )
    .default([]),
  emailDeRetorno: z.object({ assunto: z.string(), corpo: z.string() }),
});

const MENSAGEM_FORA_DO_FORMATO =
  "O modelo devolveu a ata fora do formato esperado (resumo, decisões, tarefas e e-mail de retorno). Tente organizar de novo.";

/** Lê o JSON da resposta; se veio texto ou cercas em volta, usa o trecho entre a primeira `{` e a última `}`. */
function lerJson(resposta: string): unknown {
  const inicio = resposta.indexOf("{");
  const fim = resposta.lastIndexOf("}");
  if (inicio === -1 || fim <= inicio) {
    throw new ErroDeReunioes("falha_do_motor", "O modelo não devolveu a ata em JSON. Tente organizar de novo.");
  }
  try {
    return JSON.parse(resposta.slice(inicio, fim + 1));
  } catch {
    throw new ErroDeReunioes("falha_do_motor", "O modelo devolveu uma ata que não é um JSON válido. Tente organizar de novo.");
  }
}

function aparar(texto: string, limite: number): string {
  return texto.trim().slice(0, limite);
}

function opcional(texto: string | null | undefined): string | undefined {
  const aparado = aparar(texto ?? "", LIMITES_DA_ATA.item);
  return aparado === "" ? undefined : aparado;
}

/**
 * Objeto de valor: o que a reunião produziu (resumo, decisões, tarefas e um
 * rascunho de e-mail de retorno). Imutável, inclusive as listas.
 */
export class Ata implements DadosDaAta {
  private constructor(
    readonly resumo: string,
    readonly decisoes: readonly string[],
    readonly tarefas: readonly DadosDaTarefa[],
    readonly emailDeRetorno: DadosDoEmailDeRetorno,
  ) {
    Object.freeze(this);
  }

  static criar(dados: DadosDaAta): Ata {
    const resumo = aparar(dados.resumo, LIMITES_DA_ATA.resumo);
    if (resumo === "") {
      throw new ErroDeReunioes("dados_invalidos", "A ata precisa de um resumo.");
    }
    const decisoes = dados.decisoes
      .map((decisao) => aparar(decisao, LIMITES_DA_ATA.item))
      .filter((decisao) => decisao !== "")
      .slice(0, LIMITES_DA_ATA.itens);
    const tarefas = dados.tarefas
      .map((tarefa): DadosDaTarefa | null => {
        const oque = aparar(tarefa.oque, LIMITES_DA_ATA.item);
        if (oque === "") return null;
        const quem = opcional(tarefa.quem);
        const quando = opcional(tarefa.quando);
        return Object.freeze({
          oque,
          ...(quem === undefined ? {} : { quem }),
          ...(quando === undefined ? {} : { quando }),
        });
      })
      .filter((tarefa): tarefa is DadosDaTarefa => tarefa !== null)
      .slice(0, LIMITES_DA_ATA.itens);
    const assunto = aparar(dados.emailDeRetorno.assunto, LIMITES_DA_ATA.assunto);
    const corpo = aparar(dados.emailDeRetorno.corpo, LIMITES_DA_ATA.corpo);
    if (assunto === "" || corpo === "") {
      throw new ErroDeReunioes("dados_invalidos", "O e-mail de retorno precisa de assunto e corpo.");
    }
    return new Ata(resumo, Object.freeze(decisoes), Object.freeze(tarefas), Object.freeze({ assunto, corpo }));
  }

  /** Valida a resposta crua do modelo (JSON, talvez com envoltório) e monta a ata. */
  static daRespostaDoModelo(resposta: string): Ata {
    if (resposta.trim() === "") {
      throw new ErroDeReunioes("falha_do_motor", "O modelo devolveu uma ata vazia. Tente organizar de novo.");
    }
    const lido = esquemaDaRespostaDoModelo.safeParse(lerJson(resposta));
    if (!lido.success) {
      throw new ErroDeReunioes("falha_do_motor", MENSAGEM_FORA_DO_FORMATO);
    }
    try {
      return Ata.criar({
        resumo: lido.data.resumo,
        decisoes: lido.data.decisoes,
        tarefas: lido.data.tarefas.map((tarefa) => ({
          oque: tarefa.oque,
          ...(tarefa.quem ? { quem: tarefa.quem } : {}),
          ...(tarefa.quando ? { quando: tarefa.quando } : {}),
        })),
        emailDeRetorno: lido.data.emailDeRetorno,
      });
    } catch (erro) {
      if (erro instanceof ErroDeReunioes) {
        throw new ErroDeReunioes("falha_do_motor", `${MENSAGEM_FORA_DO_FORMATO} (${erro.message})`);
      }
      throw erro;
    }
  }

  paraDados(): DadosDaAta {
    return {
      resumo: this.resumo,
      decisoes: [...this.decisoes],
      tarefas: this.tarefas.map((tarefa) => ({ ...tarefa })),
      emailDeRetorno: { ...this.emailDeRetorno },
    };
  }
}
