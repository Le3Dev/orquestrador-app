import { useEffect, useState } from "react";

import { apiDaEquipe, type SituacaoNaEquipe } from "../../shared/api/equipe";

/**
 * Lê uma vez (rota local, sem rede) se quem usa o app é gestor ou membro de uma equipe.
 * Nulo enquanto lê ou se a leitura falha: nesse caso nada da equipe aparece.
 */
export function useSituacaoNaEquipe(): SituacaoNaEquipe | null {
  const [situacao, setSituacao] = useState<SituacaoNaEquipe | null>(null);
  useEffect(() => {
    let vivo = true;
    apiDaEquipe
      .lerSituacao()
      .then((lida) => {
        if (vivo && typeof lida === "object" && lida !== null) setSituacao(lida);
      })
      .catch(() => {
        // Sem a rota (servidor antigo) ou fora do ar: o app segue sem nada da equipe.
      });
    return () => {
      vivo = false;
    };
  }, []);
  return situacao;
}
