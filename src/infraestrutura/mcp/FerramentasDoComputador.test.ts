import { describe, expect, it } from "vitest";
import { z } from "zod";

import { ComandoDoComputador, ControleDoComputador, ResultadoDoComputador } from "../../computador/ComandoDoComputador";
import { ferramentasDoComputadorNoClaudeCode } from "../claudecode/ArgumentosDoClaudeCode";
import { FERRAMENTAS_DO_APP_NO_TURNO_DO_CLAUDE_CODE } from "../motores/ApoioDosMotores";
import {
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
  it("expõe as dez ferramentas com os nomes fixos", () => {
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

describe("liberação do grupo computador", () => {
  const pedido = (permite: boolean): Parameters<typeof FERRAMENTAS_DO_APP_NO_TURNO_DO_CLAUDE_CODE>[0] =>
    ({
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

  it("só liga com a opção ligada e no Windows", () => {
    const ligado = FERRAMENTAS_DO_APP_NO_TURNO_DO_CLAUDE_CODE(pedido(true))["computador"];
    expect(ligado).toBe(process.platform === "win32");
    expect(FERRAMENTAS_DO_APP_NO_TURNO_DO_CLAUDE_CODE(pedido(false))["computador"]).toBe(false);
  });

  it("libera os nomes mcp__orquestrador__computador_* só com o grupo ligado", () => {
    expect(ferramentasDoComputadorNoClaudeCode({ computador: true })).toContain("mcp__orquestrador__computador_clicar");
    expect(ferramentasDoComputadorNoClaudeCode({ computador: false })).toEqual([]);
  });
});
