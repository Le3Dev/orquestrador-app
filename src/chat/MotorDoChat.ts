import type { EsforcoDeRaciocinio } from "../orquestracao/EsforcoDeRaciocinio";
import type { ModeloClaude } from "../orquestracao/ModeloClaude";
import type { ModeloDoMotor } from "../orquestracao/ModeloDoMotor";
import { Motor, MOTOR_PADRAO } from "../orquestracao/Motor";
import type { OrigemDaPergunta } from "./OrigemDaPergunta";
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

/** O modelo rápido que responde as perguntas ouvidas pela escuta no Claude Code (o mesmo das chamadas curtas); nos outros motores vale o modelo das preferências. */
export const MODELO_DA_RESPOSTA_DA_ESCUTA: ModeloClaude = "haiku";
/** O esforço mais baixo aceito: a pergunta ouvida precisa da primeira palavra logo. */
export const ESFORCO_DA_RESPOSTA_DA_ESCUTA: EsforcoDeRaciocinio = "baixo";

export interface ModeloEEsforco {
  readonly modelo: ModeloDoMotor;
  readonly esforco: EsforcoDeRaciocinio;
}

/**
 * O modelo e o esforço da resposta: pergunta da escuta responde com esforço
 * baixo em qualquer motor, e no Claude Code também com o modelo rápido (Haiku);
 * nos outros motores, o modelo é o das preferências. A digitada vale as
 * preferências do chat.
 */
export function modeloDaRespostaDaEscuta(
  preferencias: PreferenciasDoChat,
  motor: Motor,
  modeloDasPreferencias: ModeloDoMotor,
  origem: OrigemDaPergunta | undefined,
): ModeloEEsforco {
  if (origem === "escuta") {
    return {
      modelo: motor === MOTOR_PADRAO ? MODELO_DA_RESPOSTA_DA_ESCUTA : modeloDasPreferencias,
      esforco: ESFORCO_DA_RESPOSTA_DA_ESCUTA,
    };
  }
  return { modelo: modeloDasPreferencias, esforco: preferencias.esforco };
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
