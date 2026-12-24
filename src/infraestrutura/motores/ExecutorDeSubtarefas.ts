import { ehMotorEmbutido, Motor, rotuloDoMotor } from "../../orquestracao/Motor";
import { motorDoSubagentePronto } from "../../orquestracao/SubagentesProntos";
import { motivoDeAgenteNaoCadastrado } from "./RoteadorDeMotores";
import { ExecucaoDeSubtarefa, ExecutorDeSubtarefa, ResultadoDaSubtarefa } from "./SubtarefaDoApp";

/**
 * Escolhe o motor que roda cada subtarefa: o do subagente pronto, se tem um
 * próprio; senão o `motorDosSubagentes` do pedido (`configuracao.paraMotor` já
 * o ajusta quando o turno está num motor de reserva), embutido ou agente ACP cadastrado (montado do cadastro a cada
 * subtarefa). Um motor sem executor (o CLI não foi ligado, ou o agente não está
 * cadastrado) devolve a falha com o nome dele, para o Orquestrador contar ao usuário.
 */
export class ExecutorDeSubtarefas implements ExecutorDeSubtarefa {
  constructor(
    private readonly executores: Readonly<Partial<Record<Motor, ExecutorDeSubtarefa>>>,
    private readonly agentesCadastrados: (motor: Motor) => ExecutorDeSubtarefa | null = () => null,
  ) {}

  async executarSubtarefa(execucao: ExecucaoDeSubtarefa): Promise<ResultadoDaSubtarefa> {
    const motor = motorDoSubagentePronto(execucao.especialidade, execucao.pedido.configuracao);
    const embutido = ehMotorEmbutido(motor);
    const executor = embutido ? this.executores[motor] : (this.agentesCadastrados(motor) ?? undefined);
    if (executor === undefined) {
      // Com motor próprio, a falha cita o subagente pronto; senão, os subagentes do Orquestrador.
      const quem =
        execucao.especialidade?.motor === undefined
          ? "Os subagentes estão configurados"
          : `O subagente "${execucao.especialidade.nome}" está configurado`;
      return {
        situacao: "falhou",
        relatorio: embutido
          ? `${quem} para o ${rotuloDoMotor(motor)}, que não está disponível neste app.`
          : `${quem} para um agente que não está disponível. ${motivoDeAgenteNaoCadastrado(motor)}`,
        tokensDeEntrada: 0,
        tokensDeSaida: 0,
        duracaoMs: 0,
      };
    }
    return executor.executarSubtarefa(execucao);
  }
}
