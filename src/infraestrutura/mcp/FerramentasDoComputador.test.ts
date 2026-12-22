import { describe, expect, it } from "vitest";
import { z } from "zod";

import { ComandoDoComputador, ControleDoComputador, ResultadoDoComputador } from "../../computador/ComandoDoComputador";
import { ferramentasDoComputadorNoClaudeCode } from "../claudecode/ArgumentosDoClaudeCode";
import { FERRAMENTAS_DO_APP_NO_TURNO } from "../motores/ApoioDosMotores";
import {
  MENSAGEM_DO_PROPRIO_APP,
  MENSAGEM_SEM_LEITURA,
  NOMES_DAS_FERRAMENTAS_DO_COMPUTADOR,
  criarGrupoDeFerramentasDoComputador,
  mensagemDeAppNaoLiberado,
} from "./FerramentasDoComputador";
import { ContextoDaFerramenta } from "./GrupoDeFerramentasMcp";

const CONTEXTO: ContextoDaFerramenta = { orquestradorId: "orq-1", sinal: new AbortController().signal };

function montar(appAtual: string, liberados: string[]): {
  executadas: ComandoDoComputador[];
  ferramenta: (nome: string) => ReturnType<typeof criarGrupoDeFerramentasDoComputador>["ferramentas"][number];
} {
  const executadas: ComandoDoComputador[] = [];
  const controle: ControleDoComputador = {
    executar: async (_id, comando): Promise<ResultadoDoComputador> => {
      executadas.push(comando);
      if (comando.acao === "appNoPonto" || comando.acao === "appEmPrimeiroPlano") return { app: appAtual, titulo: "T" };
      if (comando.acao === "capturar") return { imagemPngBase64: "AAAA", largura: 1280, altura: 720, app: appAtual, titulo: "Janela" };
      if (comando.acao === "listarJanelas") return { janelas: [{ app: "chrome", titulo: "Pagina" }] };
      if (comando.acao === "gravar") return { caminho: "C:\\v.mp4" };
      return {};
    },
  };
  const grupo = criarGrupoDeFerramentasDoComputador({ controle, aplicativoPermitido: (_id, app) => liberados.includes(app) });
  return {
    executadas,
    ferramenta: (nome) => {
      const achada = grupo.ferramentas.find((f) => f.nome === nome);
      if (achada === undefined) throw new Error(`sem ${nome}`);
      return achada;
    },
  };
}

describe("ferramentas do computador", () => {
  it("expõe as catorze ferramentas com os nomes fixos", () => {
    expect([...NOMES_DAS_FERRAMENTAS_DO_COMPUTADOR].sort()).toEqual(
      [
        "computador_ler_janela",
        "computador_acionar",
        "computador_sequencia",
        "computador_capturar_tela",
        "computador_clicar",
        "computador_mover",
        "computador_arrastar",
        "computador_rolar",
        "computador_digitar",
        "computador_tecla",
        "computador_listar_janelas",
        "computador_focar_app",
        "computador_abrir_app",
        "computador_gravar_tela",
      ].sort(),
    );
  });

  it("valida os argumentos com zod", () => {
    const { ferramenta } = montar("chrome", []);
    const clicar = z.object(ferramenta("computador_clicar").entrada);
    expect(clicar.safeParse({ x: 10, y: 20 }).success).toBe(true);
    expect(clicar.safeParse({ x: 10 }).success).toBe(false);
    expect(clicar.safeParse({ x: 1, y: 2, cliques: 3 }).success).toBe(false);
    expect(clicar.safeParse({ x: 1, y: 2, botao: "outro" }).success).toBe(false);
    expect(z.object(ferramenta("computador_rolar").entrada).safeParse({ x: 1, y: 2, direcao: "cima" }).success).toBe(false);
    expect(z.object(ferramenta("computador_gravar_tela").entrada).safeParse({ operacao: "pausar" }).success).toBe(false);
  });

  it("bloqueia o clique quando o app no ponto não está liberado, sem executar", async () => {
    const { ferramenta, executadas } = montar("notepad", ["chrome"]);
    const resultado = await ferramenta("computador_clicar").executar({ x: 5, y: 6 }, CONTEXTO);
    expect(resultado.erro).toBe(true);
    expect(resultado.conteudo[0]).toEqual({ tipo: "texto", texto: mensagemDeAppNaoLiberado("notepad") });
    expect(mensagemDeAppNaoLiberado("notepad")).toBe(
      'O aplicativo "notepad" não está liberado. Peça ao usuário com o bloco permissao-do-app {"aplicativo":"notepad","motivo":"..."} e encerre a resposta.',
    );
    expect(executadas.map((c) => c.acao)).toEqual(["appNoPonto"]);
  });

  it("clica quando o app está liberado", async () => {
    const { ferramenta, executadas } = montar("chrome", ["chrome"]);
    const resultado = await ferramenta("computador_clicar").executar({ x: 5, y: 6, cliques: 2 }, CONTEXTO);
    expect(resultado.erro).toBeUndefined();
    expect(executadas).toEqual([
      { acao: "appNoPonto", x: 5, y: 6 },
      { acao: "clicar", x: 5, y: 6, cliques: 2 },
    ]);
  });

  it("arrastar consulta o ponto de partida; digitar e tecla consultam o primeiro plano", async () => {
    const a = montar("chrome", ["chrome"]);
    await a.ferramenta("computador_arrastar").executar({ de_x: 1, de_y: 2, para_x: 3, para_y: 4 }, CONTEXTO);
    expect(a.executadas[0]).toEqual({ acao: "appNoPonto", x: 1, y: 2 });
    expect(a.executadas[1]).toEqual({ acao: "arrastar", de: { x: 1, y: 2 }, para: { x: 3, y: 4 } });

    const b = montar("code", []);
    const digitar = await b.ferramenta("computador_digitar").executar({ texto: "oi" }, CONTEXTO);
    const tecla = await b.ferramenta("computador_tecla").executar({ combinacao: "Ctrl+A" }, CONTEXTO);
    expect(digitar.erro && tecla.erro).toBe(true);
    expect(b.executadas.map((c) => c.acao)).toEqual(["appEmPrimeiroPlano", "appEmPrimeiroPlano"]);
  });

  it("focar_app confere o próprio app pedido", async () => {
    const bloqueado = montar("chrome", ["chrome"]);
    const negado = await bloqueado.ferramenta("computador_focar_app").executar({ app: "Notepad.exe" }, CONTEXTO);
    expect(negado.erro).toBe(true);
    expect(negado.conteudo[0]).toEqual({ tipo: "texto", texto: mensagemDeAppNaoLiberado("notepad") });
    expect(bloqueado.executadas).toEqual([]);

    const liberado = montar("chrome", ["chrome"]);
    const feito = await liberado.ferramenta("computador_focar_app").executar({ app: "Chrome" }, CONTEXTO);
    expect(feito.erro).toBeUndefined();
    expect(liberado.executadas).toEqual([{ acao: "focarApp", app: "chrome" }]);
  });

  it("com o próprio app na frente devolve a mensagem nova, sem pedir liberação", async () => {
    for (const nome of ["Go Subagents", "go-subagents", "gosubagents", "Electron.exe", "orquestrador-agentes-app"]) {
      const { ferramenta, executadas } = montar(nome, []);
      const clicar = await ferramenta("computador_clicar").executar({ x: 1, y: 2 }, CONTEXTO);
      const digitar = await ferramenta("computador_digitar").executar({ texto: "a" }, CONTEXTO);
      for (const r of [clicar, digitar]) {
        expect(r.erro).toBe(true);
        expect(r.conteudo[0]).toEqual({ tipo: "texto", texto: MENSAGEM_DO_PROPRIO_APP });
      }
      expect(executadas.map((c) => c.acao)).toEqual(["appNoPonto", "appEmPrimeiroPlano"]);
    }
    expect(MENSAGEM_DO_PROPRIO_APP).toBe(
      "A janela do Go subagents está na frente. Traga o aplicativo alvo com computador_focar_app ou abra-o com computador_abrir_app e tente de novo.",
    );
  });

  it("ler_janela, focar_app, abrir_app e sequência pedindo o próprio app recusam sem pedir liberação", async () => {
    for (const nome of ["Go Subagents.exe", "go subagents", " GO SUBAGENTS ", "electron", "orquestrador-agentes-app.exe"]) {
      const { ferramenta, executadas } = montar("chrome", [nome]);
      const resultados = [
        await ferramenta("computador_ler_janela").executar({ app: nome }, CONTEXTO),
        await ferramenta("computador_focar_app").executar({ app: nome }, CONTEXTO),
        await ferramenta("computador_abrir_app").executar({ app: nome }, CONTEXTO),
        await ferramenta("computador_sequencia").executar({ passos: [{ acao: "focar_app", app: nome }, { acao: "tecla", combinacao: "Enter" }] }, CONTEXTO),
      ];
      for (const r of resultados) {
        expect(r.erro).toBe(true);
        expect(r.conteudo[0]).toEqual({ tipo: "texto", texto: MENSAGEM_DO_PROPRIO_APP });
      }
      expect(executadas).toEqual([]);
    }
  });

  it("abrir_app é bloqueado sem liberação e executado com liberação", async () => {
    const bloqueado = montar("chrome", []);
    const negado = await bloqueado.ferramenta("computador_abrir_app").executar({ app: "Notepad.exe" }, CONTEXTO);
    expect(negado.erro).toBe(true);
    expect(negado.conteudo[0]).toEqual({ tipo: "texto", texto: mensagemDeAppNaoLiberado("notepad") });
    expect(bloqueado.executadas).toEqual([]);

    const liberado = montar("chrome", ["notepad"]);
    const feito = await liberado.ferramenta("computador_abrir_app").executar({ app: "Notepad" }, CONTEXTO);
    expect(feito.erro).toBeUndefined();
    expect(liberado.executadas).toEqual([{ acao: "abrirApp", app: "notepad" }]);
  });

  it("listar janelas e capturar explicam o nome do app para liberação", async () => {
    const { ferramenta } = montar("notepad", []);
    const lista = (await ferramenta("computador_listar_janelas").executar({}, CONTEXTO)).conteudo[0];
    const captura = (await ferramenta("computador_capturar_tela").executar({}, CONTEXTO)).conteudo[0];
    for (const c of [lista, captura]) {
      expect(c?.tipo === "texto" && c.texto).toContain("campo app");
      expect(c?.tipo === "texto" && c.texto).toContain("janela com abas");
    }
    expect(captura?.tipo === "texto" && captura.texto).toContain("Em primeiro plano: notepad");
  });

  it("capturar, listar e gravar não exigem app liberado", async () => {
    const { ferramenta, executadas } = montar("qualquer", []);
    await ferramenta("computador_listar_janelas").executar({}, CONTEXTO);
    const parada = await ferramenta("computador_gravar_tela").executar({ operacao: "parar" }, CONTEXTO);
    expect(parada.conteudo[0]).toEqual({ tipo: "texto", texto: "Gravação salva em: C:\\v.mp4" });
    expect(executadas.map((c) => c.acao)).toEqual(["listarJanelas", "gravar"]);
  });

  it("devolve a captura como conteúdo de imagem, com o app e o tamanho no texto", async () => {
    const { ferramenta } = montar("chrome", []);
    const resultado = await ferramenta("computador_capturar_tela").executar({}, CONTEXTO);
    expect(resultado.conteudo[1]).toEqual({ tipo: "imagem", base64: "AAAA", tipoDeMidia: "image/png" });
    const texto = resultado.conteudo[0];
    expect(texto?.tipo === "texto" && texto.texto).toContain("chrome");
    expect(texto?.tipo === "texto" && texto.texto).toContain("1280x720");
  });
});

describe("leitura da janela, acionar e sequência", () => {
  const LEITURA = {
    janela: { app: "notepad", titulo: "Sem título - Bloco de notas" },
    elementos: [
      { ref: 0, papel: "documento", nome: "Editor de texto", valor: "oi", habilitado: true, centro: { x: 400, y: 300 } },
      { ref: 1, papel: "botao", nome: "Salvar", habilitado: false, centro: { x: 10, y: 20 } },
    ],
  };

  function montarLeitura(liberados: string[], appNoPonto = "notepad", janelaLida = "notepad") {
    const executadas: ComandoDoComputador[] = [];
    const controle: ControleDoComputador = {
      executar: async (_id, comando): Promise<ResultadoDoComputador> => {
        executadas.push(comando);
        if (comando.acao === "appNoPonto" || comando.acao === "appEmPrimeiroPlano") return { app: appNoPonto, titulo: "" };
        if (comando.acao === "lerJanela") return { ...LEITURA, janela: { ...LEITURA.janela, app: janelaLida } };
        if (comando.acao === "acionar") return { ok: true, descricao: "Preenchi «Editor de texto»." };
        if (comando.acao === "sequencia") return { executados: comando.passos.length, total: comando.passos.length };
        return {};
      },
    };
    const grupo = criarGrupoDeFerramentasDoComputador({ controle, aplicativoPermitido: (_id, app) => liberados.includes(app) });
    const ferramenta = (nome: string) => grupo.ferramentas.find((f) => f.nome === nome)!;
    const textoDe = (r: { conteudo: readonly { tipo: string; texto?: string }[] }): string => r.conteudo.map((c) => c.texto ?? "").join("");
    return { executadas, ferramenta, textoDe };
  }

  it("ler_janela devolve texto compacto, sem imagem, e não consulta o app antes quando não há app pedido", async () => {
    const { ferramenta, executadas, textoDe } = montarLeitura(["notepad"]);
    const r = await ferramenta("computador_ler_janela").executar({}, CONTEXTO);
    expect(r.erro).toBeUndefined();
    expect(r.conteudo.every((c) => c.tipo === "texto")).toBe(true);
    const saida = textoDe(r);
    expect(saida).toContain('Janela: notepad - "Sem título - Bloco de notas".');
    expect(saida).toContain("[0] documento «Editor de texto» = oi @400,300");
    expect(saida).toContain("[1] botao «Salvar» (desabilitado) @10,20");
    expect(executadas).toEqual([{ acao: "lerJanela" }]);
    await ferramenta("computador_ler_janela").executar({ app: "Notepad.exe" }, CONTEXTO);
    expect(executadas[1]).toEqual({ acao: "lerJanela", app: "notepad" });
  });

  it("ler_janela recusa app pedido ou janela lida que não estejam liberados", async () => {
    const pedido = montarLeitura([]);
    const r1 = await pedido.ferramenta("computador_ler_janela").executar({ app: "notepad" }, CONTEXTO);
    expect(pedido.textoDe(r1)).toBe(mensagemDeAppNaoLiberado("notepad"));
    expect(pedido.executadas).toEqual([]);
    const lida = montarLeitura(["notepad"], "notepad", "regedit");
    const r2 = await lida.ferramenta("computador_ler_janela").executar({}, CONTEXTO);
    expect(lida.textoDe(r2)).toBe(mensagemDeAppNaoLiberado("regedit"));
    expect(r2.conteudo).toHaveLength(1);
    // sem leitura válida, acionar não vai ao Electron
    const r3 = await lida.ferramenta("computador_acionar").executar({ ref: 0, operacao: "clicar" }, CONTEXTO);
    expect(lida.textoDe(r3)).toBe(MENSAGEM_SEM_LEITURA);
    expect(lida.executadas.map((c) => c.acao)).toEqual(["lerJanela"]);
  });

  it("acionar exige leitura antes, valida e repassa ref, operação e texto", async () => {
    const { ferramenta, executadas, textoDe } = montarLeitura(["notepad"]);
    const acionar = ferramenta("computador_acionar");
    expect(z.object(acionar.entrada).safeParse({ ref: 1, operacao: "apagar" }).success).toBe(false);
    expect(z.object(acionar.entrada).safeParse({ ref: -1, operacao: "clicar" }).success).toBe(false);
    const sem = await acionar.executar({ ref: 0, operacao: "clicar" }, CONTEXTO);
    expect(sem.erro).toBe(true);
    expect(textoDe(sem)).toBe(MENSAGEM_SEM_LEITURA);
    await ferramenta("computador_ler_janela").executar({}, CONTEXTO);
    const r = await acionar.executar({ ref: 0, operacao: "preencher", texto: "olá" }, CONTEXTO);
    expect(r.erro).toBeUndefined();
    expect(textoDe(r)).toContain("Preenchi «Editor de texto».");
    expect(executadas.at(-1)).toEqual({ acao: "acionar", ref: 0, operacao: "preencher", texto: "olá" });
    // a leitura é por Orquestrador
    const outro = await acionar.executar({ ref: 0, operacao: "clicar" }, { ...CONTEXTO, orquestradorId: "orq-2" });
    expect(textoDe(outro)).toBe(MENSAGEM_SEM_LEITURA);
  });

  it("sequencia converte os passos no formato das ferramentas individuais", async () => {
    const { ferramenta, executadas, textoDe } = montarLeitura(["notepad"]);
    await ferramenta("computador_ler_janela").executar({}, CONTEXTO);
    const passos = [
      { acao: "focar_app", app: "Notepad" },
      { acao: "acionar", ref: 0, operacao: "preencher", texto: "oi" },
      { acao: "tecla", combinacao: "Ctrl+S" },
      { acao: "arrastar", de_x: 1, de_y: 2, para_x: 3, para_y: 4 },
    ];
    expect(z.object(ferramenta("computador_sequencia").entrada).safeParse({ passos }).success).toBe(true);
    const r = await ferramenta("computador_sequencia").executar({ passos }, CONTEXTO);
    expect(textoDe(r)).toContain("Sequência feita: 4 de 4 passos.");
    expect(executadas.at(-1)).toEqual({
      acao: "sequencia",
      passos: [
        { acao: "focarApp", app: "notepad" },
        { acao: "acionar", ref: 0, operacao: "preencher", texto: "oi" },
        { acao: "tecla", combinacao: "Ctrl+S" },
        { acao: "arrastar", de: { x: 1, y: 2 }, para: { x: 3, y: 4 } },
      ],
    });
    // tecla depois de focar_app usa o app focado (sem perguntar o primeiro plano); arrastar pergunta o ponto
    expect(executadas.map((c) => c.acao)).toEqual(["lerJanela", "appNoPonto", "sequencia"]);
  });

  it("sequencia: valida o esquema e confere todos os apps antes de começar", async () => {
    const { ferramenta, executadas, textoDe } = montarLeitura(["notepad"], "regedit");
    const esquema = z.object(ferramenta("computador_sequencia").entrada);
    expect(esquema.safeParse({ passos: [] }).success).toBe(false);
    expect(esquema.safeParse({ passos: [{ acao: "capturar" }] }).success).toBe(false);
    expect(esquema.safeParse({ passos: [{ acao: "clicar", x: 1 }] }).success).toBe(false);
    expect(esquema.safeParse({ passos: Array(21).fill({ acao: "tecla", combinacao: "a" }) }).success).toBe(false);
    const r = await ferramenta("computador_sequencia").executar(
      { passos: [{ acao: "focar_app", app: "notepad" }, { acao: "clicar", x: 5, y: 5 }] },
      CONTEXTO,
    );
    expect(textoDe(r)).toBe(mensagemDeAppNaoLiberado("regedit"));
    expect(executadas.map((c) => c.acao)).toEqual(["appNoPonto"]);
  });

  it("sequencia que parou devolve erro com o passo e quantos foram feitos", async () => {
    const controle: ControleDoComputador = {
      executar: async (_id, comando): Promise<ResultadoDoComputador> =>
        comando.acao === "appEmPrimeiroPlano"
          ? { app: "notepad" }
          : { executados: 1, total: 2, erro: { passo: 2, motivo: "falhou", mensagem: "Não consegui." } },
    };
    const grupo = criarGrupoDeFerramentasDoComputador({ controle, aplicativoPermitido: () => true });
    const sequencia = grupo.ferramentas.find((f) => f.nome === "computador_sequencia")!;
    const r = await sequencia.executar({ passos: [{ acao: "digitar", texto: "a" }, { acao: "tecla", combinacao: "Enter" }] }, CONTEXTO);
    expect(r.erro).toBe(true);
    expect(r.conteudo[0]).toMatchObject({ texto: expect.stringContaining("parou no passo 2 de 2 (1 feitos): Não consegui.") });
  });
});

describe("liberação do grupo computador", () => {
  const pedido = (motor: string, permite: boolean): Parameters<typeof FERRAMENTAS_DO_APP_NO_TURNO>[0] =>
    ({
      motor,
      orquestradorId: "orq-1",
      modo: "execucao",
      subagentesProntos: [],
      configuracao: {
        permiteComputador: () => permite,
        permiteNavegador: () => false,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any;

  it.each(["claude-code", "codex", "copilot", "antigravity"])("respeita motor, opção e Windows no %s", (motor) => {
    const ligado = FERRAMENTAS_DO_APP_NO_TURNO(pedido(motor, true))["computador"];
    expect(ligado === true).toBe(process.platform === "win32" && ["claude-code", "codex"].includes(motor));
    expect(FERRAMENTAS_DO_APP_NO_TURNO(pedido(motor, false))["computador"]).not.toBe(true);
  });

  it("libera os nomes mcp__orquestrador__computador_* só com o grupo ligado", () => {
    expect(ferramentasDoComputadorNoClaudeCode({ computador: true })).toContain("mcp__orquestrador__computador_clicar");
    expect(ferramentasDoComputadorNoClaudeCode({ computador: false })).toEqual([]);
  });
});
