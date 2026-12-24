import { useEffect, useMemo, useState } from "react";
import type { JanelaDaCota } from "../api/tipos";
import { janelaVigente } from "../formatacao";

/** O setTimeout estoura acima de 2^31 ms; esperas mais longas são refeitas depois. */
const ESPERA_MAXIMA_MS = 2_147_000_000;

/**
 * A cota como está agora: janelas cuja renovação já passou voltam a 0%. Reavalia
 * sozinho no instante da próxima renovação, sem relógio de 1 s (não re-renderiza à toa).
 */
export function useCotaVigente(cota: JanelaDaCota[] | null): JanelaDaCota[] | null {
  const [tique, setTique] = useState(0);

  const vigente = useMemo(() => {
    const agora = new Date();
    return cota === null ? null : cota.map((janela) => janelaVigente(janela, agora));
    // `tique` força nova leitura do relógio quando uma janela renova.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cota, tique]);

  useEffect(() => {
    const instante = Date.now();
    const proximas = (vigente ?? [])
      .map((janela) => (janela.renovaEm === null ? NaN : new Date(janela.renovaEm).getTime()))
      .filter((quando) => Number.isFinite(quando) && quando > instante);
    if (proximas.length === 0) {
      return;
    }
    const espera = Math.min(Math.min(...proximas) - instante + 50, ESPERA_MAXIMA_MS);
    const temporizador = setTimeout(() => setTique((atual) => atual + 1), espera);
    return () => clearTimeout(temporizador);
  }, [vigente]);

  return vigente;
}
