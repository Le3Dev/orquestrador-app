import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { ComandoDoComputador, ControleDoComputador, ErroDoComputador, ResultadoDoComputador } from "../../computador/ComandoDoComputador";
import { ferramentasDoComputadorNoClaudeCode } from "../claudecode/ArgumentosDoClaudeCode";
import { FERRAMENTAS_DO_APP_NO_TURNO } from "../motores/ApoioDosMotores";
import {
  MENSAGEM_DO_PROPRIO_APP,
  NOMES_DAS_FERRAMENTAS_DO_COMPUTADOR,
  criarGrupoDeFerramentasDoComputador,
  mensagemDeAppNaoLiberado,
  mensagemDeSemPermissao,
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
  it("expõe as onze ferramentas com os nomes fixos", () => {
    expect([...NOMES_DAS_FERRAMENTAS_DO_COMPUTADOR].sort()).toEqual(
      [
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

  it("focar e abrir o próprio app não pedem liberação (nomes do Windows e do Mac)", async () => {
    for (const nome of ["go subagents", "Go subagents", "Go subagents.app", "electron.exe", "gosubagents"]) {
      const { ferramenta, executadas } = montar("chrome", []);
      const focar = await ferramenta("computador_focar_app").executar({ app: nome }, CONTEXTO);
      const abrir = await ferramenta("computador_abrir_app").executar({ app: nome }, CONTEXTO);
      expect(focar.erro).toBeUndefined();
      expect(abrir.erro).toBeUndefined();
      expect(executadas.map((c) => c.acao)).toEqual(["focarApp", "abrirApp"]);
    }
    const mac = montar("chrome", ["safari"]);
    await mac.ferramenta("computador_focar_app").executar({ app: "Safari.app" }, CONTEXTO);
    expect(mac.executadas).toEqual([{ acao: "focarApp", app: "safari" }]);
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

describe("ferramentas do computador no Mac", () => {
  const controleQueFalha = (erro: unknown): ControleDoComputador => ({
    executar: async () => {
      throw erro;
    },
  });
  const descricoes = (plataforma?: "windows" | "mac") =>
    Object.fromEntries(
      criarGrupoDeFerramentasDoComputador({ controle: controleQueFalha(null), aplicativoPermitido: () => true, ...(plataforma === undefined ? {} : { plataforma }) }).ferramentas.map(
        (f) => [f.nome, f.descricao],
      ),
    );

  it("as descrições falam de apps e atalhos do Mac, sem Windows", () => {
    const mac = descricoes("mac");
    expect(mac["computador_abrir_app"]).toContain("textedit");
    expect(mac["computador_abrir_app"]).toContain("Spotlight");
    expect(mac["computador_focar_app"]).toContain("google chrome");
    expect(mac["computador_tecla"]).toContain("Cmd+C");
    expect(mac["computador_capturar_tela"]).toContain("do Mac");
    for (const descricao of Object.values(mac)) {
      expect(descricao).not.toMatch(/Windows|notepad|mspaint|menu Iniciar|\.exe/);
    }
    // Sem plataforma, valem os textos do Windows.
    expect(descricoes()["computador_abrir_app"]).toContain("menu Iniciar");
    expect(descricoes("windows")["computador_tecla"]).toContain("Ctrl+C");
  });

  it("sem_permissao chega ao resultado da ferramenta com a mensagem e o pedido para não insistir", async () => {
    const grupo = criarGrupoDeFerramentasDoComputador({
      controle: controleQueFalha(new ErroDoComputador("sem_permissao", "Ligue a Gravação de Tela para o Go subagents.")),
      aplicativoPermitido: () => true,
      plataforma: "mac",
    });
    const capturar = grupo.ferramentas.find((f) => f.nome === "computador_capturar_tela");
    const resultado = await capturar?.executar({}, CONTEXTO);
    expect(resultado).toEqual({
      erro: true,
      conteudo: [{ tipo: "texto", texto: mensagemDeSemPermissao("Ligue a Gravação de Tela para o Go subagents.") }],
    });
    const texto = resultado?.conteudo[0];
    expect(texto?.tipo === "texto" && texto.texto).toContain("Ligue a Gravação de Tela");
    expect(texto?.tipo === "texto" && texto.texto).toContain("Não tente de novo");
    expect(texto?.tipo === "texto" && texto.texto).toContain("Abrir Ajustes");
  });

  it("sem_permissao com a permissão avisa a conversa (o cartão dos Ajustes); sem ela, não avisa", async () => {
    const aoFaltarPermissao = vi.fn();
    const comPermissao = criarGrupoDeFerramentasDoComputador({
      controle: controleQueFalha(new ErroDoComputador("sem_permissao", "Ligue a Acessibilidade.", "acessibilidade")),
      aplicativoPermitido: () => true,
      plataforma: "mac",
      aoFaltarPermissao,
    });
    await comPermissao.ferramentas.find((f) => f.nome === "computador_mover")?.executar({ x: 1, y: 1 }, CONTEXTO);
    expect(aoFaltarPermissao).toHaveBeenCalledWith(CONTEXTO.orquestradorId, "acessibilidade");

    aoFaltarPermissao.mockClear();
    const antigo = criarGrupoDeFerramentasDoComputador({
      controle: controleQueFalha(new ErroDoComputador("sem_permissao", "Ligue a Gravação de Tela.")),
      aplicativoPermitido: () => true,
      plataforma: "mac",
      aoFaltarPermissao,
    });
    await antigo.ferramentas.find((f) => f.nome === "computador_capturar_tela")?.executar({}, CONTEXTO);
    expect(aoFaltarPermissao).not.toHaveBeenCalled();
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

  it.each(["claude-code", "codex", "copilot", "antigravity"])("respeita motor, opção e sistema (Windows ou Mac) no %s", (motor) => {
    const ligado = FERRAMENTAS_DO_APP_NO_TURNO(pedido(motor, true))["computador"];
    expect(ligado === true).toBe(["win32", "darwin"].includes(process.platform) && ["claude-code", "codex"].includes(motor));
    expect(FERRAMENTAS_DO_APP_NO_TURNO(pedido(motor, false))["computador"]).not.toBe(true);
  });

  it("libera os nomes mcp__orquestrador__computador_* só com o grupo ligado", () => {
    expect(ferramentasDoComputadorNoClaudeCode({ computador: true })).toContain("mcp__orquestrador__computador_clicar");
    expect(ferramentasDoComputadorNoClaudeCode({ computador: false })).toEqual([]);
  });
});
