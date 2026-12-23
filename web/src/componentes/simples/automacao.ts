import type { DadosDoGatilho, DadosDaRotina, NovaRotina } from "../../shared/api/rotinas";
import { ts } from "./textos";

/**
 * Automações do Modo Simples ("Quando… então…"): o rascunho da tela vira uma Rotina
 * com um gatilho e uma etapa de pedido ao Assistente das automações.
 */

export type GatilhoSimples = "email" | "pasta" | "telegram" | "horario";

export type TipoDeArquivo = "qualquer" | "pdf" | "fotos";

/** "todo-dia" ou o dia da semana, de 0 (domingo) a 6 (sábado). */
export type DiaDaAutomacao = "todo-dia" | 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface RascunhoDeAutomacao {
  gatilho: GatilhoSimples;
  email: { remetente: string; assuntoContem: string; comAnexoPdf: boolean };
  pasta: { caminho: string; tipo: TipoDeArquivo };
  telegram: { palavraChave: string };
  horario: { dia: DiaDaAutomacao; hora: string };
  /** O que fazer, com as palavras da pessoa. */
  acao: string;
  /** Onde guardar o que for criado; vazio: a pasta de trabalho. */
  ondeSalvar: string;
  avisarNoTelegram: boolean;
}

export const EXTENSOES_DO_TIPO: Readonly<Record<Exclude<TipoDeArquivo, "qualquer">, readonly string[]>> = {
  pdf: ["pdf"],
  fotos: ["jpg", "jpeg", "png", "heic", "webp"],
};

/** "C:\Users\Ana\Documentos" → "C:\Users\Ana\Downloads"; sem a pasta do usuário, vazio. */
export function pastaDeDownloads(pasta: string): string {
  const casa = /^(.*?[\\/](?:Users|Usuários|home)[\\/][^\\/]+)/i.exec(pasta)?.[1];
  if (casa === undefined) {
    return "";
  }
  return `${casa}${casa.includes("\\") ? "\\" : "/"}Downloads`;
}

export function rascunhoVazio(pasta: string): RascunhoDeAutomacao {
  return {
    gatilho: "email",
    email: { remetente: "", assuntoContem: "", comAnexoPdf: false },
    pasta: { caminho: pasta, tipo: "qualquer" },
    telegram: { palavraChave: "" },
    horario: { dia: "todo-dia", hora: "08:00" },
    acao: "",
    ondeSalvar: pasta,
    avisarNoTelegram: false,
  };
}

/** Os 3 exemplos prontos (boleto no e-mail, arquivo novo em Downloads, resumo de domingo). */
export function exemplosDeAutomacao(pasta: string, downloads: string): { rotulo: string; rascunho: RascunhoDeAutomacao }[] {
  const base = rascunhoVazio(pasta);
  return [
    {
      rotulo: ts("automacoes.exemplo.boleto"),
      rascunho: {
        ...base,
        gatilho: "email",
        email: { remetente: "", assuntoContem: ts("automacoes.exemplo.boletoAssunto"), comAnexoPdf: true },
        acao: ts("automacoes.exemplo.boletoAcao"),
        avisarNoTelegram: true,
      },
    },
    {
      rotulo: ts("automacoes.exemplo.downloads"),
      rascunho: {
        ...base,
        gatilho: "pasta",
        pasta: { caminho: downloads, tipo: "qualquer" },
        acao: ts("automacoes.exemplo.downloadsAcao"),
        avisarNoTelegram: false,
      },
    },
    {
      rotulo: ts("automacoes.exemplo.domingo"),
      rascunho: {
        ...base,
        gatilho: "horario",
        horario: { dia: 0, hora: "19:00" },
        acao: ts("automacoes.exemplo.domingoAcao"),
        avisarNoTelegram: true,
      },
    },
  ];
}

/** O que falta para salvar (a mensagem para a pessoa), ou null quando está pronto. */
export function problemaDoRascunho(rascunho: RascunhoDeAutomacao): string | null {
  if (rascunho.acao.trim() === "") {
    return ts("automacoes.erro.semAcao");
  }
  if (rascunho.gatilho === "pasta" && rascunho.pasta.caminho.trim() === "") {
    return ts("automacoes.erro.semPasta");
  }
  if (rascunho.gatilho === "telegram" && rascunho.telegram.palavraChave.trim() === "") {
    return ts("automacoes.erro.semPalavra");
  }
  if (rascunho.gatilho === "horario" && !/^\d{2}:\d{2}$/.test(rascunho.horario.hora)) {
    return ts("automacoes.erro.semHora");
  }
  return null;
}

export function gatilhoDaAutomacao(rascunho: RascunhoDeAutomacao): DadosDoGatilho {
  switch (rascunho.gatilho) {
    case "email": {
      const remetente = rascunho.email.remetente.trim();
      const assunto = rascunho.email.assuntoContem.trim();
      return {
        tipo: "evento",
        fonte: "gmail",
        evento: "email-recebido",
        filtro: {
          ...(remetente === "" ? {} : { remetente }),
          ...(assunto === "" ? {} : { assuntoContem: assunto }),
          ...(rascunho.email.comAnexoPdf ? { comAnexoPdf: true } : {}),
        },
      };
    }
    case "pasta":
      return {
        tipo: "evento",
        fonte: "pasta",
        evento: "arquivo-novo",
        filtro: {
          pasta: rascunho.pasta.caminho.trim(),
          ...(rascunho.pasta.tipo === "qualquer" ? {} : { extensoes: [...EXTENSOES_DO_TIPO[rascunho.pasta.tipo]] }),
        },
      };
    case "telegram":
      return {
        tipo: "evento",
        fonte: "telegram",
        evento: "mensagem",
        filtro: { palavraChave: rascunho.telegram.palavraChave.trim() },
      };
    case "horario":
      return rascunho.horario.dia === "todo-dia"
        ? { tipo: "diario", hora: rascunho.horario.hora }
        : { tipo: "semanal", dias: [rascunho.horario.dia], hora: rascunho.horario.hora };
  }
}

/** "Quando chegar um e-mail com "boleto"", "Todo domingo às 19:00"… */
export function descreverGatilho(gatilho: DadosDoGatilho): string {
  if (gatilho.tipo === "diario") {
    return ts("automacoes.descricao.todoDia", { hora: gatilho.hora });
  }
  if (gatilho.tipo === "semanal") {
    const dias = gatilho.dias.map((dia) => ts(`automacoes.dia.${dia}` as ChaveDoDia)).join(", ");
    return ts("automacoes.descricao.semanal", { dias, hora: gatilho.hora });
  }
  if (gatilho.tipo === "evento") {
    const filtro = gatilho.filtro;
    switch (gatilho.fonte) {
      case "gmail":
        return filtro.assuntoContem !== undefined && filtro.assuntoContem !== ""
          ? ts("automacoes.descricao.emailCom", { assunto: filtro.assuntoContem })
          : ts("automacoes.descricao.email");
      case "pasta":
        return ts("automacoes.descricao.pasta", { pasta: filtro.pasta ?? "" });
      case "telegram":
        return ts("automacoes.descricao.telegram", { palavra: filtro.palavraChave ?? "" });
      default:
        return ts("automacoes.descricao.outro");
    }
  }
  return ts("automacoes.descricao.outro");
}

type ChaveDoDia = `automacoes.dia.${0 | 1 | 2 | 3 | 4 | 5 | 6}`;

/** O pedido que vai ao Assistente: a ação e, se houver, onde salvar. */
export function textoDoPedido(rascunho: RascunhoDeAutomacao): string {
  const acao = rascunho.acao.trim();
  const onde = rascunho.ondeSalvar.trim();
  return onde === "" ? acao : `${acao}\n\n${ts("automacoes.pedido.ondeSalvar", { pasta: onde })}`;
}

/** O nome da Rotina: o gatilho em palavras simples e o começo da ação (até 100 caracteres). */
export function nomeDaAutomacao(rascunho: RascunhoDeAutomacao): string {
  const acao = rascunho.acao.trim().replace(/\s+/g, " ");
  const curta = acao.length > 40 ? `${acao.slice(0, 39)}…` : acao;
  return `${descreverGatilho(gatilhoDaAutomacao(rascunho))} → ${curta}`.slice(0, 100);
}

/** O corpo de `POST /api/rotinas` para o rascunho, com o pedido ao Assistente dado. */
export function montarNovaRotina(rascunho: RascunhoDeAutomacao, orquestradorId: string): NovaRotina {
  return {
    nome: nomeDaAutomacao(rascunho),
    gatilho: gatilhoDaAutomacao(rascunho),
    etapas: [{ tipo: "pedido", orquestradorId, texto: textoDoPedido(rascunho), modo: "execucao" }],
    ativa: true,
    avisarNoTelegram: rascunho.avisarNoTelegram,
  };
}

/** Se a rotina é uma automação que o Modo Simples sabe mostrar (todas são listadas; só o texto muda). */
export function resumoDaAutomacao(rotina: Pick<DadosDaRotina, "gatilho">): string {
  return descreverGatilho(rotina.gatilho);
}
