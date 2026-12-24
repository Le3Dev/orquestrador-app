/**
 * Quem de fato executa um papel da orquestração: um dos motores embutidos (o
 * Claude Code, o Codex, o GitHub Copilot CLI ou o Antigravity CLI) ou um agente ACP
 * que o usuário cadastrou (contexto `agentes`). Cada motor é um CLI com o
 * próprio login e a própria sessão de conversa. Objeto de valor: o id do motor
 * é o próprio valor.
 *
 * O domínio conhece só o id. Quem sabe se um id é de um agente cadastrado (e o
 * nome dele) é o contexto dos agentes, consultado pela infraestrutura e pelas
 * rotas: o domínio da orquestração nunca lê o repositório dos agentes.
 *
 * O Claude Code é o motor original e o padrão: tudo o que foi gravado antes de
 * existirem os outros motores valeu para ele.
 */
export type Motor = string;

/** Os motores que vêm com o app, nesta ordem. Os ids não mudam: os dados gravados continuam valendo (o `gemini` antigo vira `antigravity`: `motorGravado`). */
export const MOTORES_EMBUTIDOS = ["claude-code", "codex", "copilot", "antigravity"] as const;

export type MotorEmbutido = (typeof MOTORES_EMBUTIDOS)[number];

export const MOTOR_PADRAO: MotorEmbutido = "claude-code";

/** O formato do id de um motor: minúsculas, números e hífen, de 2 a 32 caracteres, sem começar por hífen. */
export const FORMATO_DO_ID_DO_MOTOR = /^[a-z0-9][a-z0-9-]{1,31}$/;

const ROTULOS: Readonly<Record<MotorEmbutido, string>> = {
  "claude-code": "Claude Code",
  codex: "Codex",
  copilot: "GitHub Copilot CLI",
  antigravity: "Antigravity CLI",
};

const NOMES_CURTOS: Readonly<Record<MotorEmbutido, string>> = {
  "claude-code": "Claude",
  codex: "Codex",
  copilot: "Copilot",
  antigravity: "Antigravity",
};

/**
 * Se o valor tem a forma de um id de motor (embutido ou de um agente
 * cadastrado). Não diz se o motor existe: isso é do contexto dos agentes. Um
 * nome que é propriedade de todo objeto (`constructor`) nunca é id: os motores
 * viram chaves de objetos (as sessões e os limites de cada um).
 */
export function ehMotor(valor: unknown): valor is Motor {
  return (
    typeof valor === "string" &&
    FORMATO_DO_ID_DO_MOTOR.test(valor) &&
    !Object.prototype.hasOwnProperty.call(Object.prototype, valor)
  );
}

/**
 * O motor como foi gravado, já no id de hoje: o Gemini CLI (`gemini`) foi
 * desligado pelo Google em 18/06/2026 e o Antigravity CLI (`antigravity`)
 * o substitui. Todo ponto que lê um motor de dados persistidos (ou de uma
 * configuração antiga) passa o valor por aqui antes de validá-lo; qualquer
 * outro valor segue como veio.
 */
export function motorGravado(valor: unknown): unknown {
  return valor === "gemini" ? "antigravity" : valor;
}

export function ehMotorEmbutido(valor: unknown): valor is MotorEmbutido {
  return typeof valor === "string" && (MOTORES_EMBUTIDOS as readonly string[]).includes(valor);
}

/**
 * O nome do motor como o usuário o conhece: "Claude Code", "Codex", "GitHub
 * Copilot CLI", "Antigravity CLI". Num agente cadastrado, o próprio id (o slug do
 * nome dele): o nome de verdade é resolvido fora do domínio (o perfil ACP do
 * agente, o catálogo dos motores e a tela, pelo `GET /api/motores`).
 */
export function rotuloDoMotor(motor: Motor): string {
  return ehMotorEmbutido(motor) ? ROTULOS[motor] : motor;
}

/** O nome curto do motor ("Claude", "Codex", "Copilot", "Antigravity"); num agente cadastrado, o id. */
export function nomeCurtoDoMotor(motor: Motor): string {
  return ehMotorEmbutido(motor) ? NOMES_CURTOS[motor] : motor;
}
