import { createContext, useContext } from "react";
import type { JanelaDaCota, Motor, SituacaoDoMotor } from "../api/tipos";
import { MOTOR_PADRAO, nomeCurtoDoMotor } from "../catalogoDosMotores";

export const MotoresDaCota = createContext<readonly Motor[] | undefined>(undefined);

export function motoresComCota(lista: readonly Pick<SituacaoDoMotor, "motor" | "instalado" | "logado">[] | null, cota: JanelaDaCota[] | null) {
  const comLeitura = new Set(cota?.map((j) => j.motor ?? MOTOR_PADRAO));
  if (!lista) return [...comLeitura];
  return lista.filter(({ motor, instalado, logado }) =>
    instalado && (logado === true || (logado === null && comLeitura.has(motor))),
  ).map(({ motor }) => motor);
}

export function nomeDaCota(janela: JanelaDaCota) {
  return nomeCurtoDoMotor(janela.motor ?? MOTOR_PADRAO);
}

export function useGruposDaCota(cota: JanelaDaCota[] | null) {
  const motores = useContext(MotoresDaCota) ?? (cota?.length ? motoresComCota(null, cota) : [MOTOR_PADRAO]);
  return motores.map((motor) => ({
    motor,
    nome: nomeCurtoDoMotor(motor),
    janelas: (cota ?? []).filter((j) => (j.motor ?? MOTOR_PADRAO) === motor),
  }));
}
