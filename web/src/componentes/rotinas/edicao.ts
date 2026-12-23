import { t, formatarNumero } from "../../i18n";
import {
  AO_PERDER_PADRAO,
  type AlteracoesDaRotina,
  type AoPerder,
  type DadosDaEtapa,
  type DadosDaRotina,
  type DadosDoGatilho,
  type FonteDeEvento,
  LIMITES_DAS_ROTINAS,
  type ModoDoPedido,
  type NovaRotina,
  type TipoDeGatilho,
} from "../../shared/api/rotinas";
import { mesmoConteudo } from "../../shared/hooks/useReaproveitado";

/**
 * A rotina como o editor a guarda enquanto o usuário digita: números e datas
 * ficam em texto (um campo vazio não é zero) e cada etapa leva uma chave
 * estável para a lista reordenar sem trocar o que foi digitado.
 */

export interface GatilhoEmEdicao {
  tipo: TipoDeGatilho;
  /** "HH:MM", dos gatilhos diário e semanal. */
  hora: string;
  /** De 0 (domingo) a 6 (sábado), do gatilho semanal. */
  dias: number[];
  /** Do gatilho de intervalo. */
  minutos: string;
  /** "AAAA-MM-DDTHH:MM" (hora local, como o `datetime-local`), do gatilho de uma vez. */
  em: string;
  /** Do gatilho por evento. */
  fonte: FonteDeEvento;
  evento: string;
  /** Repositórios (GitHub) ou IDs de canais (Slack), um por linha ou separados por vírgula. */
  itens: string;
  palavraChave: string;
  ignorarMinhasMensagens: boolean;
  /** Gmail: o remetente contém este texto. */
  remetente: string;
  /** Gmail: o assunto contém este texto. */
  assuntoContem: string;
  /** Gmail: só e-mails com PDF anexo. */
  comAnexoPdf: boolean;
  /** Pasta: o caminho completo da pasta vigiada. */
  pasta: string;
  /** Pasta: extensões aceitas (pdf, jpg...), separadas por vírgula ou espaço; vazio, todas. */
  extensoes: string;
}

/** Os eventos que cada fonte oferece, no formato do servidor. */
export const EVENTOS_DAS_FONTES: Readonly<Record<FonteDeEvento, readonly string[]>> = {
  github: ["pr_aberto", "issue_nova", "ci_quebrado"],
  slack: ["mensagem"],
  gmail: ["email-recebido"],
  pasta: ["arquivo-novo"],
  telegram: ["mensagem"],
};

/** Repositórios (GitHub), canais (Slack) e extensões (pasta); as demais fontes não têm lista. */
export const MAXIMO_DE_ITENS_DO_FILTRO: Readonly<Record<FonteDeEvento, number>> = { github: 10, slack: 5, gmail: 0, pasta: 20, telegram: 0 };

/** Limites dos filtros novos, iguais aos do servidor (`src/rotinas/Gatilho.ts`). */
export const TAMANHO_MAXIMO_DO_TEXTO_DO_FILTRO = 200;
export const TAMANHO_MAXIMO_DA_PASTA = 1_000;

/** Caminho completo no Windows (C:\..., \\servidor\...) ou no Mac e no Linux (/...). */
const FORMATO_DA_PASTA = /^([A-Za-z]:[\\/]|\\\\|\/)/;
const FORMATO_DA_EXTENSAO = /^[a-z0-9]{1,10}$/;

/** As extensões do campo, sem o ponto, em minúsculas e sem repetir. */
export function extensoesDoFiltro(texto: string): string[] {
  return [...new Set(itensDoFiltro(texto).map((item) => item.replace(/^\.+/, "").toLowerCase()).filter((item) => item !== ""))];
}

const FORMATO_DO_REPOSITORIO = /^[\w.-]+\/[\w.-]+$/;
const FORMATO_DO_CANAL = /^[A-Za-z0-9]+$/;

/** O texto do campo em itens únicos e sem vazios. */
export function itensDoFiltro(texto: string): string[] {
  return [...new Set(texto.split(/[\s,;]+/).filter((item) => item !== ""))];
}

export type EtapaEmEdicao =
  | {
      chave: string;
      tipo: "pedido";
      orquestradorId: string;
      texto: string;
      modo: ModoDoPedido;
    }
  | { chave: string; tipo: "aprovacao"; mensagem: string }
  | { chave: string; tipo: "espera"; minutos: string };

export interface RotinaEmEdicao {
  nome: string;
  gatilho: GatilhoEmEdicao;
  etapas: EtapaEmEdicao[];
  aoPerder: AoPerder;
  /** Só vale em rotinas por evento. */
  planoNaPrimeiraEtapa: boolean;
  /** Ao terminar cada execução, manda um resumo pelo Telegram. */
  avisarNoTelegram: boolean;
}

let contadorDeChaves = 0;

/** Uma chave que nunca se repete, para as etapas. */
export function novaChaveDeEtapa(): string {
  contadorDeChaves += 1;
  return `etapa-${contadorDeChaves}`;
}

export function etapaVazia(tipo: EtapaEmEdicao["tipo"], orquestradorId = ""): EtapaEmEdicao {
  const chave = novaChaveDeEtapa();
  switch (tipo) {
    case "pedido":
      return { chave, tipo, orquestradorId, texto: "", modo: "execucao" };
    case "aprovacao":
      return { chave, tipo, mensagem: "" };
    case "espera":
      return { chave, tipo, minutos: "15" };
  }
}

export function gatilhoPadrao(): GatilhoEmEdicao {
  return {
    tipo: "diario",
    hora: "09:00",
    dias: [1],
    minutos: "60",
    em: "",
    fonte: "github",
    evento: "pr_aberto",
    itens: "",
    palavraChave: "",
    ignorarMinhasMensagens: true,
    remetente: "",
    assuntoContem: "",
    comAnexoPdf: false,
    pasta: "",
    extensoes: "",
  };
}

/** A rotina em branco do "Nova rotina": um pedido vazio, todo dia às 09:00, perdida a hora, pula. */
export function rotinaVazia(orquestradorId = ""): RotinaEmEdicao {
  return {
    nome: "",
    gatilho: gatilhoPadrao(),
    etapas: [etapaVazia("pedido", orquestradorId)],
    aoPerder: AO_PERDER_PADRAO,
    planoNaPrimeiraEtapa: true,
    avisarNoTelegram: false,
  };
}

function doisDigitos(numero: number): string {
  return String(numero).padStart(2, "0");
}

/** ISO → "AAAA-MM-DDTHH:MM" na hora local, o que o `datetime-local` entende. */
export function isoParaCampoLocal(iso: string): string {
  const momento = new Date(iso);
  if (Number.isNaN(momento.getTime())) {
    return "";
  }
  return `${momento.getFullYear()}-${doisDigitos(momento.getMonth() + 1)}-${doisDigitos(momento.getDate())}T${doisDigitos(momento.getHours())}:${doisDigitos(momento.getMinutes())}`;
}

function gatilhoEmEdicao(gatilho: DadosDoGatilho): GatilhoEmEdicao {
  const base = gatilhoPadrao();
  switch (gatilho.tipo) {
    case "diario":
      return { ...base, tipo: "diario", hora: gatilho.hora };
    case "semanal":
      return {
        ...base,
        tipo: "semanal",
        hora: gatilho.hora,
        dias: [...gatilho.dias],
      };
    case "intervalo":
      return { ...base, tipo: "intervalo", minutos: String(gatilho.minutos) };
    case "uma_vez":
      return { ...base, tipo: "uma_vez", em: isoParaCampoLocal(gatilho.em) };
    case "evento":
      return {
        ...base,
        tipo: "evento",
        fonte: gatilho.fonte,
        evento: gatilho.evento,
        itens: (gatilho.fonte === "github" ? gatilho.filtro.repositorios : gatilho.filtro.canais)?.join("\n") ?? "",
        palavraChave: gatilho.filtro.palavraChave ?? "",
        ignorarMinhasMensagens: gatilho.filtro.ignorarMinhasMensagens ?? true,
        remetente: gatilho.filtro.remetente ?? "",
        assuntoContem: gatilho.filtro.assuntoContem ?? "",
        comAnexoPdf: gatilho.filtro.comAnexoPdf ?? false,
        pasta: gatilho.filtro.pasta ?? "",
        extensoes: gatilho.filtro.extensoes?.join(", ") ?? "",
      };
  }
}

function etapaEmEdicao(etapa: DadosDaEtapa): EtapaEmEdicao {
  const chave = novaChaveDeEtapa();
  switch (etapa.tipo) {
    case "pedido":
      return {
        chave,
        tipo: "pedido",
        orquestradorId: etapa.orquestradorId,
        texto: etapa.texto,
        modo: etapa.modo,
      };
    case "aprovacao":
      return { chave, tipo: "aprovacao", mensagem: etapa.mensagem };
    case "espera":
      return { chave, tipo: "espera", minutos: String(etapa.minutos) };
  }
}

export function emEdicao(
  rotina: Pick<DadosDaRotina, "nome" | "gatilho" | "etapas" | "aoPerder" | "planoNaPrimeiraEtapa" | "avisarNoTelegram">,
): RotinaEmEdicao {
  return {
    nome: rotina.nome,
    gatilho: gatilhoEmEdicao(rotina.gatilho),
    etapas: rotina.etapas.map(etapaEmEdicao),
    aoPerder: rotina.aoPerder,
    planoNaPrimeiraEtapa: rotina.planoNaPrimeiraEtapa ?? true,
    avisarNoTelegram: rotina.avisarNoTelegram ?? false,
  };
}

const FORMATO_DA_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Só números inteiros em texto ("15", não "1.5" nem "1e3"); vazio ou outra coisa, NaN. */
function inteiroDoCampo(texto: string): number {
  return /^\d+$/.test(texto.trim()) ? Number(texto.trim()) : Number.NaN;
}

/** O gatilho já no formato do servidor; nulo se o campo está incompleto ou inválido. */
export function gatilhoParaOServidor(gatilho: GatilhoEmEdicao): DadosDoGatilho | null {
  switch (gatilho.tipo) {
    case "diario":
      return FORMATO_DA_HORA.test(gatilho.hora) ? { tipo: "diario", hora: gatilho.hora } : null;
    case "semanal": {
      const dias = [...new Set(gatilho.dias)].sort((a, b) => a - b);
      return FORMATO_DA_HORA.test(gatilho.hora) && dias.length > 0 ? { tipo: "semanal", dias, hora: gatilho.hora } : null;
    }
    case "intervalo": {
      const minutos = inteiroDoCampo(gatilho.minutos);
      return minutos >= LIMITES_DAS_ROTINAS.minimoDeMinutosDoIntervalo && minutos <= LIMITES_DAS_ROTINAS.maximoDeMinutosDoIntervalo
        ? { tipo: "intervalo", minutos }
        : null;
    }
    case "uma_vez": {
      const momento = new Date(gatilho.em);
      return gatilho.em === "" || Number.isNaN(momento.getTime()) ? null : { tipo: "uma_vez", em: momento.toISOString() };
    }
    case "evento": {
      if (problemaDoEvento(gatilho) !== null) {
        return null;
      }
      const itens = itensDoFiltro(gatilho.itens);
      const palavraChave = gatilho.palavraChave.trim();
      const remetente = gatilho.remetente.trim();
      const assuntoContem = gatilho.assuntoContem.trim();
      const extensoes = extensoesDoFiltro(gatilho.extensoes);
      return {
        tipo: "evento",
        fonte: gatilho.fonte,
        evento: gatilho.evento,
        filtro: {
          ...(gatilho.fonte === "github" ? { repositorios: itens } : {}),
          ...(gatilho.fonte === "slack" ? { canais: itens } : {}),
          ...(palavraChave === "" ? {} : { palavraChave }),
          ...(gatilho.fonte === "slack" ? { ignorarMinhasMensagens: gatilho.ignorarMinhasMensagens } : {}),
          ...(gatilho.fonte === "gmail" && remetente !== "" ? { remetente } : {}),
          ...(gatilho.fonte === "gmail" && assuntoContem !== "" ? { assuntoContem } : {}),
          ...(gatilho.fonte === "gmail" && gatilho.comAnexoPdf ? { comAnexoPdf: true } : {}),
          ...(gatilho.fonte === "pasta" ? { pasta: gatilho.pasta.trim() } : {}),
          ...(gatilho.fonte === "pasta" && extensoes.length > 0 ? { extensoes } : {}),
        },
      };
    }
  }
}

function problemaDoEvento(gatilho: GatilhoEmEdicao): string | null {
  if (!EVENTOS_DAS_FONTES[gatilho.fonte].includes(gatilho.evento)) {
    return t("chatETelas.edicao.chooseTheEventThatTriggers");
  }
  const itens = itensDoFiltro(gatilho.itens);
  const maximo = MAXIMO_DE_ITENS_DO_FILTRO[gatilho.fonte];
  if (gatilho.fonte === "gmail") {
    if (gatilho.remetente.trim().length > TAMANHO_MAXIMO_DO_TEXTO_DO_FILTRO || gatilho.assuntoContem.trim().length > TAMANHO_MAXIMO_DO_TEXTO_DO_FILTRO) {
      return `encurte o remetente e o assunto para até ${TAMANHO_MAXIMO_DO_TEXTO_DO_FILTRO} caracteres`;
    }
  } else if (gatilho.fonte === "pasta") {
    const pasta = gatilho.pasta.trim();
    if (pasta === "") {
      return "escolha a pasta a vigiar";
    }
    if (pasta.length > TAMANHO_MAXIMO_DA_PASTA || !FORMATO_DA_PASTA.test(pasta)) {
      return "informe o caminho completo da pasta (por exemplo, C:\\Users\\voce\\Downloads)";
    }
    const extensoes = extensoesDoFiltro(gatilho.extensoes);
    if (extensoes.length > maximo || extensoes.some((extensao) => !FORMATO_DA_EXTENSAO.test(extensao))) {
      return `use até ${maximo} extensões, só letras e números (por exemplo, pdf)`;
    }
  } else if (gatilho.fonte === "telegram") {
    if (gatilho.palavraChave.trim() === "") {
      return "informe a palavra que, na sua mensagem no Telegram, começa a automação";
    }
  } else if (gatilho.fonte === "github") {
    if (itens.length === 0) {
      return t("chatETelas.edicao.enterAtLeastOneRepository");
    }
    if (itens.length > maximo) {
      return t("chatETelas.edicao.useUpToRepositories", { 0: maximo });
    }
    const errado = itens.find((item) => !FORMATO_DO_REPOSITORIO.test(item));
    if (errado !== undefined) {
      return t("chatETelas.edicao.isInvalidUseOwnerrepo", { 0: errado });
    }
  } else {
    if (itens.length === 0) {
      return t("chatETelas.edicao.enterAtLeastOneSlack");
    }
    if (itens.length > maximo) {
      return t("chatETelas.edicao.useUpToChannels", { 0: maximo });
    }
    const errado = itens.find((item) => !FORMATO_DO_CANAL.test(item));
    if (errado !== undefined) {
      return t("chatETelas.edicao.isAnInvalidChannelID", { 0: errado });
    }
  }
  if (gatilho.palavraChave.trim().length > LIMITES_DAS_ROTINAS.tamanhoDaPalavraChave) {
    return t("chatETelas.edicao.shortenTheKeywordToCharacters", { 0: LIMITES_DAS_ROTINAS.tamanhoDaPalavraChave });
  }
  return null;
}

function etapaParaOServidor(etapa: EtapaEmEdicao): DadosDaEtapa {
  switch (etapa.tipo) {
    case "pedido":
      return {
        tipo: "pedido",
        orquestradorId: etapa.orquestradorId,
        texto: etapa.texto,
        modo: etapa.modo,
      };
    case "aprovacao":
      return { tipo: "aprovacao", mensagem: etapa.mensagem.trim() };
    case "espera":
      return { tipo: "espera", minutos: inteiroDoCampo(etapa.minutos) };
  }
}



interface OpcoesDaConferencia {
  /** Os ids dos orquestradores que existem; nulo enquanto a lista não chegou (não dá para conferir). */
  orquestradoresExistentes: ReadonlySet<string> | null;
  /** O gatilho salvo, na edição: se não mudou, a hora passada de uma execução única não impede salvar. */
  gatilhoSalvo?: DadosDoGatilho;
  agora?: Date;
}

function problemaDoGatilho(gatilho: GatilhoEmEdicao, { gatilhoSalvo, agora = new Date() }: OpcoesDaConferencia): string | null {
  if ((gatilho.tipo === "diario" || gatilho.tipo === "semanal") && !FORMATO_DA_HORA.test(gatilho.hora)) {
    return t("chatETelas.edicao.chooseATimeForThe");
  }
  if (gatilho.tipo === "semanal" && gatilho.dias.length === 0) {
    return t("chatETelas.edicao.chooseAtLeastOneWeekday");
  }
  if (gatilho.tipo === "intervalo" && gatilhoParaOServidor(gatilho) === null) {
    return t("chatETelas.edicao.setAnIntervalOfTo", { 0: LIMITES_DAS_ROTINAS.minimoDeMinutosDoIntervalo, 1: formatarNumero(LIMITES_DAS_ROTINAS.maximoDeMinutosDoIntervalo) });
  }
  if (gatilho.tipo === "evento") {
    return problemaDoEvento(gatilho);
  }
  if (gatilho.tipo === "uma_vez") {
    const convertido = gatilhoParaOServidor(gatilho);
    if (convertido === null || convertido.tipo !== "uma_vez") {
      return t("chatETelas.edicao.chooseTheDateAndTime");
    }
    const igualAoSalvo = gatilhoSalvo?.tipo === "uma_vez" && Date.parse(gatilhoSalvo.em) === Date.parse(convertido.em);
    if (!igualAoSalvo && Date.parse(convertido.em) <= agora.getTime()) {
      return t("chatETelas.edicao.chooseAFutureTimeFor");
    }
  }
  return null;
}

function problemaDaEtapa(etapa: EtapaEmEdicao, numero: number, { orquestradoresExistentes }: OpcoesDaConferencia): string | null {
  const prefixo = t("chatETelas.rotina.prefixoEtapa", { numero });
  switch (etapa.tipo) {
    case "pedido":
      if (etapa.orquestradorId === "") {
        return t("chatETelas.edicao.chooseTheOrchestratorForThis", { 0: prefixo });
      }
      if (orquestradoresExistentes !== null && !orquestradoresExistentes.has(etapa.orquestradorId)) {
        return t("chatETelas.edicao.theSelectedOrchestratorNoLonger", { 0: prefixo });
      }
      if (etapa.texto.trim() === "") {
        return t("chatETelas.edicao.enterARequest", { 0: prefixo });
      }
      if (etapa.texto.length > LIMITES_DAS_ROTINAS.tamanhoDoTextoDoPedido) {
        return t("chatETelas.edicao.shortenTheRequestToCharacters", { 0: prefixo, 1: formatarNumero(LIMITES_DAS_ROTINAS.tamanhoDoTextoDoPedido) });
      }
      return null;
    case "aprovacao":
      if (etapa.mensagem.trim() === "") {
        return t("chatETelas.edicao.enterTheApprovalMessage", { 0: prefixo });
      }
      if (etapa.mensagem.trim().length > LIMITES_DAS_ROTINAS.tamanhoDaMensagemDeAprovacao) {
        return t("chatETelas.edicao.shortenTheMessageToCharacters", { 0: prefixo, 1: formatarNumero(LIMITES_DAS_ROTINAS.tamanhoDaMensagemDeAprovacao) });
      }
      return null;
    case "espera": {
      const minutos = inteiroDoCampo(etapa.minutos);
      return minutos >= 1 && minutos <= LIMITES_DAS_ROTINAS.maximoDeMinutosDaEspera
        ? null
        : t("chatETelas.edicao.setAWaitOfTo", { 0: prefixo, 1: formatarNumero(LIMITES_DAS_ROTINAS.maximoDeMinutosDaEspera) });
    }
  }
}

/**
 * O que impede salvar a rotina (em minúscula, para seguir "Para salvar,"), na
 * ordem em que a tela mostra os campos; nulo se está tudo certo. O servidor
 * confere de novo e responde com a mensagem exata se algo escapar.
 */
export function problemaDaRotina(rotina: RotinaEmEdicao, opcoes: OpcoesDaConferencia): string | null {
  const nome = rotina.nome.trim();
  if (nome === "") {
    return t("chatETelas.edicao.nameTheRoutine");
  }
  if (nome.length > LIMITES_DAS_ROTINAS.tamanhoDoNome) {
    return t("chatETelas.edicao.shortenTheNameToCharacters", { 0: LIMITES_DAS_ROTINAS.tamanhoDoNome });
  }
  const doGatilho = problemaDoGatilho(rotina.gatilho, opcoes);
  if (doGatilho !== null) {
    return doGatilho;
  }
  if (rotina.etapas.length < LIMITES_DAS_ROTINAS.minimoDeEtapas) {
    return t("chatETelas.edicao.addAtLeastOneStep");
  }
  if (rotina.etapas.length > LIMITES_DAS_ROTINAS.maximoDeEtapas) {
    return t("chatETelas.edicao.useUpToSteps", { 0: LIMITES_DAS_ROTINAS.maximoDeEtapas });
  }
  for (const [indice, etapa] of rotina.etapas.entries()) {
    const problema = problemaDaEtapa(etapa, indice + 1, opcoes);
    if (problema !== null) {
      return problema;
    }
  }
  return null;
}

/** O corpo do POST. Só vale com `problemaDaRotina` nulo. */
export function paraNovaRotina(rotina: RotinaEmEdicao): NovaRotina {
  const gatilho = gatilhoParaOServidor(rotina.gatilho);
  if (gatilho === null) {
    throw new Error(t("chatETelas.edicao.theRoutineTriggerIsIncomplete"));
  }
  return {
    nome: rotina.nome.trim(),
    gatilho,
    etapas: rotina.etapas.map(etapaParaOServidor),
    aoPerder: rotina.aoPerder,
    ...(gatilho.tipo === "evento" ? { planoNaPrimeiraEtapa: rotina.planoNaPrimeiraEtapa } : {}),
    // Desligado é o padrão do servidor: só vai no corpo quando ligado.
    ...(rotina.avisarNoTelegram ? { avisarNoTelegram: true } : {}),
  };
}

/** O corpo do PATCH: só o que mudou em relação ao que está salvo. Vazio, nada a salvar. */
export function paraAlteracoes(
  rotina: RotinaEmEdicao,
  salva: Pick<DadosDaRotina, "nome" | "gatilho" | "etapas" | "aoPerder" | "planoNaPrimeiraEtapa" | "avisarNoTelegram">,
): AlteracoesDaRotina {
  const nova = paraNovaRotina(rotina);
  const alteracoes: AlteracoesDaRotina = {};
  if (nova.nome !== salva.nome) {
    alteracoes.nome = nova.nome;
  }
  if (!mesmoConteudo(nova.gatilho, gatilhoNormalizado(salva.gatilho))) {
    alteracoes.gatilho = nova.gatilho;
  }
  if (!mesmoConteudo(nova.etapas, salva.etapas)) {
    alteracoes.etapas = nova.etapas;
  }
  if (nova.aoPerder !== salva.aoPerder) {
    alteracoes.aoPerder = nova.aoPerder;
  }
  if (nova.planoNaPrimeiraEtapa !== undefined && nova.planoNaPrimeiraEtapa !== (salva.planoNaPrimeiraEtapa ?? true)) {
    alteracoes.planoNaPrimeiraEtapa = nova.planoNaPrimeiraEtapa;
  }
  if (rotina.avisarNoTelegram !== (salva.avisarNoTelegram ?? false)) {
    alteracoes.avisarNoTelegram = rotina.avisarNoTelegram;
  }
  return alteracoes;
}

/** Os dias do gatilho semanal e o instante do de uma vez do jeito que `gatilhoParaOServidor` os escreve, para comparar. */
function gatilhoNormalizado(gatilho: DadosDoGatilho): DadosDoGatilho {
  switch (gatilho.tipo) {
    case "semanal":
      return {
        tipo: "semanal",
        dias: [...new Set(gatilho.dias)].sort((a, b) => a - b),
        hora: gatilho.hora,
      };
    case "uma_vez": {
      const momento = new Date(gatilho.em);
      return Number.isNaN(momento.getTime()) ? gatilho : { tipo: "uma_vez", em: momento.toISOString() };
    }
    default:
      return gatilho;
  }
}
