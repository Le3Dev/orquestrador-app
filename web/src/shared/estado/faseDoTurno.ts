import { t } from "../../i18n";
import type { TurnoNaTela } from "./aplicarEvento";

export type Fase = "planejar" | "delegar" | "executar" | "sintetizar";

export interface SituacaoDaFase {
  /** Fase em que o turno está (ou parou). Nulo quando o turno terminou bem. */
  atual: Fase | null;
  /** O turno terminou sem concluir (cancelado, falhou, interrompido). */
  parado: boolean;
  /** Frase curta para o nó do Orquestrador. */
  descricao: string;
  /** O Orquestrador respondeu sem lançar Subagentes. */
  direto: boolean;
}

function fasePeloAndamento(turno: TurnoNaTela): Fase {
  if (turno.subagentes.length === 0) {
    return "planejar";
  }
  return turno.subagentes.some((subagente) => subagente.situacao === "executando") ? "executar" : "sintetizar";
}

/**
 * Turno encerrado sem concluir: ao encerrar, os Subagentes que ainda rodavam
 * viram "cancelado" — então havia execução em curso quando parou.
 */
function faseOndeParou(turno: TurnoNaTela): Fase {
  if (turno.subagentes.length === 0) {
    return "planejar";
  }
  return turno.subagentes.some((subagente) => subagente.situacao === "cancelado") ? "executar" : "sintetizar";
}

/**
 * Em que ponto do ciclo o Orquestrador está: planejar as subtarefas, delegar
 * aos Subagentes, esperar a execução e sintetizar a resposta.
 *
 * Deduzida dos Subagentes, porque o Claude Code não anuncia fases: sem
 * Subagentes ainda é planejamento; com algum rodando, execução; com todos
 * encerrados e o turno aberto, síntese.
 */
export function faseDoTurno(turno: TurnoNaTela): SituacaoDaFase {
  const total = turno.subagentes.length;
  const rodando = turno.subagentes.filter((subagente) => subagente.situacao === "executando").length;
  const plural = total === 1 ? t("chatETelas.estado.agente") : t("chatETelas.estado.agentes");
  // No Plan Mode o pedido só investiga: o que sai dele é um plano, não o trabalho feito.
  const planejamento = turno.modo === "planejamento";

  switch (turno.situacao) {
    case "em_andamento": {
      const atual = fasePeloAndamento(turno);
      const descricao =
        atual === "planejar"
          ? planejamento
            ? t("chatETelas.faseDoTurno.researchingThePlan")
            : t("chatETelas.faseDoTurno.planningSubtasks")
          : atual === "executar"
            ? t("chatETelas.faseDoTurno.running", { 0: rodando, 1: rodando === 1 ? t("chatETelas.estado.agente") : t("chatETelas.estado.agentes") })
            : t("chatETelas.faseDoTurno.preparingTheResponse");
      return { atual, parado: false, descricao, direto: false };
    }
    case "concluido": {
      // Plano também sai de um pedido de execução, quando o Orquestrador o propõe antes de uma mudança grande.
      const entregouPlano = planejamento || turno.decisaoDoPlano !== null;
      return {
        atual: null,
        parado: false,
        descricao: entregouPlano
          ? t("chatETelas.faseDoTurno.planDelivered")
          : total === 0
            ? t("chatETelas.faseDoTurno.answeredDirectly")
            : t("chatETelas.faseDoTurno.completedWith", { 0: total, 1: plural }),
        direto: total === 0,
      };
    }
    case "cancelado":
      return { atual: faseOndeParou(turno), parado: true, descricao: t("chatETelas.faseDoTurno.canceled"), direto: false };
    case "falhou":
      return { atual: faseOndeParou(turno), parado: true, descricao: t("chatETelas.faseDoTurno.failed"), direto: false };
    case "interrompido":
      return { atual: faseOndeParou(turno), parado: true, descricao: t("chatETelas.faseDoTurno.interrupted"), direto: false };
    // Pausa no modo "retomada": o Continuar segue numa mensagem nova da mesma conversa.
    case "pausado":
      return { atual: faseOndeParou(turno), parado: true, descricao: t("chatETelas.faseDoTurno.paused"), direto: false };
  }
}
