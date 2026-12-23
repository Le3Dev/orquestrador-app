import { ErroDeOrquestracao } from "../orquestracao/ErroDeOrquestracao";
import { JanelaDaCota } from "../orquestracao/EventoDeOrquestracao";
import { MOTOR_PADRAO } from "../orquestracao/Motor";
import { ErroDeFilaCheia, Orquestrador } from "../orquestracao/Orquestrador";
import { DadosDoTurno } from "../orquestracao/Turno";
import {
  CotaNoCelular,
  ErroDoPedido,
  PendenciaNoCelular,
  ResumoDoOrquestrador,
  resumirTexto,
  SituacaoDoOrquestradorNoCelular,
  SituacaoDoTurnoNoCelular,
  TurnoNoCelular,
} from "./protocolo";

/*
 * Adaptador (camada anticorrupção): leva o Orquestrador e os Turnos da
 * orquestração para os tipos do protocolo do celular. Nada daqui grava nem muda
 * o domínio; os textos longos vão resumidos (`resumirTexto`).
 */

const LIMITE_DA_PENDENCIA = 140;

/** Uma linha curta para a lista do celular. */
function linhaCurta(texto: string): string {
  const linha = texto.replace(/\s+/g, " ").trim();
  const caracteres = Array.from(linha);
  return caracteres.length <= LIMITE_DA_PENDENCIA
    ? linha
    : `${caracteres.slice(0, LIMITE_DA_PENDENCIA - 1).join("").trimEnd()}…`;
}

function turnosDe(orquestrador: Orquestrador): DadosDoTurno[] {
  return orquestrador.paraDados().turnos;
}

/** O que o Orquestrador espera do usuário: o plano pendente do último turno ou as perguntas dele. */
export function pendenciaDe(orquestrador: Orquestrador): PendenciaNoCelular | null {
  const plano = orquestrador.turnoComPlanoPendente;
  if (plano !== null) {
    const resumo = resumirTexto(plano.resposta);
    return { tipo: "plano", turnoId: plano.id, resumo: linhaCurta(resumo.resumo || resumo.topicos[0] || "") };
  }
  const ultimo = orquestrador.ultimoTurno;
  if (ultimo !== null && orquestrador.turnoEmAndamento === null && ultimo.situacao === "concluido") {
    const pergunta = ultimo.perguntas[0];
    if (pergunta !== undefined) return { tipo: "pergunta", turnoId: ultimo.id, resumo: linhaCurta(pergunta.pergunta) };
  }
  return null;
}

function situacaoDe(orquestrador: Orquestrador, pendencia: PendenciaNoCelular | null): SituacaoDoOrquestradorNoCelular {
  if (orquestrador.pausa !== null) return "pausado";
  if (orquestrador.turnoEmAndamento !== null) return "trabalhando";
  if (pendencia !== null) return "precisa-de-voce";
  return orquestrador.ultimoTurno?.situacao === "falhou" ? "falhou" : "livre";
}

export function resumoDoOrquestrador(orquestrador: Orquestrador): ResumoDoOrquestrador {
  const pendencia = pendenciaDe(orquestrador);
  const ultimo = turnosDe(orquestrador).at(-1);
  return {
    id: orquestrador.id,
    nome: orquestrador.nome,
    situacao: situacaoDe(orquestrador, pendencia),
    pendencia,
    subagentesAtivos: orquestrador.turnoEmAndamento?.subagentesAtivos ?? 0,
    ultimaAtividadeEm: ultimo === undefined ? null : (ultimo.encerradoEm ?? ultimo.iniciadoEm),
    avisarNoCelular: orquestrador.configuracao.avisarNoCelular,
  };
}

const SITUACAO_DO_TURNO: Readonly<Record<DadosDoTurno["situacao"], SituacaoDoTurnoNoCelular>> = {
  em_andamento: "em-andamento",
  // Pausado no modo retomada (ADR-51): o trabalho continua quando o usuário mandar.
  pausado: "em-andamento",
  concluido: "concluido",
  falhou: "falhou",
  cancelado: "cancelado",
  interrompido: "cancelado",
};

export function turnoNoCelular(turno: DadosDoTurno): TurnoNoCelular {
  const situacao = SITUACAO_DO_TURNO[turno.situacao];
  const temPlano = turno.decisaoDoPlano !== undefined && turno.decisaoDoPlano !== null && turno.resposta.trim() !== "";
  const textoDaSintese = sinteseDe(turno);
  return {
    id: turno.id,
    pedido: turno.texto,
    iniciadoEm: turno.iniciadoEm,
    concluidoEm: situacao === "em-andamento" ? null : turno.encerradoEm,
    situacao,
    sintese: temPlano || textoDaSintese === null ? null : resumirTexto(textoDaSintese),
    plano: temPlano ? { ...resumirTexto(turno.resposta), pendente: turno.decisaoDoPlano === "pendente" } : null,
    perguntas: (turno.perguntas ?? []).map((pergunta) => ({
      texto: pergunta.pergunta,
      opcoes: pergunta.opcoes.map((opcao) => opcao.rotulo),
      multipla: pergunta.multipla,
    })),
  };
}

/** A síntese inteira do turno: a resposta final ou, na falha, o motivo. `null` se ainda não tem. */
function sinteseDe(turno: DadosDoTurno): string | null {
  if (turno.situacao === "falhou") return turno.motivoDaFalha ?? (turno.resposta.trim() === "" ? null : turno.resposta);
  return turno.resposta.trim() === "" ? null : turno.resposta;
}

/** Os últimos `limite` turnos, do mais antigo para o mais recente. */
export function turnosNoCelular(orquestrador: Orquestrador, limite: number): TurnoNoCelular[] {
  return turnosDe(orquestrador).slice(-Math.max(1, limite)).map(turnoNoCelular);
}

export function turnoDoOrquestrador(orquestrador: Orquestrador, turnoId: string): TurnoNoCelular | null {
  const turno = turnosDe(orquestrador).find((t) => t.id === turnoId);
  return turno === undefined ? null : turnoNoCelular(turno);
}

/** O markdown inteiro da síntese ou do plano de um turno; `null` se o turno não existe ou não tem. */
export function markdownDoTurno(orquestrador: Orquestrador, turnoId: string, qual: "sintese" | "plano"): string | null {
  const turno = turnosDe(orquestrador).find((t) => t.id === turnoId);
  if (turno === undefined) return null;
  if (qual === "plano") {
    return turno.decisaoDoPlano !== undefined && turno.decisaoDoPlano !== null ? turno.resposta : null;
  }
  return sinteseDe(turno);
}

/** As janelas de cota da assinatura de cada motor, com a utilização limitada a [0, 1]. */
export function cotasNoCelular(janelas: readonly JanelaDaCota[]): CotaNoCelular[] {
  return janelas.map((janela) => ({
    motor: janela.motor ?? MOTOR_PADRAO,
    nome: janela.nome,
    utilizacao: Number.isFinite(janela.utilizacao) ? Math.min(1, Math.max(0, janela.utilizacao)) : 0,
    renovaEm: janela.renovaEm,
  }));
}

/** O erro de um pedido do celular, com o motivo do domínio como código. */
export function erroDoPedido(erro: unknown): ErroDoPedido {
  if (erro instanceof ErroDeOrquestracao) return { codigo: erro.motivo, mensagem: erro.message };
  if (erro instanceof ErroDeFilaCheia) return { codigo: "fila-cheia", mensagem: erro.message };
  const detalhe = erro instanceof Error ? erro.message : String(erro);
  return { codigo: "erro-interno", mensagem: `Erro inesperado no computador: ${detalhe}` };
}
