import { ehModeloClaude } from "./ModeloClaude";
import { modeloPadraoDoMotor, PapelDoModelo } from "./ModeloDoMotor";
import { ehMotor, Motor, MOTOR_PADRAO, motorGravado } from "./Motor";
import { RepositorioDePreferencias } from "./RepositorioDePreferencias";

/** Como um motor está nesta máquina, no que importa para escolher o padrão dos novos Orquestradores. */
export interface ProntidaoDoMotor {
  motor: Motor;
  instalado: boolean;
  /** Nulo quando não dá para saber sem gastar cota. */
  logado: boolean | null;
}

/**
 * Porta: a situação dos motores, na ordem do catálogo (os embutidos, depois os
 * agentes cadastrados). Quem a implementa é a infraestrutura (o catálogo dos
 * motores); o domínio não sabe como se descobre se um CLI está instalado.
 */
export interface SituacaoDosMotores {
  listar(): Promise<readonly ProntidaoDoMotor[]>;
}

export interface DependenciasDoMotorPadrao {
  situacao: SituacaoDosMotores;
  preferencias: RepositorioDePreferencias;
  /**
   * O motor inicial, que vale enquanto a pessoa não fixou um motor padrão (o app desktop o define pela
   * escolha da primeira abertura). Sem ele, só a preferência e o Automático.
   */
  motorInicial?: (() => Motor | null) | undefined;
}

export const VARIAVEL_DO_MOTOR_PADRAO_INICIAL = "ORQUESTRADOR_MOTOR_PADRAO_INICIAL";

/** O motor inicial do ambiente (`ORQUESTRADOR_MOTOR_PADRAO_INICIAL`), ou `null` se ausente ou mal formado. */
export function motorInicialDoAmbiente(ambiente: Readonly<Record<string, string | undefined>> = process.env): Motor | null {
  const valor = motorGravado(ambiente[VARIAVEL_DO_MOTOR_PADRAO_INICIAL]?.trim());
  return ehMotor(valor) ? valor : null;
}

/** Pronto para um Orquestrador novo: instalado e logado, ou com o login desconhecido. */
function estaPronto(motor: ProntidaoDoMotor): boolean {
  return motor.instalado && motor.logado !== false;
}

/**
 * O Automático: o primeiro motor pronto, na ordem do catálogo; sem nenhum
 * pronto (ou sem saber), o Claude Code, o motor original.
 */
export function motorAutomatico(motores: readonly ProntidaoDoMotor[] | null): Motor {
  return motores?.find(estaPronto)?.motor ?? MOTOR_PADRAO;
}

/**
 * O motor de um Orquestrador novo criado sem motor:
 * 1. o preferido (`motorPadrao` das preferências), se existir e estiver instalado;
 * 2. senão, o Automático (`motorAutomatico`).
 *
 * `motores` nulo é a situação desconhecida (a consulta falhou): vale o
 * preferido, se houver, porque foi o usuário que o escolheu.
 */
export function motorPadraoEfetivo(preferido: Motor | null, motores: readonly ProntidaoDoMotor[] | null): Motor {
  if (preferido !== null && (motores === null || motores.some((motor) => motor.motor === preferido && motor.instalado))) {
    return preferido;
  }
  return motorAutomatico(motores);
}

interface DadosComMotoresEModelos {
  motorDoOrquestrador?: Motor | undefined;
  motorDosSubagentes?: Motor | undefined;
  modeloDoOrquestrador?: string | undefined;
  modeloDosSubagentes?: string | undefined;
}

/** Os dados com os dois motores preenchidos. */
export type ComMotores<Dados> = Dados & { motorDoOrquestrador: Motor; motorDosSubagentes: Motor };

/**
 * Os motores ausentes viram `motor` (o padrão efetivo). Um papel que recebe um
 * motor fora do Claude Code e veio com um modelo do Claude (o cliente não
 * sabia do motor) fica no modelo do próprio CLI: os modelos do Claude não
 * servem lá. Os papéis com motor informado ficam como vieram.
 */
export function comMotorPadrao<Dados extends DadosComMotoresEModelos>(dados: Dados, motor: Motor): ComMotores<Dados> {
  const modelo = (atual: string, papel: PapelDoModelo): string =>
    motor !== "claude-code" && ehModeloClaude(atual) ? modeloPadraoDoMotor(motor, papel) : atual;
  return {
    ...dados,
    motorDoOrquestrador: dados.motorDoOrquestrador ?? motor,
    motorDosSubagentes: dados.motorDosSubagentes ?? motor,
    ...(dados.motorDoOrquestrador === undefined && dados.modeloDoOrquestrador !== undefined
      ? { modeloDoOrquestrador: modelo(dados.modeloDoOrquestrador, "orquestrador") }
      : {}),
    ...(dados.motorDosSubagentes === undefined && dados.modeloDosSubagentes !== undefined
      ? { modeloDosSubagentes: modelo(dados.modeloDosSubagentes, "subagentes") }
      : {}),
  };
}

/**
 * Qual motor um Orquestrador novo usa quando ninguém diz qual (ver ADR-55):
 * a preferência global, se o motor estiver instalado; senão o primeiro pronto
 * na ordem do catálogo; senão o Claude Code. Serviço de domínio sem estado: a
 * preferência e a situação dos motores são lidas a cada pergunta.
 *
 * Só vale para o que está nascendo. O que foi gravado sem motor (turnos e
 * configurações de antes dos outros motores) continua valendo `MOTOR_PADRAO`,
 * o Claude Code: é histórico, não preferência.
 */
export class ServicoDoMotorPadrao {
  constructor(private readonly dependencias: DependenciasDoMotorPadrao) {}

  async efetivo(): Promise<Motor> {
    const preferido = this.dependencias.preferencias.atuais().motorPadrao ?? this.dependencias.motorInicial?.() ?? null;
    let motores: readonly ProntidaoDoMotor[] | null;
    try {
      motores = await this.dependencias.situacao.listar();
    } catch {
      // Sem saber quem está pronto: o preferido, se houver, senão o Claude Code.
      motores = null;
    }
    return motorPadraoEfetivo(preferido, motores);
  }
}
