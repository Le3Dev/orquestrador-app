import type { Reuniao } from "./Reuniao";

/** Porta: as reuniões guardadas no computador (nunca na nuvem). */
export interface RepositorioDeReunioes {
  /** Da mais recente para a mais antiga. */
  todas(): readonly Reuniao[];
  buscar(id: string): Reuniao | null;
  salvar(reuniao: Reuniao): Promise<void>;
  remover(id: string): Promise<void>;
}
