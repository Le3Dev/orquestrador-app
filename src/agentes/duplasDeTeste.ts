import { AgenteAcp, DadosDoAgenteAcp } from "./AgenteAcp";
import { RepositorioDeAgentes } from "./RepositorioDeAgentes";

/** Só para os testes: repositório em memória, que guarda cópias dos dados, como o de arquivo. */
export class RepositorioDeAgentesEmMemoria implements RepositorioDeAgentes {
  readonly dados = new Map<string, DadosDoAgenteAcp>();

  todos(): readonly AgenteAcp[] {
    return [...this.dados.values()].map((dados) => AgenteAcp.reconstituir(dados));
  }

  buscar(id: string): AgenteAcp | null {
    const dados = this.dados.get(id);
    return dados === undefined ? null : AgenteAcp.reconstituir(dados);
  }

  async salvar(agente: AgenteAcp): Promise<void> {
    this.dados.set(agente.id, agente.paraDados());
  }

  async remover(id: string): Promise<void> {
    this.dados.delete(id);
  }
}
