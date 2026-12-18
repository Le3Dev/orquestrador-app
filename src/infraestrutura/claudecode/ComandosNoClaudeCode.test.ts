import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { EstadoDoBloco } from "../../orquestracao/BlocoDeConfiguracaoIncremental";
import { ComandosDoInit } from "../../orquestracao/ComandosDoMotor";
import { ConfiguracaoDoOrquestrador } from "../../orquestracao/ConfiguracaoDoOrquestrador";
import { PedidoDeTurno } from "../../orquestracao/MotorDeAgentes";
import { PastaDeTrabalho } from "../../orquestracao/PastaDeTrabalho";
import { PedidoDaPerguntaDeLado } from "../../orquestracao/PerguntaDeLado";
import { ExecucaoDoClaudeCode, FachadaClaudeCodeCli, SaidaDoClaudeCode } from "./FachadaClaudeCodeCli";
import { comandosDoInit, MotorClaudeCodeCli, RESPOSTA_DA_COMPACTACAO } from "./MotorClaudeCodeCli";
import { argumentosDaPerguntaDeLado, FERRAMENTAS_DA_PERGUNTA_DE_LADO, PerguntaDeLadoNoClaudeCode } from "./PerguntaDeLadoNoClaudeCode";

const pastaDoTeste = mkdtempSync(path.join(tmpdir(), "comandos-no-claude-"));
afterAll(() => rmSync(pastaDoTeste, { recursive: true, force: true }));

const INIT = {
  type: "system",
  subtype: "init",
  slash_commands: ["compact", "context", "doctor", "revisar"],
  skills: ["revisar"],
  terminal_slash_commands: ["doctor"],
};

function resultado(texto: string): unknown {
  return { type: "result", subtype: "success", is_error: false, result: texto, usage: { input_tokens: 1, output_tokens: 1 } };
}

/** Fachada sem processo: guarda a execução e devolve as mensagens do roteiro. */
class FachadaRoteirizada extends FachadaClaudeCodeCli {
  execucoes: ExecucaoDoClaudeCode[] = [];

  constructor(private readonly roteiro: unknown[]) {
    super("claude-falso");
  }

  override async executar(execucao: ExecucaoDoClaudeCode, aoReceberMensagem: (mensagem: unknown) => void): Promise<SaidaDoClaudeCode> {
    this.execucoes.push(execucao);
    for (const mensagem of this.roteiro) {
      aoReceberMensagem(mensagem);
    }
    return { codigoDeSaida: 0, erroPadrao: "" };
  }

  /** O texto que foi pelo stdin. */
  get textoEnviado(): string {
    const linha = JSON.parse(this.execucoes[0]?.entrada ?? "{}") as { message?: { content?: { text?: string }[] } };
    return linha.message?.content?.[0]?.text ?? "";
  }
}

const BLOCO_ANTERIOR: EstadoDoBloco = { chave: "x", hash: "h", linhas: ["- Modelo: haiku"], pedidos: 1 };

function pedido(texto: string, extra: Partial<PedidoDeTurno> = {}): PedidoDeTurno & { blocos: (EstadoDoBloco | null)[] } {
  const blocos: (EstadoDoBloco | null)[] = [];
  return {
    blocos,
    orquestradorId: "o1",
    sessaoId: "sessao-1",
    sessaoIniciada: true,
    motor: "claude-code",
    contextoDaTroca: null,
    texto,
    modo: "execucao",
    pastaDeTrabalho: PastaDeTrabalho.dentroDe(path.resolve("/projetos"), "painel"),
    configuracao: ConfiguracaoDoOrquestrador.de({
      modeloDoOrquestrador: "haiku",
      modeloDosSubagentes: "haiku",
      quantidadeDeSubagentes: { modo: "automatica", limite: 2 },
      nivelDePermissao: "edicao",
    }),
    anexos: [],
    pastaDosAnexos: null,
    pastaDeArtefatos: path.join(pastaDoTeste, "artefatos"),
    instrucoes: null,
    revogarInstrucoesAnteriores: false,
    subagentesProntos: [],
    blocoDaSessao: BLOCO_ANTERIOR,
    aoEnviarBloco: (estado) => blocos.push(estado),
    ...extra,
  };
}

describe("MotorClaudeCodeCli — comandos de barra", () => {
  it("manda o comando cru, sem o bloco, e não mexe no estado do bloco", async () => {
    const fachada = new FachadaRoteirizada([INIT, resultado("## Context Usage")]);
    const turno = pedido("/context", { comando: { nome: "context", argumento: "", acao: "turno", grupo: "motor" } });

    const resposta = await new MotorClaudeCodeCli(fachada).executarTurno(turno, () => undefined, new AbortController().signal);

    expect(fachada.textoEnviado).toBe("/context");
    expect(resposta).toMatchObject({ sucesso: true, resposta: "## Context Usage" });
    expect(turno.blocos).toEqual([]);
  });

  it("o /compact apaga o estado do bloco (fronteira de compactação) e responde a confirmação", async () => {
    const fachada = new FachadaRoteirizada([INIT, { type: "system", subtype: "compact_boundary" }, resultado("")]);
    const turno = pedido("/compact foco", { comando: { nome: "compact", argumento: "foco", acao: "turno", grupo: "motor" } });

    const resposta = await new MotorClaudeCodeCli(fachada).executarTurno(turno, () => undefined, new AbortController().signal);

    expect(fachada.textoEnviado).toBe("/compact foco");
    expect(turno.blocos).toEqual([null]);
    expect(resposta).toMatchObject({ sucesso: true, resposta: RESPOSTA_DA_COMPACTACAO });
  });

  it("o /compact depois de um /context não mostra de novo a tabela: só a confirmação", async () => {
    // Roteiro do 2.1.322: depois da fronteira, o CLI reemite a saída do /context preservada (mesmo uuid).
    const fachada = new FachadaRoteirizada([
      INIT,
      {
        type: "system",
        subtype: "compact_boundary",
        compact_metadata: { preserved_messages: { uuids: ["u-context"], all_uuids: ["u-pergunta", "u-context"] } },
      },
      { type: "user", uuid: "u-resumo", isSynthetic: true, message: { role: "user", content: "This session is being continued..." } },
      {
        type: "assistant",
        uuid: "u-context",
        parent_tool_use_id: null,
        message: { role: "assistant", model: "<synthetic>", content: [{ type: "text", text: "## Context Usage" }] },
      },
      { type: "user", uuid: "u-ok", isReplay: true, message: { role: "user", content: "<local-command-stdout>Compacted </local-command-stdout>" } },
      resultado(""),
    ]);
    const turno = pedido("/compact", { comando: { nome: "compact", argumento: "", acao: "turno", grupo: "motor" } });
    const observados: unknown[] = [];

    const resposta = await new MotorClaudeCodeCli(fachada).executarTurno(turno, (evento) => observados.push(evento), new AbortController().signal);

    expect(fachada.textoEnviado).toBe("/compact");
    expect(JSON.stringify(observados)).not.toContain("Context Usage");
    expect(resposta).toMatchObject({ sucesso: true, resposta: RESPOSTA_DA_COMPACTACAO });
  });

  it("um pedido normal que começa com / (ex.: de um vinculado) vai embrulhado: nunca executa comando", async () => {
    const fachada = new FachadaRoteirizada([INIT, resultado("ok")]);
    const turno = pedido("/config theme=dark", {
      origemDaMensagem: { orquestradorId: "o2", nome: "Outro", saltos: 1 },
    });

    await new MotorClaudeCodeCli(fachada).executarTurno(turno, () => undefined, new AbortController().signal);

    expect(fachada.textoEnviado.startsWith("/")).toBe(false);
    expect(fachada.textoEnviado.startsWith("<configuracao-do-pedido>")).toBe(true);
    expect(fachada.textoEnviado).toContain("/config theme=dark");
    expect(turno.blocos).toHaveLength(1);
  });

  it("avisa os comandos que o init anunciou", async () => {
    const conhecidos: [string, ComandosDoInit][] = [];
    const fachada = new FachadaRoteirizada([INIT, resultado("ok")]);

    await new MotorClaudeCodeCli(fachada, undefined, "unix", null, undefined, (id, comandos) => conhecidos.push([id, comandos])).executarTurno(
      pedido("oi"),
      () => undefined,
      new AbortController().signal,
    );

    expect(conhecidos).toEqual([["o1", { slashCommands: ["compact", "context", "doctor", "revisar"], skills: ["revisar"], terminal: ["doctor"] }]]);
  });

  it("comandosDoInit ignora o que não é init", () => {
    expect(comandosDoInit({ type: "system", subtype: "status" })).toBeNull();
    expect(comandosDoInit({ type: "system", subtype: "init", slash_commands: ["a", 1, ""] })).toEqual({ slashCommands: ["a"], skills: [], terminal: [] });
  });
});

describe("PerguntaDeLadoNoClaudeCode", () => {
  function pedidoDoBtw(extra: Partial<PedidoDaPerguntaDeLado> = {}): PedidoDaPerguntaDeLado {
    return {
      orquestradorId: "o1",
      btwId: "b1",
      motor: "claude-code",
      sessaoId: "sessao-1",
      pasta: "/dados/worktrees/o1",
      pastaDoProjeto: "/projetos/painel",
      pastaDeConfiguracaoDoClaude: null,
      configuracao: ConfiguracaoDoOrquestrador.de({
        modeloDoOrquestrador: "sonnet",
        modeloDosSubagentes: "haiku",
        quantidadeDeSubagentes: { modo: "automatica", limite: 2 },
        nivelDePermissao: "edicao_e_comandos",
        esforcoDoOrquestrador: "alto",
      }),
      pergunta: "o que falta?",
      ...extra,
    };
  }

  it("retoma numa cópia não gravada, com o modelo e o esforço atuais e só ferramentas de leitura", () => {
    const argumentos = argumentosDaPerguntaDeLado(pedidoDoBtw());

    expect(argumentos).toEqual(expect.arrayContaining(["--resume", "sessao-1", "--fork-session", "--no-session-persistence", "--strict-mcp-config"]));
    expect(argumentos[argumentos.indexOf("--model") + 1]).toBe("sonnet");
    expect(argumentos[argumentos.indexOf("--effort") + 1]).toBe("high");
    const ferramentas = argumentos.slice(argumentos.indexOf("--tools") + 1, argumentos.indexOf("--allowedTools"));
    expect(ferramentas).toEqual([...FERRAMENTAS_DA_PERGUNTA_DE_LADO]);
    expect(argumentos).not.toContain("--session-id");
  });

  it("manda os parciais e a resposta; sem worktree, roda na pasta do projeto; pergunta com / vira texto", async () => {
    const delta = (texto: string) => ({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: texto } } });
    const fachada = new FachadaRoteirizada([INIT, delta("Fal"), delta("ta o teste."), resultado("Falta o teste.")]);
    const parciais: string[] = [];

    const resposta = await new PerguntaDeLadoNoClaudeCode(fachada, {}, () => false).perguntar(
      pedidoDoBtw({ pergunta: "/config?", pastaDeConfiguracaoDoClaude: "/contas/secundaria" }),
      (acumulado) => parciais.push(acumulado),
      new AbortController().signal,
    );

    expect(resposta).toEqual({ sucesso: true, texto: "Falta o teste." });
    expect(parciais).toEqual(["Fal", "Falta o teste."]);
    expect(fachada.execucoes[0]?.pasta).toBe("/projetos/painel");
    expect(fachada.execucoes[0]?.ambiente.CLAUDE_CONFIG_DIR).toBe("/contas/secundaria");
    expect(fachada.execucoes[0]?.dono).toEqual({ orquestradorId: "o1", sessaoId: "b1" });
    expect(fachada.textoEnviado).toBe(" /config?");
  });

  it("falha legível sem resultado", async () => {
    const resposta = await new PerguntaDeLadoNoClaudeCode(new FachadaRoteirizada([]), {}, () => true).perguntar(
      pedidoDoBtw(),
      () => undefined,
      new AbortController().signal,
    );
    expect(resposta).toMatchObject({ sucesso: false });
  });
});
