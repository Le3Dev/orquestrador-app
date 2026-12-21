import { useSituacaoNaEquipe } from "./useSituacaoNaEquipe";

/** Aviso discreto (aba Conta) para quem usa um assento de empresa sem ser o gestor. */
export function AvisoDoMembroDaEquipe() {
  const situacao = useSituacaoNaEquipe();
  if (situacao === null || situacao.equipe === null || situacao.ehGestor) return null;
  return (
    <p className="hint mb-2 text-muted" data-testid="aviso-do-membro-da-equipe">
      Assento da empresa {situacao.equipe.nome}. A empresa vê o resumo do seu uso (pedidos e tokens), nunca o conteúdo.
    </p>
  );
}
