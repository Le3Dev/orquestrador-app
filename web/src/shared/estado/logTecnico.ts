import { useSyncExternalStore } from "react";

/** A preferência "Mostrar log técnico" da transcrição: guardada no navegador, desligada por padrão. */
export const CHAVE_DO_LOG_TECNICO = "orquestrador:mostrar-log-tecnico";

const ouvintes = new Set<() => void>();

export function lerLogTecnico(): boolean {
  try {
    return localStorage.getItem(CHAVE_DO_LOG_TECNICO) === "1";
  } catch {
    return false;
  }
}

export function definirLogTecnico(ligado: boolean): void {
  try {
    localStorage.setItem(CHAVE_DO_LOG_TECNICO, ligado ? "1" : "0");
  } catch {
    // Sem armazenamento: a preferência vale só até recarregar.
  }
  for (const ouvinte of ouvintes) {
    ouvinte();
  }
}

function inscrever(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte);
  return () => ouvintes.delete(ouvinte);
}

export function useLogTecnico(): boolean {
  return useSyncExternalStore(inscrever, lerLogTecnico);
}
