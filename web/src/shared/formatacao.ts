import { localeAtual, t } from "../i18n";
import type { DadosDaConfiguracao, EsforcoDeRaciocinio, JanelaDaCota,ModeloClaude, ModeloDoMotor, Motor, NivelDePermissao } from "./api/tipos";
import { esforcoQueValeNoMotor } from "./esforcoDosMotores";
import {
  aceitaModelosClaude,
  ehModeloClaude,
  MODELO_PADRAO_DO_CLI,
  motorDoOrquestradorDe,
  motorDosSubagentesDe,
  ordemDeReservaDe,
  rotuloDoMotor,
} from "./modelos";

export const ROTULOS_DOS_MODELOS: Readonly<Record<ModeloClaude, { nome: string; descricao: string }>> = {
  fable: { nome: "Fable", descricao: t("chatETelas.fmt.modeloFable") },
  opus: { nome: "Opus", descricao: t("chatETelas.fmt.modeloOpus") },
  sonnet: { nome: "Sonnet", descricao: t("chatETelas.fmt.modeloSonnet") },
  haiku: { nome: "Haiku", descricao: t("chatETelas.fmt.modeloHaiku") },
};

export const ROTULOS_DOS_ESFORCOS: Readonly<Record<EsforcoDeRaciocinio, string>> = {
  // "padrao" não força nada: vale o settings.json do Claude Code da máquina ou, sem ele, o padrão do modelo.
  padrao: t("chatETelas.fmt.esforcoPadrao"),
  baixo: t("chatETelas.modelos.esforcoBaixo"),
  medio: t("chatETelas.modelos.esforcoMedio"),
  alto: t("chatETelas.modelos.esforcoAlto"),
  extra_alto: t("chatETelas.modelos.esforcoExtraAlto"),
  maximo: t("chatETelas.modelos.esforcoMaximo"),
  ultracode: "Ultracode",
};

/** Mostrado perto do esforço quando "ultracode" está escolhido (orquestrador e chat). */
export const AVISO_DO_ULTRACODE = t("chatETelas.fmt.avisoUltracode");

/** Nome e ajuda do interruptor que liga a publicação de artefatos online (orquestrador e chat). */
export const ROTULO_DOS_ARTEFATOS_ONLINE = t("chatETelas.fmt.rotuloArtefatosOnline");
export const AJUDA_DOS_ARTEFATOS_ONLINE = t("chatETelas.fmt.ajudaArtefatosOnline");
export const AJUDA_DOS_ARTEFATOS_ONLINE_DO_CHAT = t("chatETelas.fmt.ajudaArtefatosOnlineChat");

/** Na criação, "padrao" se chama Automático: o app não força nada e vale o padrão do Claude Code. */
export function rotuloDoEsforcoNaCriacao(esforco: EsforcoDeRaciocinio): string {
  return esforco === "padrao" ? t("chatETelas.seletor.automatico") : ROTULOS_DOS_ESFORCOS[esforco];
}

/** Identificador curto de um Subagente, para caber em chips e no terminal. */
export function idCurto(id: string): string {
  return id.slice(-4);
}

/** Tempo decorrido entre dois instantes ISO (ou até `agora`, se ainda não terminou). */
export function formatarDecorrido(inicio: string, fim: string | null, agora: Date): string {
  const ate = fim === null ? agora.getTime() : Date.parse(fim);
  return formatarDuracao(Math.max(0, ate - Date.parse(inicio)));
}

/** Ex.: "≤3 agentes" (automática) ou "2 agentes" (fixa). */
export function descreverQuantidade({ modo, limite }: DadosDaConfiguracao["quantidadeDeSubagentes"]): string {
  const plural = limite === 1 ? t("chatETelas.fmt.agente") : t("chatETelas.fmt.agentes");
  return modo === "fixa" ? `${limite} ${plural}` : `≤${limite} ${plural}`;
}

export const ROTULOS_DAS_PERMISSOES: Readonly<Record<NivelDePermissao, { nome: string; descricao: string }>> = {
  leitura: {
    nome: t("chatETelas.fmt.permLeituraNome"),
    descricao: t("chatETelas.fmt.permLeituraDescricao"),
  },
  edicao: {
    nome: t("chatETelas.fmt.permEdicaoNome"),
    descricao: t("chatETelas.fmt.permEdicaoDescricao"),
  },
  edicao_e_comandos: {
    nome: t("chatETelas.fmt.permComandosNome"),
    descricao: t("chatETelas.fmt.permComandosDescricao"),
  },
};

/** O nome do modelo sem versão: "Opus" no Claude Code; nos outros motores, o próprio id. */
function nomeDoModelo(modelo: ModeloDoMotor): string {
  return ehModeloClaude(modelo) ? ROTULOS_DOS_MODELOS[modelo].nome : modelo;
}

/**
 * Ex.: "Opus" ou, com um esforço escolhido, "Opus (esforço alto)". Nos outros motores (embutidos ou agentes ACP),
 * o motor e o modelo ("Codex" com o modelo do CLI; "Codex gpt-5" com um escolhido) e, nos CLIs que aceitam esforço
 * (Codex, Copilot, Gemini), o nível que vale lá ("Codex (esforço alto)"); num agente cadastrado, sem esforço: vale
 * o do agente.
 */
function descreverModelo(motor: Motor, modelo: ModeloDoMotor, esforco: EsforcoDeRaciocinio): string {
  if (!aceitaModelosClaude(motor)) {
    const doCli = modelo === MODELO_PADRAO_DO_CLI ? rotuloDoMotor(motor) : `${rotuloDoMotor(motor)} ${modelo}`;
    const vale = esforcoQueValeNoMotor(motor, esforco);
    return vale === "padrao"
      ? doCli
      : t("chatETelas.fmt.comEsforco", { nome: doCli, esforco: ROTULOS_DOS_ESFORCOS[vale].toLowerCase() });
  }
  const nome = nomeDoModelo(modelo);
  return esforco === "padrao"
    ? nome
    : t("chatETelas.fmt.comEsforco", { nome, esforco: ROTULOS_DOS_ESFORCOS[esforco].toLowerCase() });
}

/**
 * Ex.: "Opus → Sonnet · até 3 subagentes · Somente leitura" (+ " · commit/push por feature", se liberado).
 * Com esforço escolhido (diferente de "padrao"): "Opus (esforço alto) → Sonnet (esforço médio) · …".
 * Com instruções personalizadas próprias, termina com " · instruções próprias".
 */
export function descreverConfiguracao(configuracao: DadosDaConfiguracao): string {
  const { modo, limite } = configuracao.quantidadeDeSubagentes;
  const plural = limite === 1 ? t("chatETelas.fmt.subagente") : t("chatETelas.fmt.subagentes");
  const quantidade = modo === "fixa" ? `${limite} ${plural}` : t("chatETelas.fmt.ate", { limite, plural });
  const orquestrador = descreverModelo(
    motorDoOrquestradorDe(configuracao),
    configuracao.modeloDoOrquestrador,
    configuracao.esforcoDoOrquestrador,
  );
  const subagentes = descreverModelo(
    motorDosSubagentesDe(configuracao),
    configuracao.modeloDosSubagentes,
    configuracao.esforcoDosSubagentes,
  );
  const reserva = ordemDeReservaDe(configuracao);
  return [
    `${orquestrador} → ${subagentes}`,
    quantidade,
    ROTULOS_DAS_PERMISSOES[configuracao.nivelDePermissao].nome,
    ...(reserva.length > 0 ? [t("chatETelas.fmt.reserva", { motores: reserva.map(rotuloDoMotor).join(", ") })] : []),
    ...(configuracao.permitirCommitEPush ? [t("chatETelas.fmt.commitPush")] : []),
    ...(configuracao.permitirArtefatosOnline ? [t("chatETelas.fmt.artefatosOnline")] : []),
    ...(configuracao.navegadorDoAgente === true ? [t("chatETelas.fmt.navegadorDoAgente")] : []),
    ...(configuracao.instrucoesPersonalizadas.trim() === "" ? [] : [t("chatETelas.fmt.instrucoesProprias")]),
  ].join(" · ");
}

function ligado(valor: boolean): string {
  return valor ? t("chatETelas.fmt.ligado") : t("chatETelas.fmt.desligado");
}

/**
 * O que uma configuração parcial (ex.: a de uma predefinição) muda, um item
 * por campo presente — ex.: ["Modelo do orquestrador: Opus", "Esforço do orquestrador: Médio"].
 */
export function descreverAlteracoesDaConfiguracao(alteracoes: Partial<DadosDaConfiguracao>): string[] {
  const itens: string[] = [];
  if (alteracoes.modelosAutomaticos !== undefined) {
    itens.push(
      alteracoes.modelosAutomaticos
        ? t("chatETelas.fmt.alt.automaticosLigado")
        : t("chatETelas.fmt.alt.automaticosDesligado"),
    );
  }
  if (alteracoes.motorDoOrquestrador !== undefined) {
    itens.push(t("chatETelas.fmt.alt.motorOrquestrador", { valor: rotuloDoMotor(alteracoes.motorDoOrquestrador) }));
  }
  if (alteracoes.modeloDoOrquestrador !== undefined) {
    itens.push(t("chatETelas.fmt.alt.modeloOrquestrador", { valor: nomeDoModelo(alteracoes.modeloDoOrquestrador) }));
  }
  if (alteracoes.esforcoDoOrquestrador !== undefined) {
    itens.push(t("chatETelas.fmt.alt.esforcoOrquestrador", { valor: ROTULOS_DOS_ESFORCOS[alteracoes.esforcoDoOrquestrador] }));
  }
  if (alteracoes.motorDosSubagentes !== undefined) {
    itens.push(t("chatETelas.fmt.alt.motorSubagentes", { valor: rotuloDoMotor(alteracoes.motorDosSubagentes) }));
  }
  if (alteracoes.modeloDosSubagentes !== undefined) {
    itens.push(t("chatETelas.fmt.alt.modeloSubagentes", { valor: nomeDoModelo(alteracoes.modeloDosSubagentes) }));
  }
  if (alteracoes.esforcoDosSubagentes !== undefined) {
    itens.push(t("chatETelas.fmt.alt.esforcoSubagentes", { valor: ROTULOS_DOS_ESFORCOS[alteracoes.esforcoDosSubagentes] }));
  }
  if (alteracoes.quantidadeDeSubagentes !== undefined) {
    const { modo, limite } = alteracoes.quantidadeDeSubagentes;
    itens.push(
      t("chatETelas.fmt.alt.quantidade", {
        modo: modo === "fixa" ? t("chatETelas.fmt.fixa") : t("chatETelas.fmt.automatica"),
        valor: descreverQuantidade({ modo, limite }),
      }),
    );
  }
  if (alteracoes.nivelDePermissao !== undefined) {
    itens.push(t("chatETelas.fmt.alt.permissoes", { valor: ROTULOS_DAS_PERMISSOES[alteracoes.nivelDePermissao].nome }));
  }
  if (alteracoes.permitirCommitEPush !== undefined) {
    itens.push(t("chatETelas.fmt.alt.commitPush", { valor: ligado(alteracoes.permitirCommitEPush) }));
  }
  if (alteracoes.permitirArtefatosOnline !== undefined) {
    itens.push(t("chatETelas.fmt.alt.artefatos", { valor: ligado(alteracoes.permitirArtefatosOnline) }));
  }
  return itens;
}

export function formatarDuracao(milissegundos: number): string {
  const segundos = Math.round(milissegundos / 1000);
  if (segundos < 60) {
    return `${segundos}s`;
  }
  const minutos = Math.floor(segundos / 60);
  return `${minutos}min ${String(segundos % 60).padStart(2, "0")}s`;
}

const numeroCompacto = new Intl.NumberFormat(localeAtual(), { notation: "compact", maximumFractionDigits: 1 });

export function formatarTokens(tokens: number): string {
  return numeroCompacto.format(tokens);
}

/** Ex.: "480 MB", "1,9 GB". */
export function formatarBytes(bytes: number): string {
  const mega = bytes / 1024 ** 2;
  if (mega < 1024) {
    return `${Math.round(mega)} MB`;
  }
  return `${(mega / 1024).toLocaleString(localeAtual(), { maximumFractionDigits: 1 })} GB`;
}

export function formatarPercentual(fracao: number): string {
  return `${Math.round(fracao * 100)}%`;
}

/** "5 horas" → "5h", "7 dias" → "7d": o nome curto de uma janela da cota. */
export function rotuloCurtoDaCota(nome: string): string {
  const [, numero, letra] = /^(\d+)\s*(\p{L})/u.exec(nome.trim()) ?? [];
  return numero === undefined || letra === undefined ? nome : `${numero}${letra.toLowerCase()}`;
}

const horario = new Intl.DateTimeFormat(localeAtual(), { hour: "2-digit", minute: "2-digit" });
const horarioComSegundos = new Intl.DateTimeFormat(localeAtual(), { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** Ex.: "16:31:27" — para o terminal de eventos. */
export function formatarHora(iso: string): string {
  return horarioComSegundos.format(new Date(iso));
}
const dataEHora = new Intl.DateTimeFormat(localeAtual(), {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

/** Só o horário para hoje; data e horário para dias anteriores. */
export function formatarMomento(iso: string, agora: Date = new Date()): string {
  const momento = new Date(iso);
  return momento.toDateString() === agora.toDateString() ? horario.format(momento) : dataEHora.format(momento);
}

/**
 * A janela como está agora: se `renovaEm` já passou, a janela renovou, mas o uso
 * novo é desconhecido até a próxima leitura (`vencida`: sem barra, sem alerta). Senão, a própria janela.
 */
export function janelaVigente(janela: JanelaDaCota, agora: Date): JanelaDaCota {
  if (janela.renovaEm === null || new Date(janela.renovaEm).getTime() > agora.getTime()) {
    return janela;
  }
  return { ...janela, utilizacao: 0, situacao: "ok", vencida: true };
}

/** Preserva a leitura mais recente de cada janela de cada motor. */
export function mesclarCota(anterior: JanelaDaCota[] | null, novas: JanelaDaCota[]): JanelaDaCota[] {
  const janelas = new Map<string, JanelaDaCota>();
  for (const janela of [...(anterior ?? []), ...novas]) {
    const chave = JSON.stringify([janela.motor ?? "claude-code", janela.nome]);
    const atual = janelas.get(chave);
    if (atual?.lidaEm && (!janela.lidaEm || Date.parse(janela.lidaEm) < Date.parse(atual.lidaEm))) {
      continue;
    }
    janelas.set(chave, janela);
  }
  return [...janelas.values()];
}

export const TEXTO_DA_JANELA_RENOVADA = t("chatETelas.fmt.janelaRenovada");

/**
 * Quando uma janela da cota renova:"renova em 3 h 20 min", "renova em 45 min"
 * ou, a partir de um dia, "renova em 12/11, 14:00".
 */
export function descreverRenovacao(iso: string, agora: Date): string {
  const faltaMs = new Date(iso).getTime() - agora.getTime();
  if (faltaMs <= 0) {
    return TEXTO_DA_JANELA_RENOVADA;
  }
  const minutos = Math.ceil(faltaMs / 60_000);
  if (minutos < 60) {
    return t("chatETelas.fmt.renovaEm", { quando: `${minutos} min` });
  }
  const horas = Math.floor(minutos / 60);
  if (horas < 24) {
    const resto = minutos % 60;
    return t("chatETelas.fmt.renovaEm", { quando: `${horas} h${resto > 0 ? ` ${resto} min` : ""}` });
  }
  return t("chatETelas.fmt.renovaEm", { quando: formatarMomento(iso, agora) });
}
