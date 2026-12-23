import { ErroDeRotina } from "./ErroDeRotina";
import { EventoExterno, FONTES_DE_EVENTO, FonteDoEvento, TIPOS_DE_EVENTO_POR_FONTE, TipoDeEvento } from "./EventoExterno";

export const MINUTOS_MINIMOS_DO_INTERVALO = 15;
/** Um ano: mais que isso é um erro de digitação, e evita datas fora do alcance do `Date`. */
export const MINUTOS_MAXIMOS_DO_INTERVALO = 525_600;

export const MENSAGEM_DE_HORA_INVALIDA = "A hora deve estar no formato HH:MM, de 00:00 a 23:59.";
export const MENSAGEM_DE_DIAS_INVALIDOS =
  "Escolha ao menos um dia da semana, de 0 (domingo) a 6 (sábado), sem repetir.";
export const MENSAGEM_DE_INTERVALO_INVALIDO = `O intervalo deve ser de ${MINUTOS_MINIMOS_DO_INTERVALO} a ${MINUTOS_MAXIMOS_DO_INTERVALO} minutos.`;
export const MENSAGEM_DE_DATA_INVALIDA = "Informe a data e a hora da execução única (por exemplo, 2026-12-01T09:00:00-03:00).";
export const MENSAGEM_DE_GATILHO_INVALIDO = "O gatilho deve ser diário, semanal, intervalo ou uma vez.";

export const MAXIMO_DE_REPOSITORIOS_VIGIADOS = 10;
/** Cada canal vigiado é uma consulta a cada 2 minutos: o limite protege o limite de uso do Slack. */
export const MAXIMO_DE_CANAIS_VIGIADOS = 5;
export const TAMANHO_MAXIMO_DA_PALAVRA_CHAVE = 100;

export const TAMANHO_MAXIMO_DO_TEXTO_DO_FILTRO = 200;
export const TAMANHO_MAXIMO_DA_PASTA = 1_000;
export const MAXIMO_DE_EXTENSOES = 20;

export const MENSAGEM_DE_EVENTO_DO_GATILHO_INVALIDO =
  "Escolha a fonte do evento (GitHub, Slack, Gmail, pasta ou Telegram) e um tipo de evento que ela ofereça.";
export const MENSAGEM_DE_REPOSITORIOS_INVALIDOS = `Informe de 1 a ${MAXIMO_DE_REPOSITORIOS_VIGIADOS} repositórios no formato dono/repositório.`;
export const MENSAGEM_DE_CANAIS_INVALIDOS = `Informe de 1 a ${MAXIMO_DE_CANAIS_VIGIADOS} canais (pelo identificador do canal).`;
export const MENSAGEM_DE_PALAVRA_CHAVE_INVALIDA = `A palavra-chave deve ter até ${TAMANHO_MAXIMO_DA_PALAVRA_CHAVE} caracteres.`;
export const MENSAGEM_DE_PALAVRA_CHAVE_OBRIGATORIA = "Informe a palavra que, numa mensagem sua no Telegram, começa a automação.";
export const MENSAGEM_DE_TEXTO_DO_FILTRO_INVALIDO = `O remetente e o assunto devem ser textos de até ${TAMANHO_MAXIMO_DO_TEXTO_DO_FILTRO} caracteres.`;
export const MENSAGEM_DE_PASTA_INVALIDA = "Informe o caminho completo da pasta a vigiar (por exemplo, C:\\Users\\voce\\Downloads).";
export const MENSAGEM_DE_EXTENSOES_INVALIDAS = `Informe até ${MAXIMO_DE_EXTENSOES} extensões de arquivo, só letras e números (por exemplo, pdf).`;
export const MENSAGEM_DE_FILTRO_INVALIDO = "O filtro do evento deve ser um objeto com repositórios, canais, palavra-chave e se ignora as suas mensagens.";

const FORMATO_DO_REPOSITORIO = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
const FORMATO_DO_CANAL = /^[A-Za-z0-9_-]{1,40}$/;
/** Caminho absoluto no Windows (C:\..., \\servidor\...) ou no Mac e no Linux (/...). */
const FORMATO_DA_PASTA = /^([A-Za-z]:[\\/]|\\\\|\/)/;
const FORMATO_DA_EXTENSAO = /^[a-z0-9]{1,10}$/;

/**
 * O que restringe um gatilho por evento. Repositórios valem para o GitHub
 * (obrigatório); canais, para o Slack (obrigatório). A palavra-chave vale para
 * todos, ignora maiúsculas e é obrigatória no Telegram. `ignorarMinhasMensagens`
 * (padrão: sim) vale para o Slack: as mensagens do próprio usuário não disparam.
 * Gmail: `remetente` e `assuntoContem` (contém, sem diferenciar maiúsculas) e
 * `comAnexoPdf`. Pasta: `pasta` (caminho absoluto, obrigatório) e `extensoes`
 * (sem o ponto, minúsculas; ausente: todas).
 */
export interface FiltroDoEvento {
  repositorios?: string[] | undefined;
  canais?: string[] | undefined;
  palavraChave?: string | undefined;
  ignorarMinhasMensagens?: boolean | undefined;
  remetente?: string | undefined;
  assuntoContem?: string | undefined;
  comAnexoPdf?: boolean | undefined;
  pasta?: string | undefined;
  extensoes?: string[] | undefined;
}

export type DadosDoGatilho =
  | { tipo: "diario"; hora: string }
  | { tipo: "semanal"; dias: number[]; hora: string }
  | { tipo: "intervalo"; minutos: number }
  | { tipo: "uma_vez"; /** ISO 8601 */ em: string }
  | { tipo: "evento"; fonte: FonteDoEvento; evento: TipoDeEvento; filtro?: FiltroDoEvento | undefined };

/** O gatilho por evento como a Rotina o guarda: o filtro sempre completo. */
export interface DadosDoGatilhoPorEvento {
  tipo: "evento";
  fonte: FonteDoEvento;
  evento: TipoDeEvento;
  filtro: FiltroDoEvento & { ignorarMinhasMensagens: boolean };
}

export type TipoDeGatilho = DadosDoGatilho["tipo"];

/** Dia do calendário: `mes` de 0 (janeiro) a 11, como no `Date`. */
export interface DiaDoCalendario {
  ano: number;
  mes: number;
  dia: number;
}

/**
 * O relógio de parede de um fuso horário. Os gatilhos diário e semanal falam
 * em "9h", e não em "a cada 24 horas": é aqui que o horário de verão é
 * resolvido. Em produção vale o fuso do sistema; os testes injetam outros.
 */
export interface FusoHorario {
  /** O dia em que o relógio de parede do fuso está neste instante. */
  diaDe(instante: Date): DiaDoCalendario;
  /**
   * O instante em que o relógio de parede do fuso marca esse dia e hora
   * (`dia` pode passar do fim do mês). Hora que não existe (salto do horário
   * de verão) vale como a hora seguinte; hora que existe duas vezes (volta do
   * horário de verão) vale como a primeira.
   */
  instanteDe(ano: number, mes: number, dia: number, hora: number, minuto: number): Date;
}

/** O `Date` já faz exatamente o que a interface pede, no fuso do sistema. */
export const FUSO_DO_SISTEMA: FusoHorario = {
  diaDe: (instante) => ({ ano: instante.getFullYear(), mes: instante.getMonth(), dia: instante.getDate() }),
  instanteDe: (ano, mes, dia, hora, minuto) => new Date(ano, mes, dia, hora, minuto, 0, 0),
};

const FORMATO_DA_HORA = /^([01]\d|2[0-3]):([0-5]\d)$/;
const FORMATO_DA_DATA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const UM_MINUTO_EM_MS = 60_000;
/** Mais que uma semana à frente não é preciso procurar: o dia permitido sempre aparece antes. */
const DIAS_PROCURADOS = 8;

function horaValida(hora: unknown): { texto: string; hora: number; minuto: number } {
  const partes = typeof hora === "string" ? FORMATO_DA_HORA.exec(hora) : null;
  if (partes === null) {
    throw new ErroDeRotina("dados_invalidos", MENSAGEM_DE_HORA_INVALIDA);
  }
  return { texto: hora as string, hora: Number(partes[1]), minuto: Number(partes[2]) };
}

function diasValidos(dias: unknown): readonly number[] {
  if (!Array.isArray(dias) || dias.length === 0 || dias.length > 7) {
    throw new ErroDeRotina("dados_invalidos", MENSAGEM_DE_DIAS_INVALIDOS);
  }
  const unicos = new Set<number>();
  for (const dia of dias as unknown[]) {
    if (typeof dia !== "number" || !Number.isInteger(dia) || dia < 0 || dia > 6 || unicos.has(dia)) {
      throw new ErroDeRotina("dados_invalidos", MENSAGEM_DE_DIAS_INVALIDOS);
    }
    unicos.add(dia);
  }
  return [...unicos].sort((a, b) => a - b);
}

function minutosValidos(minutos: unknown): number {
  if (
    typeof minutos !== "number" ||
    !Number.isInteger(minutos) ||
    minutos < MINUTOS_MINIMOS_DO_INTERVALO ||
    minutos > MINUTOS_MAXIMOS_DO_INTERVALO
  ) {
    throw new ErroDeRotina("dados_invalidos", MENSAGEM_DE_INTERVALO_INVALIDO);
  }
  return minutos;
}

function dataValida(em: unknown): number {
  if (typeof em !== "string" || !FORMATO_DA_DATA.test(em) || Number.isNaN(Date.parse(em))) {
    throw new ErroDeRotina("dados_invalidos", MENSAGEM_DE_DATA_INVALIDA);
  }
  return Date.parse(em);
}

function listaDeTextos(valor: unknown, formato: RegExp, maximo: number, mensagem: string): string[] {
  if (!Array.isArray(valor) || valor.length === 0 || valor.length > maximo) {
    throw new ErroDeRotina("dados_invalidos", mensagem);
  }
  const unicos = new Set<string>();
  for (const item of valor as unknown[]) {
    if (typeof item !== "string" || !formato.test(item.trim())) {
      throw new ErroDeRotina("dados_invalidos", mensagem);
    }
    unicos.add(item.trim());
  }
  return [...unicos];
}

function eventoValido(dados: unknown): DadosDoGatilhoPorEvento {
  const bruto = dados as { fonte?: unknown; evento?: unknown; filtro?: unknown };
  const fonte = FONTES_DE_EVENTO.find((candidata) => candidata === bruto.fonte);
  const tipos: readonly unknown[] = fonte === undefined ? [] : TIPOS_DE_EVENTO_POR_FONTE[fonte];
  if (fonte === undefined || !tipos.includes(bruto.evento)) {
    throw new ErroDeRotina("dados_invalidos", MENSAGEM_DE_EVENTO_DO_GATILHO_INVALIDO);
  }
  const filtroBruto: unknown = bruto.filtro ?? {};
  if (typeof filtroBruto !== "object" || filtroBruto === null || Array.isArray(filtroBruto)) {
    throw new ErroDeRotina("dados_invalidos", MENSAGEM_DE_FILTRO_INVALIDO);
  }
  const { repositorios, canais, palavraChave, ignorarMinhasMensagens, remetente, assuntoContem, comAnexoPdf, pasta, extensoes } =
    filtroBruto as Record<string, unknown>;

  const filtro: DadosDoGatilhoPorEvento["filtro"] = { ignorarMinhasMensagens: true };
  if (fonte === "github") {
    if (canais !== undefined) {
      throw new ErroDeRotina("dados_invalidos", MENSAGEM_DE_FILTRO_INVALIDO);
    }
    filtro.repositorios = listaDeTextos(repositorios, FORMATO_DO_REPOSITORIO, MAXIMO_DE_REPOSITORIOS_VIGIADOS, MENSAGEM_DE_REPOSITORIOS_INVALIDOS);
  } else if (fonte === "slack") {
    if (repositorios !== undefined) {
      throw new ErroDeRotina("dados_invalidos", MENSAGEM_DE_FILTRO_INVALIDO);
    }
    filtro.canais = listaDeTextos(canais, FORMATO_DO_CANAL, MAXIMO_DE_CANAIS_VIGIADOS, MENSAGEM_DE_CANAIS_INVALIDOS);
  } else if (repositorios !== undefined || canais !== undefined) {
    throw new ErroDeRotina("dados_invalidos", MENSAGEM_DE_FILTRO_INVALIDO);
  }
  if (fonte === "gmail") {
    const remetenteCerto = textoOpcional(remetente, TAMANHO_MAXIMO_DO_TEXTO_DO_FILTRO, MENSAGEM_DE_TEXTO_DO_FILTRO_INVALIDO);
    const assuntoCerto = textoOpcional(assuntoContem, TAMANHO_MAXIMO_DO_TEXTO_DO_FILTRO, MENSAGEM_DE_TEXTO_DO_FILTRO_INVALIDO);
    if (remetenteCerto !== null) filtro.remetente = remetenteCerto;
    if (assuntoCerto !== null) filtro.assuntoContem = assuntoCerto;
    if (comAnexoPdf !== undefined && comAnexoPdf !== null) {
      if (typeof comAnexoPdf !== "boolean") {
        throw new ErroDeRotina("dados_invalidos", MENSAGEM_DE_FILTRO_INVALIDO);
      }
      if (comAnexoPdf) filtro.comAnexoPdf = true;
    }
  }
  if (fonte === "pasta") {
    const caminho = textoOpcional(pasta, TAMANHO_MAXIMO_DA_PASTA, MENSAGEM_DE_PASTA_INVALIDA);
    if (caminho === null || !FORMATO_DA_PASTA.test(caminho)) {
      throw new ErroDeRotina("dados_invalidos", MENSAGEM_DE_PASTA_INVALIDA);
    }
    filtro.pasta = caminho;
    const extensoesCertas = extensoesValidas(extensoes);
    if (extensoesCertas.length > 0) filtro.extensoes = extensoesCertas;
  }
  if (palavraChave !== undefined && palavraChave !== null) {
    const aparada = typeof palavraChave === "string" ? palavraChave.trim() : null;
    if (aparada === null || aparada.length > TAMANHO_MAXIMO_DA_PALAVRA_CHAVE) {
      throw new ErroDeRotina("dados_invalidos", MENSAGEM_DE_PALAVRA_CHAVE_INVALIDA);
    }
    if (aparada !== "") {
      filtro.palavraChave = aparada;
    }
  }
  if (ignorarMinhasMensagens !== undefined) {
    if (typeof ignorarMinhasMensagens !== "boolean") {
      throw new ErroDeRotina("dados_invalidos", MENSAGEM_DE_FILTRO_INVALIDO);
    }
    filtro.ignorarMinhasMensagens = ignorarMinhasMensagens;
  }
  if (fonte === "telegram" && filtro.palavraChave === undefined) {
    throw new ErroDeRotina("dados_invalidos", MENSAGEM_DE_PALAVRA_CHAVE_OBRIGATORIA);
  }
  return { tipo: "evento", fonte, evento: bruto.evento as TipoDeEvento, filtro };
}

/** Texto aparado; vazio ou ausente vira `null`. */
function textoOpcional(valor: unknown, limite: number, mensagem: string): string | null {
  if (valor === undefined || valor === null) {
    return null;
  }
  const aparado = typeof valor === "string" ? valor.trim() : null;
  if (aparado === null || aparado.length > limite) {
    throw new ErroDeRotina("dados_invalidos", mensagem);
  }
  return aparado === "" ? null : aparado;
}

/** Sem o ponto, em minúsculas, sem repetir. */
function extensoesValidas(valor: unknown): string[] {
  if (valor === undefined || valor === null) {
    return [];
  }
  if (!Array.isArray(valor) || valor.length > MAXIMO_DE_EXTENSOES) {
    throw new ErroDeRotina("dados_invalidos", MENSAGEM_DE_EXTENSOES_INVALIDAS);
  }
  const unicas = new Set<string>();
  for (const item of valor as unknown[]) {
    const extensao = typeof item === "string" ? item.trim().replace(/^\.+/, "").toLowerCase() : null;
    if (extensao === null || !FORMATO_DA_EXTENSAO.test(extensao)) {
      throw new ErroDeRotina("dados_invalidos", MENSAGEM_DE_EXTENSOES_INVALIDAS);
    }
    unicas.add(extensao);
  }
  return [...unicas];
}

/** A extensão de um nome de arquivo, sem o ponto e em minúsculas ("" se não houver). */
export function extensaoDoArquivo(nome: string): string {
  const ponto = nome.lastIndexOf(".");
  return ponto <= 0 ? "" : nome.slice(ponto + 1).toLowerCase();
}

/**
 * Objeto de valor: quando uma Rotina dispara. Imutável; dois gatilhos com os
 * mesmos dados são iguais.
 *
 * - `diario`: todo dia, na hora local `HH:MM`.
 * - `semanal`: nos dias da semana (0 = domingo ... 6 = sábado), na hora local.
 * - `intervalo`: a cada N minutos (no mínimo 15), contados da última ocorrência.
 * - `uma_vez`: numa data e hora só.
 * - `evento`: quando algo acontece numa fonte externa (PR aberto, mensagem...).
 *   Não tem horário: `proximaOcorrencia` é sempre `null`.
 */
export class Gatilho {
  private constructor(private readonly dados: Readonly<DadosDoGatilho>) {
    Object.freeze(this);
  }

  /** Valida e cria. `dados` pode vir de qualquer lugar (corpo HTTP, arquivo): nada é presumido. */
  static criar(dados: DadosDoGatilho): Gatilho {
    const tipo: unknown = (dados as { tipo?: unknown } | null)?.tipo;
    switch (tipo) {
      case "diario":
        return new Gatilho(Object.freeze({ tipo: "diario", hora: horaValida((dados as { hora?: unknown }).hora).texto }));
      case "semanal": {
        const semanal = dados as { dias?: unknown; hora?: unknown };
        return new Gatilho(
          Object.freeze({
            tipo: "semanal",
            dias: Object.freeze(diasValidos(semanal.dias)) as number[],
            hora: horaValida(semanal.hora).texto,
          }),
        );
      }
      case "intervalo":
        return new Gatilho(
          Object.freeze({ tipo: "intervalo", minutos: minutosValidos((dados as { minutos?: unknown }).minutos) }),
        );
      case "uma_vez":
        return new Gatilho(
          Object.freeze({ tipo: "uma_vez", em: new Date(dataValida((dados as { em?: unknown }).em)).toISOString() }),
        );
      case "evento":
        return new Gatilho(Object.freeze(eventoValido(dados)));
      default:
        throw new ErroDeRotina("dados_invalidos", MENSAGEM_DE_GATILHO_INVALIDO);
    }
  }

  static reconstituir(dados: DadosDoGatilho): Gatilho {
    return Gatilho.criar(dados);
  }

  get tipo(): TipoDeGatilho {
    return this.dados.tipo;
  }

  /** Dispara por um evento externo, e não por horário. */
  get porEvento(): boolean {
    return this.dados.tipo === "evento";
  }

  /** O gatilho por evento completo (uma cópia), ou `null` se o gatilho é de horário. */
  dadosDoEvento(): DadosDoGatilhoPorEvento | null {
    const dados = this.paraDados();
    return dados.tipo === "evento" ? (dados as DadosDoGatilhoPorEvento) : null;
  }

  /**
   * Este evento atende ao gatilho? Confere fonte, tipo, repositório, canal e
   * palavra-chave (sem diferenciar maiúsculas; procura no título e no texto).
   * `ignorarMinhasMensagens` é da fonte, que conhece o usuário.
   */
  aceita(evento: EventoExterno): boolean {
    const dados = this.dadosDoEvento();
    if (dados === null || dados.fonte !== evento.fonte || dados.evento !== evento.tipo) {
      return false;
    }
    const { repositorios, canais, palavraChave, remetente, assuntoContem, extensoes } = dados.filtro;
    if (repositorios !== undefined && !repositorios.some((repo) => repo.toLowerCase() === evento.repositorio?.toLowerCase())) {
      return false;
    }
    if (canais !== undefined && !canais.some((canal) => canal === evento.canal)) {
      return false;
    }
    // Gmail: o remetente vai no autor, o assunto no título. O anexo em PDF é conferido pela fonte, na busca.
    if (remetente !== undefined && !(evento.autor ?? "").toLowerCase().includes(remetente.toLowerCase())) {
      return false;
    }
    if (assuntoContem !== undefined && !(evento.titulo ?? "").toLowerCase().includes(assuntoContem.toLowerCase())) {
      return false;
    }
    // Pasta: o nome do arquivo vai no título. A pasta em si é da vigia, que só avisa a rotina dela.
    if (extensoes !== undefined && !extensoes.includes(extensaoDoArquivo(evento.titulo ?? ""))) {
      return false;
    }
    if (palavraChave !== undefined) {
      const conteudo = `${evento.titulo ?? ""}\n${evento.texto}`.toLowerCase();
      return conteudo.includes(palavraChave.toLowerCase());
    }
    return true;
  }

  /**
   * A primeira ocorrência estritamente depois de `depoisDe`, ou `null` quando
   * não há mais nenhuma (`uma_vez` que já passou).
   *
   * Para `intervalo`, `depoisDe` é a âncora: a última execução (ou a criação).
   */
  proximaOcorrencia(depoisDe: Date, fuso: FusoHorario = FUSO_DO_SISTEMA): Date | null {
    const dados = this.dados;
    switch (dados.tipo) {
      case "intervalo":
        return new Date(depoisDe.getTime() + dados.minutos * UM_MINUTO_EM_MS);
      case "uma_vez": {
        const em = Date.parse(dados.em);
        return em > depoisDe.getTime() ? new Date(em) : null;
      }
      case "evento":
        return null;
      case "diario":
        return proximoHorarioDoDia(depoisDe, fuso, dados.hora, null);
      case "semanal":
        return proximoHorarioDoDia(depoisDe, fuso, dados.hora, dados.dias);
    }
  }

  igualA(outro: Gatilho): boolean {
    return JSON.stringify(this.paraDados()) === JSON.stringify(outro.paraDados());
  }

  /** Uma cópia: quem recebe pode mexer à vontade sem alterar o gatilho. */
  paraDados(): DadosDoGatilho {
    const dados = this.dados;
    switch (dados.tipo) {
      case "diario":
        return { tipo: "diario", hora: dados.hora };
      case "semanal":
        return { tipo: "semanal", dias: [...dados.dias], hora: dados.hora };
      case "intervalo":
        return { tipo: "intervalo", minutos: dados.minutos };
      case "uma_vez":
        return { tipo: "uma_vez", em: dados.em };
      case "evento": {
        const { repositorios, canais, palavraChave, ignorarMinhasMensagens, remetente, assuntoContem, comAnexoPdf, pasta, extensoes } =
          dados.filtro ?? {};
        return {
          tipo: "evento",
          fonte: dados.fonte,
          evento: dados.evento,
          filtro: {
            ...(repositorios === undefined ? {} : { repositorios: [...repositorios] }),
            ...(canais === undefined ? {} : { canais: [...canais] }),
            ...(palavraChave === undefined ? {} : { palavraChave }),
            ...(remetente === undefined ? {} : { remetente }),
            ...(assuntoContem === undefined ? {} : { assuntoContem }),
            ...(comAnexoPdf === undefined ? {} : { comAnexoPdf }),
            ...(pasta === undefined ? {} : { pasta }),
            ...(extensoes === undefined ? {} : { extensoes: [...extensoes] }),
            ignorarMinhasMensagens: ignorarMinhasMensagens ?? true,
          },
        } satisfies DadosDoGatilhoPorEvento;
      }
    }
  }
}

/**
 * Procura, dia a dia a partir do dia de `depoisDe` no fuso, o primeiro dia
 * permitido cuja hora local fica depois de `depoisDe`. O dia da semana vem do
 * calendário puro (UTC), que não sofre com horário de verão.
 */
function proximoHorarioDoDia(
  depoisDe: Date,
  fuso: FusoHorario,
  horaTexto: string,
  diasPermitidos: readonly number[] | null,
): Date {
  const { hora, minuto } = horaValida(horaTexto);
  const hoje = fuso.diaDe(depoisDe);
  for (let adiante = 0; adiante < DIAS_PROCURADOS; adiante++) {
    const dia = new Date(Date.UTC(hoje.ano, hoje.mes, hoje.dia + adiante));
    if (diasPermitidos !== null && !diasPermitidos.includes(dia.getUTCDay())) {
      continue;
    }
    const candidato = fuso.instanteDe(dia.getUTCFullYear(), dia.getUTCMonth(), dia.getUTCDate(), hora, minuto);
    if (candidato.getTime() > depoisDe.getTime()) {
      return candidato;
    }
  }
  // Inalcançável com gatilhos válidos: sempre há um dia permitido na semana seguinte.
  throw new ErroDeRotina("dados_invalidos", "Não foi possível calcular a próxima execução desta rotina.");
}
