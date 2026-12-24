import type { NodeChange } from "@xyflow/react";

import type { ResumoDoArtefato } from "../api/artefatos";
import type { DadosDaNota, VinculoDto } from "../api/tipos";
import {
  ALCA_DE_LIGACAO,
  arestasDasLigacoes,
  AVISO_DA_RECUSA,
  destinosDaLigacao,
  CHEGADA_DA_LIGACAO,
  comItensLigadosJunto,
  desligarItem,
  ehLigacaoValida,
  ehTerminal,
  idDaLigacao,
  idDoBixinho,
  itensLigadosParaEnvio,
  lerIdDaLigacao,
  ligarItem,
  MAXIMO_DE_ITENS_LIGADOS,
  type NoBixinho,
  type NoDoCanvas,
  novaNota,
  novaPrevia,
  novoNavegador,
  novoNoDeArtefato,
  novoShell,
  novoTerminal,
  reaproveitarArestas,
  recusaDaLigacao,
  resolverLigacao,
  saidaDoShellLigado,
  SAIDA_DA_LIGACAO_DO_TERMINAL,
  semLigacoesOrfas,
  semTerminal,
  TAMANHO_MAXIMO_DA_NOTA_LIGADA,
  textoDaNotaLigada,
} from "./nos";

function conexao(source: string, target: string, sourceHandle = ALCA_DE_LIGACAO, targetHandle = CHEGADA_DA_LIGACAO) {
  return { source, target, sourceHandle, targetHandle };
}

function ligadosDe(nos: readonly NoDoCanvas[], terminalId: string): readonly string[] | undefined {
  const terminal = nos.find((no) => no.id === terminalId);
  return terminal !== undefined && ehTerminal(terminal) ? terminal.data.ligados : undefined;
}

const bixinho: NoBixinho = {
  id: idDoBixinho("o1", "s1"),
  type: "bixinho",
  parentId: "o1",
  position: { x: 0, y: 560 },
  data: { orquestradorId: "o1", subagenteId: "s1" },
};

/** O canvas com o navegador do agente do o2 aberto. */
function canvasComNavegador(): NoDoCanvas[] {
  return [...canvas(), novoNavegador("o2", { x: 1600, y: 700 })];
}

function canvas(): NoDoCanvas[] {
  return [
    novoTerminal("o1", { x: 0, y: 0 }, 600, 500),
    novoTerminal("o2", { x: 1600, y: 0 }, 600, 500),
    novaNota("n1", { x: 800, y: 0 }),
    novaPrevia("p1", { x: 0, y: 700 }, { url: "http://localhost:5173/painel", orquestradorId: null }),
    novoNoDeArtefato("a1", { x: -900, y: 0 }),
    novoShell("s1", { x: 800, y: 700 }, { terminalId: "t1", pasta: "/tmp", orquestradorId: null }),
    bixinho,
  ];
}

describe("ehLigacaoValida", () => {
  it.each(["nota:n1", "previa:p1", "artefato:a1", "shell:s1", "navegador:o2"])("liga %s a um terminal", (item) => {
    expect(ehLigacaoValida(conexao(item, "o1"), canvasComNavegador())).toBe(true);
  });

  it.each([
    ["terminal a terminal", conexao("o2", "o1")],
    ["shell a nota", conexao("shell:s1", "nota:n1")],
    ["artefato a shell", conexao("artefato:a1", "shell:s1")],
    ["bixinho a terminal", conexao(bixinho.id, "o1")],
    ["nota a nota", conexao("nota:n1", "nota:n1")],
    ["nota a prévia", conexao("nota:n1", "previa:p1")],
    ["nota a um nó que não existe", conexao("nota:n1", "o9")],
    ["outra alça de saída", conexao("nota:n1", "o1", "baixo")],
    ["outra alça de chegada", conexao("nota:n1", "o1", ALCA_DE_LIGACAO, "cima")],
  ])("recusa %s", (_caso, proposta) => {
    expect(ehLigacaoValida(proposta, canvas())).toBe(false);
  });
});

describe("ligações iniciadas na bolinha do terminal", () => {
  const daBolinha = (destino: string, origem = "o1") =>
    conexao(origem, destino, SAIDA_DA_LIGACAO_DO_TERMINAL, CHEGADA_DA_LIGACAO);
  const vinculo = (a: string, b: string): VinculoDto => ({
    id: "v1",
    orquestradorAId: a,
    orquestradorBId: b,
    criadoEm: "2026-10-28T12:00:00Z",
    notas: "",
    atualizadoEm: "2026-10-28T12:00:00Z",
  });

  it("até outro terminal vira vínculo entre os dois orquestradores", () => {
    expect(resolverLigacao(daBolinha("o2"), canvas())).toEqual({
      tipo: "vinculo",
      orquestradorAId: "o1",
      orquestradorBId: "o2",
    });
    expect(ehLigacaoValida(daBolinha("o2"), canvas())).toBe(true);
  });

  it.each([
    ["o próprio terminal", daBolinha("o1"), []],
    ["vínculo que já existe", daBolinha("o2"), [vinculo("o2", "o1")]],
    ["vínculo que já existe, na outra ordem", daBolinha("o2"), [vinculo("o1", "o2")]],
    ["bixinho", daBolinha(bixinho.id), []],
    ["nó que não existe", daBolinha("o9"), []],
    ["chegada que não é a do terminal", conexao("o1", "o2", SAIDA_DA_LIGACAO_DO_TERMINAL, "cima"), []],
    ["bolinha de um item saindo de um terminal", conexao("nota:n1", "o2", SAIDA_DA_LIGACAO_DO_TERMINAL), []],
  ])("recusa %s", (_caso, proposta, vinculos) => {
    expect(ehLigacaoValida(proposta, canvas(), vinculos)).toBe(false);
  });

  it.each(["nota:n1", "previa:p1", "artefato:a1", "shell:s1", "navegador:o2"])("até %s liga o item, igual a ligar a partir dele", (item) => {
    const deTerminal = ligarItem(canvasComNavegador(), daBolinha(item));
    const doItem = ligarItem(canvasComNavegador(), conexao(item, "o1"));

    expect(ligadosDe(deTerminal, "o1")).toEqual([item]);
    expect(ligadosDe(deTerminal, "o1")).toEqual(ligadosDe(doItem, "o1"));
  });

  it("não liga duas vezes o mesmo item nem aceita o item já ligado", () => {
    const ligado = ligarItem(canvas(), daBolinha("nota:n1"));

    expect(ehLigacaoValida(daBolinha("nota:n1"), ligado)).toBe(false);
    expect(ligarItem(ligado, daBolinha("nota:n1"))).toBe(ligado);
  });

  it("não vira item quando o destino é outro terminal", () => {
    const nos = canvas();

    expect(ligarItem(nos, daBolinha("o2"))).toBe(nos);
  });
});

describe("ligar e desligar itens", () => {
  it("liga na ordem, ignora a ligação repetida e liga o mesmo item a mais de um terminal", () => {
    let nos = ligarItem(canvas(), conexao("nota:n1", "o1"));
    nos = ligarItem(nos, conexao("previa:p1", "o1"));
    nos = ligarItem(nos, conexao("nota:n1", "o2"));

    expect(ligadosDe(nos, "o1")).toEqual(["nota:n1", "previa:p1"]);
    expect(ligadosDe(nos, "o2")).toEqual(["nota:n1"]);
    expect(ligarItem(nos, conexao("nota:n1", "o1"))).toBe(nos);
    // Uma conexão inválida (duas janelas que não são orquestrador) também não muda nada.
    expect(ligarItem(nos, conexao("shell:s1", "nota:n1"))).toBe(nos);
  });

  it(`liga sem limite; só os ${MAXIMO_DE_ITENS_LIGADOS} primeiros vão no pedido`, () => {
    const notas = Array.from({ length: MAXIMO_DE_ITENS_LIGADOS + 2 }, (_, indice) => novaNota(`n${indice}`, { x: 0, y: 0 }));
    const nos = notas.reduce<NoDoCanvas[]>(
      (atuais, nota) => ligarItem(atuais, conexao(nota.id, "o1")),
      [novoTerminal("o1", { x: 0, y: 0 }, 600, 500), ...notas],
    );

    expect(MAXIMO_DE_ITENS_LIGADOS).toBe(30);
    expect(ligadosDe(nos, "o1")).toHaveLength(MAXIMO_DE_ITENS_LIGADOS + 2);
    const itens = itensLigadosParaEnvio(nos, "o1", {
      lerNota: (id) => ({ id, titulo: id, texto: "", criadaEm: "2026-11-08T12:00:00Z", atualizadaEm: "2026-11-08T12:00:00Z" }),
      lerArtefato: () => undefined,
    });
    expect(itens).toHaveLength(MAXIMO_DE_ITENS_LIGADOS);
    expect(itens.at(-1)?.titulo).toBe(`n${MAXIMO_DE_ITENS_LIGADOS - 1}`);
  });

  it("desliga só o item pedido; sem itens, o terminal fica sem o campo; sem a ligação, o mesmo array", () => {
    const ligados = ligarItem(ligarItem(canvas(), conexao("nota:n1", "o1")), conexao("previa:p1", "o1"));

    const semNota = desligarItem(ligados, "o1", "nota:n1");
    expect(ligadosDe(semNota, "o1")).toEqual(["previa:p1"]);
    const semNada = desligarItem(semNota, "o1", "previa:p1");
    expect(semNada.find((no) => no.id === "o1")?.data).toEqual({ orquestradorId: "o1" });
    expect(desligarItem(semNada, "o1", "previa:p1")).toBe(semNada);
    expect(desligarItem(semNada, "o9", "previa:p1")).toBe(semNada);
  });

  it("fechar o item tira a ligação dos terminais; fechar o terminal leva as dele junto", () => {
    const ligados = ligarItem(ligarItem(canvas(), conexao("nota:n1", "o1")), conexao("nota:n1", "o2"));

    expect(semLigacoesOrfas(ligados)).toBe(ligados);
    const semNota = semLigacoesOrfas(ligados.filter((no) => no.id !== "nota:n1"));
    expect(ligadosDe(semNota, "o1")).toBeUndefined();
    expect(ligadosDe(semNota, "o2")).toBeUndefined();

    const semO1 = semTerminal(ligados, "o1");
    expect(arestasDasLigacoes(semO1).map((aresta) => aresta.id)).toEqual([idDaLigacao("o2", "nota:n1")]);
  });
});

describe("arestasDasLigacoes", () => {
  it("uma linha por item ligado, do lado do terminal voltado para ele, selecionável", () => {
    const nos = ligarItem(
      ligarItem(ligarItem(canvas(), conexao("nota:n1", "o1")), conexao("previa:p1", "o1")),
      conexao("artefato:a1", "o1"),
    );

    const arestas = arestasDasLigacoes(nos);
    expect(arestas.map(({ id, source, sourceHandle, target, targetHandle, type, selectable }) => ({
      id,
      source,
      sourceHandle,
      target,
      targetHandle,
      type,
      selectable,
    }))).toEqual([
      { id: "ligacao:o1:nota:n1", source: "o1", sourceHandle: "direita", target: "nota:n1", targetHandle: "esquerda", type: "ligacao", selectable: true },
      { id: "ligacao:o1:previa:p1", source: "o1", sourceHandle: "baixo", target: "previa:p1", targetHandle: "cima", type: "ligacao", selectable: true },
      { id: "ligacao:o1:artefato:a1", source: "o1", sourceHandle: "esquerda", target: "artefato:a1", targetHandle: "direita", type: "ligacao", selectable: true },
    ]);
    expect(arestas.every((aresta) => aresta.className === "aresta-ligacao" && aresta.selected === false)).toBe(true);
  });

  it("marca a selecionada, e selecionar troca a linha reaproveitada", () => {
    const nos = ligarItem(canvas(), conexao("nota:n1", "o1"));
    const antes = arestasDasLigacoes(nos);
    const id = idDaLigacao("o1", "nota:n1");

    expect(reaproveitarArestas(antes, arestasDasLigacoes(nos))).toBe(antes);
    const selecionadas = reaproveitarArestas(antes, arestasDasLigacoes(nos, id));
    expect(selecionadas).not.toBe(antes);
    expect(selecionadas[0]?.selected).toBe(true);
    expect(lerIdDaLigacao(id, nos)).toEqual({ terminalId: "o1", itemId: "nota:n1" });
    expect(lerIdDaLigacao("aresta:previa:p1", nos)).toBeNull();
  });
});

describe("comItensLigadosJunto", () => {
  const mover = (id: string, x: number, y: number): NodeChange<NoDoCanvas> => ({
    type: "position",
    id,
    position: { x, y },
    dragging: true,
  });

  it("leva junto, com o mesmo deslocamento, os itens ligados só ao terminal movido", () => {
    const nos = ligarItem(ligarItem(canvas(), conexao("nota:n1", "o1")), conexao("previa:p1", "o1"));

    expect(comItensLigadosJunto([mover("o1", 30, -20)], nos)).toEqual([
      mover("o1", 30, -20),
      { type: "position", id: "nota:n1", position: { x: 830, y: -20 } },
      { type: "position", id: "previa:p1", position: { x: 30, y: 680 } },
    ]);
  });

  it("um item ligado a dois terminais fica onde está, e um que já se move junto não anda em dobro", () => {
    let nos = ligarItem(ligarItem(canvas(), conexao("nota:n1", "o1")), conexao("nota:n1", "o2"));
    nos = ligarItem(nos, conexao("previa:p1", "o1"));
    const mudancas = [mover("o1", 30, 0), mover("previa:p1", 30, 700)];

    expect(comItensLigadosJunto(mudancas, nos)).toBe(mudancas);
  });

  it("sem terminal movido (ou sem itens ligados), as mesmas mudanças", () => {
    const nos = ligarItem(canvas(), conexao("nota:n1", "o1"));
    const soANota = [mover("nota:n1", 5, 5)];
    const terminalSemItens = [mover("o2", 1700, 0)];
    const selecao: NodeChange<NoDoCanvas>[] = [{ type: "select", id: "o1", selected: true }];

    expect(comItensLigadosJunto(soANota, nos)).toBe(soANota);
    expect(comItensLigadosJunto(terminalSemItens, nos)).toBe(terminalSemItens);
    expect(comItensLigadosJunto(selecao, nos)).toBe(selecao);
  });
});

describe("itensLigadosParaEnvio", () => {
  const nota = (texto: string): DadosDaNota => ({
    id: "n1",
    titulo: "Ideias",
    texto,
    criadaEm: "2026-11-08T12:00:00Z",
    atualizadaEm: "2026-11-08T12:00:00Z",
  });
  const artefato = (origem: ResumoDoArtefato["origem"]): ResumoDoArtefato => ({
    id: "a1",
    titulo: "Relatório",
    formato: "html",
    origem,
    arquivo: "relatorio.html",
    criadoEm: "2026-11-08T12:00:00Z",
    atualizadoEm: "2026-11-08T12:00:00Z",
    versaoAtual: 1,
    versoes: [],
  });

  function todosLigados(): NoDoCanvas[] {
    return ["nota:n1", "previa:p1", "artefato:a1"].reduce((nos, item) => ligarItem(nos, conexao(item, "o1")), canvas());
  }

  it("monta a nota com o texto, a prévia com o endereço e o artefato com o arquivo, na ordem em que foram ligados", () => {
    const itens = itensLigadosParaEnvio(todosLigados(), "o1", {
      lerNota: () => nota("comprar café"),
      lerArtefato: () => artefato({ tipo: "orquestrador", id: "o7" }),
    });

    expect(itens).toEqual([
      { tipo: "nota", titulo: "Ideias", conteudo: "comprar café" },
      { tipo: "previa", titulo: "localhost:5173", url: "http://localhost:5173/painel" },
      { tipo: "artefato", titulo: "Relatório", caminho: "orquestradores/o7/relatorio.html" },
    ]);
  });

  it("o artefato do chat vem da pasta do chat; itens que ainda não chegaram do servidor ficam de fora", () => {
    const itens = itensLigadosParaEnvio(todosLigados(), "o1", {
      lerNota: () => undefined,
      lerArtefato: () => artefato({ tipo: "chat", id: null }),
    });

    expect(itens.map((item) => item.tipo)).toEqual(["previa", "artefato"]);
    expect(itens[1]?.caminho).toBe("chat/relatorio.html");
  });

  it("a prévia sem endereço não vai; terminal sem itens (ou fora do canvas), nada", () => {
    const nos = ligarItem(
      [novoTerminal("o1", { x: 0, y: 0 }, 600, 500), novaPrevia("p1", { x: 0, y: 700 }, { url: "", orquestradorId: null })],
      conexao("previa:p1", "o1"),
    );
    const leitores = { lerNota: () => undefined, lerArtefato: () => undefined };

    expect(itensLigadosParaEnvio(nos, "o1", leitores)).toEqual([]);
    expect(itensLigadosParaEnvio(canvas(), "o2", leitores)).toEqual([]);
    expect(itensLigadosParaEnvio(canvas(), "o9", leitores)).toEqual([]);
  });

  it(`corta a nota em ${TAMANHO_MAXIMO_DA_NOTA_LIGADA} caracteres, com o aviso do corte`, () => {
    const longa = "a".repeat(9_000);
    const cortada = textoDaNotaLigada(longa);

    expect(cortada).toHaveLength(TAMANHO_MAXIMO_DA_NOTA_LIGADA);
    expect(cortada.endsWith("[… nota cortada aqui: ela tem 9.000 caracteres]")).toBe(true);
    expect(textoDaNotaLigada("curta")).toBe("curta");
    const exata = "b".repeat(TAMANHO_MAXIMO_DA_NOTA_LIGADA);
    expect(textoDaNotaLigada(exata)).toBe(exata);

    const nos = ligarItem(canvas(), conexao("nota:n1", "o1"));
    const [item] = itensLigadosParaEnvio(nos, "o1", { lerNota: () => nota(longa), lerArtefato: () => undefined });
    expect(item?.conteudo).toBe(cortada);
  });

  it("monta o shell com a pasta e as últimas linhas da saída, e o navegador com o endereço atual", () => {
    const nos = ["shell:s1", "navegador:o2"].reduce((atuais, item) => ligarItem(atuais, conexao(item, "o1")), canvasComNavegador());
    const linhas = Array.from({ length: 60 }, (_, indice) => `linha ${indice}`);
    const itens = itensLigadosParaEnvio(nos, "o1", {
      lerNota: () => undefined,
      lerArtefato: () => undefined,
      lerSaidaDoShell: (shellId) => (shellId === "s1" ? [...linhas, "", "  "] : null),
      lerEnderecoDoNavegador: (orquestradorId) => (orquestradorId === "o2" ? "https://exemplo.com.br/pedidos" : null),
    });

    expect(itens).toEqual([
      { tipo: "shell", titulo: "Terminal em tmp", caminho: "/tmp", conteudo: linhas.slice(20).join("\n") },
      { tipo: "navegador", titulo: "exemplo.com.br", url: "https://exemplo.com.br/pedidos" },
    ]);
  });

  it("o shell sem o xterm vai com a saída vazia; o navegador sem endereço http ou https fica de fora", () => {
    const nos = ["shell:s1", "navegador:o2"].reduce((atuais, item) => ligarItem(atuais, conexao(item, "o1")), canvasComNavegador());
    const itens = itensLigadosParaEnvio(nos, "o1", {
      lerNota: () => undefined,
      lerArtefato: () => undefined,
      lerSaidaDoShell: () => null,
      lerEnderecoDoNavegador: () => "about:blank",
    });

    expect(itens).toEqual([{ tipo: "shell", titulo: "Terminal em tmp", caminho: "/tmp", conteudo: "" }]);
  });

  it("corta cada linha do shell em 300 caracteres e o total em 4.000, guardando o fim", () => {
    const longa = "x".repeat(500);
    expect(saidaDoShellLigado([longa])).toBe(`${"x".repeat(299)}…`);
    const muitas = Array.from({ length: 40 }, (_, indice) => `${indice}`.padEnd(200, "y"));
    const saida = saidaDoShellLigado(muitas);
    expect(saida).toHaveLength(TAMANHO_MAXIMO_DA_NOTA_LIGADA);
    expect(saida.endsWith(muitas.at(-1) ?? "")).toBe(true);
  });
});

describe("regra de ligação: tudo se liga a um orquestrador", () => {
  const vinculo: VinculoDto = {
    id: "v1",
    orquestradorAId: "o1",
    orquestradorBId: "o2",
    criadoEm: "2026-10-28T12:00:00Z",
    notas: "",
    atualizadoEm: "2026-10-28T12:00:00Z",
  };

  it("as janelas que acendem: da nota, só os terminais; do terminal, o outro terminal e as janelas", () => {
    expect(destinosDaLigacao("nota:n1", ALCA_DE_LIGACAO, canvasComNavegador())).toEqual(["o1", "o2"]);
    expect(destinosDaLigacao("o1", SAIDA_DA_LIGACAO_DO_TERMINAL, canvasComNavegador()).sort()).toEqual(
      ["artefato:a1", "navegador:o2", "nota:n1", "o2", "previa:p1", "shell:s1"].sort(),
    );
  });

  it("ligação repetida não acende: o item já ligado e o vínculo que já existe", () => {
    const ligado = ligarItem(canvas(), conexao("nota:n1", "o1"));

    expect(destinosDaLigacao("nota:n1", ALCA_DE_LIGACAO, ligado)).toEqual(["o2"]);
    expect(destinosDaLigacao("o1", SAIDA_DA_LIGACAO_DO_TERMINAL, ligado, [vinculo])).not.toContain("o2");
    expect(destinosDaLigacao("o1", SAIDA_DA_LIGACAO_DO_TERMINAL, ligado, [vinculo])).not.toContain("nota:n1");
  });

  it("explica a recusa: entre duas janelas, ou já ligadas", () => {
    const ligado = ligarItem(canvas(), conexao("nota:n1", "o1"));

    expect(recusaDaLigacao("nota:n1", "artefato:a1", ligado)).toBe("entre-janelas");
    expect(recusaDaLigacao("shell:s1", "previa:p1", ligado)).toBe("entre-janelas");
    expect(AVISO_DA_RECUSA["entre-janelas"]).toBe("Janelas se ligam a um orquestrador, não entre si.");
    expect(recusaDaLigacao("nota:n1", "o1", ligado)).toBe("repetida");
    expect(recusaDaLigacao("o1", "nota:n1", ligado)).toBe("repetida");
    expect(recusaDaLigacao("o1", "o2", ligado, [vinculo])).toBe("repetida");
    // Válidas, a própria janela ou um bixinho: nada a avisar.
    expect(recusaDaLigacao("nota:n1", "o2", ligado)).toBeNull();
    expect(recusaDaLigacao("nota:n1", "nota:n1", ligado)).toBeNull();
    expect(recusaDaLigacao("nota:n1", bixinho.id, ligado)).toBeNull();
  });
});
