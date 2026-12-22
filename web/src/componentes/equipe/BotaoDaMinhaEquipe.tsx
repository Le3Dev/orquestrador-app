import { lazy, Suspense, useState } from "react";
import { createPortal } from "react-dom";

import { IconePessoas } from "../Icones";
import { useSituacaoNaEquipe } from "./useSituacaoNaEquipe";

// A tela da equipe só é baixada (e só lê a API) quando o gestor a abre.
const PainelDaEquipe = lazy(() => import("./PainelDaEquipe").then((modulo) => ({ default: modulo.PainelDaEquipe })));

interface Props {
  /** Classe do botão: na ilha da direita, `botao-da-ilha no-drag`. */
  classeDoBotao?: string;
}

/** O botão "Minha equipe" (só para o gestor) e a tela grande dela, aberta por cima do canvas. */
export function BotaoDaMinhaEquipe({ classeDoBotao = "botao-da-ilha no-drag" }: Props) {
  const situacao = useSituacaoNaEquipe();
  const [aberto, setAberto] = useState(false);
  if (situacao === null || !situacao.ehGestor) return null;
  return (
    <>
      <button
        type="button"
        className={classeDoBotao}
        aria-label="Minha equipe"
        title="Minha equipe: assentos, vínculos e códigos de ativação"
        aria-pressed={aberto}
        onClick={() => setAberto((atual) => !atual)}
      >
        <IconePessoas tamanho={18} />
      </button>
      {aberto &&
        createPortal(
          <Suspense fallback={null}>
            <PainelDaEquipe aoFechar={() => setAberto(false)} />
          </Suspense>,
          document.body,
        )}
    </>
  );
}
