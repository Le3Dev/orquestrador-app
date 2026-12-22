"use strict";

import { describe, expect, it, vi } from "vitest";

const { criarSistemaMac, SCRIPT_JXA } = require("./sistemaMac");
const { criarSistemaDoComputador } = require("./sistemaDoComputador");

/**
 * execFile falso: `respostas(dados)` devolve o objeto que o JXA devolveria
 * (ou um Error para simular falha do osascript). Guarda as chamadas.
 */
function montar({ respostas = () => ({}), abrir = () => null, escala = 2, permissoes = {} } = {}) {
  const chamadas = [];
  const execFile = vi.fn((arquivo, args, _opcoes, cb) => {
    if (arquivo === "/usr/bin/open") {
      chamadas.push({ arquivo, args });
      const erro = abrir(args);
      setImmediate(() => cb(erro, "", ""));
      return;
    }
    const dados = JSON.parse(args[4]);
    chamadas.push({ arquivo, args, dados });
    const r = respostas(dados);
    setImmediate(() => (r instanceof Error ? cb(r, "", r.saidaDeErro ?? "") : cb(null, JSON.stringify(r), "")));
  });
  const systemPreferences = {
    isTrustedAccessibilityClient: vi.fn(() => permissoes.acessibilidade ?? true),
    getMediaAccessStatus: vi.fn(() => permissoes.tela ?? "granted"),
  };
  const shell = { openExternal: vi.fn(async () => {}) };
  const screen = { getPrimaryDisplay: () => ({ scaleFactor: escala }) };
  const registrar = vi.fn();
  const sistema = criarSistemaMac({ execFile, systemPreferences, shell, screen, registrar, esperar: async () => {}, nomesDoApp: ["go subagents"], pidDoApp: 999 });
  return { sistema, chamadas, execFile, systemPreferences, shell, registrar };
}

const esperarMicrotarefas = () => new Promise((r) => setImmediate(r));

describe("sistemaMac", () => {
  it("identidade, atalho de parada e a fábrica escolhe o Mac", () => {
    const { sistema } = montar();
    expect([sistema.nome, sistema.disponivel, sistema.atalhoDeParada, sistema.textoDoAtalho]).toEqual(["mac", true, "Control+Alt+Escape", "Ctrl+Option+Esc"]);
    expect(criarSistemaDoComputador({ plataforma: "darwin", execFile: vi.fn() }).nome).toBe("mac");
  });

  it("o script é fixo e válido; os dados vão num argumento JSON separado (sem injeção)", async () => {
    expect(() => new Function(SCRIPT_JXA)).not.toThrow();
    const malicioso = `x'); doShellScript("rm -rf ~"); ('`;
    const { sistema, chamadas } = montar({ respostas: () => ({ achou: false }) });
    await expect(sistema.focarApp(malicioso)).rejects.toMatchObject({ motivo: "nao_encontrado" });
    const [c] = chamadas;
    expect(c.arquivo).toBe("/usr/bin/osascript");
    expect(c.args.slice(0, 3)).toEqual(["-l", "JavaScript", "-e"]);
    expect(c.args[3]).toBe(SCRIPT_JXA);
    expect(c.args[3]).not.toContain("rm -rf");
    expect(c.dados).toEqual({ op: "focar", app: malicioso.toLowerCase() });
  });

  it("appEmPrimeiroPlano e listarJanelas devolvem o que o JXA lê", async () => {
    const { sistema } = montar({
      respostas: (d) =>
        d.op === "frente"
          ? { pid: 10, app: "safari", titulo: "Início" }
          : [
              { pid: 10, app: "safari", titulo: "Início" },
              { pid: 11, app: "notas", titulo: "Notas" },
            ],
    });
    await expect(sistema.appEmPrimeiroPlano()).resolves.toEqual({ pid: 10, app: "safari", titulo: "Início" });
    await expect(sistema.listarJanelas()).resolves.toHaveLength(2);
  });

  it("appNoPonto converte pixels físicos em pontos e ignora as janelas do próprio app", async () => {
    const { sistema, chamadas } = montar({ escala: 2, respostas: () => ({ pid: 10, app: "safari", titulo: "Início" }) });
    await expect(sistema.appNoPonto(400, 300)).resolves.toEqual({ pid: 10, app: "safari", titulo: "Início" });
    expect(chamadas[0].dados).toEqual({ op: "ponto", x: 200, y: 150, ignorarPid: 999 });
  });

  it("focarApp: tira o .app, devolve pid e ok; sem janela lança nao_encontrado", async () => {
    const { sistema, chamadas } = montar({ respostas: (d) => (d.app === "safari" ? { achou: true, ok: true, pid: 10 } : { achou: false }) });
    await expect(sistema.focarApp("Safari.app")).resolves.toEqual({ pid: 10, ok: true });
    expect(chamadas[0].dados.app).toBe("safari");
    await expect(sistema.focarApp("nada")).rejects.toMatchObject({ motivo: "nao_encontrado" });
  });

  it("abrirApp: open -g -a sem shell e espera a janela nova", async () => {
    let vezes = 0;
    const { sistema, chamadas } = montar({
      respostas: () => {
        vezes++;
        return vezes < 3 ? [{ pid: 1, app: "finder", titulo: "Mesa" }] : [{ pid: 1, app: "finder", titulo: "Mesa" }, { pid: 20, app: "textedit", titulo: "Sem título" }];
      },
    });
    await expect(sistema.abrirApp("TextEdit")).resolves.toEqual({ pid: 20, app: "textedit", titulo: "Sem título" });
    expect(chamadas.find((c) => c.arquivo === "/usr/bin/open").args).toEqual(["-g", "-a", "textedit"]);
  });

  it("abrirApp: app inexistente lança nao_encontrado", async () => {
    const { sistema } = montar({ respostas: () => [], abrir: () => new Error("Unable to find application named 'xyz'") });
    await expect(sistema.abrirApp("xyz")).rejects.toMatchObject({ motivo: "nao_encontrado" });
  });

  const leitura = {
    janela: { pid: 10, app: "safari", titulo: "Início" },
    elementos: [
      { caminho: [0, 1], role: "AXButton", subrole: "", nome: "OK", habilitado: true, x: 10, y: 20, largura: 50, altura: 25 },
      { caminho: [0, 2], role: "AXTextField", subrole: "", nome: "Busca", valor: "abc", habilitado: true, x: 100.5, y: 20, largura: 200, altura: 22 },
      { caminho: [0, 3], role: "AXRadioButton", subrole: "AXTabButton", nome: "Aba", habilitado: false, x: 0, y: 0, largura: 0, altura: 0 },
      { caminho: [1], role: "AXCheckBox", subrole: "", nome: "Lembrar", valor: 0, habilitado: false, x: 5, y: 60, largura: 16, altura: 16 },
    ],
  };

  it("lerJanela: converte pontos em pixels físicos, mapeia papéis e descarta elementos sem tamanho", async () => {
    const { sistema, chamadas } = montar({ escala: 2, respostas: () => leitura });
    const r = await sistema.lerJanela({ app: "Safari" });
    expect(chamadas[0].dados).toMatchObject({ op: "ler", app: "safari", profundidade: 12, limite: 300 });
    expect(r.janela).toEqual({ pid: 10, app: "safari", titulo: "Início" });
    expect(r.elementos).toEqual([
      { ref: 0, papel: "botao", nome: "OK", habilitado: true, retangulo: { x: 20, y: 40, largura: 100, altura: 50 } },
      { ref: 1, papel: "campo", nome: "Busca", valor: "abc", habilitado: true, retangulo: { x: 201, y: 40, largura: 400, altura: 44 } },
      { ref: 2, papel: "caixa_de_selecao", nome: "Lembrar", valor: "0", habilitado: false, retangulo: { x: 10, y: 120, largura: 32, altura: 32 } },
    ]);
  });

  it("lerJanela: sem app/sem janela lança nao_encontrado", async () => {
    const { sistema } = montar({ respostas: (d) => (d.app ? { erro: "nao_encontrado" } : { erro: "sem_janela", app: "finder" }) });
    await expect(sistema.lerJanela({ app: "x" })).rejects.toMatchObject({ motivo: "nao_encontrado" });
    await expect(sistema.lerJanela({})).rejects.toMatchObject({ motivo: "nao_encontrado", message: expect.stringContaining("finder") });
  });

  it("acionar: manda o caminho do elemento lido, valida a ação e trata ref obsoleta", async () => {
    let obsoleto = false;
    const { sistema, chamadas } = montar({ respostas: (d) => (d.op === "ler" ? leitura : obsoleto ? { erro: "obsoleto" } : { ok: true }) });
    await expect(sistema.acionar({ ref: 0, acao: "clicar" })).rejects.toMatchObject({ motivo: "nao_encontrado" });
    await sistema.lerJanela({});
    await expect(sistema.acionar({ ref: 0, acao: "clicar" })).resolves.toEqual({ ok: true, descricao: 'Cliquei em botao "OK".' });
    expect(chamadas.at(-1).dados).toEqual({ op: "acionar", pid: 10, titulo: "Início", caminho: [0, 1], role: "AXButton", nome: "OK", acao: "clicar" });
    await expect(sistema.acionar({ ref: 1, acao: "preencher", texto: `"; rm -rf ~` })).resolves.toMatchObject({ ok: true });
    expect(chamadas.at(-1).dados).toMatchObject({ acao: "preencher", texto: `"; rm -rf ~` });
    await expect(sistema.acionar({ ref: 1, acao: "preencher" })).rejects.toMatchObject({ motivo: "comando_invalido" });
    await expect(sistema.acionar({ ref: 1, acao: "voar" })).rejects.toMatchObject({ motivo: "comando_invalido" });
    await expect(sistema.acionar({ ref: 9, acao: "clicar" })).rejects.toMatchObject({ motivo: "nao_encontrado" });
    obsoleto = true;
    await expect(sistema.acionar({ ref: 2, acao: "alternar" })).rejects.toMatchObject({ motivo: "nao_encontrado", message: expect.stringContaining("lerJanela") });
  });

  it("erros do osascript: Automação negada vira sem_permissao e abre o painel uma vez; tempo esgotado e saída estranha viram falhou", async () => {
    const negado = Object.assign(new Error("Command failed"), { saidaDeErro: "execution error: Not authorized to send Apple events to System Events. (-1743)" });
    const { sistema, shell } = montar({ respostas: () => negado });
    await expect(sistema.listarJanelas()).rejects.toMatchObject({ motivo: "sem_permissao" });
    await expect(sistema.listarJanelas()).rejects.toMatchObject({ motivo: "sem_permissao" });
    await esperarMicrotarefas();
    expect(shell.openExternal).toHaveBeenCalledTimes(1);
    expect(shell.openExternal).toHaveBeenCalledWith(expect.stringContaining("Privacy_Automation"));

    const { sistema: s2 } = montar({ respostas: () => Object.assign(new Error("timeout"), { killed: true }) });
    await expect(s2.appEmPrimeiroPlano()).rejects.toMatchObject({ motivo: "falhou", message: expect.stringContaining("demorou") });
    const { sistema: s3 } = montar({ respostas: () => ({ erro: "falhou", mensagem: "System Events got an error: osascript is not allowed assistive access.", numero: -25211 }) });
    await expect(s3.lerJanela({})).rejects.toMatchObject({ motivo: "sem_permissao", message: expect.stringContaining("Acessibilidade") });
  });

  describe("verificarPermissoes", () => {
    it("tudo liberado: ok sem pedir nada", async () => {
      const { sistema, systemPreferences, shell } = montar();
      await expect(sistema.verificarPermissoes()).resolves.toEqual({ ok: true, faltando: [] });
      expect(systemPreferences.isTrustedAccessibilityClient).toHaveBeenCalledWith(false);
      expect(systemPreferences.getMediaAccessStatus).toHaveBeenCalledWith("screen");
      expect(shell.openExternal).not.toHaveBeenCalled();
    });

    it("faltando: pede a Acessibilidade uma vez e abre um painel por tentativa", async () => {
      const { sistema, systemPreferences, shell } = montar({ permissoes: { acessibilidade: false, tela: "denied" } });
      const r = await sistema.verificarPermissoes();
      expect(r).toMatchObject({ ok: false, faltando: ["Acessibilidade", "Gravação da Tela"] });
      expect(r.mensagem).toMatch(/Ajustes do Sistema.*abra o app de novo/);
      await esperarMicrotarefas();
      expect(systemPreferences.isTrustedAccessibilityClient).toHaveBeenCalledWith(true);
      expect(shell.openExternal).toHaveBeenLastCalledWith(expect.stringContaining("Privacy_Accessibility"));

      await sistema.verificarPermissoes();
      await esperarMicrotarefas();
      expect(systemPreferences.isTrustedAccessibilityClient.mock.calls.filter((c) => c[0] === true)).toHaveLength(1);
      expect(shell.openExternal).toHaveBeenLastCalledWith(expect.stringContaining("Privacy_ScreenCapture"));

      await sistema.verificarPermissoes();
      await esperarMicrotarefas();
      expect(shell.openExternal).toHaveBeenCalledTimes(2);
    });
  });
});
