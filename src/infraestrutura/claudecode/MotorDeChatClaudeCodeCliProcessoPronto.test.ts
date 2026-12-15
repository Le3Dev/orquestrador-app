import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, afterEach, describe, expect, it } from "vitest";

import { HISTORICO_VAZIO } from "../../chat/HistoricoDoChat";
import type { EventoDoMotorDeChat, PerguntaAoMotorDeChat, PreparoDoMotorDeChat } from "../../chat/MotorDeChat";
import { ExecucaoDoClaudeCode, FachadaClaudeCodeCli, SaidaDoClaudeCode } from "./FachadaClaudeCodeCli";
import { MotorDeChatClaudeCodeCli } from "./MotorDeChatClaudeCodeCli";
import type { ProcessoProntoDoClaudeCode } from "./ProcessoProntoDoClaudeCode";

const pastaDoTeste = mkdtempSync(path.join(tmpdir(), "motor-de-chat-pronto-"));
const CLI_FALSO = path.join(__dirname, "fixtures", "claude-falso-multi-turno.cjs");
afterAll(() => rmSync(pastaDoTeste, { recursive: true, force: true }));

/** Fachada que abre um Node rodando o CLI falso, no lugar do `claude`, e guarda o que o motor pediu. */
class FachadaDoCliFalso extends FachadaClaudeCodeCli {
  aberturas: Omit<ExecucaoDoClaudeCode, "entrada">[] = [];
  processos: ProcessoProntoDoClaudeCode[] = [];
  execucoes: ExecucaoDoClaudeCode[] = [];
  instrucoesNaAbertura: string[] = [];

  constructor() {
    super(process.execPath);
  }

  override async abrir(execucao: Omit<ExecucaoDoClaudeCode, "entrada">, sinal: AbortSignal): Promise<ProcessoProntoDoClaudeCode> {
    this.aberturas.push(execucao);
    this.instrucoesNaAbertura.push(readFileSync(argumentoDe(execucao.argumentos, "--append-system-prompt-file"), "utf8"));
    const processo = await super.abrir({ ...execucao, argumentos: [CLI_FALSO] }, sinal);
    this.processos.push(processo);
    return processo;
  }

  override async executar(execucao: ExecucaoDoClaudeCode, aoReceber: (mensagem: unknown) => void): Promise<SaidaDoClaudeCode> {
    this.execucoes.push(execucao);
    aoReceber({ type: "result", subtype: "success", is_error: false, result: "pelo caminho normal", duration_ms: 1, modelUsage: {} });
    return { codigoDeSaida: 0, erroPadrao: "" };
  }
}

function argumentoDe(argumentos: readonly string[], opcao: string): string {
  return argumentos[argumentos.indexOf(opcao) + 1] ?? "";
}

function preparo(alteracoes: Partial<PreparoDoMotorDeChat> = {}): PreparoDoMotorDeChat {
  return {
    motor: "claude-code",
    sessaoDoMotor: null,
    historico: HISTORICO_VAZIO,
    sessaoId: "sessao-escuta",
    sessaoIniciada: true,
    instrucoes: "Responda curto.",
    pastaDaSessao: path.join(pastaDoTeste, "sessoes", "sessao-escuta"),
    pastaDosProjetos: pastaDoTeste,
    pastaDeArtefatos: path.join(pastaDoTeste, "artefatos", "entrada", "chat"),
    modelo: "haiku",
    esforco: "baixo",
    permitirArtefatosOnline: false,
    alteracoesAutorizadas: false,
    ...alteracoes,
  };
}

function pergunta(alteracoes: Partial<PerguntaAoMotorDeChat> = {}): PerguntaAoMotorDeChat {
  return { ...preparo(), mensagem: "O que está na tela?", anexos: [], pastaDosAnexos: null, usarProcessoPronto: true, ...alteracoes };
}

const motoresCriados: MotorDeChatClaudeCodeCli[] = [];
function criar(): { motor: MotorDeChatClaudeCodeCli; fachada: FachadaDoCliFalso } {
  const fachada = new FachadaDoCliFalso();
  const motor = new MotorDeChatClaudeCodeCli(fachada, { PATH: process.env.PATH }, path.join(pastaDoTeste, "anexos"));
  motoresCriados.push(motor);
  return { motor, fachada };
}
afterEach(async () => {
  await Promise.all(motoresCriados.splice(0).map((motor) => motor.liberar()));
});

async function responder(motor: MotorDeChatClaudeCodeCli, p: PerguntaAoMotorDeChat, sinal = new AbortController().signal) {
  const eventos: EventoDoMotorDeChat[] = [];
  const resultado = await motor.responder(p, (evento) => eventos.push(evento), sinal);
  return { resultado, eventos };
}

/** O `taskkill`/SIGTERM é assíncrono: espera o processo cair, em vez de olhar no mesmo instante. */
async function aguardarQueda(processo: ProcessoProntoDoClaudeCode | undefined): Promise<void> {
  for (let tentativa = 0; tentativa < 60 && processo?.vivo === true; tentativa++) {
    await new Promise((resolver) => setTimeout(resolver, 50));
  }
}

function textoDe(eventos: EventoDoMotorDeChat[]): string {
  return eventos.map((evento) => (evento.tipo === "trecho_da_resposta" ? evento.texto : "")).join("");
}

describe("MotorDeChatClaudeCodeCli: processo pronto", () => {
  it("preparar abre o processo com os argumentos da escuta e é idempotente", async () => {
    const { motor, fachada } = criar();

    await motor.preparar(preparo());
    await motor.preparar(preparo());

    expect(fachada.aberturas).toHaveLength(1);
    const argumentos = fachada.aberturas[0]?.argumentos ?? [];
    expect(argumentoDe(argumentos, "--model")).toBe("haiku");
    expect(argumentoDe(argumentos, "--effort")).toBe("low");
    expect(argumentos).toContain("--resume");
    expect(argumentos).toContain(path.join(pastaDoTeste, "anexos"));
    expect(fachada.instrucoesNaAbertura[0]).toBe("Responda curto.");
    expect(fachada.processos[0]?.vivo).toBe(true);
  });

  it("a pergunta da escuta usa o processo e ele continua de pé para a seguinte", async () => {
    const { motor, fachada } = criar();
    await motor.preparar(preparo());

    const primeira = await responder(motor, pergunta());
    const segunda = await responder(motor, pergunta({ mensagem: "e agora?" }));

    expect(primeira.resultado.sucesso).toBe(true);
    expect(textoDe(primeira.eventos)).toMatch(/^resposta 1 /);
    expect(textoDe(segunda.eventos)).toMatch(/^resposta 2 /);
    expect(fachada.execucoes).toHaveLength(0);
    expect(fachada.aberturas).toHaveLength(1);
    expect(fachada.processos[0]?.vivo).toBe(true);
  });

  it("pergunta digitada descarta o processo e responde pelo caminho normal", async () => {
    const { motor, fachada } = criar();
    await motor.preparar(preparo());

    const { resultado } = await responder(motor, pergunta({ usarProcessoPronto: false }));

    expect(resultado.sucesso).toBe(true);
    expect(fachada.execucoes).toHaveLength(1);
    await aguardarQueda(fachada.processos[0]);
    expect(fachada.processos[0]?.vivo).toBe(false);
  });

  it.each([
    ["o modelo", { modelo: "sonnet" as const }],
    ["a sessão", { sessaoId: "outra-sessao" }],
    ["as permissões", { alteracoesAutorizadas: true }],
    ["os artefatos online", { permitirArtefatosOnline: true }],
  ])("%s diferente descarta o processo; a pergunta vai pelo caminho normal e um novo preparar reabre", async (_nome, mudanca) => {
    const { motor, fachada } = criar();
    await motor.preparar(preparo());

    const { resultado } = await responder(motor, pergunta(mudanca));
    expect(resultado.sucesso).toBe(true);
    expect(fachada.execucoes).toHaveLength(1);
    await aguardarQueda(fachada.processos[0]);
    expect(fachada.processos[0]?.vivo).toBe(false);

    await motor.preparar(preparo(mudanca));
    expect(fachada.aberturas).toHaveLength(2);
    expect(fachada.processos[1]?.vivo).toBe(true);
  });

  it("preparar com dados diferentes encerra o anterior e reabre", async () => {
    const { motor, fachada } = criar();
    await motor.preparar(preparo());
    await motor.preparar(preparo({ modelo: "sonnet" }));

    expect(fachada.aberturas).toHaveLength(2);
    expect(fachada.processos[0]?.vivo).toBe(false);
    expect(fachada.processos[1]?.vivo).toBe(true);
  });

  it("sessão nova: o processo abre com --session-id e depois do primeiro turno o preparar seguinte é um no-op", async () => {
    const { motor, fachada } = criar();
    await motor.preparar(preparo({ sessaoId: "sessao-nova-1", sessaoIniciada: false }));
    expect(fachada.aberturas[0]?.argumentos).toContain("--session-id");

    const { resultado } = await responder(motor, pergunta({ sessaoId: "sessao-nova-1", sessaoIniciada: false }));
    expect(resultado.sucesso).toBe(true);
    expect(fachada.execucoes).toHaveLength(0);

    await motor.preparar(preparo({ sessaoId: "sessao-nova-1", sessaoIniciada: true }));
    expect(fachada.aberturas).toHaveLength(1);
    const segunda = await responder(motor, pergunta({ sessaoId: "sessao-nova-1", sessaoIniciada: true }));
    expect(textoDe(segunda.eventos)).toMatch(/^resposta 2 /);
  });

  it("queda do processo antes de responder: a pergunta segue pelo caminho normal e o preparar seguinte reabre", async () => {
    const { motor, fachada } = criar();
    await motor.preparar(preparo());

    const { resultado } = await responder(motor, pergunta({ mensagem: "MORRER" }));

    expect(resultado).toMatchObject({ sucesso: true });
    expect(fachada.execucoes).toHaveLength(1);
    await motor.preparar(preparo());
    expect(fachada.aberturas).toHaveLength(2);
    expect(fachada.processos[1]?.vivo).toBe(true);
  });

  it("liberar encerra o processo, apaga os temporários e é idempotente", async () => {
    const { motor, fachada } = criar();
    await motor.preparar(preparo());
    const instrucoes = argumentoDe(fachada.aberturas[0]?.argumentos ?? [], "--append-system-prompt-file");
    expect(existsSync(instrucoes)).toBe(true);

    await motor.liberar();
    await motor.liberar();

    expect(fachada.processos[0]?.vivo).toBe(false);
    expect(existsSync(instrucoes)).toBe(false);
  });

  it("os temporários continuam vivos entre as perguntas, enquanto o processo existe", async () => {
    const { motor, fachada } = criar();
    await motor.preparar(preparo());
    const configuracoes = argumentoDe(fachada.aberturas[0]?.argumentos ?? [], "--settings");

    await responder(motor, pergunta());

    expect(existsSync(configuracoes)).toBe(true);
  });

  it("cancelar durante o turno encerra o processo, resolve como cancelada e a pergunta seguinte abre outro", async () => {
    const { motor, fachada } = criar();
    await motor.preparar(preparo());
    const controle = new AbortController();

    const andamento = responder(motor, pergunta({ mensagem: "TRAVAR" }), controle.signal);
    await new Promise((resolver) => setTimeout(resolver, 300));
    controle.abort();
    const { resultado } = await andamento;

    expect(resultado).toMatchObject({ sucesso: false, motivo: "Cancelada." });
    await aguardarQueda(fachada.processos[0]);
    expect(fachada.processos[0]?.vivo).toBe(false);
    expect(fachada.execucoes).toHaveLength(0);
    await motor.preparar(preparo());
    expect(fachada.aberturas).toHaveLength(2);
  });

  it("liberar durante a abertura descarta o processo que acabou de nascer", async () => {
    const { motor, fachada } = criar();
    const preparando = motor.preparar(preparo());
    await motor.liberar();
    await preparando;

    expect(fachada.processos[0]?.vivo).toBe(false);
    const { resultado } = await responder(motor, pergunta());
    expect(resultado.sucesso).toBe(true);
    expect(fachada.execucoes).toHaveLength(1);
  });

  it("sem preparar, a pergunta da escuta responde pelo caminho normal", async () => {
    const { motor, fachada } = criar();
    const { resultado } = await responder(motor, pergunta());
    expect(resultado.sucesso).toBe(true);
    expect(fachada.execucoes).toHaveLength(1);
  });
});
