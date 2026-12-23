import { rmSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

import { DadosDoSubagentePronto } from "../../orquestracao/SubagentesProntos";
import { ExecutorDeSubtarefas } from "./ExecutorDeSubtarefas";
import { configuracaoDeTeste, criarPastasDeTeste, pedidoDeTeste, PastasDeTeste } from "./fixtures/pedidoDeTeste";
import { ExecucaoDeSubtarefa, ExecutorDeSubtarefa, ResultadoDaSubtarefa } from "./SubtarefaDoApp";

const CONCLUIDO: ResultadoDaSubtarefa = { situacao: "concluido", relatorio: "Feito.", tokensDeEntrada: 1, tokensDeSaida: 1, duracaoMs: 1 };

describe("ExecutorDeSubtarefas", () => {
  const criadas: PastasDeTeste[] = [];
  afterEach(() => {
    for (const pastas of criadas.splice(0)) rmSync(pastas.raiz, { recursive: true, force: true });
  });

  function executorFalso(): ExecutorDeSubtarefa & { executarSubtarefa: ReturnType<typeof vi.fn> } {
    return { executarSubtarefa: vi.fn(async () => CONCLUIDO) };
  }

  function execucao(especialidade: DadosDoSubagentePronto | null): ExecucaoDeSubtarefa {
    const pastas = criarPastasDeTeste();
    criadas.push(pastas);
    return {
      pedido: pedidoDeTeste(pastas, "claude-code", {
        configuracao: configuracaoDeTeste({ motorDoOrquestrador: "claude-code", motorDosSubagentes: "claude-code" }),
      }),
      subtarefa: { descricao: "Validar", prompt: "Valide.", subagente: especialidade?.nome ?? null },
      especialidade,
      subagenteId: "sub-1",
      aoProgredir: () => undefined,
      sinal: new AbortController().signal,
    };
  }

  const pronto = (motor?: string): DadosDoSubagentePronto => ({
    nome: "cliente-validador",
    descricao: "Valida.",
    prompt: "Valide.",
    ...(motor === undefined ? {} : { motor }),
    modelo: "herdar",
    ativo: true,
  });

  it("roda o pronto com motor próprio no executor desse motor, não no dos subagentes", async () => {
    const claude = executorFalso();
    const codex = executorFalso();

    const resultado = await new ExecutorDeSubtarefas({ "claude-code": claude, codex }).executarSubtarefa(execucao(pronto("codex")));

    expect(resultado).toEqual(CONCLUIDO);
    expect(codex.executarSubtarefa).toHaveBeenCalledOnce();
    expect(claude.executarSubtarefa).not.toHaveBeenCalled();
  });

  it("sem pronto, ou com pronto sem motor, usa o motor dos subagentes", async () => {
    const claude = executorFalso();
    const codex = executorFalso();
    const executor = new ExecutorDeSubtarefas({ "claude-code": claude, codex });

    await executor.executarSubtarefa(execucao(null));
    await executor.executarSubtarefa(execucao(pronto()));

    expect(claude.executarSubtarefa).toHaveBeenCalledTimes(2);
    expect(codex.executarSubtarefa).not.toHaveBeenCalled();
  });

  it("com o motor do pronto indisponível, falha citando o subagente", async () => {
    const executor = new ExecutorDeSubtarefas({ "claude-code": executorFalso() });

    const embutido = await executor.executarSubtarefa(execucao(pronto("codex")));
    const cadastrado = await executor.executarSubtarefa(execucao(pronto("meu-agente")));

    expect(embutido).toMatchObject({
      situacao: "falhou",
      relatorio: 'O subagente "cliente-validador" está configurado para o Codex, que não está disponível neste app.',
    });
    expect(cadastrado.situacao).toBe("falhou");
    expect(cadastrado.relatorio).toContain('O subagente "cliente-validador" está configurado para um agente que não está disponível.');
    expect(cadastrado.relatorio).toContain("meu-agente");
  });

  it("com o motor dos subagentes indisponível, a falha cita os subagentes", async () => {
    const resultado = await new ExecutorDeSubtarefas({}).executarSubtarefa(execucao(null));

    expect(resultado.relatorio).toBe("Os subagentes estão configurados para o Claude Code, que não está disponível neste app.");
  });
});
