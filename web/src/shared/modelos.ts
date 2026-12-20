import { t } from "../i18n";
import type {
  DadosDaConfiguracao,
  EsforcoDeRaciocinio,
  ModeloClaude,
  ModeloDoMotor,
  Motor,
  PreferenciasDoChat,
} from "./api/tipos";
import { aceitaModelosClaude, MOTOR_PADRAO } from "./catalogoDosMotores";

/** Um modelo do Claude como aparece no seletor do chat. */
export interface ModeloNoSeletor {
  modelo: ModeloClaude;
  nome: string;
  /** Versão de referência; a da última resposta prevalece quando é da mesma família. */
  versao: string;
  descricao: string;
}

export const MODELOS_DO_CHAT: readonly ModeloNoSeletor[] = [
  { modelo: "fable", nome: "Fable", versao: "5.2", descricao: t("chatETelas.modelos.fable") },
  { modelo: "opus", nome: "Opus", versao: "5.5", descricao: t("chatETelas.modelos.opus") },
  { modelo: "sonnet", nome: "Sonnet", versao: "5.5", descricao: t("chatETelas.modelos.sonnet") },
  { modelo: "haiku", nome: "Haiku", versao: "5.5", descricao: t("chatETelas.modelos.haiku") },
];

export const ESFORCOS_DO_CHAT: readonly { esforco: EsforcoDeRaciocinio; rotulo: string }[] = [
  { esforco: "padrao", rotulo: t("chatETelas.modelos.esforcoPadrao") },
  { esforco: "baixo", rotulo: t("chatETelas.modelos.esforcoBaixo") },
  { esforco: "medio", rotulo: t("chatETelas.modelos.esforcoMedio") },
  { esforco: "alto", rotulo: t("chatETelas.modelos.esforcoAlto") },
  { esforco: "extra_alto", rotulo: t("chatETelas.modelos.esforcoExtraAlto") },
  { esforco: "maximo", rotulo: t("chatETelas.modelos.esforcoMaximo") },
  { esforco: "ultracode", rotulo: "Ultracode" },
];

export const PREFERENCIAS_PADRAO_DO_CHAT: PreferenciasDoChat = {
  motor: null,
  modelo: "sonnet",
  esforco: "medio",
  permitirArtefatosOnline: false,
};

/**
 * A configuração com que um Orquestrador nasce — a mesma do formulário de
 * criação (`NoRascunho`) e a usada quando o chat abre um Orquestrador novo.
 */
export const CONFIGURACAO_PADRAO_DO_ORQUESTRADOR: DadosDaConfiguracao = {
  motorDoOrquestrador: "claude-code",
  modeloDoOrquestrador: "sonnet",
  esforcoDoOrquestrador: "medio",
  motorDosSubagentes: "claude-code",
  modeloDosSubagentes: "sonnet",
  esforcoDosSubagentes: "medio",
  ordemDeReserva: [],
  navegadorDoAgente: false,
  controleDoComputador: false,
  compactarConversasLongas: false,
  // Predefinição "Automático" (padrão dos novos): Opus no planejamento, Sonnet na execução, explorador em Haiku.
  modelosAutomaticos: true,
  quantidadeDeSubagentes: { modo: "automatica", limite: 3 },
  nivelDePermissao: "leitura",
  permitirCommitEPush: false,
  permitirArtefatosOnline: false,
  instrucoesPersonalizadas: "",
};

/* ---------------- Motores ----------------
 * Cada papel (Orquestrador e Subagentes) roda num motor: o Claude Code (o original e o padrão), outro CLI embutido
 * (Codex, GitHub Copilot CLI, Gemini CLI) ou um agente ACP que o usuário cadastrou. Quem é cada um (nome, nome curto,
 * se fala os modelos do Claude) vem do catálogo (`catalogoDosMotores`); os modelos, a reserva e o esforço dependem
 * do motor. */

export {
  aceitaModelosClaude,
  ehMotor,
  MOTOR_PADRAO,
  nomeCurtoDoMotor,
  rotuloDoMotor,
} from "./catalogoDosMotores";

/** O modelo que o próprio CLI usa quando nenhum é pedido (todos os motores menos o Claude Code). */
export const MODELO_PADRAO_DO_CLI = "padrao";
export const ROTULO_DO_MODELO_PADRAO_DO_CLI = t("chatETelas.modelos.padraoDoCli");

interface ModeloDoCli {
  modelo: string;
  nome: string;
}

const modelosPorMotor = new Map<Motor, readonly ModeloDoCli[]>([
  ["codex", [
    { modelo: "gpt-6.3-astra", nome: "GPT-6.3 Astra" },
    { modelo: "gpt-6.2-astra", nome: "GPT-6.2 Astra" },
    { modelo: "gpt-6.2-sol", nome: "GPT-6.2 Sol" },
    { modelo: "gpt-6.1-terra", nome: "GPT-6.1 Terra" },
    { modelo: "gpt-6.1-sol", nome: "GPT-6.1 Sol" },
    { modelo: "gpt-6-astra", nome: "GPT-6 Astra" },
    { modelo: "gpt-6-sol", nome: "GPT-6 Sol" },
    { modelo: "gpt-6-luna", nome: "GPT-6 Luna" },
    { modelo: "gpt-5.6-luna", nome: "GPT-5.6 Luna" },
  ]],
  ["copilot", [
    { modelo: "claude-sonnet-5.5", nome: "Claude Sonnet 5.5" },
    { modelo: "claude-opus-5.5", nome: "Claude Opus 5.5" },
    { modelo: "claude-haiku-5.5", nome: "Claude Haiku 5.5" },
    { modelo: "gpt-6.2-sol", nome: "GPT-6.2 Sol" },
    { modelo: "gpt-6.2-astra", nome: "GPT-6.2 Astra" },
    { modelo: "gpt-6.1-terra", nome: "GPT-6.1 Terra" },
    { modelo: "gpt-5.4", nome: "GPT-5.4" },
    { modelo: "gpt-5.3-codex", nome: "GPT-5.3 Codex" },
    { modelo: "gemini-3.8-flash", nome: "Gemini 3.8 Flash" },
    { modelo: "gemini-4-hydrogen", nome: "Gemini 4 Hydrogen" },
  ]],
  ["gemini", [
    { modelo: "gemini-3.1-pro-preview", nome: "Gemini 3.1 Pro Preview" },
    { modelo: "gemini-3-flash-preview", nome: "Gemini 3 Flash Preview" },
    { modelo: "gemini-2.5-pro", nome: "Gemini 2.5 Pro" },
    { modelo: "gemini-2.5-flash", nome: "Gemini 2.5 Flash" },
  ]],
]);

export function modelosDoCli(motor: Motor): readonly ModeloDoCli[] {
  return modelosPorMotor.get(motor) ?? [];
}

/** Letras, números e `. _ : -`, de 1 a 64 caracteres: como o servidor confere o id de um modelo. */
export const PADRAO_DO_ID_DE_MODELO = /^[A-Za-z0-9._:-]{1,64}$/;

export type PapelDoModelo = "orquestrador" | "subagentes";

export function ehModeloClaude(modelo: string): modelo is ModeloClaude {
  return MODELOS_DO_CHAT.some((item) => item.modelo === modelo);
}

/**
 * O modelo de um papel quando o motor dele muda e nenhum foi escolhido junto (a mesma regra do servidor): o do
 * próprio CLI nos outros motores; no Claude Code, o de sempre de cada papel (Opus no Orquestrador, Sonnet nos Subagentes).
 */
export function modeloPadraoDoMotor(motor: Motor, papel: PapelDoModelo): ModeloDoMotor {
  if (!aceitaModelosClaude(motor)) {
    return MODELO_PADRAO_DO_CLI;
  }
  return papel === "orquestrador" ? "opus" : "sonnet";
}

/** O modelo serve ao motor? No Claude Code, um apelido conhecido; nos outros, "padrao" ou um id bem formado. */
export function modeloServeAoMotor(motor: Motor, modelo: string): boolean {
  return aceitaModelosClaude(motor) ? ehModeloClaude(modelo) : PADRAO_DO_ID_DE_MODELO.test(modelo);
}

/**
 * O que impede de salvar ou começar por causa do modelo: nos motores que não são o Claude Code, o modelo precisa ser
 * "padrao" ou um id bem formado (o servidor recusa o resto). Nulo quando está tudo certo.
 */
export function problemaDoModeloDoMotor(configuracao: DadosDaConfiguracao): string | null {
  const papeis: readonly { nome: string; motor: Motor; modelo: string }[] = [
    { nome: t("chatETelas.modelos.doOrquestrador"), motor: motorDoOrquestradorDe(configuracao), modelo: configuracao.modeloDoOrquestrador },
    { nome: t("chatETelas.modelos.dosSubagentes"), motor: motorDosSubagentesDe(configuracao), modelo: configuracao.modeloDosSubagentes },
  ];
  for (const { nome, motor, modelo } of papeis) {
    if (!aceitaModelosClaude(motor) && !PADRAO_DO_ID_DE_MODELO.test(modelo)) {
      return modelo.trim() === ""
        ? t("chatETelas.modelos.informeModelo", { nome })
        : t("chatETelas.modelos.modeloInvalido", { nome });
    }
  }
  return null;
}

/**
 * O modelo com que o motor responde no chat (a mesma regra do servidor, `PreferenciasDoChat.modeloPara`): no Claude
 * Code, o apelido escolhido (ou o Sonnet); nos outros, o escolhido só quando o motor é o das preferências, senão o do
 * próprio CLI (o Automático guarda só o modelo do Claude).
 */
export function modeloDoChatNoMotor(preferencias: Pick<PreferenciasDoChat, "motor" | "modelo">, motor: Motor): ModeloDoMotor {
  if (aceitaModelosClaude(motor)) {
    return ehModeloClaude(preferencias.modelo) ? preferencias.modelo : "sonnet";
  }
  const doMotor = (preferencias.motor ?? null) === motor && !ehModeloClaude(preferencias.modelo);
  return doMotor && PADRAO_DO_ID_DE_MODELO.test(preferencias.modelo) ? preferencias.modelo : MODELO_PADRAO_DO_CLI;
}

/**
 * A configuração sem os motores (os dos dois papéis e a reserva): quem cria o orquestrador (o servidor) põe nos dois
 * papéis o motor padrão efetivo, e um modelo do Claude num papel fora do Claude Code vira o do CLI (ADR-55).
 */
export function semMotores(configuracao: DadosDaConfiguracao): DadosDaConfiguracao {
  const copia = { ...configuracao };
  delete copia.motorDoOrquestrador;
  delete copia.motorDosSubagentes;
  delete copia.ordemDeReserva;
  return copia;
}

/** O modelo como apelido do Claude (para as rotas que só falam Claude); outro modelo cai em `reserva`. */
export function comoModeloClaude(modelo: string, reserva: ModeloClaude): ModeloClaude {
  return ehModeloClaude(modelo) ? modelo : reserva;
}

/** Quanto da configuração diz respeito aos motores: as ausências valem o padrão (Claude Code, sem reserva). */
export function motorDoOrquestradorDe(configuracao: Pick<DadosDaConfiguracao, "motorDoOrquestrador">): Motor {
  return configuracao.motorDoOrquestrador ?? MOTOR_PADRAO;
}

export function motorDosSubagentesDe(configuracao: Pick<DadosDaConfiguracao, "motorDosSubagentes">): Motor {
  return configuracao.motorDosSubagentes ?? MOTOR_PADRAO;
}

export function ordemDeReservaDe(configuracao: Pick<DadosDaConfiguracao, "ordemDeReserva">): readonly Motor[] {
  return configuracao.ordemDeReserva ?? [];
}

/** Os dois papéis no Claude Code: só aí o esforço e o aviso do esforço herdado valem inteiros. */
export function usaSoOClaudeCode(configuracao: DadosDaConfiguracao): boolean {
  return motorDoOrquestradorDe(configuracao) === MOTOR_PADRAO && motorDosSubagentesDe(configuracao) === MOTOR_PADRAO;
}

/**
 * Troca o motor de um papel: o modelo volta ao padrão do motor novo (o do motor anterior não serve a ele, como no
 * servidor); o motor que passa a ser o do Orquestrador sai da reserva.
 */
export function comMotorDoPapel(
  configuracao: DadosDaConfiguracao,
  papel: PapelDoModelo,
  motor: Motor,
): DadosDaConfiguracao {
  const atual = papel === "orquestrador" ? motorDoOrquestradorDe(configuracao) : motorDosSubagentesDe(configuracao);
  if (atual === motor) {
    return configuracao;
  }
  if (papel === "subagentes") {
    return {
      ...configuracao,
      motorDosSubagentes: motor,
      modeloDosSubagentes: modeloPadraoDoMotor(motor, "subagentes"),
    };
  }
  return {
    ...configuracao,
    motorDoOrquestrador: motor,
    modeloDoOrquestrador: modeloPadraoDoMotor(motor, "orquestrador"),
    ordemDeReserva: ordemDeReservaDe(configuracao).filter((reserva) => reserva !== motor),
  };
}

/**
 * Aplica uma predefinição (Modo econômico) só na tela, quando não há servidor para fazê-lo, com a regra do servidor
 * (ADR-55): o motor de cada papel e a reserva ficam como estão. As predefinições falam em modelos do Claude, então
 * um papel fora do Claude Code fica no modelo do próprio CLI; o resto (esforço, quantidade) vale em qualquer motor.
 */
export function comPredefinicao(
  configuracao: DadosDaConfiguracao,
  alteracoes: Partial<DadosDaConfiguracao>,
): DadosDaConfiguracao {
  const motorDoOrquestrador = motorDoOrquestradorDe(configuracao);
  const motorDosSubagentes = motorDosSubagentesDe(configuracao);
  return {
    ...configuracao,
    ...alteracoes,
    ...(alteracoes.modeloDoOrquestrador !== undefined && !aceitaModelosClaude(motorDoOrquestrador)
      ? { modeloDoOrquestrador: modeloPadraoDoMotor(motorDoOrquestrador, "orquestrador") }
      : {}),
    ...(alteracoes.modeloDosSubagentes !== undefined && !aceitaModelosClaude(motorDosSubagentes)
      ? { modeloDosSubagentes: modeloPadraoDoMotor(motorDosSubagentes, "subagentes") }
      : {}),
  };
}

/** Mostra o nome do catálogo e preserva o id de modelos personalizados. */
export function nomeDoModeloDoMotor(motor: Motor, modelo: ModeloDoMotor, modeloUsado: string | null = null): string {
  if (aceitaModelosClaude(motor)) {
    return ehModeloClaude(modelo) ? nomeComVersao(modelo, modeloUsado) : modelo;
  }
  if (modelo === MODELO_PADRAO_DO_CLI) return ROTULO_DO_MODELO_PADRAO_DO_CLI;
  return modelosDoCli(motor).find((item) => item.modelo === modelo)?.nome ?? modelo;
}

export function modeloNoSeletor(modelo: ModeloClaude): ModeloNoSeletor {
  return MODELOS_DO_CHAT.find((item) => item.modelo === modelo) ?? MODELOS_DO_CHAT[1]!;
}

export function rotuloDoEsforco(esforco: EsforcoDeRaciocinio): string {
  return ESFORCOS_DO_CHAT.find((item) => item.esforco === esforco)?.rotulo ?? esforco;
}

/**
 * A versão no identificador do modelo, se for da família pedida:
 * "claude-opus-5-5" → "5.5"; "claude-haiku-4-5-20251001" → "4.5";
 * "claude-opus-4-20250514" → "4". Outra família ou formato desconhecido: nulo.
 */
export function versaoDoModeloUsado(modeloUsado: string | null, modelo: ModeloClaude): string | null {
  if (modeloUsado === null) {
    return null;
  }
  const encontrado = new RegExp(`(?:^|-)${modelo}-(\\d+)(?:-(\\d{1,2}))?(?=-|$)`).exec(modeloUsado.toLowerCase());
  if (encontrado === null) {
    return null;
  }
  const [, principal, secundaria] = encontrado;
  return secundaria === undefined ? (principal ?? null) : `${principal}.${secundaria}`;
}

/** Ex.: "Opus 5.5" — com a versão da última resposta, quando é da mesma família. */
export function nomeComVersao(modelo: ModeloClaude, modeloUsado: string | null): string {
  const item = modeloNoSeletor(modelo);
  return `${item.nome} ${versaoDoModeloUsado(modeloUsado, modelo) ?? item.versao}`;
}
