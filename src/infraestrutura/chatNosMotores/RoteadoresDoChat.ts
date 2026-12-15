import type { EventoDoMotorDeChat, MotorDeChat, PerguntaAoMotorDeChat, PreparoDoMotorDeChat, ResultadoDaResposta } from "../../chat/MotorDeChat";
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
 * pergunta: o Claude Code, o Codex ou um agente ACP (Copilot, Gemini ou
 * cadastrado). É o único motor que o `ServicoDeChat` recebe.
 */
export class RoteadorDoMotorDeChat implements MotorDeChat {
  /**
   * O motor que está com o processo pronto da escuta, e a instância que o
   * guarda (`motorDe` pode montar uma nova a cada chamada, que não conheceria
   * o processo): as perguntas desse motor passam por ela, as de outro motor a
   * liberam.
   */
  private pronto: { readonly motor: Motor; readonly implementacao: MotorDeChat } | null = null;

  constructor(private readonly dependencias: DependenciasDoRoteadorDoChat) {}

  /** Deixa o processo pronto no motor do preparo; o de outro motor, que estava pronto, é encerrado antes. */
  async preparar(preparo: PreparoDoMotorDeChat): Promise<void> {
    if (this.pronto !== null && this.pronto.motor !== preparo.motor) {
      await this.liberar();
    }
    let implementacao: MotorDeChat | null;
    if (this.pronto !== null) {
      implementacao = this.pronto.implementacao;
    } else {
      try {
        implementacao = this.dependencias.motorDe(preparo.motor);
      } catch (erro) {
        throw new Error(`Não foi possível preparar o motor do chat: ${descrever(erro)}`);
      }
    }
    if (implementacao === null) {
      throw new Error(motivoDoMotorDesconhecido(preparo.motor));
    }
    if (implementacao.preparar === undefined) {
      return; // Motor sem processo pronto: as perguntas seguem como sempre.
    }
    const montar = this.dependencias.instrucoesDoUsuario ?? instrucoesDoUsuarioParaMotores;
    let instrucoesDoUsuario = "";
    if (preparo.motor !== MOTOR_PADRAO) {
      try {
        instrucoesDoUsuario = montar(null);
      } catch {
        // Sem o bloco, o motor prepara do mesmo jeito.
      }
    }
    this.pronto = { motor: preparo.motor, implementacao };
    try {
      await implementacao.preparar(instrucoesDoUsuario === "" ? preparo : { ...preparo, instrucoesDoUsuario });
    } catch (erro) {
      await this.liberar();
      throw erro;
    }
  }

  /** Encerra o processo pronto, do motor que o tiver; idempotente e nunca rejeita. */
  async liberar(): Promise<void> {
    const pronto = this.pronto;
    this.pronto = null;
    if (pronto === null || pronto.implementacao.liberar === undefined) {
      return;
    }
    try {
      await pronto.implementacao.liberar();
    } catch (erro) {
      console.warn("[chat] Não foi possível encerrar o processo pronto:", descrever(erro));
    }
  }

  async responder(
    pergunta: PerguntaAoMotorDeChat,
    aoObservar: (evento: EventoDoMotorDeChat) => void,
    sinal: AbortSignal,
  ): Promise<ResultadoDaResposta> {
    if (this.pronto !== null && this.pronto.motor !== pergunta.motor) {
      await this.liberar();
    }
    let motor: MotorDeChat | null;
    try {
      // Do motor com processo pronto, a mesma instância (também a pergunta digitada, para ela o descartar).
      motor = this.pronto?.implementacao ?? this.dependencias.motorDe(pergunta.motor);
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
