import { BaseEdge, type EdgeProps } from "@xyflow/react";
import { memo } from "react";

import { useLinhaFlutuante } from "../../shared/canvas/linhaFlutuante";
import type { ArestaDaLigacao, ArestaDaPrevia } from "../../shared/canvas/nos";

/**
 * A linha de um item ligado ao terminal e a linha de dono (prévia, shell e navegador até o terminal de que
 * saíram): flutuante, cada ponta no meio do lado voltado para a outra janela. Com `data.traco`, a linha mede 1
 * (`pathLength`) e o CSS a desenha (ao ligar) ou a recolhe (ao desligar). A pele fica na classe da linha.
 */
export const ArestaFlutuante = memo(function ArestaFlutuante({
  source,
  target,
  data,
  style,
  markerEnd,
  interactionWidth,
}: EdgeProps<ArestaDaLigacao | ArestaDaPrevia>) {
  const linha = useLinhaFlutuante(source, target);
  if (linha === null) {
    return null;
  }
  return (
    <BaseEdge
      path={linha.caminho}
      pathLength={data?.traco === undefined ? undefined : 1}
      style={style}
      markerEnd={markerEnd}
      interactionWidth={interactionWidth}
    />
  );
});
