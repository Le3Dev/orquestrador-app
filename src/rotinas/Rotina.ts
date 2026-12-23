import { DadosDaEtapa, EtapaDaRotina } from "./EtapaDaRotina";
import { ErroDeRotina } from "./ErroDeRotina";
import { DadosDoGatilho, Gatilho } from "./Gatilho";

export const AO_PERDER = ["executar_ao_abrir", "pular"] as const;
/** O que fazer com uma ocorrência que passou com o app fechado. */
export type AoPerder = (typeof AO_PERDER)[number];
/** Conservador: cada execução gasta o plano do usuário e age com as permissões do orquestrador. */
export const AO_PERDER_PADRAO: AoPerder = "pular";

export const TAMANHO_MAXIMO_DO_NOME = 100;
export const MINIMO_DE_ETAPAS = 1;
export const MAXIMO_DE_ETAPAS = 10;
/** Teto de execuções disparadas por eventos, por rotina, em qualquer janela de uma hora. */
export const LIMITE_DE_DISPAROS_POR_HORA = 10;
const UMA_HORA_EM_MS = 3_600_000;

export const MENSAGEM_DE_NOME_INVALIDO = `O nome da rotina deve ter entre 1 e ${TAMANHO_MAXIMO_DO_NOME} caracteres.`;
export const MENSAGEM_DE_ETAPAS_INVALIDAS = `A rotina deve ter de ${MINIMO_DE_ETAPAS} a ${MAXIMO_DE_ETAPAS} etapas.`;
export const MENSAGEM_DE_AO_PERDER_INVALIDO = "Escolha o que fazer quando uma execução for perdida: executar ao abrir ou pular.";
export const MENSAGEM_DE_DATA_PASSADA = "A data e a hora da execução única já passaram. Escolha um horário futuro.";
export const MENSAGEM_DE_ATIVACAO_PASSADA =
  "O horário desta rotina de execução única já passou. Altere o gatilho antes de ativá-la.";

export interface DadosDaRotina {
  id: string;
  nome: string;
  ativa: boolean;
  gatilho: DadosDoGatilho;
  etapas: DadosDaEtapa[];
  aoPerder: AoPerder;
  /** ISO 8601 */
  criadaEm: string;
  /** ISO 8601; `null` enquanto nunca rodou. */
  ultimaExecucaoEm: string | null;
  /** ISO 8601; `null` quando desativada ou sem mais ocorrências. */
  proximaExecucaoEm: string | null;
  /**
   * Só vale para gatilho `evento`: a 1ª etapa de pedido roda em planejamento
   * (Plan Mode) e espera aprovação, não importa o modo configurado nela.
   */
  planoNaPrimeiraEtapa: boolean;
  /** ISO 8601; até onde a rotina já viu eventos (`evento`); `null` até a primeira consulta. */
  marcadorDeEventos: string | null;
  /** ISO 8601; os disparos por evento da última hora (para o teto de 10 por hora). */
  disparosPorEventoEm: string[];
  /** Ao terminar cada execução (concluída, falhou, recusada), manda um resumo ao celular (Telegram). */
  avisarNoTelegram: boolean;
}

export interface NovaRotina {
  id: string;
  nome: string;
  gatilho: DadosDoGatilho;
  etapas: readonly DadosDaEtapa[];
  aoPerder?: AoPerder | undefined;
  /** Padrão: ativa. */
  ativa?: boolean | undefined;
  /** Padrão: sim (só tem efeito com gatilho por evento). */
  planoNaPrimeiraEtapa?: boolean | undefined;
  /** Padrão: não. */
  avisarNoTelegram?: boolean | undefined;
  agora: Date;
}

/** Só o que vier preenchido muda; o resto da Rotina fica como está. */
export interface AlteracoesDaRotina {
  nome?: string | undefined;
  gatilho?: DadosDoGatilho | undefined;
  etapas?: readonly DadosDaEtapa[] | undefined;
  aoPerder?: AoPerder | undefined;
  planoNaPrimeiraEtapa?: boolean | undefined;
  avisarNoTelegram?: boolean | undefined;
}

export const MENSAGEM_DE_AVISAR_NO_TELEGRAM_INVALIDO = "Informe se deve avisar no Telegram ao terminar (verdadeiro ou falso).";

function avisarValido(valor: unknown): boolean {
  if (typeof valor !== "boolean") {
    throw new ErroDeRotina("dados_invalidos", MENSAGEM_DE_AVISAR_NO_TELEGRAM_INVALIDO);
  }
  return valor;
}

export const MENSAGEM_DE_PLANO_NA_PRIMEIRA_ETAPA_INVALIDO = "Informe se a primeira etapa deve rodar em planejamento (verdadeiro ou falso).";

function planoValido(valor: unknown): boolean {
  if (typeof valor !== "boolean") {
    throw new ErroDeRotina("dados_invalidos", MENSAGEM_DE_PLANO_NA_PRIMEIRA_ETAPA_INVALIDO);
  }
  return valor;
}

function nomeValido(nome: unknown): string {
  const aparado = typeof nome === "string" ? nome.trim() : "";
  if (aparado === "" || aparado.length > TAMANHO_MAXIMO_DO_NOME) {
    throw new ErroDeRotina("dados_invalidos", MENSAGEM_DE_NOME_INVALIDO);
  }
  return aparado;
}

function etapasValidas(etapas: unknown): readonly EtapaDaRotina[] {
  if (!Array.isArray(etapas) || etapas.length < MINIMO_DE_ETAPAS || etapas.length > MAXIMO_DE_ETAPAS) {
    throw new ErroDeRotina("dados_invalidos", MENSAGEM_DE_ETAPAS_INVALIDAS);
  }
  return Object.freeze((etapas as DadosDaEtapa[]).map((dados) => EtapaDaRotina.criar(dados)));
}

function aoPerderValido(aoPerder: unknown): AoPerder {
  if (aoPerder !== "executar_ao_abrir" && aoPerder !== "pular") {
    throw new ErroDeRotina("dados_invalidos", MENSAGEM_DE_AO_PERDER_INVALIDO);
  }
  return aoPerder;
}

/**
 * Raiz do agregado Rotina: um fluxo agendado de etapas (pedidos a
 * Orquestradores, aprovações e esperas). Guarda quando dispara; cada rodada
 * dela é uma `ExecucaoDaRotina`, agregado à parte.
 *
 * A agenda (`proximaExecucaoEm`) é sempre calculada a partir do gatilho e do
 * instante recebido, nunca do relógio do sistema: quem chama passa o `agora`.
 */
export class Rotina {
  private constructor(
    public readonly id: string,
    private nomeAtual: string,
    private ativaAtual: boolean,
    private gatilhoAtual: Gatilho,
    private etapasAtuais: readonly EtapaDaRotina[],
    private aoPerderAtual: AoPerder,
    private readonly criadaEmMs: number,
    private ultimaExecucaoEmMs: number | null,
    private proximaExecucaoEmMs: number | null,
    private planoNaPrimeiraEtapaAtual: boolean,
    private marcadorAtual: string | null,
    private disparosPorEventoEmMs: readonly number[],
    private avisarNoTelegramAtual: boolean,
  ) {}

  static criar({
    id,
    nome,
    gatilho,
    etapas,
    aoPerder = AO_PERDER_PADRAO,
    ativa = true,
    planoNaPrimeiraEtapa = true,
    avisarNoTelegram = false,
    agora,
  }: NovaRotina): Rotina {
    const nomeCerto = nomeValido(nome);
    const gatilhoCerto = Gatilho.criar(gatilho);
    const etapasCertas = etapasValidas(etapas);
    const aoPerderCerto = aoPerderValido(aoPerder);
    const proxima = ativa ? gatilhoCerto.proximaOcorrencia(agora) : null;
    if (ativa && proxima === null && !gatilhoCerto.porEvento) {
      throw new ErroDeRotina("dados_invalidos", MENSAGEM_DE_DATA_PASSADA);
    }
    return new Rotina(
      id,
      nomeCerto,
      ativa,
      gatilhoCerto,
      etapasCertas,
      aoPerderCerto,
      agora.getTime(),
      null,
      proxima?.getTime() ?? null,
      planoValido(planoNaPrimeiraEtapa),
      null,
      [],
      avisarValido(avisarNoTelegram),
    );
  }

  /** Rotina que veio do repositório: confere as regras, mas não recalcula a agenda gravada. */
  static reconstituir(dados: DadosDaRotina): Rotina {
    return new Rotina(
      dados.id,
      nomeValido(dados.nome),
      dados.ativa,
      Gatilho.reconstituir(dados.gatilho),
      etapasValidas(dados.etapas),
      aoPerderValido(dados.aoPerder),
      Date.parse(dados.criadaEm),
      dados.ultimaExecucaoEm === null ? null : Date.parse(dados.ultimaExecucaoEm),
      dados.proximaExecucaoEm === null ? null : Date.parse(dados.proximaExecucaoEm),
      dados.planoNaPrimeiraEtapa ?? true,
      dados.marcadorDeEventos ?? null,
      (dados.disparosPorEventoEm ?? []).map((instante) => Date.parse(instante)),
      dados.avisarNoTelegram ?? false,
    );
  }

  get nome(): string {
    return this.nomeAtual;
  }

  get ativa(): boolean {
    return this.ativaAtual;
  }

  get gatilho(): Gatilho {
    return this.gatilhoAtual;
  }

  get etapas(): readonly EtapaDaRotina[] {
    return this.etapasAtuais;
  }

  get aoPerder(): AoPerder {
    return this.aoPerderAtual;
  }

  get planoNaPrimeiraEtapa(): boolean {
    return this.planoNaPrimeiraEtapaAtual;
  }

  get avisarNoTelegram(): boolean {
    return this.avisarNoTelegramAtual;
  }

  /** Até onde a rotina por evento já viu eventos; `null` até a fonte ser consultada pela primeira vez. */
  get marcadorDeEventos(): string | null {
    return this.marcadorAtual;
  }

  get criadaEm(): Date {
    return new Date(this.criadaEmMs);
  }

  get ultimaExecucaoEm(): Date | null {
    return this.ultimaExecucaoEmMs === null ? null : new Date(this.ultimaExecucaoEmMs);
  }

  get proximaExecucaoEm(): Date | null {
    return this.proximaExecucaoEmMs === null ? null : new Date(this.proximaExecucaoEmMs);
  }

  /**
   * Aplica as alterações de uma vez: se alguma for inválida, nada muda. Trocar
   * o gatilho recalcula a próxima execução; trocar pelo mesmo não mexe nela.
   */
  alterar(alteracoes: AlteracoesDaRotina, agora: Date): void {
    const nome = alteracoes.nome === undefined ? this.nomeAtual : nomeValido(alteracoes.nome);
    const etapas = alteracoes.etapas === undefined ? this.etapasAtuais : etapasValidas(alteracoes.etapas);
    const aoPerder = alteracoes.aoPerder === undefined ? this.aoPerderAtual : aoPerderValido(alteracoes.aoPerder);
    const gatilho = alteracoes.gatilho === undefined ? this.gatilhoAtual : Gatilho.criar(alteracoes.gatilho);
    const plano = alteracoes.planoNaPrimeiraEtapa === undefined ? this.planoNaPrimeiraEtapaAtual : planoValido(alteracoes.planoNaPrimeiraEtapa);
    const avisar = alteracoes.avisarNoTelegram === undefined ? this.avisarNoTelegramAtual : avisarValido(alteracoes.avisarNoTelegram);

    let proxima = this.proximaExecucaoEmMs;
    let marcador = this.marcadorAtual;
    if (!gatilho.igualA(this.gatilhoAtual)) {
      const calculada = this.ativaAtual ? gatilho.proximaOcorrencia(agora) : null;
      if (this.ativaAtual && calculada === null && !gatilho.porEvento) {
        throw new ErroDeRotina("dados_invalidos", MENSAGEM_DE_DATA_PASSADA);
      }
      proxima = calculada?.getTime() ?? null;
      // Outro gatilho, outro filtro: o que já foi visto não vale mais.
      marcador = null;
    }

    this.nomeAtual = nome;
    this.etapasAtuais = etapas;
    this.aoPerderAtual = aoPerder;
    this.gatilhoAtual = gatilho;
    this.proximaExecucaoEmMs = proxima;
    this.planoNaPrimeiraEtapaAtual = plano;
    this.avisarNoTelegramAtual = avisar;
    this.marcadorAtual = marcador;
  }

  /** Ativar a rotina que já está ativa não muda nada. A agenda parte de `agora`: o que passou não volta. */
  ativar(agora: Date): void {
    if (this.ativaAtual) {
      return;
    }
    const proxima = this.gatilhoAtual.proximaOcorrencia(agora);
    if (proxima === null && !this.gatilhoAtual.porEvento) {
      throw new ErroDeRotina("conflito", MENSAGEM_DE_ATIVACAO_PASSADA);
    }
    this.ativaAtual = true;
    this.proximaExecucaoEmMs = proxima?.getTime() ?? null;
    // O que aconteceu enquanto a rotina estava desligada não dispara.
    this.marcadorAtual = null;
  }

  desativar(): void {
    this.ativaAtual = false;
    this.proximaExecucaoEmMs = null;
    this.marcadorAtual = null;
  }

  /** A rotina está ativa e espera eventos externos. */
  get vigiaEventos(): boolean {
    return this.ativaAtual && this.gatilhoAtual.porEvento;
  }

  definirMarcadorDeEventos(marcador: string): void {
    this.marcadorAtual = marcador;
  }

  /** Quantas execuções por evento começaram na última hora. */
  disparosNaUltimaHora(agora: Date): number {
    return this.disparosPorEventoEmMs.filter((instante) => instante > agora.getTime() - UMA_HORA_EM_MS).length;
  }

  podeDispararPorEvento(agora: Date): boolean {
    return this.disparosNaUltimaHora(agora) < LIMITE_DE_DISPAROS_POR_HORA;
  }

  registrarDisparoPorEvento(agora: Date): void {
    this.disparosPorEventoEmMs = [
      ...this.disparosPorEventoEmMs.filter((instante) => instante > agora.getTime() - UMA_HORA_EM_MS),
      agora.getTime(),
    ];
  }

  /** Ativa e com a hora marcada já chegada (ou passada). */
  venceu(agora: Date): boolean {
    return this.ativaAtual && this.proximaExecucaoEmMs !== null && this.proximaExecucaoEmMs <= agora.getTime();
  }

  /** Quanto tempo se passou desde a hora marcada, em milissegundos (0 se ainda não chegou ou não há agenda). */
  atrasoEm(agora: Date): number {
    return this.proximaExecucaoEmMs === null ? 0 : Math.max(0, agora.getTime() - this.proximaExecucaoEmMs);
  }

  /**
   * A ocorrência marcada foi tratada (executada, pulada ou perdida): a agenda
   * segue para a próxima a partir de `agora`. Execução única que já passou
   * desativa a rotina.
   */
  avancarAgenda(agora: Date): void {
    const proxima = this.gatilhoAtual.proximaOcorrencia(agora);
    this.proximaExecucaoEmMs = proxima?.getTime() ?? null;
    if (proxima === null) {
      this.ativaAtual = false;
    }
  }

  /** Uma execução começou (agendada ou a pedido do usuário). Não mexe na agenda. */
  registrarExecucao(agora: Date): void {
    this.ultimaExecucaoEmMs = agora.getTime();
  }

  paraDados(): DadosDaRotina {
    return {
      id: this.id,
      nome: this.nomeAtual,
      ativa: this.ativaAtual,
      gatilho: this.gatilhoAtual.paraDados(),
      etapas: this.etapasAtuais.map((etapa) => etapa.paraDados()),
      aoPerder: this.aoPerderAtual,
      criadaEm: new Date(this.criadaEmMs).toISOString(),
      ultimaExecucaoEm: this.ultimaExecucaoEmMs === null ? null : new Date(this.ultimaExecucaoEmMs).toISOString(),
      proximaExecucaoEm: this.proximaExecucaoEmMs === null ? null : new Date(this.proximaExecucaoEmMs).toISOString(),
      planoNaPrimeiraEtapa: this.planoNaPrimeiraEtapaAtual,
      marcadorDeEventos: this.marcadorAtual,
      disparosPorEventoEm: this.disparosPorEventoEmMs.map((instante) => new Date(instante).toISOString()),
      avisarNoTelegram: this.avisarNoTelegramAtual,
    };
  }
}
