"use strict";

import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { criarSessaoDePowerShell, ErroDoScript, LACO_PS, jsonAscii } = require("./sessaoDePowerShell");
const { criarSistemaWindows, criarExecutorDePowerShell, SCRIPTS_PS, CODIGO_UIA, CABECALHO_PS, LIMITES_DA_LEITURA } = require("./sistemaWindows");

/** Processo falso: guarda os pedidos e responde quando o teste mandar. */
function processoFalso() {
  const p = new EventEmitter();
  p.pedidos = [];
  p.stdout = new EventEmitter();
  p.stderr = new EventEmitter();
  p.stdin = {
    write: vi.fn((linha) => {
      const pedido = JSON.parse(linha);
      p.pedidos.push({ ...pedido, script: Buffer.from(pedido.script, "base64").toString("utf8") });
    }),
    end: vi.fn(),
    on: vi.fn(),
  };
  p.kill = vi.fn(() => p.emit("exit", 1));
  p.responder = (id, corpo) => p.stdout.emit("data", `${JSON.stringify({ id, ...corpo })}\n`);
  return p;
}

function sessaoComProcessos() {
  const processos = [];
  const sessao = criarSessaoDePowerShell({
    iniciar: () => {
      const p = processoFalso();
      processos.push(p);
      return p;
    },
    tempoOcioso: 1000,
    tempoDoPedido: 500,
  });
  return { sessao, processos };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("sessão de PowerShell persistente", () => {
  it("abre um processo só, casa resposta com pedido pelo id e repassa o env", async () => {
    const { sessao, processos } = sessaoComProcessos();
    const a = sessao.executar("'a'", { GO_APP: "notepad" });
    const b = sessao.executar("'b'");
    expect(processos).toHaveLength(1);
    const [pa, pb] = processos[0].pedidos;
    expect(pa).toMatchObject({ id: 1, script: "'a'", env: { GO_APP: "notepad" } });
    processos[0].responder(pb.id, { ok: true, saida: "B\r\n" });
    processos[0].responder(pa.id, { ok: true, saida: "A" });
    await expect(a).resolves.toBe("A");
    await expect(b).resolves.toBe("B\r\n");
  });

  it("resposta partida em pedaços e erro do script", async () => {
    const { sessao, processos } = sessaoComProcessos();
    const a = sessao.executar("x");
    const linha = JSON.stringify({ id: 1, ok: false, erro: "deu ruim" });
    processos[0].stdout.emit("data", linha.slice(0, 5));
    processos[0].stdout.emit("data", `${linha.slice(5)}\n`);
    const erro = await a.catch((e) => e);
    expect(erro).toBeInstanceOf(ErroDoScript);
    expect(erro.message).toBe("deu ruim");
  });

  it("pedido só com ASCII no stdin (acentos viram \\u)", () => {
    expect(jsonAscii({ t: "ção" })).toBe('{"t":"\\u00e7\\u00e3o"}');
    const { sessao, processos } = sessaoComProcessos();
    void sessao.executar("x", { GO_TEXTO: "Olá" });
    const bruto = processos[0].stdin.write.mock.calls[0][0];
    expect(/^[\x00-\x7f]*$/.test(bruto)).toBe(true);
    expect(processos[0].pedidos[0].env.GO_TEXTO).toBe("Olá");
  });

  it("queda do processo falha os pendentes e o próximo pedido reabre", async () => {
    const { sessao, processos } = sessaoComProcessos();
    const a = sessao.executar("x");
    processos[0].emit("exit", 1);
    await expect(a).rejects.toThrow(/fechou/);
    expect(sessao.ativa()).toBe(false);
    const b = sessao.executar("y");
    expect(processos).toHaveLength(2);
    processos[1].responder(1 + processos[0].pedidos.length, { ok: true, saida: "ok" });
    await expect(b).resolves.toBe("ok");
  });

  it("pedido sem resposta a tempo derruba o processo", async () => {
    const { sessao, processos } = sessaoComProcessos();
    const a = sessao.executar("x");
    vi.advanceTimersByTime(501);
    await expect(a).rejects.toThrow(/a tempo/);
    expect(processos[0].kill).toHaveBeenCalled();
    expect(sessao.ativa()).toBe(false);
  });

  it("fecha sozinho quando fica ocioso; encerrar fecha na hora", async () => {
    const { sessao, processos } = sessaoComProcessos();
    const a = sessao.executar("x");
    vi.advanceTimersByTime(450); // pedido pendente: não conta como ocioso
    processos[0].responder(1, { ok: true, saida: "" });
    await a;
    vi.advanceTimersByTime(999);
    expect(processos[0].kill).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2);
    expect(processos[0].kill).toHaveBeenCalled();
    void sessao.executar("y").catch(() => {});
    sessao.encerrar();
    expect(processos[1].stdin.end).toHaveBeenCalled();
    expect(processos[1].kill).toHaveBeenCalled();
  });

  it("o laço do PowerShell lê linhas e responde JSON", () => {
    expect(LACO_PS).toContain("[Console]::In.ReadLine()");
    expect(LACO_PS).toContain("FromBase64String");
    expect(LACO_PS).toContain("ConvertTo-Json -InputObject $goResposta -Compress");
  });
});

describe("sistema Windows", () => {
  function montar(responder) {
    const sessao = { executar: vi.fn(responder), encerrar: vi.fn() };
    const executarPowerShell = vi.fn(async () => "[]");
    const sistema = criarSistemaWindows({ executarPowerShell, sessaoDePowerShell: sessao, esperar: async () => {} });
    return { sistema, sessao, executarPowerShell };
  }

  it("consultas vão para a sessão; se o processo dela falha, cai no PowerShell novo", async () => {
    const { sistema, sessao, executarPowerShell } = montar(async () => '[{"hwnd":1,"pid":2,"app":"notepad","titulo":"B"}]');
    await expect(sistema.listarJanelas()).resolves.toHaveLength(1);
    expect(executarPowerShell).not.toHaveBeenCalled();
    sessao.executar.mockRejectedValueOnce(new Error("O PowerShell persistente fechou."));
    await expect(sistema.listarJanelas()).resolves.toEqual([]);
    expect(executarPowerShell).toHaveBeenCalledTimes(1);
    sessao.executar.mockRejectedValueOnce(new ErroDoScript("erro no script"));
    await expect(sistema.listarJanelas()).rejects.toMatchObject({ motivo: "falhou" });
    expect(executarPowerShell).toHaveBeenCalledTimes(1);
  });

  it("lerJanela monta o script de UI Automation e devolve janela e elementos", async () => {
    const elementos = [{ ref: 0, papel: "botao", nome: "Salvar", habilitado: true, retangulo: { x: 1, y: 2, largura: 3, altura: 4 } }];
    const { sistema, sessao } = montar(async () => JSON.stringify({ achou: true, janela: { hwnd: 9, pid: 7, app: "notepad", titulo: "B" }, elementos }));
    const r = await sistema.lerJanela({ app: "notepad" });
    expect(r).toEqual({ janela: { hwnd: 9, pid: 7, app: "notepad", titulo: "B" }, elementos });
    const [script, env] = sessao.executar.mock.calls[0];
    expect(env).toEqual({ GO_APP: "notepad" });
    expect(script).toContain("Add-Type -ReferencedAssemblies UIAutomationClient, UIAutomationTypes, WindowsBase");
    expect(script).toContain(`[GoUia]::Ler($j.hwnd, ${LIMITES_DA_LEITURA.profundidade}, ${LIMITES_DA_LEITURA.elementos}, ${LIMITES_DA_LEITURA.visitas})`);
    expect(script).toContain("if (-not ('GoUia' -as [type]))");
    await sistema.lerJanela();
    expect(sessao.executar.mock.calls[1][1]).toEqual({ GO_APP: "" });
  });

  it("lerJanela sem janela -> nao_encontrado; falha da sessão -> falhou", async () => {
    const { sistema, sessao } = montar(async () => '{"achou":false}');
    await expect(sistema.lerJanela({ app: "x" })).rejects.toMatchObject({ motivo: "nao_encontrado" });
    await expect(sistema.lerJanela({})).rejects.toMatchObject({ motivo: "nao_encontrado", message: "Não há janela em primeiro plano." });
    sessao.executar.mockRejectedValueOnce(new ErroDoScript("Add-Type falhou"));
    await expect(sistema.lerJanela({})).rejects.toMatchObject({ motivo: "falhou" });
  });

  it("acionar passa ref, ação e texto e traduz os erros do C#", async () => {
    const { sistema, sessao } = montar(async () => '{"ok":true,"descricao":"Preenchi «Texto»."}');
    await expect(sistema.acionar({ ref: 3, acao: "preencher", texto: "oi" })).resolves.toEqual({ ok: true, descricao: "Preenchi «Texto»." });
    expect(sessao.executar.mock.calls[0][1]).toEqual({ GO_REF: "3", GO_ACAO: "preencher", GO_TEXTO: "oi" });
    expect(sessao.executar.mock.calls[0][0]).toContain("[GoUia]::Acionar([int]$env:GO_REF, [string]$env:GO_ACAO, [string]$env:GO_TEXTO)");
    for (const motivo of ["ref_obsoleta", "sem_padrao", "falhou"]) {
      sessao.executar.mockResolvedValueOnce(JSON.stringify({ ok: false, motivo, mensagem: `m ${motivo}` }));
      await expect(sistema.acionar({ ref: 0, acao: "clicar" })).rejects.toMatchObject({ motivo, message: `m ${motivo}` });
    }
  });

  it("sem sessão, lerJanela e acionar respondem nao_suportado; encerrar fecha a sessão", async () => {
    const semSessao = criarSistemaWindows({ executarPowerShell: vi.fn(async () => "{}") });
    await expect(semSessao.lerJanela({})).rejects.toMatchObject({ motivo: "nao_suportado" });
    await expect(semSessao.acionar({ ref: 0, acao: "clicar" })).rejects.toMatchObject({ motivo: "nao_suportado" });
    expect(() => semSessao.encerrar()).not.toThrow();
    const { sistema, sessao } = montar(async () => "{}");
    sistema.encerrar();
    expect(sessao.encerrar).toHaveBeenCalled();
  });

  it("o executor real leva a sessão e só abre o processo no primeiro uso", () => {
    const spawn = vi.fn(() => processoFalso());
    const executar = criarExecutorDePowerShell(vi.fn(), { spawn });
    expect(spawn).not.toHaveBeenCalled();
    void executar.sessao.executar("'x'").catch(() => {});
    expect(spawn).toHaveBeenCalledWith("powershell.exe", expect.arrayContaining(["-NoProfile", "-EncodedCommand"]), expect.objectContaining({ windowsHide: true }));
    executar.sessao.encerrar();
  });

  it("o C# mapeia as operações para os padrões de UI Automation e não usa $", () => {
    expect(CODIGO_UIA).not.toContain("$");
    for (const trecho of ["InvokePattern", "SelectionItemPattern", "ValuePattern", "TogglePattern", "ExpandCollapsePattern", "SetFocus", '"ref_obsoleta"', '"sem_padrao"', "TreeWalker.ControlViewWalker", "IsOffscreen"]) {
      expect(CODIGO_UIA).toContain(trecho);
    }
    expect(SCRIPTS_PS.lerJanela({ profundidade: 2, elementos: 5, visitas: 9 })).toContain("[GoUia]::Ler($j.hwnd, 2, 5, 9)");
  });

  it("apps da loja: resolve o processo real pela CoreWindow; sem resolver, nunca devolve applicationframehost puro", async () => {
    // O C# acha a CoreWindow filha ou, minimizado, a de topo com o mesmo título; o PowerShell dá o nome por Linha.
    expect(CABECALHO_PS).toContain('FindWindowEx(IntPtr.Zero, cw, "Windows.UI.Core.CoreWindow", t)');
    expect(CABECALHO_PS).toContain("$n = 'applicationframehost:' + ([string]$o[2]).Trim().ToLower()");
    expect(CABECALHO_PS).not.toMatch(/@"[\s\S]*\$[\s\S]*"@/); // C# em here-string expansível: sem $
    // focar e lerJanela filtram pelo mesmo app de Linha: a liberação pelo nome real bate.
    for (const s of [SCRIPTS_PS.focar, SCRIPTS_PS.lerJanela()]) expect(s).toContain("ForEach-Object { Linha $_ } | Where-Object { $_.app -eq $alvo }");
    const calc = { hwnd: 5, pid: 30, app: "calculatorapp", titulo: "Calculadora" };
    const host = { hwnd: 6, pid: 10, app: "ApplicationFrameHost", titulo: " Configurações " };
    const { sistema, sessao } = montar(async () => JSON.stringify([calc, host]));
    expect((await sistema.listarJanelas()).map((j) => j.app)).toEqual(["calculatorapp", "applicationframehost:configurações"]);
    sessao.executar.mockResolvedValue(JSON.stringify(host));
    await expect(sistema.appEmPrimeiroPlano()).resolves.toMatchObject({ hwnd: 6, app: "applicationframehost:configurações" });
    await expect(sistema.appNoPonto(1, 2)).resolves.toMatchObject({ app: "applicationframehost:configurações" });
    sessao.executar.mockResolvedValue(JSON.stringify({ achou: true, janela: host, elementos: [] }));
    await expect(sistema.lerJanela({})).resolves.toMatchObject({ janela: { app: "applicationframehost:configurações" } });
    sessao.executar.mockResolvedValue(JSON.stringify({ achou: true, ok: true, pid: 30 }));
    await expect(sistema.focarApp("calculatorapp")).resolves.toEqual({ pid: 30, ok: true });
    expect(sessao.executar.mock.calls.at(-1)[1]).toEqual({ GO_APP: "calculatorapp" });
  });

  it("Invoke com exceção vira sem_padrao (reserva do clique físico); esgotado vira sucesso honesto", () => {
    expect(CODIGO_UIA).toContain('if (falha != null) return Erro("sem_padrao"');
    expect(CODIGO_UIA).toContain("if (falha is ElementNotAvailableException || falha is ElementNotEnabledException) throw falha;");
    expect(CODIGO_UIA).toContain('if (!t.Join(3000)) return Ok("Acionei " + alvo + "; o app ainda não respondeu');
    expect(CODIGO_UIA).not.toContain("t.Join(3000) && falha != null");
  });

  it("telaBloqueada: pela sessão; sem sessão ou com falha, não bloqueia", async () => {
    const { sistema, sessao } = montar(async () => "true\r\n");
    await expect(sistema.telaBloqueada()).resolves.toBe(true);
    expect(sessao.executar.mock.calls[0][0]).toContain("[GoW]::Bloqueada()");
    expect(CABECALHO_PS).toContain("OpenInputDesktop(0, false, 0x0100)");
    expect(CABECALHO_PS).toContain('nome.Equals("LockApp", StringComparison.OrdinalIgnoreCase) || nome.Equals("LogonUI"');
    sessao.executar.mockResolvedValueOnce("false");
    await expect(sistema.telaBloqueada()).resolves.toBe(false);
    sessao.executar.mockRejectedValueOnce(new Error("caiu"));
    await expect(sistema.telaBloqueada()).resolves.toBe(false);
    await expect(criarSistemaWindows({ executarPowerShell: vi.fn() }).telaBloqueada()).resolves.toBe(false);
  });
});
