import type { DadosDaConfiguracao, Motor, SituacaoDoMotor } from "./api/tipos";
import { MOTOR_PADRAO } from "./catalogoDosMotores";
import { comMotorDoPapel, CONFIGURACAO_PADRAO_DO_ORQUESTRADOR } from "./modelos";
import { motorInicialConhecido } from "./motorInicial";

/**
 * O motor padrão dos novos orquestradores, com a mesma regra do servidor (`ServicoDoMotorPadrao`, ADR-55): a
 * preferência (`motorPadrao` das preferências globais), se o motor estiver instalado; senão o Automático, o primeiro
 * motor instalado e logado (ou com o login desconhecido) na ordem do catálogo; senão o Claude Code.
 */

type ProntidaoDoMotor = Pick<SituacaoDoMotor, "motor" | "instalado" | "logado">;

/** O Automático: o primeiro pronto na lista de `GET /api/motores`; sem a lista ou sem nenhum pronto, o Claude Code. */
export function motorAutomatico(motores: readonly ProntidaoDoMotor[] | null): Motor {
  return motores?.find((motor) => motor.instalado && motor.logado !== false)?.motor ?? MOTOR_PADRAO;
}

/**
 * O preferido (sem ele, o motor inicial do ambiente, informado pelo servidor em `GET /preferencias`), se estiver
 * instalado (sem a lista, vale ele); senão o Automático. Mesma regra de `ServicoDoMotorPadrao.efetivo`.
 */
export function motorPadraoEfetivo(
  preferido: Motor | null,
  motores: readonly ProntidaoDoMotor[] | null,
  motorInicial: Motor | null = motorInicialConhecido(),
): Motor {
  const escolhido = preferido ?? motorInicial;
  if (escolhido !== null && (motores === null || motores.some((motor) => motor.motor === escolhido && motor.instalado))) {
    return escolhido;
  }
  return motorAutomatico(motores);
}

/** A configuração com que um orquestrador nasce no motor dado: os dois papéis nele, com os modelos dele. */
export function configuracaoInicialNoMotor(motor: Motor): DadosDaConfiguracao {
  return comMotorDoPapel(comMotorDoPapel(CONFIGURACAO_PADRAO_DO_ORQUESTRADOR, "orquestrador", motor), "subagentes", motor);
}

/** Se os campos dos motores (motor e modelo de cada papel e a reserva) são os mesmos nas duas configurações. */
export function mesmosMotores(a: DadosDaConfiguracao, b: DadosDaConfiguracao): boolean {
  return (
    (["motorDoOrquestrador", "modeloDoOrquestrador", "motorDosSubagentes", "modeloDosSubagentes", "ordemDeReserva"] as const).every(
      (campo) => JSON.stringify(a[campo]) === JSON.stringify(b[campo]),
    )
  );
}

/**
 * A criação troca a configuração inicial pela do motor padrão quando ele fica conhecido (as preferências e a lista
 * dos motores chegam depois de o formulário abrir). Só se o usuário ainda não mexeu nos motores (`atual` tem os da
 * `anterior`); o resto do que ele já escolheu fica.
 */
export function comMotorInicial(
  atual: DadosDaConfiguracao,
  anterior: DadosDaConfiguracao,
  nova: DadosDaConfiguracao,
): DadosDaConfiguracao {
  if (!mesmosMotores(atual, anterior)) {
    return atual;
  }
  return {
    ...atual,
    motorDoOrquestrador: nova.motorDoOrquestrador ?? MOTOR_PADRAO,
    modeloDoOrquestrador: nova.modeloDoOrquestrador,
    motorDosSubagentes: nova.motorDosSubagentes ?? MOTOR_PADRAO,
    modeloDosSubagentes: nova.modeloDosSubagentes,
    ordemDeReserva: nova.ordemDeReserva ?? [],
  };
}
