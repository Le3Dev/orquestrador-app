import { AgenteAcp } from "./AgenteAcp";

/** Os agentes ACP cadastrados, como uma coleção em memória. */
export interface RepositorioDeAgentes {
  todos(): readonly AgenteAcp[];
  buscar(id: string): AgenteAcp | null;
  salvar(agente: AgenteAcp): Promise<void>;
  remover(id: string): Promise<void>;
}
