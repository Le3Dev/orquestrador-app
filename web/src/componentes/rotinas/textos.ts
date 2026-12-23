import { localeAtual, t, type ChaveDeTexto } from "../../i18n";
import type {
  DadosDaEtapa,
  DadosDaRotina,
  DadosDoGatilho,
  OrigemDaExecucao,
  SituacaoDaExecucao,
  TipoDeEtapa,
} from "../../shared/api/rotinas";

/** Os textos das rotinas na tela: o gatilho em linguagem de gente, a próxima execução, as situações. */

/** Na ordem do calendário do Brasil: a semana começa na segunda. */
const DIAS_NA_ORDEM_DA_SEMANA = [1, 2, 3, 4, 5, 6, 0] as const;

function nomeDoDia(dia: number): string {
  return t(`chatETelas.rotina.dia${dia}` as ChaveDeTexto);
}

/** "Toda segunda", "Todo sábado". */
function artigoDoDia(dia: number): string {
  return t(`chatETelas.rotina.artigoDia${dia}` as ChaveDeTexto);
}

const dataCompletaEHora = new Intl.DateTimeFormat(localeAtual(), {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const diaEMes = new Intl.DateTimeFormat(localeAtual(), {
  day: "2-digit",
  month: "2-digit",
});
const horaEMinuto = new Intl.DateTimeFormat(localeAtual(), {
  hour: "2-digit",
  minute: "2-digit",
});

/** "Segunda, quarta e sexta". */
function listarDias(dias: readonly number[]): string {
  const nomes = DIAS_NA_ORDEM_DA_SEMANA.filter((dia) => dias.includes(dia)).map((dia) => nomeDoDia(dia));
  const [primeiro = "", ...resto] = nomes;
  const ultimo = resto.pop();
  const texto =
    ultimo === undefined
      ? primeiro
      : t("chatETelas.rotina.listaDeDias", { primeiros: [primeiro, ...resto].join(", "), ultimo });
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** Minutos em linguagem corrente: "30 minutos", "2 horas", "1 h 30 min", "1 dia". */
export function descreverMinutos(minutos: number): string {
  if (minutos >= 1_440 && minutos % 1_440 === 0) {
    const dias = minutos / 1_440;
    return dias === 1 ? t("chatETelas.rotina.umDia") : t("chatETelas.rotina.nDias", { n: dias });
  }
  if (minutos >= 60 && minutos % 60 === 0) {
    const horas = minutos / 60;
    return horas === 1 ? t("chatETelas.rotina.umaHora") : t("chatETelas.rotina.nHoras", { n: horas });
  }
  if (minutos > 60) {
    return t("chatETelas.rotina.horasEMinutos", { h: Math.floor(minutos / 60), min: minutos % 60 });
  }
  return minutos === 1 ? t("chatETelas.rotina.umMinuto") : t("chatETelas.rotina.nMinutos", { n: minutos });
}

/** "Toda segunda às 09:00", "Segunda, quarta e sexta às 09:00", "A cada 30 minutos". */
export function descreverGatilho(gatilho: DadosDoGatilho): string {
  switch (gatilho.tipo) {
    case "diario":
      return t("chatETelas.rotina.todoDiaAs", { hora: gatilho.hora });
    case "semanal": {
      const dias = [...new Set(gatilho.dias)];
      if (dias.length === 7) {
        return t("chatETelas.rotina.todoDiaAs", { hora: gatilho.hora });
      }
      if (dias.length === 1) {
        const dia = dias[0] ?? 0;
        return t("chatETelas.rotina.diaUnicoAs", { artigo: artigoDoDia(dia), dia: nomeDoDia(dia), hora: gatilho.hora });
      }
      if (dias.length === 5 && [1, 2, 3, 4, 5].every((dia) => dias.includes(dia))) {
        return t("chatETelas.rotina.segundaASextaAs", { hora: gatilho.hora });
      }
      return t("chatETelas.rotina.diasAs", { dias: listarDias(dias), hora: gatilho.hora });
    }
    case "intervalo":
      return t("chatETelas.rotina.aCada", { tempo: descreverMinutos(gatilho.minutos) });
    case "uma_vez": {
      const momento = new Date(gatilho.em);
      return Number.isNaN(momento.getTime())
        ? t("chatETelas.rotina.umaVez")
        : t("chatETelas.rotina.umaVezEm", {
            data: dataCompletaEHora.format(momento).replace(", ", ` ${t("chatETelas.rotina.as")} `),
          });
    }
    case "evento": {
      // As fontes novas ainda não têm textos traduzidos: frases em português, como na tela "Quando… então…".
      if (gatilho.fonte === "gmail") {
        const partes = [
          gatilho.filtro.remetente ? `de "${gatilho.filtro.remetente}"` : "",
          gatilho.filtro.assuntoContem ? `com "${gatilho.filtro.assuntoContem}" no assunto` : "",
          gatilho.filtro.comAnexoPdf ? "com PDF anexo" : "",
        ].filter((parte) => parte !== "");
        return `Quando chegar um e-mail${partes.length === 0 ? "" : ` ${partes.join(", ")}`}`;
      }
      if (gatilho.fonte === "pasta") {
        const extensoes = gatilho.filtro.extensoes?.length ? ` (${gatilho.filtro.extensoes.join(", ")})` : "";
        return `Quando aparecer um arquivo${extensoes} em ${gatilho.filtro.pasta ?? "uma pasta"}`;
      }
      if (gatilho.fonte === "telegram") {
        return `Quando eu mandar no Telegram uma mensagem com "${gatilho.filtro.palavraChave ?? ""}"`;
      }
      const lugares = (gatilho.fonte === "github" ? gatilho.filtro.repositorios : gatilho.filtro.canais) ?? [];
      const onde =
        gatilho.fonte === "github"
          ? lugares.join(", ")
          : `${lugares.length} ${lugares.length === 1 ? t("chatETelas.rotina.canal") : t("chatETelas.rotina.canais")}`;
      const palavra = gatilho.filtro.palavraChave
        ? t("chatETelas.rotina.comPalavra", { palavra: gatilho.filtro.palavraChave })
        : "";
      return `${ROTULOS_DOS_EVENTOS[gatilho.evento] ?? gatilho.evento}${onde === "" ? "" : ` (${onde})`}${palavra}`;
    }
  }
}

/** O evento em frase, já com a fonte. */
export const ROTULOS_DOS_EVENTOS: Readonly<Record<string, string>> = {
  pr_aberto: t("chatETelas.rotina.eventoPr"),
  issue_nova: t("chatETelas.rotina.eventoIssue"),
  ci_quebrado: t("chatETelas.rotina.eventoCi"),
  mensagem: t("chatETelas.rotina.eventoMensagem"),
  "email-recebido": "E-mail recebido no Gmail",
  "arquivo-novo": "Arquivo novo na pasta",
};

/** O evento em poucas palavras, para o seletor. */
export const ROTULOS_CURTOS_DOS_EVENTOS: Readonly<Record<string, string>> = {
  pr_aberto: t("chatETelas.rotina.eventoPrCurto"),
  issue_nova: t("chatETelas.rotina.eventoIssueCurto"),
  ci_quebrado: t("chatETelas.rotina.eventoCiCurto"),
  mensagem: t("chatETelas.rotina.eventoMensagemCurto"),
  "email-recebido": "E-mail recebido",
  "arquivo-novo": "Arquivo novo",
};

/** "hoje às 09:00", "amanhã às 09:00" ou "05/12 às 09:00". */
export function descreverMomento(iso: string, agora: Date = new Date()): string {
  const momento = new Date(iso);
  if (Number.isNaN(momento.getTime())) {
    return "—";
  }
  const hora = horaEMinuto.format(momento);
  const amanha = new Date(agora);
  amanha.setDate(amanha.getDate() + 1);
  if (momento.toDateString() === agora.toDateString()) {
    return t("chatETelas.rotina.hojeAs", { hora });
  }
  if (momento.toDateString() === amanha.toDateString()) {
    return t("chatETelas.rotina.amanhaAs", { hora });
  }
  return t("chatETelas.rotina.dataAs", { data: diaEMes.format(momento), hora });
}

/** Quando a rotina roda de novo; desativada ou sem mais ocorrências, diz isso. */
export function descreverProximaExecucao(
  rotina: Pick<DadosDaRotina, "ativa" | "proximaExecucaoEm"> & {
    gatilho?: DadosDoGatilho;
  },
  agora: Date = new Date(),
): string {
  if (!rotina.ativa) {
    return t("chatETelas.rotina.desativada");
  }
  if (rotina.proximaExecucaoEm === null && rotina.gatilho?.tipo === "evento") {
    return t("chatETelas.rotina.aguardandoEvento");
  }
  return rotina.proximaExecucaoEm === null
    ? t("chatETelas.rotina.semProxima")
    : descreverMomento(rotina.proximaExecucaoEm, agora);
}

export interface RotuloDaSituacao {
  texto: string;
  /** A classe da etiqueta (`etiqueta-*`); vazia, a etiqueta neutra. */
  classe: string;
}

export const ROTULOS_DAS_SITUACOES: Readonly<Record<SituacaoDaExecucao, RotuloDaSituacao>> = {
  em_andamento: {
    texto: t("chatETelas.rotina.sitEmAndamento"),
    classe: "etiqueta-ativa etiqueta-pulso",
  },
  aguardando_aprovacao: {
    texto: t("chatETelas.rotina.sitAguardando"),
    classe: "etiqueta-warning etiqueta-pulso",
  },
  concluida: { texto: t("chatETelas.rotina.sitConcluida"), classe: "etiqueta-success" },
  falhou: { texto: t("chatETelas.rotina.sitFalhou"), classe: "etiqueta-error" },
  cancelada: { texto: t("chatETelas.rotina.sitCancelada"), classe: "" },
  recusada: { texto: t("chatETelas.rotina.sitRecusada"), classe: "etiqueta-warning" },
  interrompida: { texto: t("chatETelas.rotina.sitInterrompida"), classe: "etiqueta-warning" },
  pulada: { texto: t("chatETelas.rotina.sitPulada"), classe: "" },
};

export const ROTULOS_DAS_ORIGENS: Readonly<Record<OrigemDaExecucao, string>> = {
  agendada: t("chatETelas.rotina.origemAgendada"),
  manual: t("chatETelas.rotina.origemManual"),
  perdida: t("chatETelas.rotina.origemPerdida"),
  evento: t("chatETelas.rotina.origemEvento"),
};

export const ROTULOS_DOS_TIPOS_DE_ETAPA: Readonly<Record<TipoDeEtapa, string>> = {
  pedido: t("chatETelas.rotina.etapaPedido"),
  aprovacao: t("chatETelas.rotina.etapaAprovacao"),
  espera: t("chatETelas.rotina.etapaEspera"),
};

/** O começo do texto, em uma linha, com reticências se foi cortado. */
export function resumirTexto(texto: string, limite: number): string {
  const linha = texto.replace(/\s+/g, " ").trim();
  return linha.length > limite ? `${linha.slice(0, limite - 1).trimEnd()}…` : linha;
}

/** Uma linha para a etapa, para a lista e o histórico. `nomeDoOrquestrador` resolve o id (nulo: o orquestrador não existe mais). */
export function descreverEtapa(etapa: DadosDaEtapa, nomeDoOrquestrador: (id: string) => string | null): string {
  switch (etapa.tipo) {
    case "pedido": {
      const nome = nomeDoOrquestrador(etapa.orquestradorId) ?? t("chatETelas.rotina.orquestradorRemovido");
      const modo = etapa.modo === "planejamento" ? t("chatETelas.rotina.planejar") : t("chatETelas.rotina.executar");
      return t("chatETelas.rotina.descricaoPedido", { modo, nome, texto: resumirTexto(etapa.texto, 90) });
    }
    case "aprovacao":
      return t("chatETelas.rotina.descricaoAprovacao", { mensagem: resumirTexto(etapa.mensagem, 90) });
    case "espera":
      return t("chatETelas.rotina.descricaoEspera", { tempo: descreverMinutos(etapa.minutos) });
  }
}
