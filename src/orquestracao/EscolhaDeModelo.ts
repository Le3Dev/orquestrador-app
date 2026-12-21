import type { ConfiguracaoDoOrquestrador } from "./ConfiguracaoDoOrquestrador";
import type { EsforcoDeRaciocinio } from "./EsforcoDeRaciocinio";
import type { ModeloClaude } from "./ModeloClaude";
import type { ModeloDoMotor } from "./ModeloDoMotor";
import type { ModoDoTurno } from "./ModoDoTurno";

/**
 * Escolha de modelo e esforço por tipo de tarefa (predefinição "Automático",
 * campo `modelosAutomaticos` da configuração). Lógica pura: quem monta os
 * argumentos do CLI e as instruções chama daqui.
 *
 * Sem `modelosAutomaticos`, nada muda: valem o modelo e o esforço configurados.
 */

/** O agente só-leitura para buscas amplas. */
export const NOME_DO_EXPLORADOR = "explorador";
export const MODELO_DO_EXPLORADOR: ModeloClaude = "haiku";
export const ESFORCO_DO_EXPLORADOR: EsforcoDeRaciocinio = "baixo";
export const FERRAMENTAS_DO_EXPLORADOR: readonly string[] = ["Read", "Glob", "Grep"];

export const MODELO_DO_PLANEJAMENTO: ModeloClaude = "opus";
export const ESFORCO_DO_PLANEJAMENTO: EsforcoDeRaciocinio = "alto";
export const MODELO_DA_EXECUCAO: ModeloClaude = "sonnet";
export const ESFORCO_DA_EXECUCAO: EsforcoDeRaciocinio = "medio";

export interface EscolhaDoTurno {
  modelo: ModeloDoMotor;
  esforco: EsforcoDeRaciocinio;
}

/** O modelo e o esforço do Orquestrador num turno deste modo. */
export function escolhaDoOrquestrador(
  configuracao: Pick<ConfiguracaoDoOrquestrador, "modelosAutomaticos" | "modeloDoOrquestrador" | "esforcoDoOrquestrador">,
  modo: ModoDoTurno,
): EscolhaDoTurno {
  if (!configuracao.modelosAutomaticos) {
    return { modelo: configuracao.modeloDoOrquestrador, esforco: configuracao.esforcoDoOrquestrador };
  }
  return modo === "planejamento"
    ? { modelo: MODELO_DO_PLANEJAMENTO, esforco: ESFORCO_DO_PLANEJAMENTO }
    : { modelo: MODELO_DA_EXECUCAO, esforco: ESFORCO_DA_EXECUCAO };
}

/** Se o turno define o agente `explorador` (só no Automático). */
export function temExplorador(configuracao: Pick<ConfiguracaoDoOrquestrador, "modelosAutomaticos">): boolean {
  return configuracao.modelosAutomaticos;
}

/**
 * Instruções curtas ao Orquestrador sobre a escolha de modelo. Vazias fora do
 * Automático.
 */
export function linhasDaEscolhaDeModelo(configuracao: ConfiguracaoDoOrquestrador): string[] {
  if (!configuracao.modelosAutomaticos) {
    return [];
  }
  return [
    "Escolha de modelo (economiza o limite do plano):",
    `- Para buscas amplas (achar arquivos, símbolos, usos; mapear o projeto), lance o agente "${NOME_DO_EXPLORADOR}" (${MODELO_DO_EXPLORADOR}, só leitura). Não o use para editar nem para decidir.`,
    `- Os demais subagentes rodam em ${MODELO_DA_EXECUCAO}. Só quando a subtarefa exigir raciocínio difícil (arquitetura, depuração sutil, revisão crítica), peça ${MODELO_DO_PLANEJAMENTO} para aquele subagente com o parâmetro "model" da ferramenta Agent.`,
    "- Tarefa simples: não suba o modelo.",
  ];
}
