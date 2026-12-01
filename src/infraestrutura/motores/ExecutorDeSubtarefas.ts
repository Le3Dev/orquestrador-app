import { ehMotorEmbutido, Motor, rotuloDoMotor } from "../../orquestracao/Motor";
import { motivoDeAgenteNaoCadastrado } from "./RoteadorDeMotores";
import { ExecucaoDeSubtarefa, ExecutorDeSubtarefa, ResultadoDaSubtarefa } from "./SubtarefaDoApp";

/**
 * Escolhe o motor que roda cada subtarefa: o `motorDosSubagentes` do pedido
 * (`configuracao.paraMotor` já o ajusta quando o turno está num motor de
 * reserva), embutido ou agente ACP cadastrado (montado do cadastro a cada
 * subtarefa). Um motor sem executor (o CLI não foi ligado, ou o agente não está
 * cadastrado) devolve a falha com o nome dele, para o Orquestrador contar ao usuário.
 */
export class ExecutorDeSubtarefas implements ExecutorDeSubtarefa {
  constructor(
    private readonly executores: Readonly<Partial<Record<Motor, ExecutorDeSubtarefa>>>,
    private readonly agentesCadastrados: (motor: Motor) => ExecutorDeSubtarefa | null = () => null,
  ) {}

  async executarSubtarefa(execucao: ExecucaoDeSubtarefa): Promise<ResultadoDaSubtarefa> {
    const motor = execucao.pedido.configuracao.motorDosSubagentes;
    const embutido = ehMotorEmbutido(motor);
    const executor = embutido ? this.executores[motor] : (this.agentesCadastrados(motor) ?? undefined);
    if (executor === undefined) {
      return {
        situacao: "falhou",
        relatorio: embutido
          ? `Os subagentes estão configurados para o ${rotuloDoMotor(motor)}, que não está disponível neste app.`
          : `Os subagentes estão configurados para um agente que não está disponível. ${motivoDeAgenteNaoCadastrado(motor)}`,
        tokensDeEntrada: 0,
        tokensDeSaida: 0,
        duracaoMs: 0,
      };
    }
    return executor.executarSubtarefa(execucao);
  }
}
