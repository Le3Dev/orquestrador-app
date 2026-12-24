import { type ReactFlowState, useStore } from "@xyflow/react";
import { t } from "../../i18n";

/** O zoom do canvas em porcentagem inteira (0.75 → 75). */
const zoomEmPorcento = (estado: ReactFlowState): number => Math.round(estado.transform[2] * 100);

/**
 * A porcentagem de zoom do canvas, no canto inferior esquerdo do minimapa (a posição vem do CSS,
 * `.zoom-do-minimapa`). Observa só o número inteiro: no meio de um zoom, redesenha quando ele muda,
 * e não a cada quadro; o pan não o redesenha.
 */
export function ZoomDoMinimapa() {
  const percentual = useStore(zoomEmPorcento);
  return (
    <span className="zoom-do-minimapa" title={t("canvasNos.zoom.title")} data-testid="zoom-do-minimapa">
      {percentual}%
    </span>
  );
}
