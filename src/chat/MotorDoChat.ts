import type { ModeloDoMotor } from "../orquestracao/ModeloDoMotor";
import { Motor, MOTOR_PADRAO } from "../orquestracao/Motor";
import type { PreferenciasDoChat } from "./PreferenciasDoChat";

/** O motor e o modelo de uma chamada. Objeto de valor. */
export interface MotorEModelo {
  readonly motor: Motor;
  readonly modelo: ModeloDoMotor;
}

/** O motor padrão efetivo (`ServicoDoMotorPadrao.efetivo`): uma falha na consulta vale o Claude Code. */
async function padraoEfetivo(motorPadrao: () => Promise<Motor>): Promise<Motor> {
  try {
    return await motorPadrao();
  } catch {
    return MOTOR_PADRAO;
  }
}

/**
 * O motor que responde uma pergunta do chat: o escolhido nas preferências ou,
 * no Automático, o motor padrão efetivo. Um motor escolhido que não está
 * instalado continua sendo ele: a resposta falha dizendo como instalar, em vez
 * de ir calada para outro motor.
 */
export async function motorDaPergunta(preferencias: PreferenciasDoChat, motorPadrao: () => Promise<Motor>): Promise<MotorEModelo> {
  const motor = preferencias.motor ?? (await padraoEfetivo(motorPadrao));
  return { motor, modelo: preferencias.modeloPara(motor) };
}

export interface DependenciasDasChamadasCurtas {
  /** Se o CLI do motor está instalado; nulo quando não dá para saber. */
  instalado(motor: Motor): Promise<boolean | null>;
  motorPadrao(): Promise<Motor>;
}

/**
 * O motor das chamadas curtas (melhoria de prompt e escuta): o motor escolhido
 * para o chat, se estiver instalado (ou sem como saber); no Automático, ou com
 * ele fora da máquina, o motor padrão efetivo. O modelo é o do chat nesse
 * motor; no Claude Code, quem chama usa o modelo barato dela (Haiku).
 */
export async function motorDasChamadasCurtas(
  preferencias: PreferenciasDoChat,
  dependencias: DependenciasDasChamadasCurtas,
): Promise<MotorEModelo> {
  const escolhido = preferencias.motor;
  if (escolhido !== null) {
    let instalado: boolean | null;
    try {
      instalado = await dependencias.instalado(escolhido);
    } catch {
      instalado = null;
    }
    if (instalado !== false) {
      return { motor: escolhido, modelo: preferencias.modeloPara(escolhido) };
    }
  }
  const motor = await padraoEfetivo(() => dependencias.motorPadrao());
  return { motor, modelo: preferencias.modeloPara(motor) };
}
