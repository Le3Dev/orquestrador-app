import { ehMotorEmbutido, Motor, rotuloDoMotor } from "../orquestracao/Motor";
import { AgenteAcp, idDoNome, PedidoDoAgenteAcp } from "./AgenteAcp";
import { ErroDeAgente } from "./ErroDeAgente";
import { MODELOS_PRONTOS_DE_AGENTES, ModeloProntoDeAgente } from "./ModelosProntosDeAgentes";
import { RepositorioDeAgentes } from "./RepositorioDeAgentes";

/**
 * Quem usa cada motor: os Orquestradores cuja configuração o tem como motor
 * do Orquestrador, dos Subagentes ou na reserva. Porta para o contexto da
 * orquestração, sem trazer o agregado `Orquestrador` para cá.
 */
export interface UsoDosMotores {
  /** Os nomes dos Orquestradores que usam o motor; vazio se ninguém usa. */
  orquestradoresQueUsam(motor: Motor): readonly string[];
}

export interface DependenciasDoServicoDeAgentes {
  repositorio: RepositorioDeAgentes;
  uso: UsoDosMotores;
}

function compararPorNome(a: AgenteAcp, b: AgenteAcp): number {
  return a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" }) || a.id.localeCompare(b.id);
}

/**
 * Casos de uso dos agentes ACP cadastrados: listar, cadastrar, editar e
 * remover, e responder se um motor existe e como ele se chama.
 *
 * Não guarda estado: os agentes vêm do repositório a cada chamada (cadastrar
 * ou editar vale no turno seguinte, sem reiniciar o app).
 */
export class ServicoDeAgentes {
  constructor(private readonly dependencias: DependenciasDoServicoDeAgentes) {}

  /** Os agentes cadastrados, por nome. */
  listar(): readonly AgenteAcp[] {
    return [...this.dependencias.repositorio.todos()].sort(compararPorNome);
  }

  modelosProntos(): readonly ModeloProntoDeAgente[] {
    return MODELOS_PRONTOS_DE_AGENTES;
  }

  /** O agente cadastrado com este id (motor), ou nulo: os embutidos não são agentes cadastrados. */
  agenteDoMotor(motor: Motor): AgenteAcp | null {
    return ehMotorEmbutido(motor) ? null : this.dependencias.repositorio.buscar(motor);
  }

  /** Se o motor existe: um embutido ou um agente cadastrado. */
  existe(motor: Motor): boolean {
    return ehMotorEmbutido(motor) || this.agenteDoMotor(motor) !== null;
  }

  /** O nome do motor para o usuário: o do embutido, o do agente cadastrado ou, sem cadastro, o id. */
  rotuloDe(motor: Motor): string {
    return this.agenteDoMotor(motor)?.nome ?? rotuloDoMotor(motor);
  }

  async cadastrar(pedido: PedidoDoAgenteAcp): Promise<AgenteAcp> {
    const agente = AgenteAcp.cadastrar(pedido);
    this.conferirNomeLivre(agente, null);
    await this.dependencias.repositorio.salvar(agente);
    return agente;
  }

  /** O corpo inteiro, como no cadastro; o id fica o mesmo. */
  async editar(id: string, pedido: PedidoDoAgenteAcp): Promise<AgenteAcp> {
    const editado = this.buscar(id).editar(pedido);
    this.conferirNomeLivre(editado, id);
    await this.dependencias.repositorio.salvar(editado);
    return editado;
  }

  /** Recusa (`em_uso`) se algum Orquestrador usa o agente, com a lista na mensagem. */
  async remover(id: string): Promise<void> {
    const agente = this.buscar(id);
    const usos = this.dependencias.uso.orquestradoresQueUsam(agente.id);
    if (usos.length > 0) {
      const lista = usos.map((nome) => `"${nome}"`).join(", ");
      throw new ErroDeAgente(
        "em_uso",
        `O agente ${agente.nome} está em uso ${usos.length === 1 ? "pelo orquestrador" : "pelos orquestradores"} ${lista}. ` +
          "Troque o motor deles (Orquestrador, Subagentes ou reserva) antes de remover.",
      );
    }
    await this.dependencias.repositorio.remover(agente.id);
  }

  buscar(id: string): AgenteAcp {
    const agente = this.dependencias.repositorio.buscar(id);
    if (agente === null) {
      throw new ErroDeAgente("nao_encontrado", "Agente não encontrado.");
    }
    return agente;
  }

  /**
   * Nenhum outro agente pode ter o id que o nome dá nem o mesmo nome: dois
   * agentes com o mesmo nome seriam indistinguíveis na tela. `proprioId` é o
   * do agente sendo editado (o nome dele mesmo não conta).
   */
  private conferirNomeLivre(agente: AgenteAcp, proprioId: string | null): void {
    const id = idDoNome(agente.nome);
    const repetido = this.dependencias.repositorio
      .todos()
      .find((outro) => outro.id !== proprioId && (outro.id === id || outro.idDoNome === id));
    if (repetido !== undefined) {
      throw new ErroDeAgente("nome_repetido", `Já existe um agente com esse nome (${repetido.nome}).`);
    }
  }
}
