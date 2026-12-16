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
  { modelo: "fable", nome: "Fable", versao: "5.2", descricao: "Para seus desafios mais difíceis" },
  { modelo: "opus", nome: "Opus", versao: "5.5", descricao: "Para trabalhos complexos e tarefas do dia a dia" },
  { modelo: "sonnet", nome: "Sonnet", versao: "5.5", descricao: "Mais eficiente para tarefas mais simples" },
  { modelo: "haiku", nome: "Haiku", versao: "5.5", descricao: "Mais rápido para respostas rápidas" },
];

export const ESFORCOS_DO_CHAT: readonly { esforco: EsforcoDeRaciocinio; rotulo: string }[] = [
  { esforco: "padrao", rotulo: "Padrão" },
  { esforco: "baixo", rotulo: "Baixo" },
  { esforco: "medio", rotulo: "Médio" },
  { esforco: "alto", rotulo: "Alto" },
  { esforco: "extra_alto", rotulo: "Extra alto" },
  { esforco: "maximo", rotulo: "Máximo" },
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
  compactarConversasLongas: false,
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
export const ROTULO_DO_MODELO_PADRAO_DO_CLI = "Padrão do CLI";
/** Letras, números e `. _ : -`, de 1 a 64 caracteres: como o servidor confere o id de um modelo. */
export const PADRAO_DO_ID_DE_MODELO = /^[A-Za-z0-9._:-]{1,64}$/;

/** Um modelo de outro CLI embutido (Codex, Copilot, Gemini) como aparece no seletor: o id é o que o CLI aceita em `--model`. */
export interface ModeloDoCliNoSeletor {
  modelo: string;
  nome: string;
  descricao: string;
}

/**
 * Os modelos que cada CLI embutido aceita em `--model`, conforme a documentação oficial de cada um (dez/2026).
 * Ids fora da lista continuam valendo pelo campo "Outro modelo". O Claude Code usa `MODELOS_DO_CHAT`; agentes ACP
 * cadastrados não têm lista (vale o modelo que eles têm configurado).
 */
export const MODELOS_DOS_MOTORES_CLI: Partial<Record<Motor, readonly ModeloDoCliNoSeletor[]>> = {
  codex: [
    { modelo: "gpt-6.3-astra", nome: "GPT-6.3 Astra", descricao: "Para o trabalho mais exigente de ponta a ponta" },
    { modelo: "gpt-6.2-sol", nome: "GPT-6.2 Sol", descricao: "Para o código e as tarefas do dia a dia" },
    { modelo: "gpt-6.1-terra", nome: "GPT-6.1 Terra", descricao: "Rápido e eficiente" },
    { modelo: "gpt-6-luna", nome: "GPT-6 Luna", descricao: "O mais econômico, para tarefas focadas" },
  ],
  copilot: [
    { modelo: "gpt-6-astra", nome: "GPT-6 Astra", descricao: "Raciocínio para trabalhos complexos" },
    { modelo: "gpt-5.3-codex", nome: "GPT-5.3 Codex", descricao: "Especializado em código" },
    { modelo: "claude-haiku-4.5", nome: "Claude Haiku 4.5", descricao: "Mais rápido para respostas rápidas" },
  ],
  gemini: [
    { modelo: "gemini-3-pro-preview", nome: "Gemini 3 Pro", descricao: "Para raciocínio complexo (prévia)" },
    { modelo: "gemini-3-flash-preview", nome: "Gemini 3 Flash", descricao: "Rápido para o dia a dia (prévia)" },
    { modelo: "gemini-2.5-pro", nome: "Gemini 2.5 Pro", descricao: "Estável, para tarefas complexas" },
    { modelo: "gemini-2.5-flash", nome: "Gemini 2.5 Flash", descricao: "Estável e rápido" },
  ],
};

/** Os modelos clicáveis de um motor; vazio no Claude Code (usa `MODELOS_DO_CHAT`) e nos agentes cadastrados. */
export function modelosDoMotor(motor: Motor): readonly ModeloDoCliNoSeletor[] {
  return MODELOS_DOS_MOTORES_CLI[motor] ?? [];
}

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
    { nome: "do orquestrador", motor: motorDoOrquestradorDe(configuracao), modelo: configuracao.modeloDoOrquestrador },
    { nome: "dos subagentes", motor: motorDosSubagentesDe(configuracao), modelo: configuracao.modeloDosSubagentes },
  ];
  for (const { nome, motor, modelo } of papeis) {
    if (!aceitaModelosClaude(motor) && !PADRAO_DO_ID_DE_MODELO.test(modelo)) {
      return modelo.trim() === ""
        ? `Informe o modelo ${nome} (ou escolha o padrão do CLI).`
        : `O modelo ${nome} só aceita letras, números, ponto, hífen, sublinhado e dois-pontos (até 64 caracteres).`;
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

/**
 * O modelo de um papel como a tela o mostra: "Opus 5.5" no Claude Code; nos outros motores, "Padrão do CLI", o nome
 * do modelo quando ele está na lista do motor ("GPT-6.2 Sol") ou o id digitado.
 */
export function nomeDoModeloDoMotor(motor: Motor, modelo: ModeloDoMotor, modeloUsado: string | null = null): string {
  if (aceitaModelosClaude(motor)) {
    return ehModeloClaude(modelo) ? nomeComVersao(modelo, modeloUsado) : modelo;
  }
  if (modelo === MODELO_PADRAO_DO_CLI) {
    return ROTULO_DO_MODELO_PADRAO_DO_CLI;
  }
  return modelosDoMotor(motor).find((item) => item.modelo === modelo)?.nome ?? modelo;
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
