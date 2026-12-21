import type { EsforcoDeRaciocinio, Motor } from "./api/tipos";

/*
 * Quais motores recebem o esforço de raciocínio escolhido e com quais níveis (a mesma regra do servidor:
 * `motorAplicaEsforco` e os adaptadores de cada CLI). Cada CLI tem os níveis dele; um nível que o CLI não tem roda no
 * mais alto que ele tem até o escolhido (ex.: "Máximo" no Codex roda em "Extra alto"). O "Ultracode" (workflows com
 * vários agentes) é só do Claude Code. Os agentes ACP cadastrados não recebem o esforço: vale o que estiver
 * configurado neles.
 */

export type PapelDoEsforco = "orquestrador" | "subagentes";

/** Do mais leve ao mais profundo, como no domínio. */
const ORDEM: readonly EsforcoDeRaciocinio[] = ["baixo", "medio", "alto", "extra_alto", "maximo", "ultracode"];

/**
 * Os níveis (além do padrão) que cada motor aceita:
 * - Claude Code: todos (`--effort`);
 * - Codex: até `xhigh` (`model_reasoning_effort`);
 * - GitHub Copilot CLI: até `max` (`--reasoning-effort`);
 * - Antigravity CLI: `low`, `medium`, `high`, `xhigh` e `max` (o esforço vale em todos os níveis do app; o Ultracode roda em `max`).
 */
const NIVEIS_POR_MOTOR: Readonly<Record<string, readonly EsforcoDeRaciocinio[]>> = {
  "claude-code": ORDEM,
  codex: ["baixo", "medio", "alto", "extra_alto"],
  copilot: ["baixo", "medio", "alto", "extra_alto", "maximo"],
  antigravity: ["baixo", "medio", "alto", "extra_alto", "maximo"],
};

/** Se o motor recebe o esforço escolhido (o Claude Code e os CLIs embutidos que o aceitam). */
export function aceitaEsforco(motor: Motor): boolean {
  return Object.prototype.hasOwnProperty.call(NIVEIS_POR_MOTOR, motor);
}

/**
 * As opções do seletor de esforço de um papel no motor, começando pelo padrão. Vazia num motor que não aceita
 * esforço. O "Ultracode" só aparece para o Orquestrador (e só no Claude Code).
 */
export function esforcosDoMotor(motor: Motor, papel: PapelDoEsforco): readonly EsforcoDeRaciocinio[] {
  if (!aceitaEsforco(motor)) {
    return [];
  }
  const niveis = NIVEIS_POR_MOTOR[motor] ?? [];
  return ["padrao", ...niveis.filter((nivel) => papel === "orquestrador" || nivel !== "ultracode")];
}

/**
 * O esforço que de fato vale no motor: o escolhido, se o motor o tem; senão, o mais alto que ele tem abaixo do
 * escolhido. Fora do Claude Code, o "Ultracode" é o raciocínio dele, o "Extra alto" (no Antigravity, o "Máximo"; os workflows não existem lá).
 * "padrao" num motor sem esforço (agente cadastrado), sempre.
 */
export function esforcoQueValeNoMotor(motor: Motor, esforco: EsforcoDeRaciocinio): EsforcoDeRaciocinio {
  if (!aceitaEsforco(motor) || esforco === "padrao") {
    return "padrao";
  }
  const niveis = NIVEIS_POR_MOTOR[motor] ?? [];
  if (niveis.includes(esforco)) {
    return esforco;
  }
  const pedido = esforco === "ultracode" ? (motor === "antigravity" ? "maximo" : "extra_alto") : esforco;
  const ate = ORDEM.slice(0, ORDEM.indexOf(pedido) + 1).filter((nivel) => niveis.includes(nivel));
  return ate.at(-1) ?? "padrao";
}

/** A dica no lugar do esforço, num motor que não o recebe (os agentes ACP cadastrados). */
export const DICA_DO_ESFORCO_SEM_SUPORTE =
  "Este agente não recebe o esforço do app: vale o que estiver configurado nele. O esforço vale no Claude Code, no Codex, no Copilot e no Antigravity.";
