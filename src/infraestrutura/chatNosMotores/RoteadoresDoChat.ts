import type { EventoDoMotorDeChat, MotorDeChat, PerguntaAoMotorDeChat, ResultadoDaResposta } from "../../chat/MotorDeChat";
import type { MotorEModelo } from "../../chat/MotorDoChat";
import type { ClassificadorDePergunta, PedidoAoClassificador, ResultadoDoClassificador } from "../../escuta/ClassificadorDePergunta";
import type { ModeloDoMotor } from "../../orquestracao/ModeloDoMotor";
import { Motor, MOTOR_PADRAO } from "../../orquestracao/Motor";
import type { MotorDeMelhoriaDePrompt, PedidoAoMotorDeMelhoria, ResultadoDoMotorDeMelhoria } from "../../prompts/MotorDeMelhoriaDePrompt";
import { instrucoesDoUsuarioParaMotores } from "../motores/InstrucoesDoUsuarioParaMotores";

/** O motor que não é embutido nem está cadastrado (o mesmo texto do `RoteadorDeMotores`). */
export function motivoDoMotorDesconhecido(motor: Motor): string {
  return `O agente ${motor} não está cadastrado.`;
}

/** A falha de uma escolha que não deu certo (a consulta do motor caiu): nunca rejeita. */
function descrever(erro: unknown): string {
  return erro instanceof Error ? erro.message : String(erro);
}

export interface DependenciasDoRoteadorDoChat {
  /**
   * A implementação do motor, montada a cada pergunta (instalar um CLI ou
   * cadastrar um agente não exige reiniciar); nula para um motor desconhecido.
   */
  motorDe(motor: Motor): MotorDeChat | null;
  /**
   * O bloco `<instrucoes-do-usuario>` (CLAUDE.md e skills) da pasta do projeto,
   * ou só o global com `null`; padrão: `instrucoesDoUsuarioParaMotores`.
   */
  instrucoesDoUsuario?: (pastaDoProjeto: string | null) => string;
}

/**
 * `MotorDeChat` que escolhe a implementação pelo `pergunta.motor` a cada
 * pergunta: o Claude Code, o Codex ou um agente ACP (Copilot, Antigravity ou
 * cadastrado). É o único motor que o `ServicoDeChat` recebe.
 */
export class RoteadorDoMotorDeChat implements MotorDeChat {
  constructor(private readonly dependencias: DependenciasDoRoteadorDoChat) {}

  async responder(
    pergunta: PerguntaAoMotorDeChat,
    aoObservar: (evento: EventoDoMotorDeChat) => void,
    sinal: AbortSignal,
  ): Promise<ResultadoDaResposta> {
    let motor: MotorDeChat | null;
    try {
      motor = this.dependencias.motorDe(pergunta.motor);
    } catch (erro) {
      return { sucesso: false, motivo: `Não foi possível preparar o motor do chat: ${descrever(erro)}`, uso: null };
    }
    if (motor === null) {
      return { sucesso: false, motivo: motivoDoMotorDesconhecido(pergunta.motor), uso: null };
    }
    // O Claude Code lê o CLAUDE.md e as skills sozinho; os outros motores recebem o bloco.
    if (pergunta.motor === MOTOR_PADRAO) {
      return motor.responder(pergunta, aoObservar, sinal);
    }
    const montar = this.dependencias.instrucoesDoUsuario ?? instrucoesDoUsuarioParaMotores;
    let instrucoesDoUsuario = "";
    try {
      instrucoesDoUsuario = montar(pergunta.pastaDoProjeto ?? null);
    } catch {
      // Sem o bloco, o chat responde do mesmo jeito.
    }
    return motor.responder({ ...pergunta, instrucoesDoUsuario }, aoObservar, sinal);
  }
}

export interface DependenciasDosRoteadoresDasChamadasCurtas<Porta> {
  /** O motor e o modelo da chamada, escolhidos a cada uma (`motorDasChamadasCurtas`). */
  escolher(): Promise<MotorEModelo>;
  /** A implementação no motor, com o modelo; nula para um motor desconhecido. */
  motorDe(motor: Motor, modelo: ModeloDoMotor): Porta | null;
}

/** Escolhe o motor e devolve a implementação, ou o motivo de não ter uma. */
async function escolherImplementacao<Porta>(
  dependencias: DependenciasDosRoteadoresDasChamadasCurtas<Porta>,
): Promise<{ porta: Porta } | { motivo: string }> {
  try {
    const { motor, modelo } = await dependencias.escolher();
    const porta = dependencias.motorDe(motor, modelo);
    return porta === null ? { motivo: motivoDoMotorDesconhecido(motor) } : { porta };
  } catch (erro) {
    return { motivo: `Não foi possível escolher o motor: ${descrever(erro)}` };
  }
}

/** A melhoria de prompt no motor do chat (ou, sem ele instalado, no motor padrão efetivo), escolhido a cada pedido. */
export class RoteadorDaMelhoriaDePrompt implements MotorDeMelhoriaDePrompt {
  constructor(private readonly dependencias: DependenciasDosRoteadoresDasChamadasCurtas<MotorDeMelhoriaDePrompt>) {}

  async melhorar(pedido: PedidoAoMotorDeMelhoria, sinal: AbortSignal): Promise<ResultadoDoMotorDeMelhoria> {
    const escolha = await escolherImplementacao(this.dependencias);
    return "motivo" in escolha ? { sucesso: false, motivo: escolha.motivo } : escolha.porta.melhorar(pedido, sinal);
  }
}

/** A classificação da escuta no motor do chat (ou, sem ele instalado, no motor padrão efetivo), escolhido a cada trecho. */
export class RoteadorDoClassificadorDePergunta implements ClassificadorDePergunta {
  constructor(private readonly dependencias: DependenciasDosRoteadoresDasChamadasCurtas<ClassificadorDePergunta>) {}

  async classificar(pedido: PedidoAoClassificador, sinal: AbortSignal): Promise<ResultadoDoClassificador> {
    const escolha = await escolherImplementacao(this.dependencias);
    return "motivo" in escolha ? { sucesso: false, motivo: escolha.motivo } : escolha.porta.classificar(pedido, sinal);
  }
}
