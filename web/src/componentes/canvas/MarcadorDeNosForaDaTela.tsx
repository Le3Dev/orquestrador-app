import { useStoreApi } from "@xyflow/react";
import { memo, useEffect } from "react";

import {
  calcularForaDaTela,
  marcarForaDaTela,
  type LigacaoDoCanvas,
  type RetanguloDoNo,
} from "../../shared/canvas/nosForaDaTela";

/**
 * Marca (`data-fora-da-tela`) os nós e as arestas fora da área visível, para o CSS pausar o que
 * anima neles. Não renderiza nada nem re-renderiza o canvas: assina a loja do React Flow (como o
 * `FundoDoCanvas`) e, a cada mudança de câmera, de nó ou de medida, refaz a conta no máximo uma vez
 * por quadro e só escreve no DOM o que mudou. Os nós seguem montados: medição e estado intactos.
 */
export const MarcadorDeNosForaDaTela = memo(function MarcadorDeNosForaDaTela() {
  const loja = useStoreApi();

  useEffect(() => {
    let quadro: number | null = null;

    const marcar = (): void => {
      quadro = null;
      const { domNode, nodeLookup, edges, transform, width, height } = loja.getState();
      if (domNode === null) {
        return;
      }
      const nos: RetanguloDoNo[] = [];
      for (const [id, no] of nodeLookup) {
        nos.push({
          id,
          x: no.internals.positionAbsolute.x,
          y: no.internals.positionAbsolute.y,
          largura: no.measured.width ?? no.width ?? 0,
          altura: no.measured.height ?? no.height ?? 0,
        });
      }
      const ligacoes: LigacaoDoCanvas[] = edges.map(({ id, source, target }) => ({ id, source, target }));
      const fora = calcularForaDaTela(
        nos,
        ligacoes,
        { x: transform[0], y: transform[1], zoom: transform[2] },
        { largura: width, altura: height },
      );
      marcarForaDaTela(domNode, fora);
    };

    const agendar = (): void => {
      if (quadro === null) {
        quadro = requestAnimationFrame(marcar);
      }
    };

    agendar();
    const cancelar = loja.subscribe(agendar);
    return () => {
      cancelar();
      if (quadro !== null) {
        cancelAnimationFrame(quadro);
      }
    };
  }, [loja]);

  return null;
});
