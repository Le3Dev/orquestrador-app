import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { HISTORICO_VAZIO } from "../../chat/HistoricoDoChat";
import type { EventoDoMotorDeChat, PerguntaAoMotorDeChat, PreparoDoMotorDeChat, ResultadoDaResposta } from "../../chat/MotorDeChat";
import { ChamadaCurtaAcp } from "./ChamadaCurtaAcp";
import { MotorDeChatAcp } from "./MotorDeChatAcp";
import { PerfilAcp } from "./PerfilAcp";
import { criarPerfilDoCopilot } from "./PerfilDoCopilot";
import { criarPerfilDoGemini } from "./PerfilDoGemini";

const AGENTE_FALSO = path.join(__dirname, "fixtures", "agenteAcpFalso.cjs");

interface LinhaDoLog {
  tipo: string;
  method?: string;
  params?: Record<string, unknown>;
  argv?: string[];
  chamada?: string;
  conteudo?: Record<string, unknown>;
  resposta?: { outcome?: { outcome?: string; optionId?: string } };
}

// Cada teste sobe um ou mais processos do falso: com a máquina ocupada, passam dos 5 s padrão.
describe("agente ACP no chat e nas chamadas curtas, com um agente falso", { timeout: 30_000 }, () => {
  let raiz: string;
  let arquivoDeLog: string;
  let ambienteDoAgente: Record<string, string>;

  beforeEach(() => {
    raiz = mkdtempSync(path.join(tmpdir(), "chat-acp-"));
    mkdirSync(path.join(raiz, "projetos"));
    arquivoDeLog = path.join(raiz, "agente.log");
    ambienteDoAgente = {};
  });

  afterEach(() => {
    // No Windows, o processo do falso pode levar um instante para soltar a pasta.
    rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  /** O perfil do Copilot (argumentos e ambiente), rodando o agente falso. */
  function perfilFalso(base: PerfilAcp = criarPerfilDoCopilot("copilot")): PerfilAcp {
    return {
      ...base,
      comando: () => ({ executavel: process.execPath, argumentosIniciais: [AGENTE_FALSO] }),
      ambiente: (ambiente) => ({ ...base.ambiente(ambiente), FALSO_LOG: arquivoDeLog, ...ambienteDoAgente }),
    };
  }

  function lerLog(): LinhaDoLog[] {
    return existsSync(arquivoDeLog)
      ? readFileSync(arquivoDeLog, "utf8")
          .split("\n")
          .filter((linha) => linha.trim() !== "")
          .map((linha) => JSON.parse(linha) as LinhaDoLog)
      : [];
  }
  const recebidos = (metodo: string) => lerLog().filter((linha) => linha.tipo === "recebido" && linha.method === metodo);
  const escolhaDa = (chamada: string) => lerLog().find((linha) => linha.tipo === "permissao" && linha.chamada === chamada)?.resposta?.outcome?.optionId;
  const textoDoPrompt = () => JSON.stringify(recebidos("session/prompt")[0]?.params?.["prompt"]);
  const argumentos = () => lerLog().find((linha) => linha.tipo === "argv")?.argv ?? [];

  function pergunta(mensagem: string, sobrepor: Partial<PerguntaAoMotorDeChat> = {}): PerguntaAoMotorDeChat {
    return {
      motor: "copilot",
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
    perfil: PerfilAcp = perfilFalso(),
    sinal: AbortSignal = new AbortController().signal,
  ): Promise<{ resultado: ResultadoDaResposta; eventos: EventoDoMotorDeChat[] }> {
    const eventos: EventoDoMotorDeChat[] = [];
    const resultado = await new MotorDeChatAcp({ perfil, plataforma: "windows" }).responder(enviada, (evento) => eventos.push(evento), sinal);
    return { resultado, eventos };
  }

  describe("chat", () => {
    it("abre uma sessão com as instruções no prompt, informa a sessão, manda os trechos e devolve a fala e o consumo", async () => {
      const { resultado, eventos } = await responder(pergunta("Olá [[FALAR=Pronto.]]"));

      expect(resultado).toMatchObject({
        sucesso: true,
        resposta: "Vou trabalhar. Pronto.",
        uso: { tokensDeEntrada: 100, tokensDeSaida: 20, modeloUsado: "modelo-falso" },
        autorizacaoPendente: null,
        avisos: [],
      });
      expect(eventos[0]).toEqual({ tipo: "sessao_aberta", sessaoDoMotor: expect.stringMatching(/^sessao-falsa-/) });
      expect(eventos.filter((evento) => evento.tipo === "trecho_da_resposta").map((evento) => evento.tipo === "trecho_da_resposta" && evento.texto)).toEqual([
        "Vou ",
        "trabalhar.",
        " Pronto.",
      ]);
      expect(textoDoPrompt()).toMatch(/^\[\{"type":"text","text":"<instrucoes-do-chat>\\nInstruções do chat\.\\n<\/instrucoes-do-chat>\\n\\nOlá/);
      expect(recebidos("session/new")[0]?.params).toMatchObject({ cwd: path.join(raiz, "projetos"), mcpServers: [] });
      // Quem nega é o app: o Copilot não recebe as negações dele, para a negação virar o pedido de autorização.
      expect(argumentos()).not.toContain("--deny-tool=shell");
      expect(argumentos().some((argumento) => argumento.startsWith("--deny-tool"))).toBe(false);
    });

    it("leva o bloco <instrucoes-do-usuario> no prompt da sessão nova, e não ao retomar", async () => {
      const bloco = "<instrucoes-do-usuario>\nregras\n</instrucoes-do-usuario>";
      await responder(pergunta("Olá", { instrucoesDoUsuario: bloco }));
      expect(textoDoPrompt()).toContain("<instrucoes-do-usuario>");
      expect(textoDoPrompt().indexOf("instrucoes-do-chat")).toBeLessThan(textoDoPrompt().indexOf("<instrucoes-do-usuario>"));

      rmSync(arquivoDeLog, { force: true });
      await responder(pergunta("de novo", { sessaoDoMotor: "sessao-antiga", instrucoesDoUsuario: bloco }));
      expect(recebidos("session/load")).toHaveLength(1);
      expect(textoDoPrompt()).not.toContain("instrucoes-do-usuario");
    });

    it("retoma a sessão com session/load, ignora o histórico repetido e manda só as trocas que ela não viu", async () => {
      const historico = { trocas: [{ pergunta: "antes", resposta: "visto" }, { pergunta: "no codex", resposta: "novo" }], vistasPelaSessao: 1 };
      const { resultado, eventos } = await responder(pergunta("de novo", { sessaoDoMotor: "sessao-antiga", historico }));

      expect(resultado.sucesso).toBe(true);
      expect(recebidos("session/load")[0]?.params).toMatchObject({ sessionId: "sessao-antiga" });
      expect(recebidos("session/new")).toHaveLength(0);
      expect(eventos).toContainEqual({ tipo: "sessao_aberta", sessaoDoMotor: "sessao-antiga" });
      expect(JSON.stringify(eventos)).not.toContain("resposta antiga");
      expect(textoDoPrompt()).not.toContain("instrucoes-do-chat");
      expect(textoDoPrompt()).toContain("no codex");
      expect(textoDoPrompt()).not.toContain("visto");
    });

    it("sem loadSession ou com a sessão perdida, abre outra com as instruções e o histórico resumido", async () => {
      const historico = { trocas: [{ pergunta: "antes", resposta: "resposta antes" }], vistasPelaSessao: 1 };
      ambienteDoAgente = { FALSO_SEM_LOAD: "1" };
      await responder(pergunta("de novo", { sessaoDoMotor: "sessao-antiga", historico }));
      expect(recebidos("session/load")).toHaveLength(0);
      expect(textoDoPrompt()).toContain("instrucoes-do-chat");
      expect(textoDoPrompt()).toContain("resposta antes");

      rmSync(arquivoDeLog, { force: true });
      ambienteDoAgente = {};
      const { eventos } = await responder(pergunta("de novo", { sessaoDoMotor: "sessao-falsa-perdida", historico }));
      expect(recebidos("session/new")).toHaveLength(1);
      expect(eventos).toContainEqual({ tipo: "sessao_aberta", sessaoDoMotor: expect.stringMatching(/^sessao-falsa-\d+-1$/) });
      expect(textoDoPrompt()).toContain("<conversa-anterior>");
    });

    it("sem autorização, o comando negado vira o pedido de autorização; o artefato grava; a fala continua num parágrafo novo", async () => {
      const artefato = path.join(raiz, "artefatos", "pagina.html");
      const { resultado, eventos } = await responder(pergunta(`[[ESCREVER=${artefato}]] [[COMANDO=npm test]]`));

      expect(escolhaDa("Create file")).toBe("allow_once");
      expect(escolhaDa("Run command")).toBe("reject_once");
      expect(resultado).toMatchObject({ sucesso: true, resposta: "Pronto.", autorizacaoPendente: { acao: "rodar_comando", detalhe: "npm test" } });
      expect(eventos).toContainEqual({ tipo: "ferramenta_do_chat", ferramenta: "PowerShell", detalhe: expect.stringContaining("npm test") });
      expect(eventos).toContainEqual({ tipo: "trecho_da_resposta", texto: "\n\nPronto." });
    });

    it("sem autorização, editar um projeto pede autorização; com ela, libera; ler .env vira aviso", async () => {
      const arquivo = path.join(raiz, "projetos", "app", "a.ts");
      expect((await responder(pergunta(`[[ESCREVER=${arquivo}]]`))).resultado).toMatchObject({ autorizacaoPendente: { acao: "editar", detalhe: arquivo } });
      expect(escolhaDa("Create file")).toBe("reject_once");

      rmSync(arquivoDeLog, { force: true });
      const autorizado = await responder(pergunta(`[[ESCREVER=${arquivo}]] [[COMANDO=npm test]]`, { alteracoesAutorizadas: true }));
      expect(escolhaDa("Create file")).toBe("allow_once");
      expect(escolhaDa("Run command")).toBe("allow_once");
      expect(autorizado.resultado).toMatchObject({ autorizacaoPendente: null, avisos: [] });

      rmSync(arquivoDeLog, { force: true });
      const ambiente = await responder(pergunta("[[COMANDO=cat .env]]", { alteracoesAutorizadas: true }));
      expect(escolhaDa("Run command")).toBe("reject_once");
      expect(ambiente.resultado).toMatchObject({ autorizacaoPendente: null, avisos: ["Bloqueado pelas permissões do chat: PowerShell · cat .env"] });
    });

    it("no perfil com configuração por arquivo (Gemini), o arquivo não exclui o shell: quem nega é o app", async () => {
      await responder(pergunta("oi"), perfilFalso(criarPerfilDoGemini("gemini")));
      const configuracao = lerLog().find((linha) => linha.tipo === "configuracao-por-arquivo")?.conteudo;
      expect(configuracao).toMatchObject({ tools: { exclude: [] }, security: { disableYoloMode: true } });
      expect(configuracao).not.toHaveProperty("mcpServers");
    });

    it("cancela com session/cancel", async () => {
      const controle = new AbortController();
      const resposta = responder(pergunta("[[DEMORAR]]"), perfilFalso(), controle.signal);
      await expect.poll(() => recebidos("session/prompt").length, { timeout: 15_000 }).toBe(1);
      controle.abort();

      expect((await resposta).resultado).toMatchObject({ sucesso: false, motivo: "Cancelada." });
      expect(recebidos("session/cancel")).toHaveLength(1);
    });

    it("sem login, falha com o que fazer", async () => {
      ambienteDoAgente = { FALSO_SEM_LOGIN: "1" };
      expect((await responder(pergunta("oi"))).resultado).toMatchObject({
        sucesso: false,
        motivo: 'O GitHub Copilot CLI não está logado. Rode "copilot login" no terminal e tente de novo.',
      });
    });
  });

  describe("processo pronto (perguntas da escuta)", () => {
    const pidsDoLog = () => lerLog().filter((linha) => linha.tipo === "argv").map((linha) => (linha as unknown as { pid: number }).pid);
    const estaVivo = (pid: number): boolean => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    const aguardarMorte = (pid: number) => expect.poll(() => estaVivo(pid), { timeout: 15_000 }).toBe(false);
    const motores: MotorDeChatAcp[] = [];

    function motor(perfil: PerfilAcp = perfilFalso()): MotorDeChatAcp {
      const novo = new MotorDeChatAcp({ perfil, plataforma: "windows" });
      motores.push(novo);
      return novo;
    }

    /** O que o `preparar` recebe: a pergunta da escuta sem o que é da pergunta em si. */
    function preparo(sobrepor: Partial<PreparoDoMotorDeChat> = {}): PreparoDoMotorDeChat {
      const { mensagem: _m, anexos: _a, pastaDosAnexos: _p, usarProcessoPronto: _u, ...resto } = pergunta("", { esforco: "baixo" });
      return { ...resto, ...sobrepor };
    }
    const daEscuta = (mensagem: string, sobrepor: Partial<PerguntaAoMotorDeChat> = {}) =>
      pergunta(mensagem, { esforco: "baixo", usarProcessoPronto: true, ...sobrepor });

    async function perguntar(m: MotorDeChatAcp, enviada: PerguntaAoMotorDeChat, sinal: AbortSignal = new AbortController().signal) {
      const eventos: EventoDoMotorDeChat[] = [];
      const resultado = await m.responder(enviada, (evento) => eventos.push(evento), sinal);
      const sessao = eventos.find((evento) => evento.tipo === "sessao_aberta");
      return { resultado, eventos, sessaoDoMotor: sessao?.tipo === "sessao_aberta" ? (sessao.sessaoDoMotor ?? null) : null };
    }

    afterEach(async () => {
      await Promise.all(motores.splice(0).map((m) => m.liberar()));
    });

    it("preparar abre o processo e a sessão sem enviar pergunta, e é idempotente; o esforço vai nos argumentos", async () => {
      const m = motor();
      await m.preparar(preparo());
      await m.preparar(preparo());
      await Promise.all([m.preparar(preparo()), m.preparar(preparo())]);

      expect(pidsDoLog()).toHaveLength(1);
      expect(recebidos("session/new")).toHaveLength(1);
      expect(recebidos("session/prompt")).toHaveLength(0);
      expect(argumentos()).toContain("--reasoning-effort=low");
    });

    it("duas perguntas da escuta usam o mesmo processo: instruções só na primeira, sessão informada e processo ainda de pé", async () => {
      const m = motor();
      await m.preparar(preparo());
      const primeira = await perguntar(m, daEscuta("um [[FALAR=Um.]]"));
      const segunda = await perguntar(m, daEscuta("dois [[FALAR=Dois.]]", { sessaoDoMotor: primeira.sessaoDoMotor }));

      expect(primeira.resultado).toMatchObject({ sucesso: true, resposta: "Vou trabalhar. Um." });
      expect(segunda.resultado).toMatchObject({ sucesso: true, resposta: "Vou trabalhar. Dois." });
      expect(primeira.sessaoDoMotor).toMatch(/^sessao-falsa-/);
      expect(segunda.sessaoDoMotor).toBe(primeira.sessaoDoMotor);
      expect(pidsDoLog()).toHaveLength(1);
      expect(recebidos("session/new")).toHaveLength(1);
      const prompts = recebidos("session/prompt").map((linha) => JSON.stringify(linha.params?.["prompt"]));
      expect(prompts).toHaveLength(2);
      expect(prompts[0]).toContain("instrucoes-do-chat");
      expect(prompts[1]).not.toContain("instrucoes-do-chat");

      // Um preparo igual depois das perguntas (com a sessão que o processo abriu) também não reabre.
      await m.preparar(preparo({ sessaoDoMotor: primeira.sessaoDoMotor }));
      expect(pidsDoLog()).toHaveLength(1);

      const [pid] = pidsDoLog();
      await m.liberar();
      await aguardarMorte(pid ?? 0);
      await m.liberar();
    });

    it("com sessão do motor, o preparo retoma com session/load e descarta o histórico repetido", async () => {
      const m = motor();
      await m.preparar(preparo({ sessaoDoMotor: "sessao-antiga" }));
      expect(recebidos("session/load")).toHaveLength(1);

      const { resultado, eventos } = await perguntar(m, daEscuta("de novo", { sessaoDoMotor: "sessao-antiga" }));
      expect(resultado.sucesso).toBe(true);
      expect(pidsDoLog()).toHaveLength(1);
      expect(JSON.stringify(eventos)).not.toContain("resposta antiga");
      expect(JSON.stringify(recebidos("session/prompt")[0]?.params)).not.toContain("instrucoes-do-chat");
    });

    it("agente sem session/load: o preparo abre sessão nova, e a pergunta leva as instruções e o histórico", async () => {
      ambienteDoAgente = { FALSO_SEM_LOAD: "1" };
      const historico = { trocas: [{ pergunta: "antes", resposta: "resposta antes" }], vistasPelaSessao: 1 };
      const m = motor();
      await m.preparar(preparo({ sessaoDoMotor: "sessao-antiga", historico }));
      expect(recebidos("session/load")).toHaveLength(0);
      expect(recebidos("session/new")).toHaveLength(1);

      await perguntar(m, daEscuta("de novo", { sessaoDoMotor: "sessao-antiga", historico }));
      expect(pidsDoLog()).toHaveLength(1);
      expect(textoDoPrompt()).toContain("instrucoes-do-chat");
      expect(textoDoPrompt()).toContain("resposta antes");
    });

    it("pergunta digitada descarta o processo pronto e responde pelo caminho normal", async () => {
      const m = motor();
      await m.preparar(preparo());
      const [pronto] = pidsDoLog();

      const digitada = await perguntar(m, pergunta("oi", { esforco: "baixo" }));
      expect(digitada.resultado.sucesso).toBe(true);
      expect(pidsDoLog()).toHaveLength(2);
      expect(recebidos("session/prompt")).toHaveLength(1);
      await aguardarMorte(pronto ?? 0);

      // Sem processo pronto, a pergunta da escuta também segue pelo caminho normal.
      expect((await perguntar(m, daEscuta("outra"))).resultado.sucesso).toBe(true);
      expect(pidsDoLog()).toHaveLength(3);
    });

    it("preparo ou pergunta que não batem (modelo, esforço, autorização, sessão) descartam o processo e reabrem", async () => {
      const m = motor();
      await m.preparar(preparo());
      const [primeiro] = pidsDoLog();

      await m.preparar(preparo({ modelo: "outro-modelo" }));
      expect(pidsDoLog()).toHaveLength(2);
      await aguardarMorte(primeiro ?? 0);
      expect(lerLog().filter((linha) => linha.tipo === "argv")[1]?.argv).toContain("outro-modelo");

      // A pergunta com outra autorização não usa o pronto: descarta e abre outro, normal.
      const [segundo] = pidsDoLog().slice(1);
      expect((await perguntar(m, daEscuta("x", { modelo: "outro-modelo", alteracoesAutorizadas: true }))).resultado.sucesso).toBe(true);
      expect(pidsDoLog()).toHaveLength(3);
      await aguardarMorte(segundo ?? 0);

      await m.preparar(preparo({ esforco: "alto" }));
      expect(pidsDoLog()).toHaveLength(4);
      await perguntar(m, daEscuta("y", { sessaoDoMotor: "outra-sessao" }));
      expect(pidsDoLog()).toHaveLength(5);
    });

    it("queda do processo pronto: a pergunta segue pelo caminho normal e o preparo seguinte reabre", async () => {
      const m = motor();
      await m.preparar(preparo());
      const [pronto] = pidsDoLog();
      process.kill(pronto ?? 0);
      await aguardarMorte(pronto ?? 0);

      const { resultado } = await perguntar(m, daEscuta("oi [[FALAR=Veio.]]"));
      expect(resultado).toMatchObject({ sucesso: true, resposta: "Vou trabalhar. Veio." });
      expect(pidsDoLog()).toHaveLength(2);

      await m.preparar(preparo());
      expect(pidsDoLog()).toHaveLength(3);
    });

    it("preparar rejeita com a mensagem clara quando o agente não abre (sem login)", async () => {
      ambienteDoAgente = { FALSO_SEM_LOGIN: "1" };
      await expect(motor().preparar(preparo())).rejects.toThrow('O GitHub Copilot CLI não está logado. Rode "copilot login"');
    });

    it("liberar encerra o processo, inclusive a configuração do Gemini, é idempotente e vale sem processo", async () => {
      const arquivos: string[] = [];
      const base = criarPerfilDoGemini("gemini");
      const configuracao = base.configuracaoPorArquivo;
      if (configuracao === undefined) {
        throw new Error("o perfil do Gemini deveria ter configuração por arquivo");
      }
      const perfil = perfilFalso({
        ...base,
        configuracaoPorArquivo: {
          ...configuracao,
          ambiente: (arquivo) => {
            arquivos.push(arquivo);
            return configuracao.ambiente(arquivo);
          },
        },
      });
      const m = motor(perfil);
      await m.liberar();
      await m.preparar(preparo());
      expect(arquivos).toHaveLength(1);
      expect(existsSync(arquivos[0] ?? "")).toBe(true);

      const [pid] = pidsDoLog();
      await m.liberar();
      await m.liberar();
      await aguardarMorte(pid ?? 0);
      expect(existsSync(arquivos[0] ?? "")).toBe(false);
    });

    it("cancelar a resposta interrompe só o turno: o processo continua pronto para a próxima", async () => {
      const m = motor();
      await m.preparar(preparo());
      const controle = new AbortController();
      const resposta = perguntar(m, daEscuta("[[DEMORAR]]"), controle.signal);
      await expect.poll(() => recebidos("session/prompt").length, { timeout: 15_000 }).toBe(1);
      controle.abort();

      expect((await resposta).resultado).toMatchObject({ sucesso: false, motivo: "Cancelada." });
      expect(recebidos("session/cancel")).toHaveLength(1);

      const seguinte = await perguntar(m, daEscuta("de novo [[FALAR=Voltei.]]"));
      expect(seguinte.resultado).toMatchObject({ sucesso: true, resposta: expect.stringContaining("Voltei.") });
      expect(pidsDoLog()).toHaveLength(1);
    });
  });

  describe("chamada curta", () => {
    const chamada = (opcoes: { tempoLimiteMs?: number } = {}) =>
      new ChamadaCurtaAcp({ perfil: perfilFalso(), modelo: "padrao", pastaBase: path.join(raiz, "curtas"), ...opcoes });

    it("melhora numa sessão nova, com a instrução no prompt e as negações de leitura no CLI, e fecha a sessão", async () => {
      const resultado = await chamada().melhorar({ texto: "arrume [[FALAR=Corrija o bug.]]", instrucoes: "Reescreva." }, new AbortController().signal);

      expect(resultado).toEqual({ sucesso: true, texto: "Vou trabalhar. Corrija o bug.", uso: { entrada: 100, criacaoDeCache: 0, leituraDeCache: 0, saida: 20 } });
      expect(textoDoPrompt()).toContain("<instrucao>\\nReescreva.\\n</instrucao>");
      expect(argumentos()).toContain("--deny-tool=shell");
      expect(recebidos("session/close")).toHaveLength(1);
      expect(readdirSync(path.join(raiz, "curtas"))).toEqual([]);
    });

    it("classifica o trecho e recusa toda ferramenta", async () => {
      const resultado = await chamada().classificar({ trecho: "e agora? [[COMANDO=ls]]", contexto: "antes", instrucoes: "Classifique." }, new AbortController().signal);

      expect(resultado.sucesso).toBe(true);
      expect(textoDoPrompt()).toContain("<contexto>");
      expect(escolhaDa("Run command")).toBe("reject_once");
    });

    it("desiste no tempo limite e respeita o cancelamento", async () => {
      expect(await chamada({ tempoLimiteMs: 1_000 }).melhorar({ texto: "[[DEMORAR]]", instrucoes: "x" }, new AbortController().signal)).toEqual({
        sucesso: false,
        motivo: "O GitHub Copilot CLI não respondeu em 1 s. Tente de novo.",
      });

      const controle = new AbortController();
      const cancelada = chamada().classificar({ trecho: "[[DEMORAR]]", contexto: null, instrucoes: "x" }, controle.signal);
      await expect.poll(() => recebidos("session/prompt").length, { timeout: 15_000 }).toBe(2);
      controle.abort();
      expect(await cancelada).toEqual({ sucesso: false, motivo: "Cancelada." });
    });
  });
});
