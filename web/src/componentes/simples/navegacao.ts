import { useCallback, useState, useSyncExternalStore } from "react";

import { obterModoDoApp, ouvirModoDoApp } from "../../shared/modoDoApp";

/** As abas do Modo Simples na barra do topo. */
export type AbaDoModoSimples = "inicio" | "automacoes" | "reunioes" | "telegram" | "ajustes";

export const ABAS_DO_MODO_SIMPLES: readonly AbaDoModoSimples[] = ["inicio", "automacoes", "reunioes", "telegram", "ajustes"];

export interface NavegacaoDoModoSimples {
  /** null: nenhum painel aberto (o Início fica no canvas vazio). */
  aba: AbaDoModoSimples | null;
  abrir: (aba: AbaDoModoSimples) => void;
  fechar: () => void;
}

export function useNavegacaoDoModoSimples(): NavegacaoDoModoSimples {
  const [aba, setAba] = useState<AbaDoModoSimples | null>(null);
  const abrir = useCallback((nova: AbaDoModoSimples) => setAba(nova), []);
  const fechar = useCallback(() => setAba(null), []);
  return { aba, abrir, fechar };
}

/**
 * Se a tela está no Modo Simples, sem consultar o servidor: para os componentes do
 * Modo Avançado esconderem o que é técnico. Quem lê o servidor é o `useModoDoApp`
 * do canvas; aqui só se ouve o valor compartilhado.
 */
export function useEhModoSimples(): boolean {
  return useSyncExternalStore(ouvirModoDoApp, obterModoDoApp, obterModoDoApp) === "simples";
}
