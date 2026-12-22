import { useEffect, useState } from "react";

import { aoMudarJanelaInativa, janelaEstaInativa } from "../janelaInativa";

/**
 * Instante atual, atualizado a cada segundo enquanto `ativo` — o cronômetro
 * dos Subagentes em execução. Parado, não agenda nada: com dez cartões
 * concluídos na tela, nenhum re-render inútil por segundo.
 */
export function useRelogio(ativo: boolean): Date {
  const [agora, setAgora] = useState(() => new Date());

  useEffect(() => {
    if (!ativo) {
      return;
    }
    setAgora(new Date());
    // Janela oculta ou sem foco: ninguém vê o cronômetro, então não re-renderiza; ao voltar, atualiza na hora.
    const intervalo = setInterval(() => {
      if (!janelaEstaInativa()) {
        setAgora(new Date());
      }
    }, 1_000);
    const aoVoltar = aoMudarJanelaInativa((inativa) => {
      if (!inativa) {
        setAgora(new Date());
      }
    });
    return () => {
      clearInterval(intervalo);
      aoVoltar();
    };
  }, [ativo]);

  return agora;
}
