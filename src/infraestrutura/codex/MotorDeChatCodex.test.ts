import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { HISTORICO_VAZIO } from "../../chat/HistoricoDoChat";
import type { EventoDoMotorDeChat, PerguntaAoMotorDeChat, PreparoDoMotorDeChat, ResultadoDaResposta } from "../../chat/MotorDeChat";
import { ChamadaCurtaDoCodex } from "./ChamadaCurtaDoCodex";
import { MotorDeChatCodex } from "./MotorDeChatCodex";

const APP_SERVER_FALSO = path.join(__dirname, "fixtures", "appServerFalso.cjs");

interface LinhaDoLog {
  tipo: string;
  method?: string;
  params?: Record<string, unknown>;
  pedido?: string;
  resposta?: { decision?: unknown };
}

// Cada teste sobe um ou mais processos do falso: com a máquina ocupada, passam dos 5 s padrão.
describe("Codex no chat e nas chamadas curtas, com um app-server falso", { timeout: 30_000 }, () => {
  let raiz: string;
  let arquivoDeLog: string;
  const ambienteOriginal = process.env["FALSO_LOG"];

  beforeEach(() => {
    raiz = mkdtempSync(path.join(tmpdir(), "chat-codex-"));
    mkdirSync(path.join(raiz, "projetos"));
    arquivoDeLog = path.join(raiz, "app-server.log");
    process.env["FALSO_LOG"] = arquivoDeLog;
  });

  afterEach(() => {
    // No Windows, o processo do falso pode levar um instante para soltar a pasta.
    rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    if (ambienteOriginal === undefined) delete process.env["FALSO_LOG"];
    else process.env["FALSO_LOG"] = ambienteOriginal;
  });

  const dependencias = () => ({ executavel: process.execPath, argumentosIniciais: [APP_SERVER_FALSO], plataforma: "windows" as const });

  function lerLog(): LinhaDoLog[] {
    return existsSync(arquivoDeLog)
      ? readFileSync(arquivoDeLog, "utf8")
          .split("\n")
          .filter((linha) => linha.trim() !== "")
          .map((linha) => JSON.parse(linha) as LinhaDoLog)
      : [];
  }
  const recebidos = (metodo: string) => lerLog().filter((linha) => linha.tipo === "recebido" && linha.method === metodo);
  const decisaoDe = (pedido: "comando" | "arquivo") => lerLog().find((linha) => linha.tipo === "aprovacao" && linha.pedido === pedido)?.resposta?.decision;
  const textoDoTurno = () => JSON.stringify(recebidos("turn/start")[0]?.params?.["input"]);

  function pergunta(mensagem: string, sobrepor: Partial<PerguntaAoMotorDeChat> = {}): PerguntaAoMotorDeChat {
    return {
      motor: "codex",
      sessaoId: "conversa-1",
      sessaoIniciada: false,
      sessaoDoMotor: null,
      historico: HISTORICO_VAZIO,
      mensagem,
      instrucoes: "Instruções do chat.",
      anexos: [],
      pastaDosAnexos: null,
      pastaDaSessao: path.join(raiz, "sessao"),
      pastaDosProjetos: path.join(raiz, "projetos"),
      pastaDeArtefatos: path.join(raiz, "artefatos"),
      modelo: "padrao",
      esforco: "medio",
      permitirArtefatosOnline: false,
      alteracoesAutorizadas: false,
      ...sobrepor,
    };
  }

  async function responder(
    enviada: PerguntaAoMotorDeChat,
    sinal: AbortSignal = new AbortController().signal,
  ): Promise<{ resultado: ResultadoDaResposta; eventos: EventoDoMotorDeChat[] }> {
    const eventos: EventoDoMotorDeChat[] = [];
    const resultado = await new MotorDeChatCodex(dependencias()).responder(enviada, (evento) => eventos.push(evento), sinal);
    return { resultado, eventos };
  }

  describe("chat", () => {
    it("abre uma thread com as instruções, informa a sessão, manda os trechos e devolve a resposta final e o consumo", async () => {
      const { resultado, eventos } = await responder(pergunta("Olá [[FALAR=Tudo certo.]]"));

      expect(resultado).toMatchObject({
        sucesso: true,
        resposta: "Tudo certo.",
        uso: { tokensDeEntrada: 100, tokensDeSaida: 20, modeloUsado: "gpt-falso" },
        autorizacaoPendente: null,
        avisos: [],
      });
      const sessao = eventos.find((evento) => evento.tipo === "sessao_aberta");
      expect(sessao).toEqual({ tipo: "sessao_aberta", sessaoDoMotor: expect.stringMatching(/^thread-falsa-/) });
      expect(eventos.filter((evento) => evento.tipo === "trecho_da_resposta")).toEqual([
        { tipo: "trecho_da_resposta", texto: "Vou trabalhar." },
        { tipo: "trecho_da_resposta", texto: "\n\nTudo certo." },
      ]);
      const thread = recebidos("thread/start")[0]?.params;
      expect(thread).toMatchObject({
        cwd: path.join(raiz, "projetos"),
        approvalPolicy: "untrusted",
        sandbox: "read-only",
        developerInstructions: "Instruções do chat.",
      });
      expect(thread).not.toHaveProperty("model");
      expect(thread).not.toHaveProperty("ephemeral");
      expect(recebidos("turn/start")[0]?.params).toMatchObject({ sandboxPolicy: { type: "readOnly" } });
    });

    it("leva o bloco <instrucoes-do-usuario> nas instruções da thread", async () => {
      const bloco = "<instrucoes-do-usuario>\nregras\n</instrucoes-do-usuario>";
      await responder(pergunta("Olá", { instrucoesDoUsuario: bloco }));

      expect(recebidos("thread/start")[0]?.params?.["developerInstructions"]).toBe(`Instruções do chat.\n\n${bloco}`);
    });

    it("retoma a thread da conversa e manda só as trocas que ela não viu", async () => {
      const historico = { trocas: [{ pergunta: "antes", resposta: "resposta antes" }, { pergunta: "no claude", resposta: "r" }], vistasPelaSessao: 1 };
      const { resultado, eventos } = await responder(pergunta("de novo", { sessaoDoMotor: "thread-antiga", historico, modelo: "gpt-5-codex" }));

      expect(resultado.sucesso).toBe(true);
      expect(recebidos("thread/resume")[0]?.params).toMatchObject({ threadId: "thread-antiga", model: "gpt-5-codex" });
      expect(recebidos("thread/start")).toHaveLength(0);
      expect(eventos).toContainEqual({ tipo: "sessao_aberta", sessaoDoMotor: "thread-antiga" });
      expect(textoDoTurno()).toContain("no claude");
      expect(textoDoTurno()).not.toContain("resposta antes");
    });

    it("com a thread perdida, abre outra e leva o histórico resumido", async () => {
      const historico = { trocas: [{ pergunta: "antes", resposta: "resposta antes" }], vistasPelaSessao: 1 };
      const { resultado, eventos } = await responder(pergunta("de novo", { sessaoDoMotor: "thread-perdida", historico }));

      expect(resultado.sucesso).toBe(true);
      expect(recebidos("thread/start")).toHaveLength(1);
      expect(eventos).toContainEqual({ tipo: "sessao_aberta", sessaoDoMotor: expect.stringMatching(/^thread-falsa-/) });
      expect(textoDoTurno()).toContain("<conversa-anterior>");
      expect(textoDoTurno()).toContain("resposta antes");
    });

    it("sem autorização, nega o comando e o devolve como pedido de autorização; o artefato grava", async () => {
      const artefato = path.join(raiz, "artefatos", "pagina.html");
      const { resultado, eventos } = await responder(pergunta(`[[COMANDO=npm test]] [[ARQUIVO=${artefato}]]`));

      expect(decisaoDe("comando")).toBe("decline");
      expect(decisaoDe("arquivo")).toBe("accept");
      expect(resultado).toMatchObject({ sucesso: true, autorizacaoPendente: { acao: "rodar_comando", detalhe: "npm test" }, avisos: [] });
      expect(eventos).toContainEqual({ tipo: "ferramenta_do_chat", ferramenta: "PowerShell", detalhe: "npm test" });
    });

    it("sem autorização, editar um projeto vira o pedido de autorização para editar", async () => {
      const { resultado } = await responder(pergunta(`[[ARQUIVO=${path.join(raiz, "projetos", "app", "a.ts")}]]`));
      expect(decisaoDe("arquivo")).toBe("decline");
      expect(resultado).toMatchObject({ autorizacaoPendente: { acao: "editar" } });
    });

    it("com autorização, libera o comando no workspace-write; push forçado e .env viram aviso", async () => {
      const { resultado } = await responder(pergunta("[[COMANDO=git push --force]]", { alteracoesAutorizadas: true }));
      expect(recebidos("thread/start")[0]?.params).toMatchObject({ sandbox: "workspace-write" });
      expect(decisaoDe("comando")).toBe("decline");
      expect(resultado).toMatchObject({
        sucesso: true,
        autorizacaoPendente: null,
        avisos: ["Bloqueado pelas permissões do chat: PowerShell · git push --force"],
      });

      rmSync(arquivoDeLog, { force: true });
      const liberado = await responder(pergunta("[[COMANDO=npm test]]", { alteracoesAutorizadas: true }));
      expect(decisaoDe("comando")).toBe("accept");
      expect(liberado.resultado).toMatchObject({ autorizacaoPendente: null, avisos: [] });

      rmSync(arquivoDeLog, { force: true });
      const ambiente = await responder(pergunta("[[COMANDO=type .env.local]]"));
      expect(decisaoDe("comando")).toBe("decline");
      expect(ambiente.resultado).toMatchObject({ autorizacaoPendente: null, avisos: [expect.stringContaining(".env.local")] });
    });

    it("cancela com turn/interrupt", async () => {
      const controle = new AbortController();
      const resposta = responder(pergunta("[[DEMORAR]]"), controle.signal);
      await expect.poll(() => recebidos("turn/start").length, { timeout: 15_000 }).toBe(1);
      controle.abort();

      expect((await resposta).resultado).toMatchObject({ sucesso: false, motivo: "Cancelada." });
      expect(recebidos("turn/interrupt")).toHaveLength(1);
    });

    it("sem login e sem o CLI, falha com o que fazer", async () => {
      expect((await responder(pergunta("[[LOGIN]]"))).resultado).toMatchObject({
        sucesso: false,
        motivo: 'O Codex não está logado. Rode "codex login" no terminal e tente de novo.',
      });

      const semCli = await new MotorDeChatCodex({ executavel: path.join(raiz, "nao-existe.exe") }).responder(
        pergunta("oi"),
        () => undefined,
        new AbortController().signal,
      );
      expect(semCli).toMatchObject({ sucesso: false, motivo: expect.stringContaining("O Codex não foi encontrado nesta máquina") });
    });
  });

  describe("processo pronto (escuta)", () => {
    const escuta = (mensagem: string, sobrepor: Partial<PerguntaAoMotorDeChat> = {}) =>
      pergunta(mensagem, { usarProcessoPronto: true, esforco: "baixo", ...sobrepor });
    const preparoDe = (sobrepor: Partial<PerguntaAoMotorDeChat> = {}): PreparoDoMotorDeChat => {
      const { mensagem: _m, anexos: _a, pastaDosAnexos: _p, pastaDoProjeto: _d, usarProcessoPronto: _u, ...preparo } = escuta("", sobrepor);
      return preparo;
    };
    const processosAbertos = () => lerLog().filter((linha) => linha.tipo === "argv").length;
    const pidDoPrimeiro = () => (lerLog().find((linha) => linha.tipo === "argv") as unknown as { pid: number }).pid;
    const viva = (pid: number): boolean => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    let motor: MotorDeChatCodex;
    const sinal = () => new AbortController().signal;
    const perguntar = async (enviada: PerguntaAoMotorDeChat, aoObservar: (e: EventoDoMotorDeChat) => void = () => undefined) =>
      motor.responder(enviada, aoObservar, sinal());

    beforeEach(() => {
      motor = new MotorDeChatCodex(dependencias());
    });
    afterEach(async () => {
      await motor.liberar();
    });

    it("preparar abre o processo e a thread, e é idempotente", async () => {
      await motor.preparar(preparoDe());
      await motor.preparar(preparoDe());

      expect(processosAbertos()).toBe(1);
      expect(recebidos("initialize")).toHaveLength(1);
      expect(recebidos("thread/start")).toHaveLength(1);
      expect(recebidos("turn/start")).toHaveLength(0);
      expect(recebidos("thread/start")[0]?.params).toMatchObject({ config: { model_reasoning_effort: "low" } });
    });

    it("preparar com sessão existente retoma a thread", async () => {
      await motor.preparar(preparoDe({ sessaoDoMotor: "thread-antiga" }));

      expect(recebidos("thread/resume")[0]?.params).toMatchObject({ threadId: "thread-antiga" });
      expect(recebidos("thread/start")).toHaveLength(0);
    });

    it("duas perguntas da escuta seguidas respondem no mesmo processo e na mesma thread", async () => {
      await motor.preparar(preparoDe());
      const eventos: EventoDoMotorDeChat[] = [];
      const primeira = await perguntar(escuta("a [[FALAR=Um.]]"), (e) => eventos.push(e));
      const segunda = await perguntar(escuta("b [[FALAR=Dois.]]"));

      expect(primeira).toMatchObject({ sucesso: true, resposta: "Um.", uso: { tokensDeEntrada: 100, tokensDeSaida: 20, modeloUsado: "gpt-falso" } });
      expect(segunda).toMatchObject({ sucesso: true, resposta: "Dois.", uso: { tokensDeEntrada: 100, tokensDeSaida: 20 } });
      expect(eventos.find((e) => e.tipo === "sessao_aberta")).toEqual({ tipo: "sessao_aberta", sessaoDoMotor: expect.stringMatching(/^thread-falsa-/) });
      expect(processosAbertos()).toBe(1);
      const turnos = recebidos("turn/start");
      expect(turnos).toHaveLength(2);
      expect(turnos[0]?.params?.["threadId"]).toBe(turnos[1]?.params?.["threadId"]);
      expect(turnos[0]?.params).toMatchObject({ effort: "low" });
      // A segunda pergunta já traz o id da thread (como o serviço faz) e continua válida.
      const threadId = turnos[0]?.params?.["threadId"] as string;
      expect(await perguntar(escuta("c", { sessaoDoMotor: threadId }))).toMatchObject({ sucesso: true });
      expect(processosAbertos()).toBe(1);
    });

    it("sem preparar, a pergunta da escuta segue pelo caminho normal", async () => {
      expect(await perguntar(escuta("oi"))).toMatchObject({ sucesso: true });
      expect(processosAbertos()).toBe(1);
      expect(recebidos("turn/start")[0]?.params).not.toHaveProperty("effort");
    });

    it("pergunta digitada descarta o processo pronto e responde pelo caminho normal", async () => {
      await motor.preparar(preparoDe());
      const pid = pidDoPrimeiro();

      expect(await perguntar(pergunta("digitada", { esforco: "baixo" }))).toMatchObject({ sucesso: true });
      expect(processosAbertos()).toBe(2);
      await expect.poll(() => viva(pid), { timeout: 10_000 }).toBe(false);
      // Sem novo preparar, a seguinte da escuta também abre processo novo.
      expect(await perguntar(escuta("outra"))).toMatchObject({ sucesso: true });
      expect(processosAbertos()).toBe(3);
    });

    it("preparo diferente reabre; pergunta que não bate com o preparo é respondida em processo novo", async () => {
      await motor.preparar(preparoDe());
      await motor.preparar(preparoDe({ alteracoesAutorizadas: true }));
      expect(processosAbertos()).toBe(2);

      expect(await perguntar(escuta("x", { alteracoesAutorizadas: false }))).toMatchObject({ sucesso: true });
      expect(processosAbertos()).toBe(3);
      expect(recebidos("turn/start")).toHaveLength(1);
    });

    it("thread perdida: abre outra e a primeira pergunta leva o histórico", async () => {
      await motor.preparar(preparoDe({ sessaoDoMotor: "thread-perdida" }));
      expect(recebidos("thread/start")).toHaveLength(1);

      const historico = { trocas: [{ pergunta: "antes?", resposta: "sim" }], vistasPelaSessao: 1 };
      await perguntar(escuta("agora", { sessaoDoMotor: "thread-perdida", historico }));
      expect(textoDoTurno()).toContain("antes?");
      expect(processosAbertos()).toBe(1);
    });

    it("queda do processo pronto: a pergunta segue pelo caminho normal", async () => {
      await motor.preparar(preparoDe());
      const pid = pidDoPrimeiro();
      process.kill(pid);
      await expect.poll(() => viva(pid), { timeout: 10_000 }).toBe(false);

      expect(await perguntar(escuta("ainda responde [[FALAR=Sim.]]"))).toMatchObject({ sucesso: true, resposta: "Sim." });
      expect(processosAbertos()).toBe(2);
    });

    it("liberar encerra o processo e é idempotente", async () => {
      await motor.liberar();
      await motor.preparar(preparoDe());
      const pid = pidDoPrimeiro();
      expect(viva(pid)).toBe(true);

      await motor.liberar();
      await motor.liberar();
      await expect.poll(() => viva(pid), { timeout: 10_000 }).toBe(false);
    });

    it("cancelar interrompe só o turno: o processo continua pronto para a próxima", async () => {
      await motor.preparar(preparoDe());
      const controle = new AbortController();
      const resposta = motor.responder(escuta("[[DEMORAR]]"), () => undefined, controle.signal);
      await expect.poll(() => recebidos("turn/start").length, { timeout: 15_000 }).toBe(1);
      controle.abort();

      expect(await resposta).toMatchObject({ sucesso: false, motivo: "Cancelada." });
      expect(recebidos("turn/interrupt")).toHaveLength(1);
      expect(await perguntar(escuta("depois [[FALAR=Voltei.]]"))).toMatchObject({ sucesso: true, resposta: "Voltei." });
      expect(processosAbertos()).toBe(1);
    });

    it("preparar rejeita com mensagem clara quando o Codex não abre", async () => {
      const semCli = new MotorDeChatCodex({ executavel: path.join(raiz, "nao-existe.exe") });
      await expect(semCli.preparar(preparoDe())).rejects.toThrow("O Codex não foi encontrado nesta máquina");
      await expect(semCli.liberar()).resolves.toBeUndefined();
    });
  });

  describe("chamada curta", () => {
    const chamada = (opcoes: { modelo?: string; tempoLimiteMs?: number } = {}) =>
      new ChamadaCurtaDoCodex({ ...dependencias(), modelo: opcoes.modelo ?? "padrao", pastaBase: path.join(raiz, "curtas"), ...(opcoes.tempoLimiteMs === undefined ? {} : { tempoLimiteMs: opcoes.tempoLimiteMs }) });

    it("melhora numa thread efêmera, read-only, com a instrução e só o texto final", async () => {
      const resultado = await chamada({ modelo: "gpt-5-mini" }).melhorar(
        { texto: "arrume o bug [[FALAR=Corrija o bug X.]]", instrucoes: "Reescreva o pedido." },
        new AbortController().signal,
      );

      expect(resultado).toEqual({ sucesso: true, texto: "Corrija o bug X.", uso: { entrada: 100, criacaoDeCache: 0, leituraDeCache: 0, saida: 20 } });
      expect(recebidos("thread/start")[0]?.params).toMatchObject({
        ephemeral: true,
        sandbox: "read-only",
        developerInstructions: "Reescreva o pedido.",
        model: "gpt-5-mini",
      });
      // A pasta temporária da chamada some no fim.
      expect(readdirSync(path.join(raiz, "curtas"))).toEqual([]);
    });

    it("classifica com o trecho entre marcadores e nega toda ferramenta", async () => {
      const resultado = await chamada().classificar(
        { trecho: "qual a capital? [[COMANDO=ls]]", contexto: null, instrucoes: "Classifique." },
        new AbortController().signal,
      );

      expect(resultado.sucesso).toBe(true);
      expect(textoDoTurno()).toContain("<trecho>");
      expect(decisaoDe("comando")).toBe("decline");
    });

    it("desiste no tempo limite e respeita o cancelamento", async () => {
      expect(await chamada({ tempoLimiteMs: 1_000 }).melhorar({ texto: "[[DEMORAR]]", instrucoes: "x" }, new AbortController().signal)).toEqual({
        sucesso: false,
        motivo: "O Codex não respondeu em 1 s. Tente de novo.",
      });

      const controle = new AbortController();
      const cancelada = chamada().melhorar({ texto: "[[DEMORAR]]", instrucoes: "x" }, controle.signal);
      await expect.poll(() => recebidos("turn/start").length, { timeout: 15_000 }).toBe(2);
      controle.abort();
      expect(await cancelada).toEqual({ sucesso: false, motivo: "Cancelada." });
    });
  });
});
