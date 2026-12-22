import { describe, expect, it } from "vitest";

import { ConversaDoChat } from "./ConversaDoChat";
import {
  blocoDoHistorico,
  HISTORICO_VAZIO,
  LIMITE_DO_HISTORICO,
  LIMITE_POR_MENSAGEM_DO_HISTORICO,
  mensagemComHistorico,
  trocasNaoVistas,
} from "./HistoricoDoChat";

const trocas = [
  { pergunta: "um", resposta: "resposta um" },
  { pergunta: "dois", resposta: "" },
  { pergunta: "três", resposta: "resposta três" },
];

describe("histórico do chat", () => {
  it("numa sessão nova vão todas as trocas; numa retomada, só as que ela não viu", () => {
    expect(trocasNaoVistas({ trocas, vistasPelaSessao: 1 }, false)).toEqual(trocas);
    expect(trocasNaoVistas({ trocas, vistasPelaSessao: 1 }, true)).toEqual(trocas.slice(1));
    expect(trocasNaoVistas({ trocas, vistasPelaSessao: 3 }, true)).toEqual([]);
  });

  it("o bloco traz as trocas, marca a resposta vazia e some sem trocas", () => {
    const bloco = blocoDoHistorico(trocas);
    expect(bloco).toMatch(/^<conversa-anterior>\n/);
    expect(bloco).toContain("[usuário] um\n[assistente] resposta um");
    expect(bloco).toContain("[usuário] dois\n[assistente] (sem resposta)");
    expect(bloco).toMatch(/<\/conversa-anterior>$/);
    expect(blocoDoHistorico([])).toBe("");
    expect(mensagemComHistorico("oi", HISTORICO_VAZIO, false)).toBe("oi");
    expect(mensagemComHistorico("oi", { trocas, vistasPelaSessao: 3 }, true)).toBe("oi");
    expect(mensagemComHistorico("oi", { trocas, vistasPelaSessao: 3 }, false)).toMatch(/<\/conversa-anterior>\n\noi$/);
  });

  it("resume: corta cada mensagem e, passando do limite, deixa só as trocas mais recentes", () => {
    const longa = "x".repeat(LIMITE_POR_MENSAGEM_DO_HISTORICO + 50);
    expect(blocoDoHistorico([{ pergunta: longa, resposta: "ok" }])).toContain(`${"x".repeat(LIMITE_POR_MENSAGEM_DO_HISTORICO)}…`);

    const muitas = Array.from({ length: 30 }, (_, indice) => ({ pergunta: `p${indice} ${"y".repeat(1_000)}`, resposta: "r" }));
    const bloco = blocoDoHistorico(muitas);
    expect(bloco.length).toBeLessThan(LIMITE_DO_HISTORICO + 500);
    expect(bloco).toContain("p29 ");
    expect(bloco).not.toContain("p0 ");
    expect(bloco).toMatch(/\(\d+ troca\(s\) mais antiga\(s\) omitida\(s\)\)/);
  });
});

describe("ConversaDoChat — sessões dos motores", () => {
  function perguntar(conversa: ConversaDoChat, texto: string, id: string): void {
    conversa.perguntar({ mensagemDoUsuarioId: `${id}-u`, mensagemDoClaudeId: `${id}-r`, texto, anexos: [], agora: new Date() });
  }

  it("guarda a sessão de cada motor e as trocas que ela viu; só a do Claude Code inicia a `sessaoId`", () => {
    const conversa = ConversaDoChat.nova("s1");
    perguntar(conversa, "um", "a");
    conversa.responderCom("codex");
    expect(conversa.registrarSessaoIniciada()).toBe(false);
    expect(conversa.registrarSessaoDoMotor("codex", "thread-1")).toBe(true);
    expect(conversa.registrarSessaoDoMotor("codex", "thread-1")).toBe(false);
    conversa.concluir("resposta um", [], [], { duracaoMs: 1, tokensDeEntrada: 1, tokensDeSaida: 1, modeloUsado: null });

    expect(conversa.sessaoIniciada).toBe(false);
    expect(conversa.sessaoDoMotor("codex")).toBe("thread-1");
    expect(conversa.sessaoDoMotor("claude-code")).toBeNull();

    perguntar(conversa, "dois", "b");
    expect(conversa.historicoPara("codex")).toEqual({ trocas: [{ pergunta: "um", resposta: "resposta um" }], vistasPelaSessao: 1 });
    expect(conversa.historicoPara("claude-code")).toEqual({ trocas: [{ pergunta: "um", resposta: "resposta um" }], vistasPelaSessao: 0 });

    const reaberta = ConversaDoChat.reconstituir(JSON.parse(JSON.stringify(conversa.paraDados())));
    expect(reaberta.sessaoDoMotor("codex")).toBe("thread-1");
  });

  it("conversa antiga com a sessão do Claude Code iniciada: ela viu todas as trocas", () => {
    const conversa = ConversaDoChat.nova("s1");
    perguntar(conversa, "um", "a");
    conversa.registrarSessaoIniciada();
    conversa.concluir("r", [], [], { duracaoMs: 1, tokensDeEntrada: 1, tokensDeSaida: 1, modeloUsado: null });
    const dados = conversa.paraDados();
    expect(dados).not.toHaveProperty("sessoesDosMotores");

    const reaberta = ConversaDoChat.reconstituir(dados);
    expect(reaberta.sessaoDoMotor("claude-code")).toBe("s1");
    expect(reaberta.historicoPara("claude-code").vistasPelaSessao).toBe(1);
  });

  it("descarta sessões gravadas com forma inválida e esquece todas ao limpar", () => {
    const conversa = ConversaDoChat.reconstituir({
      sessaoId: "s1",
      sessaoIniciada: false,
      alteracoesAutorizadas: false,
      mensagens: [],
      sessoesDosMotores: {
        codex: { sessao: "thread-1", trocasVistas: 0 },
        antigravity: { sessao: "", trocasVistas: 0 },
        "Mal Formado": { sessao: "x", trocasVistas: 0 },
      },
    });
    expect(conversa.sessaoDoMotor("codex")).toBe("thread-1");
    expect(conversa.sessaoDoMotor("antigravity")).toBeNull();

    conversa.limpar("s2");
    expect(conversa.sessaoDoMotor("codex")).toBeNull();
  });
});
