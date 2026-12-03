import { type ConnectionLineComponentProps, useStore } from "@xyflow/react";
import { useMemo } from "react";

import type { VinculoDto } from "../../shared/api/tipos";
import {
  caixaDoNo,
  curvaEntre,
  ladoMaisPerto,
  linhaAteOMouse,
  meioDoLado,
  regrasDoDestaque,
} from "../../shared/canvas/linhaFlutuante";
import { destinosDaLigacao, type NoDoCanvas } from "../../shared/canvas/nos";
import { useVinculosSeHouver } from "../../shared/canvas/vinculos";

const SEM_VINCULOS: readonly VinculoDto[] = [];

/**
 * A linha que segue o mouse ao arrastar da bolinha de uma janela: tracejada e correndo, da bolinha até o mouse
 * ou, sobre uma janela que aceita, até o meio do lado dela voltado para a origem (como a linha vai ficar). As
 * janelas que aceitam a ligação acendem de leve e a de destino, forte; uma que não aceita (outra janela que não é
 * orquestrador, ou ligação repetida) não acende.
 */
export function LinhaDeConexao({ fromNode, fromHandle, fromX, fromY, toX, toY, toNode, connectionStatus }: ConnectionLineComponentProps<NoDoCanvas>) {
  const vinculos = useVinculosSeHouver()?.vinculos ?? SEM_VINCULOS;
  const nos = useStore((estado) => estado.nodes) as NoDoCanvas[];
  const origemId = fromNode.id;
  const saida = fromHandle.id;
  // Uma vez por arraste (os nós e os vínculos não mudam enquanto o mouse anda).
  const candidatos = useMemo(() => destinosDaLigacao(origemId, saida, nos, vinculos), [origemId, saida, nos, vinculos]);
  const alvo = connectionStatus === "valid" && toNode !== null ? toNode : null;

  const de = { x: fromX, y: fromY };
  const caixaDoAlvo = caixaDoNo(alvo ?? undefined);
  const caixaDaOrigem = caixaDoNo(fromNode);
  let caminho: string;
  if (caixaDoAlvo !== null && caixaDaOrigem !== null) {
    const lado = ladoMaisPerto(caixaDoAlvo, caixaDaOrigem);
    caminho = curvaEntre(de, "direita", meioDoLado(caixaDoAlvo, lado), lado).caminho;
  } else {
    caminho = linhaAteOMouse(de, { x: toX, y: toY }).caminho;
  }

  return (
    <g className="linha-de-conexao">
      <style>{regrasDoDestaque(candidatos, alvo?.id ?? null)}</style>
      <path d={caminho} className="linha-de-conexao-traco" />
    </g>
  );
}
