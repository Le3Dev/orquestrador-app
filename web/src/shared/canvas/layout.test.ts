import {
  alinharJanelas,
  ALTURA_DA_NOTA_MINIMIZADA,
  distribuirJanelas,
  interpretarBixinhosLimpos,
  interpretarDesenhosDasTelasCheias,
  interpretarLayout,
  type JanelaNoCanvas,
  janelasLadoALado,
  lerBixinhosLimpos,
  lerDesenhoDaTelaCheia,
  lerLayout,
  MARGEM_DO_LADO_A_LADO,
  MARGEM_DOS_BIXINHOS,
  organizarComNotas,
  organizarEmGrade,
  type Ponto,
  posicaoAoLado,
  posicaoLivrePerto,
  posicaoParaNovoTerminal,
  posicoesDosBixinhos,
  posicoesLivresDosBixinhos,
  type Retangulo,
  salvarBixinhosLimpos,
  salvarDesenho,
  salvarDesenhoDaTelaCheia,
  salvarLayout,
  sobrepoe,
  TAMANHO_DA_PREVIA,
  TAMANHO_DO_BIXINHO,
  TAMANHO_DO_SHELL,
  TAMANHO_DO_TERMINAL,
  TAMANHO_MINIMO_DO_TERMINAL,
  tamanhoNaEscalaDaLetra,
  type TracoDoDesenho,
} from "./layout";
import {
  ehNavegador,
  ehNota,
  ehPrevia,
  ehShell,
  ehTerminal,
  idDoNoDaNota,
  idDoNoDaPrevia,
  idDoNoDoNavegador,
  idDoNoDoShell,
  layoutDosNos,
  minimizarOuRestaurar,
  type NoNota,
  nosDoLayout,
  novaNota,
  novaPrevia,
  novoNavegador,
  novoNoDeArtefato,
  novoShell,
  novoTerminal,
  sincronizarNotas,
} from "./nos";

describe("posicoesDosBixinhos", () => {
  it("centraliza a fileira abaixo do terminal", () => {
    const [unico] = posicoesDosBixinhos(1, 600, 500);

    expect(unico?.x).toBe(300 - TAMANHO_DO_BIXINHO.largura / 2);
    expect(unico?.y).toBeGreaterThan(500);
  });

  it("espalha em leque e quebra em fileiras de cinco", () => {
    const posicoes = posicoesDosBixinhos(7, 600, 500);
    const primeiraFileira = posicoes.slice(0, 5);
    const segundaFileira = posicoes.slice(5);

    expect(new Set(primeiraFileira.map((posicao) => posicao.y)).size).toBe(1);
    expect(segundaFileira.every((posicao) => posicao.y > (primeiraFileira[0]?.y ?? 0))).toBe(true);
    // A fileira de cinco fica centralizada no meio do terminal.
    const centro = ((primeiraFileira[0]?.x ?? 0) + (primeiraFileira[4]?.x ?? 0) + TAMANHO_DO_BIXINHO.largura) / 2;
    expect(centro).toBeCloseTo(300);
  });
});

describe("posicoesLivresDosBixinhos", () => {
  // Na origem: as posições relativas ao terminal já são as absolutas.
  const terminal: Retangulo = { x: 0, y: 0, largura: 600, altura: 500 };
  const padrao = posicoesDosBixinhos(3, terminal.largura, terminal.altura);

  function bixinhosEm(posicoes: readonly Ponto[]): Retangulo[] {
    return posicoes.map((posicao) => ({ ...posicao, ...TAMANHO_DO_BIXINHO }));
  }

  function livres(posicoes: readonly Ponto[], obstaculos: readonly Retangulo[]): boolean {
    return bixinhosEm(posicoes).every((bixinho) => obstaculos.every((obstaculo) => !sobrepoe(bixinho, obstaculo)));
  }

  it("sem obstáculos, ou sem conflito, é exatamente o padrão abaixo do terminal", () => {
    expect(posicoesLivresDosBixinhos(7, terminal, [])).toEqual(posicoesDosBixinhos(7, 600, 500));
    expect(posicoesLivresDosBixinhos(7, terminal, [{ x: 5000, y: 5000, largura: 600, altura: 500 }])).toEqual(
      posicoesDosBixinhos(7, 600, 500),
    );
  });

  it("com um terminal logo abaixo, vai para a direita, no mesmo arranjo", () => {
    const abaixo: Retangulo = { x: 0, y: 600, largura: 600, altura: 500 };

    const posicoes = posicoesLivresDosBixinhos(3, terminal, [abaixo]);

    expect(livres(posicoes, [abaixo, terminal])).toBe(true);
    expect(Math.min(...posicoes.map((posicao) => posicao.x))).toBeGreaterThanOrEqual(terminal.largura);
    // O mesmo leque: só deslocado.
    const deslocamento = { x: (posicoes[0]?.x ?? 0) - (padrao[0]?.x ?? 0), y: (posicoes[0]?.y ?? 0) - (padrao[0]?.y ?? 0) };
    expect(posicoes).toEqual(padrao.map((posicao) => ({ x: posicao.x + deslocamento.x, y: posicao.y + deslocamento.y })));
  });

  it("com a direita e embaixo ocupados, vai para a esquerda", () => {
    const obstaculos: Retangulo[] = [
      { x: 0, y: 600, largura: 600, altura: 500 },
      { x: 650, y: -200, largura: 600, altura: 1200 },
    ];

    const posicoes = posicoesLivresDosBixinhos(3, terminal, obstaculos);

    expect(livres(posicoes, [...obstaculos, terminal])).toBe(true);
    expect(Math.max(...posicoes.map((posicao) => posicao.x + TAMANHO_DO_BIXINHO.largura))).toBeLessThanOrEqual(0);
  });

  it("com embaixo e os dois lados ocupados, vai para cima", () => {
    const obstaculos: Retangulo[] = [
      { x: 0, y: 600, largura: 600, altura: 500 },
      { x: 650, y: -200, largura: 600, altura: 1200 },
      { x: -1250, y: -200, largura: 1200, altura: 1200 },
    ];

    const posicoes = posicoesLivresDosBixinhos(3, terminal, obstaculos);

    expect(livres(posicoes, [...obstaculos, terminal])).toBe(true);
    expect(Math.max(...posicoes.map((posicao) => posicao.y + TAMANHO_DO_BIXINHO.altura))).toBeLessThanOrEqual(0);
  });

  it("com tudo ocupado ao redor, desce até ficar livre, centralizado abaixo do terminal", () => {
    const obstaculos: Retangulo[] = [
      { x: 0, y: 600, largura: 600, altura: 500 },
      { x: 650, y: -1000, largura: 600, altura: 2000 },
      { x: -1250, y: -1000, largura: 1200, altura: 2000 },
      { x: -100, y: -1000, largura: 800, altura: 900 },
    ];

    const posicoes = posicoesLivresDosBixinhos(3, terminal, obstaculos);

    expect(livres(posicoes, [...obstaculos, terminal])).toBe(true);
    expect(posicoes.map((posicao) => posicao.x)).toEqual(padrao.map((posicao) => posicao.x));
    expect(Math.min(...posicoes.map((posicao) => posicao.y))).toBe(600 + 500 + MARGEM_DOS_BIXINHOS);
  });

  it("com os lados bloqueados só na altura do topo do terminal, fica ao lado, mais abaixo, em vez de descer", () => {
    const obstaculos: Retangulo[] = [
      { x: 0, y: 600, largura: 600, altura: 500 },
      { x: 650, y: -300, largura: 600, altura: 400 },
      { x: -1250, y: -300, largura: 1200, altura: 400 },
      { x: -100, y: -1000, largura: 800, altura: 900 },
    ];

    const posicoes = posicoesLivresDosBixinhos(3, terminal, obstaculos);

    expect(livres(posicoes, [...obstaculos, terminal])).toBe(true);
    const topo = Math.min(...posicoes.map((posicao) => posicao.y));
    expect(topo).toBeLessThan(600);
    expect(topo).toBeGreaterThan(0);
    const dentroDaFaixaDoTerminal = posicoes.every((posicao) => posicao.x >= terminal.largura || posicao.x + TAMANHO_DO_BIXINHO.largura <= 0);
    expect(dentroDaFaixaDoTerminal).toBe(true);
  });

  it("com embaixo centralizado bloqueado mas livre deslocado, fica embaixo, deslocado", () => {
    const obstaculos: Retangulo[] = [
      { x: 0, y: 600, largura: 300, altura: 500 },
      { x: 650, y: -1000, largura: 600, altura: 1500 },
      { x: -1250, y: -1000, largura: 1200, altura: 2000 },
      { x: -100, y: -1000, largura: 800, altura: 900 },
    ];

    const posicoes = posicoesLivresDosBixinhos(3, terminal, obstaculos);

    expect(livres(posicoes, [...obstaculos, terminal])).toBe(true);
    expect(posicoes.map((posicao) => posicao.y)).toEqual(padrao.map((posicao) => posicao.y));
    expect(posicoes[0]?.x).not.toBe(padrao[0]?.x);
  });

  it("respeita a folga: um obstáculo a menos da margem do grupo já o tira do padrão", () => {
    const baseDoPadrao = Math.max(...padrao.map((posicao) => posicao.y)) + TAMANHO_DO_BIXINHO.altura;
    const colado: Retangulo = { x: 0, y: baseDoPadrao + MARGEM_DOS_BIXINHOS - 1, largura: 600, altura: 100 };
    const naMargem: Retangulo = { ...colado, y: baseDoPadrao + MARGEM_DOS_BIXINHOS };

    expect(posicoesLivresDosBixinhos(3, terminal, [colado])).not.toEqual(padrao);
    expect(posicoesLivresDosBixinhos(3, terminal, [naMargem])).toEqual(padrao);
  });

  it("funciona com o terminal em qualquer lugar do canvas (posições sempre relativas a ele)", () => {
    const longe: Retangulo = { x: 3000, y: -2000, largura: 600, altura: 500 };
    const abaixo: Retangulo = { x: 3000, y: -1400, largura: 600, altura: 500 };

    const naOrigem = posicoesLivresDosBixinhos(3, terminal, [{ x: 0, y: 600, largura: 600, altura: 500 }]);

    expect(posicoesLivresDosBixinhos(3, longe, [abaixo])).toEqual(naOrigem);
    expect(naOrigem).not.toEqual(padrao);
  });
});

describe("posicaoParaNovoTerminal", () => {
  const tamanho = { largura: 600, altura: 500 };

  it("centraliza no ponto pedido", () => {
    expect(posicaoParaNovoTerminal({ x: 1000, y: 800 }, tamanho, [])).toEqual({ x: 700, y: 550 });
  });

  it("desloca em cascata quando já há terminal no mesmo lugar", () => {
    const primeiro = posicaoParaNovoTerminal({ x: 1000, y: 800 }, tamanho, []);
    const segundo = posicaoParaNovoTerminal({ x: 1000, y: 800 }, tamanho, [primeiro]);
    const terceiro = posicaoParaNovoTerminal({ x: 1000, y: 800 }, tamanho, [primeiro, segundo]);

    expect(segundo).not.toEqual(primeiro);
    expect(terceiro).not.toEqual(segundo);
    expect(terceiro.x).toBeGreaterThan(segundo.x);
  });
});

describe("organizarEmGrade", () => {
  it("põe os terminais lado a lado, sem sobrepor, quebrando a cada três", () => {
    const terminais = ["a", "b", "c", "d"].map((id) => ({ id, largura: 600, altura: 500 }));
    const posicoes = organizarEmGrade(terminais);

    expect(posicoes.a).toEqual({ x: 0, y: 0 });
    expect(posicoes.b?.x).toBeGreaterThanOrEqual(600);
    expect(posicoes.c?.x).toBeGreaterThan(posicoes.b?.x ?? 0);
    expect(posicoes.d).toEqual({ x: 0, y: expect.any(Number) });
    expect(posicoes.d?.y).toBeGreaterThan(500);
  });
});

describe("interpretarLayout", () => {
  it("lê um layout válido", () => {
    const texto = JSON.stringify({
      terminais: { o1: { x: 10, y: 20, largura: 600, altura: 500 } },
      viewport: { x: 1, y: 2, zoom: 0.8 },
    });

    expect(interpretarLayout(texto)).toEqual({
      terminais: { o1: { x: 10, y: 20, largura: 600, altura: 500 } },
      notas: {},
      artefatos: {},
      previas: {},
      shells: {},
      viewport: { x: 1, y: 2, zoom: 0.8 },
    });
  });

  it.each([null, "", "não é json", "[]", JSON.stringify({ terminais: 5, viewport: { zoom: 0 } })])(
    "não quebra com conteúdo inválido: %s",
    (texto) => {
      expect(interpretarLayout(texto)).toEqual({
        terminais: {},
        notas: {},
        artefatos: {},
        previas: {},
        shells: {},
        viewport: null,
      });
    },
  );

  it("descarta só os terminais corrompidos", () => {
    const texto = JSON.stringify({ terminais: { bom: { x: 0, y: 0, largura: 1, altura: 1 }, ruim: { x: "a" } } });

    expect(Object.keys(interpretarLayout(texto).terminais)).toEqual(["bom"]);
  });
});

describe("tamanho da letra no layout", () => {
  afterEach(() => localStorage.clear());

  const retangulo = { x: 10, y: 20, largura: 600, altura: 500 };

  it("lê o tamanho da letra gravado no terminal", () => {
    const texto = JSON.stringify({ terminais: { o1: { ...retangulo, escalaDaLetra: 1.3 } } });

    expect(interpretarLayout(texto).terminais.o1).toEqual({ ...retangulo, escalaDaLetra: 1.3 });
  });

  it("um layout antigo, sem o campo, vale como a letra normal", () => {
    const texto = JSON.stringify({ terminais: { o1: retangulo } });

    expect(interpretarLayout(texto).terminais.o1).toEqual(retangulo);
    expect(nosDoLayout(interpretarLayout(texto)).filter(ehTerminal)[0]?.data).toEqual({ orquestradorId: "o1" });
  });

  it.each([2, 0, -1, "1.3", null, 1.2])("descarta um tamanho fora das opções (%s), mantendo o terminal", (escala) => {
    const texto = JSON.stringify({ terminais: { o1: { ...retangulo, escalaDaLetra: escala } } });

    expect(interpretarLayout(texto).terminais.o1).toEqual(retangulo);
  });

  it("grava e lê de volta; a letra normal fica sem o campo", () => {
    salvarLayout(
      layoutDosNos(
        [novoTerminal("grande", { x: 0, y: 0 }, 690, 598, 1.15), novoTerminal("normal", { x: 800, y: 0 }, 600, 520, 1)],
        null,
      ),
    );
    const lido = lerLayout();

    expect(lido.terminais.grande).toEqual({ x: 0, y: 0, largura: 690, altura: 598, escalaDaLetra: 1.15 });
    expect(lido.terminais.normal).toEqual({ x: 800, y: 0, largura: 600, altura: 520 });
    expect(nosDoLayout(lido).filter(ehTerminal).find((no) => no.id === "grande")?.data.escalaDaLetra).toBe(1.15);
  });
});

describe("terminal minimizado no layout", () => {
  afterEach(() => localStorage.clear());

  const retangulo = { x: 10, y: 20, largura: 600, altura: 500 };

  it("grava e lê de volta o terminal minimizado, com a altura de aberto; o aberto fica sem o campo", () => {
    const minimizado = minimizarOuRestaurar(novoTerminal("o1", { x: 0, y: 0 }, 600, 500));
    expect(minimizado.height).toBe(ALTURA_DA_NOTA_MINIMIZADA);

    salvarLayout(layoutDosNos([minimizado, novoTerminal("o2", { x: 800, y: 0 }, 640, 460)], null));
    const lido = lerLayout();

    expect(lido.terminais.o1).toEqual({ x: 0, y: 0, largura: 600, altura: 500, minimizada: true });
    expect(lido.terminais.o2).toEqual({ x: 800, y: 0, largura: 640, altura: 460 });

    // De volta ao canvas: só a barra, e restaurar volta à altura de antes.
    const o1 = nosDoLayout(lido).filter(ehTerminal).find((no) => no.id === "o1");
    expect(o1?.height).toBe(ALTURA_DA_NOTA_MINIMIZADA);
    expect(o1?.data).toEqual({ orquestradorId: "o1", minimizada: true, alturaAberta: 500 });
    const restaurado = o1 === undefined ? null : minimizarOuRestaurar(o1);
    expect(restaurado?.height).toBe(500);
    expect(restaurado === null ? null : layoutDosNos([restaurado], null).terminais.o1).toEqual({
      x: 0,
      y: 0,
      largura: 600,
      altura: 500,
    });
  });

  it("um layout antigo, sem o campo, vale como aberto", () => {
    const texto = JSON.stringify({ terminais: { o1: retangulo } });

    expect(interpretarLayout(texto).terminais.o1).toEqual(retangulo);
    const no = nosDoLayout(interpretarLayout(texto)).filter(ehTerminal)[0];
    expect(no?.height).toBe(500);
    expect(no?.data).toEqual({ orquestradorId: "o1" });
  });

  it.each([false, "sim", 1, null])("descarta um valor que não é true (%s), mantendo o terminal aberto", (valor) => {
    const texto = JSON.stringify({ terminais: { o1: { ...retangulo, minimizada: valor } } });

    expect(interpretarLayout(texto).terminais.o1).toEqual(retangulo);
  });

  it("guarda junto com o tamanho da letra", () => {
    const texto = JSON.stringify({ terminais: { o1: { ...retangulo, escalaDaLetra: 1.15, minimizada: true } } });

    expect(interpretarLayout(texto).terminais.o1).toEqual({ ...retangulo, escalaDaLetra: 1.15, minimizada: true });
    expect(nosDoLayout(interpretarLayout(texto)).filter(ehTerminal)[0]?.data).toEqual({
      orquestradorId: "o1",
      escalaDaLetra: 1.15,
      minimizada: true,
      alturaAberta: 500,
    });
  });
});

describe("itens ligados no layout", () => {
  afterEach(() => localStorage.clear());

  const retangulo = { x: 10, y: 20, largura: 600, altura: 500 };

  it("grava e lê de volta os itens ligados de cada terminal, na ordem; sem itens, sem o campo", () => {
    const ligado = novoTerminal("o1", { x: 0, y: 0 }, 600, 500, undefined, false, ["nota:n1", "previa:p1"]);
    const nos = [
      ligado,
      novoTerminal("o2", { x: 800, y: 0 }, 600, 500),
      novaNota("n1", { x: 0, y: 700 }),
      novaPrevia("p1", { x: 700, y: 700 }, { url: "http://localhost:5173/", orquestradorId: null }),
    ];

    salvarLayout(layoutDosNos(nos, null));
    const lido = lerLayout();

    expect(lido.terminais.o1).toEqual({ x: 0, y: 0, largura: 600, altura: 500, ligados: ["nota:n1", "previa:p1"] });
    expect(lido.terminais.o2).toEqual({ x: 800, y: 0, largura: 600, altura: 500 });
    expect(nosDoLayout(lido).filter(ehTerminal).find((no) => no.id === "o1")?.data).toEqual({
      orquestradorId: "o1",
      ligados: ["nota:n1", "previa:p1"],
    });
  });

  it("não grava a ligação a um item que saiu do canvas", () => {
    const terminal = novoTerminal("o1", { x: 0, y: 0 }, 600, 500, undefined, false, ["nota:n1", "artefato:a1"]);

    expect(layoutDosNos([terminal, novaNota("n1", { x: 0, y: 700 })], null).terminais.o1?.ligados).toEqual(["nota:n1"]);
    // Sem nenhum item no canvas, o campo nem aparece.
    expect(layoutDosNos([terminal], null).terminais.o1).toEqual({ x: 0, y: 0, largura: 600, altura: 500 });
  });

  it("um layout antigo, sem o campo, vale como sem itens ligados", () => {
    const texto = JSON.stringify({ terminais: { o1: retangulo } });

    expect(interpretarLayout(texto).terminais.o1).toEqual(retangulo);
    expect(nosDoLayout(interpretarLayout(texto)).filter(ehTerminal)[0]?.data.ligados).toBeUndefined();
  });

  it("descarta ids inválidos e repetidos (shell, terminal, bixinho, não texto)", () => {
    const ligados = ["nota:n1", "nota:n1", "shell:s1", "o2", "o1::s1", "nota:", 3, null, "artefato:a1"];
    const texto = JSON.stringify({ terminais: { o1: { ...retangulo, ligados }, o2: { ...retangulo, ligados: "nota:n1" } } });

    const lido = interpretarLayout(texto);
    expect(lido.terminais.o1?.ligados).toEqual(["nota:n1", "artefato:a1"]);
    expect(lido.terminais.o2).toEqual(retangulo);
  });
});

describe("tamanhoNaEscalaDaLetra", () => {
  const padrao = TAMANHO_DO_TERMINAL;
  const minimo = TAMANHO_MINIMO_DO_TERMINAL;

  it("cresce e diminui na mesma proporção da letra", () => {
    expect(tamanhoNaEscalaDaLetra({ largura: 600, altura: 520 }, 1, 1.15, padrao, minimo)).toEqual({
      largura: 690,
      altura: 598,
    });
    expect(tamanhoNaEscalaDaLetra({ largura: 690, altura: 598 }, 1.15, 1, padrao, minimo)).toEqual({
      largura: 600,
      altura: 520,
    });
  });

  it("não passa do padrão na maior letra, nem encolhe um cartão já maior que isso", () => {
    expect(tamanhoNaEscalaDaLetra({ largura: 700, altura: 600 }, 1, 1.3, padrao, minimo)).toEqual({
      largura: Math.round(padrao.largura * 1.3),
      altura: Math.round(padrao.altura * 1.3),
    });
    expect(tamanhoNaEscalaDaLetra({ largura: 1200, altura: 900 }, 1, 1.15, padrao, minimo)).toEqual({
      largura: 1200,
      altura: 900,
    });
  });

  it("ao diminuir, não fica menor que o mínimo", () => {
    expect(tamanhoNaEscalaDaLetra({ largura: 430, altura: 310 }, 1.3, 1, padrao, minimo)).toEqual(minimo);
  });
});

describe("notas no layout", () => {
  afterEach(() => localStorage.clear());

  function notaDoCanvas(nos: ReturnType<typeof nosDoLayout>, notaId: string): NoNota | undefined {
    return nos.filter(ehNota).find((no) => no.id === idDoNoDaNota(notaId));
  }

  it("grava e lê de volta a posição, o tamanho e se a nota está minimizada", () => {
    const aberta = novaNota("n1", { x: 10.4, y: 20.6 }, 340, 300);
    const minimizada = minimizarOuRestaurar(novaNota("n2", { x: 400, y: 0 }, 320, 260));

    salvarLayout(layoutDosNos([novoTerminal("o1", { x: 0, y: 0 }, 600, 500), aberta, minimizada], null));
    const lido = lerLayout();

    expect(lido.terminais.o1).toEqual({ x: 0, y: 0, largura: 600, altura: 500 });
    // A altura gravada é sempre a da nota aberta, mesmo minimizada.
    expect(lido.notas).toEqual({
      n1: { x: 10, y: 21, largura: 340, altura: 300, minimizada: false },
      n2: { x: 400, y: 0, largura: 320, altura: 260, minimizada: true },
    });

    // De volta ao canvas: a minimizada tem só a barra, e restaurar volta ao tamanho de antes.
    const nos = nosDoLayout(lido);
    const n2 = notaDoCanvas(nos, "n2");
    expect(n2?.height).toBe(ALTURA_DA_NOTA_MINIMIZADA);
    expect(n2 === undefined ? null : minimizarOuRestaurar(n2).height).toBe(260);
    expect(notaDoCanvas(nos, "n1")).toMatchObject({ position: { x: 10, y: 21 }, width: 340, height: 300 });
  });

  it("um layout antigo, sem notas, continua válido", () => {
    const antigo = JSON.stringify({
      terminais: { o1: { x: 10, y: 20, largura: 600, altura: 500 } },
      viewport: { x: 1, y: 2, zoom: 0.8 },
    });

    expect(interpretarLayout(antigo)).toEqual({
      terminais: { o1: { x: 10, y: 20, largura: 600, altura: 500 } },
      notas: {},
      artefatos: {},
      previas: {},
      shells: {},
      viewport: { x: 1, y: 2, zoom: 0.8 },
    });
  });

  it("descarta só as notas corrompidas; sem `minimizada`, a nota fica aberta", () => {
    const texto = JSON.stringify({
      terminais: {},
      notas: { boa: { x: 0, y: 0, largura: 300, altura: 200 }, ruim: { x: 0, y: "a" } },
    });

    expect(interpretarLayout(texto).notas).toEqual({ boa: { x: 0, y: 0, largura: 300, altura: 200, minimizada: false } });
  });

  it("a nota que não existe mais no servidor sai do layout", () => {
    salvarLayout(layoutDosNos([novaNota("n1", { x: 0, y: 0 }), novaNota("apagada", { x: 50, y: 50 })], null));

    const nos = sincronizarNotas(nosDoLayout(lerLayout()), ["n1"], new Set(), () => ({ x: 0, y: 0 }));
    salvarLayout(layoutDosNos(nos, null));

    expect(Object.keys(lerLayout().notas)).toEqual(["n1"]);
  });
});

describe("prévias no layout", () => {
  afterEach(() => localStorage.clear());

  it("grava e lê de volta posição, tamanho, minimizada, endereço e orquestrador", () => {
    const daBarra = novaPrevia("p1", { x: 10.4, y: 20.6 }, { url: "", orquestradorId: null }, 700, 500);
    const doTerminal = minimizarOuRestaurar(
      novaPrevia("p2", { x: 800, y: 0 }, { url: "http://localhost:5173", orquestradorId: "o1" }),
    );

    salvarLayout(layoutDosNos([novoTerminal("o1", { x: 0, y: 0 }, 600, 500), daBarra, doTerminal], null));
    const lido = lerLayout();

    expect(lido.previas).toEqual({
      p1: { x: 10, y: 21, largura: 700, altura: 500, minimizada: false, url: "", orquestradorId: null },
      p2: {
        x: 800,
        y: 0,
        largura: TAMANHO_DA_PREVIA.largura,
        altura: TAMANHO_DA_PREVIA.altura,
        minimizada: true,
        url: "http://localhost:5173",
        orquestradorId: "o1",
      },
    });

    // De volta ao canvas: o endereço vai no data do nó, e a minimizada tem só a barra.
    const p2 = nosDoLayout(lido).filter(ehPrevia).find((no) => no.id === idDoNoDaPrevia("p2"));
    expect(p2?.data).toMatchObject({ previaId: "p2", url: "http://localhost:5173", orquestradorId: "o1", minimizada: true });
    expect(p2?.height).toBe(ALTURA_DA_NOTA_MINIMIZADA);
    expect(p2 === undefined ? null : minimizarOuRestaurar(p2).height).toBe(TAMANHO_DA_PREVIA.altura);
  });

  it("um layout antigo, sem prévias, vale como sem prévias", () => {
    const antigo = JSON.stringify({ terminais: {}, notas: { n1: { x: 0, y: 0, largura: 300, altura: 200 } } });

    expect(interpretarLayout(antigo).previas).toEqual({});
  });

  it("descarta só as prévias corrompidas e limpa endereço e orquestrador inválidos", () => {
    const texto = JSON.stringify({
      previas: {
        boa: { x: 0, y: 0, largura: 720, altura: 520, url: "javascript:alert(1)", orquestradorId: 5 },
        ruim: { x: 0, y: "a", largura: 720, altura: 520 },
      },
    });

    expect(interpretarLayout(texto).previas).toEqual({
      boa: { x: 0, y: 0, largura: 720, altura: 520, minimizada: false, url: "", orquestradorId: null },
    });
  });
});

describe("posicaoAoLado", () => {
  const terminal: Retangulo = { x: 0, y: 0, largura: 600, altura: 500 };
  const tamanho = { largura: 720, altura: 520 };

  it("abre à direita do terminal, com o topo alinhado", () => {
    const posicao = posicaoAoLado(terminal, tamanho, []);

    expect(posicao.y).toBe(0);
    expect(posicao.x).toBeGreaterThan(600);
  });

  it("com algo à direita, vai para a esquerda sem sobrepor", () => {
    const aDireita: Retangulo = { x: 650, y: 0, largura: 600, altura: 500 };
    const posicao = posicaoAoLado(terminal, tamanho, [aDireita]);

    expect(posicao.x + tamanho.largura).toBeLessThanOrEqual(0);
    expect(sobrepoe({ ...posicao, ...tamanho }, aDireita)).toBe(false);
  });

  it("sem lugar livre, fica à direita mesmo", () => {
    const tudo: Retangulo = { x: -5000, y: -5000, largura: 10_000, altura: 10_000 };

    expect(posicaoAoLado(terminal, tamanho, [tudo])).toEqual(posicaoAoLado(terminal, tamanho, []));
  });
});

describe("posicaoLivrePerto", () => {
  const tamanho = TAMANHO_DO_TERMINAL;
  const inicio: Ponto = { x: 1000, y: 500 };
  const passoX = tamanho.largura + 40;
  const livreDe = (posicao: Ponto, obstaculos: readonly Retangulo[]) =>
    obstaculos.every((obstaculo) => !sobrepoe({ ...posicao, ...tamanho }, obstaculo));

  it("sem nada no canvas, abre no lugar de partida", () => {
    expect(posicaoLivrePerto(inicio, tamanho, [])).toEqual(inicio);
  });

  it("com algo longe, também abre no lugar de partida", () => {
    expect(posicaoLivrePerto(inicio, tamanho, [{ x: -3000, y: -3000, largura: 400, altura: 300 }])).toEqual(inicio);
  });

  it("com um terminal ocupando a vista, vai para a direita, sem cobri-lo", () => {
    const naVista: Retangulo = { x: 1000, y: 500, ...tamanho };
    const posicao = posicaoLivrePerto(inicio, tamanho, [naVista]);

    expect(posicao).toEqual({ x: inicio.x + passoX, y: inicio.y });
    expect(livreDe(posicao, [naVista])).toBe(true);
  });

  it("encostar conta como ocupado: a folga entre as janelas vale", () => {
    const quaseEncostado: Retangulo = { x: inicio.x + tamanho.largura + 10, y: inicio.y, largura: 320, altura: 280 };

    expect(posicaoLivrePerto(inicio, tamanho, [quaseEncostado])).not.toEqual(inicio);
  });

  it("com a fileira toda ocupada à direita, desce para a primeira fileira livre abaixo", () => {
    const faixa: Retangulo = { x: inicio.x - 100, y: inicio.y - 50, largura: 6 * passoX + 200, altura: tamanho.altura + 100 };
    const posicao = posicaoLivrePerto(inicio, tamanho, [faixa]);

    expect(posicao.x).toBe(inicio.x);
    expect(posicao.y).toBeGreaterThan(inicio.y);
    expect(livreDe(posicao, [faixa])).toBe(true);
  });

  it("sem lugar na varredura, abre logo abaixo de tudo, alinhada ao lugar de partida", () => {
    const tudo: Retangulo = { x: -5000, y: -5000, largura: 20_000, altura: 10_000 };

    expect(posicaoLivrePerto(inicio, tamanho, [tudo])).toEqual({ x: inicio.x, y: 5000 + 40 });
  });

  it("varre em passos do tamanho da janela mais a folga", () => {
    const doisNaVista: Retangulo[] = [
      { x: 1000, y: 500, ...tamanho },
      { x: 1000 + passoX, y: 500, largura: 320, altura: 280 },
    ];

    expect(posicaoLivrePerto(inicio, tamanho, doisNaVista)).toEqual({ x: inicio.x + 2 * passoX, y: inicio.y });
  });
});

describe("organizarComNotas", () => {
  const terminais = ["a", "b"].map((id) => ({ id, largura: 600, altura: 500 }));

  it("não mexe na grade dos terminais e põe as notas em coluna à direita dela", () => {
    const notas = [
      { id: "n1", largura: 320, altura: 280 },
      { id: "n2", largura: 320, altura: ALTURA_DA_NOTA_MINIMIZADA },
    ];
    const posicoes = organizarComNotas(terminais, notas);
    const grade = organizarEmGrade(terminais);

    expect(posicoes.a).toEqual(grade.a);
    expect(posicoes.b).toEqual(grade.b);
    expect(posicoes.n1?.x).toBeGreaterThan((grade.b?.x ?? 0) + 600);
    expect(posicoes.n2).toEqual({ x: posicoes.n1?.x, y: 280 + 24 });
  });

  it("sem terminais, as notas começam no canto e quebram em colunas de quatro", () => {
    const notas = ["n1", "n2", "n3", "n4", "n5"].map((id) => ({ id, largura: 300, altura: 200 }));
    const posicoes = organizarComNotas([], notas);

    expect(posicoes.n1).toEqual({ x: 0, y: 0 });
    expect(posicoes.n4?.x).toBe(0);
    expect(posicoes.n5).toEqual({ x: 300 + 24, y: 0 });
  });
});

describe("bixinhos limpos no armazenamento", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("salva e lê de volta, por orquestrador, sobrevivendo a um F5", () => {
    salvarBixinhosLimpos(new Map([["o1", { turnoId: "t1", subagentes: ["s1", "s2"] }]]));

    expect(lerBixinhosLimpos()).toEqual(new Map([["o1", { turnoId: "t1", subagentes: ["s1", "s2"] }]]));
  });

  it.each([null, "", "não é json", "[]", "5", JSON.stringify({ o1: { turnoId: 1, subagentes: "s1" } })])(
    "ignora conteúdo corrompido: %s",
    (texto) => {
      expect(interpretarBixinhosLimpos(texto)).toEqual(new Map());
    },
  );

  it("descarta só os orquestradores com limpeza corrompida", () => {
    const texto = JSON.stringify({ bom: { turnoId: "t1", subagentes: ["s1"] }, ruim: { turnoId: "t1", subagentes: [1] } });

    expect([...interpretarBixinhosLimpos(texto).keys()]).toEqual(["bom"]);
  });

  it("não quebra a tela sem armazenamento", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("localStorage bloqueado");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("cota excedida");
    });

    expect(lerBixinhosLimpos()).toEqual(new Map());
    expect(() => salvarBixinhosLimpos(new Map([["o1", { turnoId: "t1", subagentes: ["s1"] }]]))).not.toThrow();
  });
});

describe("shells no layout", () => {
  afterEach(() => localStorage.clear());

  it("grava e lê de volta posição, tamanho, terminal do servidor, pasta e orquestrador", () => {
    const solto = novoShell("s1", { x: 10.4, y: 20.6 }, { terminalId: "t1", pasta: "/p/app", orquestradorId: null }, 700, 420);
    const ligado = novoShell("s2", { x: 800, y: 0 }, { terminalId: "t2", pasta: "/p/api", orquestradorId: "o1" });

    salvarLayout(layoutDosNos([novoTerminal("o1", { x: 0, y: 0 }, 600, 500), solto, ligado], null));
    const lido = lerLayout();

    expect(lido.shells).toEqual({
      s1: { x: 10, y: 21, largura: 700, altura: 420, terminalId: "t1", pasta: "/p/app", orquestradorId: null },
      s2: {
        x: 800,
        y: 0,
        largura: TAMANHO_DO_SHELL.largura,
        altura: TAMANHO_DO_SHELL.altura,
        terminalId: "t2",
        pasta: "/p/api",
        orquestradorId: "o1",
      },
    });

    // De volta ao canvas: o bloco religa ao mesmo terminal do servidor.
    const s2 = nosDoLayout(lido).filter(ehShell).find((no) => no.id === idDoNoDoShell("s2"));
    expect(s2?.data).toEqual({ shellId: "s2", terminalId: "t2", pasta: "/p/api", orquestradorId: "o1" });
    expect(s2).toMatchObject({ position: { x: 800, y: 0 }, width: TAMANHO_DO_SHELL.largura });
  });

  it("minimizado: grava a altura do shell aberto e volta minimizado; aberto, sem o campo", () => {
    const aberto = { ...novoShell("s1", { x: 0, y: 0 }, { terminalId: "t1", pasta: "/p", orquestradorId: null }, 640, 400), height: 410 };
    const minimizado = minimizarOuRestaurar(aberto);
    expect(minimizado).toMatchObject({ height: ALTURA_DA_NOTA_MINIMIZADA, data: { minimizada: true, alturaAberta: 410 } });

    salvarLayout(layoutDosNos([minimizado], null));
    expect(lerLayout().shells.s1).toEqual({ x: 0, y: 0, largura: 640, altura: 410, terminalId: "t1", pasta: "/p", orquestradorId: null, minimizada: true });

    const volta = nosDoLayout(lerLayout()).filter(ehShell)[0];
    expect(volta).toMatchObject({ height: ALTURA_DA_NOTA_MINIMIZADA, data: { minimizada: true, alturaAberta: 410 } });
    expect(volta === undefined ? null : minimizarOuRestaurar(volta)).toMatchObject({ height: 410, data: { minimizada: false } });

    salvarLayout(layoutDosNos([aberto], null));
    expect(lerLayout().shells.s1).not.toHaveProperty("minimizada");
  });

  it("um layout antigo, sem shells, vale como nenhum shell", () => {
    const antigo = JSON.stringify({ terminais: {}, previas: {} });

    expect(interpretarLayout(antigo).shells).toEqual({});
    expect(nosDoLayout(interpretarLayout(antigo)).filter(ehShell)).toEqual([]);
  });

  it("descarta só os shells corrompidos ou sem terminal ou pasta; orquestrador inválido fica solto", () => {
    const texto = JSON.stringify({
      shells: {
        bom: { x: 0, y: 0, largura: 640, altura: 400, terminalId: "t1", pasta: "/p", orquestradorId: 5 },
        semTerminal: { x: 0, y: 0, largura: 640, altura: 400, pasta: "/p" },
        semPasta: { x: 0, y: 0, largura: 640, altura: 400, terminalId: "t2", pasta: "" },
        torto: { x: "a", y: 0, largura: 640, altura: 400, terminalId: "t3", pasta: "/p" },
      },
    });

    expect(interpretarLayout(texto).shells).toEqual({
      bom: { x: 0, y: 0, largura: 640, altura: 400, terminalId: "t1", pasta: "/p", orquestradorId: null },
    });
    expect(interpretarLayout(JSON.stringify({ shells: 5 })).shells).toEqual({});
  });
});

describe("artefato e navegador do agente minimizados no layout", () => {
  afterEach(() => localStorage.clear());

  it("gravam a altura da janela aberta e voltam minimizados; abertos, sem o campo, como nos layouts antigos", () => {
    const artefato = minimizarOuRestaurar({ ...novoNoDeArtefato("a1", { x: 0, y: 0 }, 640, 480), height: 470 });
    const navegador = minimizarOuRestaurar(novoNavegador("o1", { x: 700, y: 0 }, 800, 600));
    expect(artefato).toMatchObject({ height: ALTURA_DA_NOTA_MINIMIZADA, data: { artefatoId: "a1", minimizada: true, alturaAberta: 470 } });

    salvarLayout(layoutDosNos([artefato, navegador], null));
    const lido = lerLayout();
    expect(lido.artefatos).toEqual({ a1: { x: 0, y: 0, largura: 640, altura: 470, minimizada: true } });
    expect(lido.navegadores).toEqual({ o1: { x: 700, y: 0, largura: 800, altura: 600, minimizada: true } });

    const volta = nosDoLayout(lido);
    expect(volta.find((no) => no.id === "artefato:a1")).toMatchObject({ height: ALTURA_DA_NOTA_MINIMIZADA, data: { minimizada: true, alturaAberta: 470 } });
    const navegadorDeVolta = volta.filter(ehNavegador)[0];
    expect(navegadorDeVolta).toMatchObject({ height: ALTURA_DA_NOTA_MINIMIZADA, data: { minimizada: true, alturaAberta: 600 } });
    expect(navegadorDeVolta === undefined ? null : minimizarOuRestaurar(navegadorDeVolta)).toMatchObject({ height: 600, data: { minimizada: false } });

    salvarLayout(layoutDosNos([novoNoDeArtefato("a1", { x: 0, y: 0 }), novoNavegador("o1", { x: 700, y: 0 })], null));
    expect(lerLayout().artefatos.a1).not.toHaveProperty("minimizada");
    expect(lerLayout().navegadores?.o1).not.toHaveProperty("minimizada");
  });

  it("um valor que não é true em `minimizada` vale como aberta", () => {
    const texto = JSON.stringify({ artefatos: { a1: { x: 0, y: 0, largura: 640, altura: 480, minimizada: "sim" } } });

    expect(interpretarLayout(texto).artefatos).toEqual({ a1: { x: 0, y: 0, largura: 640, altura: 480 } });
  });
});

describe("navegadores do agente no layout", () => {
  afterEach(() => localStorage.clear());

  it("grava e lê de volta posição e tamanho, por Orquestrador; o nó volta com os dois", () => {
    const terminal = novoTerminal("o1", { x: 0, y: 0 }, 600, 500);
    const navegador = novoNavegador("o1", { x: 700.4, y: 20.6 }, 800, 600);

    salvarLayout(layoutDosNos([terminal, navegador], { x: 5, y: 6, zoom: 1 }));
    const lido = lerLayout();

    expect(lido.navegadores).toEqual({ o1: { x: 700, y: 21, largura: 800, altura: 600 } });
    const volta = nosDoLayout(lido).filter(ehNavegador);
    expect(volta).toHaveLength(1);
    expect(volta[0]).toMatchObject({
      id: idDoNoDoNavegador("o1"),
      data: { orquestradorId: "o1" },
      position: { x: 700, y: 21 },
      width: 800,
      height: 600,
    });
  });

  it("fechar o último navegador tira o campo do layout salvo", () => {
    salvarLayout(layoutDosNos([novoNavegador("o1", { x: 0, y: 0 })], null));
    expect(lerLayout().navegadores).toBeDefined();

    salvarLayout(layoutDosNos([], null));
    expect(lerLayout()).not.toHaveProperty("navegadores");
    expect(JSON.parse(localStorage.getItem("orquestrador-agentes:canvas:v1") ?? "{}")).not.toHaveProperty("navegadores");
  });

  it("um layout antigo, sem o campo, vale como nenhum navegador, e o layout vazio segue como era", () => {
    const antigo = JSON.stringify({ terminais: {}, previas: {} });

    expect(interpretarLayout(antigo).navegadores).toBeUndefined();
    expect(nosDoLayout(interpretarLayout(antigo)).filter(ehNavegador)).toEqual([]);
    expect(interpretarLayout(null)).toEqual({ terminais: {}, notas: {}, artefatos: {}, previas: {}, shells: {}, viewport: null });
  });

  it("descarta só os retângulos corrompidos", () => {
    const texto = JSON.stringify({
      navegadores: {
        bom: { x: 0, y: 0, largura: 760, altura: 560 },
        torto: { x: "a", y: 0, largura: 760, altura: 560 },
      },
    });

    expect(interpretarLayout(texto).navegadores).toEqual({ bom: { x: 0, y: 0, largura: 760, altura: 560 } });
    expect(interpretarLayout(JSON.stringify({ navegadores: 5 })).navegadores).toBeUndefined();
  });

  it("gravar o desenho não apaga os navegadores salvos", () => {
    salvarLayout(layoutDosNos([novoNavegador("o1", { x: 10, y: 10 })], null));

    salvarDesenho([{ id: "t1", tipo: "linha", cor: "azul", espessura: 2, pontos: [{ x: 0, y: 0 }, { x: 5, y: 5 }] }]);

    expect(lerLayout().navegadores).toEqual({ o1: { x: 10, y: 10, largura: 760, altura: 560 } });
  });
});

describe("ações da barra do grupo", () => {
  // Três janelas espalhadas: a de cima à esquerda, a larga no meio e a baixa à direita.
  const janelas: JanelaNoCanvas[] = [
    { id: "a", x: 0, y: 100, largura: 200, altura: 100 },
    { id: "b", x: 300, y: 0, largura: 400, altura: 300 },
    { id: "c", x: 900, y: 50, largura: 100, altura: 50 },
  ];

  /** Nenhuma janela, nas posições novas, cobre outra do grupo nem uma das `outras`. */
  function semSobreposicao(
    grupo: readonly JanelaNoCanvas[],
    posicoes: Record<string, Ponto>,
    outras: readonly Retangulo[] = [],
  ): boolean {
    const movidas = grupo.map((janela) => ({ ...janela, ...posicoes[janela.id] }));
    return movidas.every(
      (janela, indice) =>
        !movidas.some((outra, outroIndice) => outroIndice !== indice && sobrepoe(janela, outra)) &&
        !outras.some((outra) => sobrepoe(janela, outra)),
    );
  }

  it("alinha à esquerda, ao centro e à direita do contorno do grupo, sem mexer no y quando nada se cobre", () => {
    // Uma coluna com folga entre as duas: alinhadas, continuam uma sobre a outra só na vista, sem se cobrir.
    const coluna: JanelaNoCanvas[] = [
      { id: "a", x: 0, y: 0, largura: 200, altura: 100 },
      { id: "b", x: 300, y: 200, largura: 400, altura: 100 },
    ];

    expect(alinharJanelas(coluna, "esquerda")).toEqual({ a: { x: 0, y: 0 }, b: { x: 0, y: 200 } });
    // O contorno vai de 0 a 700: o centro é 350.
    expect(alinharJanelas(coluna, "centro")).toEqual({ a: { x: 250, y: 0 }, b: { x: 150, y: 200 } });
    expect(alinharJanelas(coluna, "direita")).toEqual({ a: { x: 500, y: 0 }, b: { x: 300, y: 200 } });
  });

  it("alinhar na horizontal janelas lado a lado não as empilha uma sobre a outra: desce o mínimo, com margem", () => {
    // As três se cruzam no y: no mesmo x, cairiam umas sobre as outras. Na ordem do topo (b, c, a), cada
    // uma que cobriria outra desce para logo abaixo dela.
    const m = MARGEM_DO_LADO_A_LADO;
    expect(alinharJanelas(janelas, "esquerda")).toEqual({
      b: { x: 0, y: 0 },
      c: { x: 0, y: 300 + m },
      a: { x: 0, y: 300 + m + 50 + m },
    });
    expect(alinharJanelas(janelas, "centro")).toEqual({
      b: { x: 300, y: 0 },
      c: { x: 450, y: 300 + m },
      a: { x: 400, y: 300 + m + 50 + m },
    });
    expect(alinharJanelas(janelas, "direita")).toEqual({
      b: { x: 600, y: 0 },
      c: { x: 900, y: 300 + m },
      a: { x: 800, y: 300 + m + 50 + m },
    });
    for (const como of ["esquerda", "centro", "direita", "topo", "meio", "base"] as const) {
      expect(semSobreposicao(janelas, alinharJanelas(janelas, como))).toBe(true);
    }
  });

  it("alinhar ao topo telas empilhadas na mesma coluna as põe lado a lado, com margem, em vez de uma sobre a outra", () => {
    const empilhadas: JanelaNoCanvas[] = [
      { id: "cima", x: 0, y: 0, largura: 600, altura: 520 },
      { id: "baixo", x: 0, y: 600, largura: 600, altura: 520 },
    ];

    expect(alinharJanelas(empilhadas, "topo")).toEqual({
      cima: { x: 0, y: 0 },
      baixo: { x: 600 + MARGEM_DO_LADO_A_LADO, y: 0 },
    });
    expect(alinharJanelas(empilhadas, "base")).toEqual({
      cima: { x: 0, y: 600 },
      baixo: { x: 600 + MARGEM_DO_LADO_A_LADO, y: 600 },
    });
  });

  it("alinhar não deixa o grupo sobre uma tela fora da seleção: vai inteiro para a área livre mais perto", () => {
    const grupo: JanelaNoCanvas[] = [
      { id: "p", x: 0, y: 0, largura: 600, altura: 520 },
      { id: "q", x: 1500, y: 700, largura: 600, altura: 520 },
    ];
    // Bem onde "q" pararia ao subir para o topo.
    const fora: Retangulo[] = [{ x: 1500, y: 0, largura: 600, altura: 520 }];

    const posicoes = alinharJanelas(grupo, "topo", fora);

    expect(semSobreposicao(grupo, posicoes, fora)).toBe(true);
    // O arranjo do grupo fica: os dois no mesmo topo, à mesma distância.
    expect(posicoes.q?.y).toBe(posicoes.p?.y);
    expect((posicoes.q?.x ?? 0) - (posicoes.p?.x ?? 0)).toBe(1500);
    // Sem nada no caminho, as outras telas não mudam nada.
    expect(alinharJanelas(grupo, "topo", [{ x: 5000, y: 5000, largura: 100, altura: 100 }])).toEqual(
      alinharJanelas(grupo, "topo"),
    );
  });

  it("alinha ao topo, ao meio e à base do contorno, sem mexer no x", () => {
    expect(alinharJanelas(janelas, "topo")).toEqual({ a: { x: 0, y: 0 }, b: { x: 300, y: 0 }, c: { x: 900, y: 0 } });
    // O contorno vai de 0 a 300: o meio é 150.
    expect(alinharJanelas(janelas, "meio")).toEqual({ a: { x: 0, y: 100 }, b: { x: 300, y: 0 }, c: { x: 900, y: 125 } });
    expect(alinharJanelas(janelas, "base")).toEqual({ a: { x: 0, y: 200 }, b: { x: 300, y: 0 }, c: { x: 900, y: 250 } });
  });

  it("arredonda o centro e devolve vazio sem janelas", () => {
    const impares: JanelaNoCanvas[] = [
      { id: "a", x: 0, y: 0, largura: 101, altura: 10 },
      { id: "b", x: 0, y: 20, largura: 50, altura: 10 },
    ];

    expect(alinharJanelas(impares, "centro").b).toEqual({ x: 26, y: 20 });
    expect(alinharJanelas([], "esquerda")).toEqual({});
  });

  it("distribui na horizontal: as pontas ficam e os vãos entre vizinhas ficam iguais", () => {
    // Espaço total 1000, larguras somam 700: dois vãos de 150.
    const posicoes = distribuirJanelas(janelas, "horizontal");

    expect(posicoes).toEqual({ a: { x: 0, y: 100 }, b: { x: 350, y: 0 }, c: { x: 900, y: 50 } });
  });

  it("distribui na vertical pela ordem do topo, sem mexer no x", () => {
    const empilhadas: JanelaNoCanvas[] = [
      { id: "a", x: 10, y: 0, largura: 100, altura: 100 },
      { id: "b", x: 20, y: 500, largura: 100, altura: 100 },
      { id: "c", x: 30, y: 120, largura: 100, altura: 200 },
    ];

    // De 0 a 600, alturas somam 400: dois vãos de 100. A ordem é a, c, b.
    expect(distribuirJanelas(empilhadas, "vertical")).toEqual({
      a: { x: 10, y: 0 },
      c: { x: 30, y: 200 },
      b: { x: 20, y: 500 },
    });
  });

  it("distribuir quando as larguras somam mais que o espaço não sobrepõe: o vão vira a margem e o grupo cresce", () => {
    // De 0 a 1200, mas as larguras somam 1800: o vão seria de -300.
    const apertadas: JanelaNoCanvas[] = [
      { id: "a", x: 0, y: 0, largura: 600, altura: 520 },
      { id: "b", x: 300, y: 40, largura: 600, altura: 520 },
      { id: "c", x: 600, y: 80, largura: 600, altura: 520 },
    ];
    const m = MARGEM_DO_LADO_A_LADO;

    expect(distribuirJanelas(apertadas, "horizontal")).toEqual({
      a: { x: 0, y: 0 },
      b: { x: 600 + m, y: 40 },
      c: { x: 1200 + 2 * m, y: 80 },
    });
    // Um vão positivo, mas menor que a margem, também vira a margem.
    const juntas = apertadas.map((janela, indice) => ({ ...janela, x: 0, y: indice * 530 }));
    expect(distribuirJanelas(juntas, "vertical")).toEqual({
      a: { x: 0, y: 0 },
      b: { x: 0, y: 520 + m },
      c: { x: 0, y: 1040 + 2 * m },
    });
  });

  it("distribuir não deixa o grupo sobre uma tela fora da seleção", () => {
    const apertadas: JanelaNoCanvas[] = [
      { id: "a", x: 0, y: 0, largura: 600, altura: 520 },
      { id: "b", x: 300, y: 0, largura: 600, altura: 520 },
      { id: "c", x: 600, y: 0, largura: 600, altura: 520 },
    ];
    // Logo à direita do grupo: o grupo, ao crescer, cairia sobre ela.
    const fora: Retangulo[] = [{ x: 1300, y: 0, largura: 600, altura: 520 }];

    const posicoes = distribuirJanelas(apertadas, "horizontal", fora);

    expect(semSobreposicao(apertadas, posicoes, fora)).toBe(true);
  });

  it("com menos de três janelas, distribuir não move nada", () => {
    expect(distribuirJanelas(janelas.slice(0, 2), "horizontal")).toEqual({ a: { x: 0, y: 100 }, b: { x: 300, y: 0 } });
  });

  it("lado a lado: até três numa fileira, a partir do canto do grupo, na ordem da esquerda para a direita", () => {
    const posicoes = janelasLadoALado(janelas);

    // O canto do grupo é (0, 0); "a" está um pouco abaixo, mas na mesma faixa de "b".
    expect(posicoes).toEqual({
      a: { x: 0, y: 0 },
      b: { x: 200 + MARGEM_DO_LADO_A_LADO, y: 0 },
      c: { x: 200 + 400 + 2 * MARGEM_DO_LADO_A_LADO, y: 0 },
    });
  });

  it("lado a lado: quatro viram uma grade 2 × 2 na ordem de leitura; a fileira tem a altura da mais alta", () => {
    const quatro: JanelaNoCanvas[] = [
      { id: "d", x: 800, y: 900, largura: 100, altura: 100 },
      { id: "a", x: 50, y: 40, largura: 300, altura: 200 },
      { id: "c", x: 0, y: 900, largura: 100, altura: 100 },
      { id: "b", x: 600, y: 0, largura: 100, altura: 400 },
    ];

    expect(janelasLadoALado(quatro, 10)).toEqual({
      a: { x: 0, y: 0 },
      b: { x: 310, y: 0 },
      c: { x: 0, y: 410 },
      d: { x: 110, y: 410 },
    });
    expect(janelasLadoALado([])).toEqual({});
  });

  it("lado a lado: cinco a nove ficam em fileiras de três", () => {
    const cinco: JanelaNoCanvas[] = Array.from({ length: 5 }, (_, indice) => ({
      id: `j${indice}`,
      x: indice * 1000,
      y: 0,
      largura: 100,
      altura: 100,
    }));

    const posicoes = janelasLadoALado(cinco, 0);

    expect(posicoes.j2).toEqual({ x: 200, y: 0 });
    expect(posicoes.j3).toEqual({ x: 0, y: 100 });
    expect(posicoes.j4).toEqual({ x: 100, y: 100 });
  });

  it("lado a lado não começa sobre uma tela fora da seleção: a grade vai inteira para a área livre mais perto", () => {
    const grupo: JanelaNoCanvas[] = [
      { id: "p", x: 0, y: 0, largura: 600, altura: 520 },
      { id: "q", x: 0, y: 2000, largura: 600, altura: 520 },
    ];
    // Entre as duas na vista, bem onde "q" pararia ao lado de "p".
    const fora: Retangulo[] = [{ x: 700, y: 0, largura: 600, altura: 520 }];

    const posicoes = janelasLadoALado(grupo, MARGEM_DO_LADO_A_LADO, fora);

    expect(semSobreposicao(grupo, posicoes, fora)).toBe(true);
    expect(posicoes.q?.y).toBe(posicoes.p?.y);
    expect((posicoes.q?.x ?? 0) - (posicoes.p?.x ?? 0)).toBe(600 + MARGEM_DO_LADO_A_LADO);
  });
});

describe("desenho no layout", () => {
  afterEach(() => localStorage.clear());

  const CHAVE = "orquestrador-agentes:canvas:v1";
  const caneta: TracoDoDesenho = {
    id: "t1",
    tipo: "caneta",
    cor: "laranja",
    espessura: 3,
    pontos: [
      { x: 0, y: 0 },
      { x: 10.5, y: 4 },
      { x: 20, y: 12 },
    ],
  };
  const seta: TracoDoDesenho = {
    id: "t2",
    tipo: "seta",
    cor: "azul",
    espessura: 6,
    pontos: [
      { x: 100, y: 100 },
      { x: 300, y: 180 },
    ],
  };
  const texto: TracoDoDesenho = { id: "t3", tipo: "texto", cor: "claro", espessura: 2, pontos: [{ x: 5, y: 6 }], texto: "API" };

  it("um layout antigo, sem desenho, continua valendo e fica sem o campo", () => {
    const antigo = JSON.stringify({ terminais: { o1: { x: 0, y: 0, largura: 600, altura: 500 } }, viewport: null });

    const layout = interpretarLayout(antigo);

    expect(layout.desenho).toBeUndefined();
    expect(Object.keys(layout.terminais)).toEqual(["o1"]);
  });

  it("grava e lê de volta os traços, na ordem, sem mexer nas janelas nem na câmera", () => {
    salvarLayout(layoutDosNos([novoTerminal("o1", { x: 10, y: 20 }, 600, 500)], { x: 5, y: 6, zoom: 0.9 }));

    salvarDesenho([caneta, seta, texto]);
    const lido = lerLayout();

    expect(lido.desenho).toEqual([caneta, seta, texto]);
    expect(lido.terminais.o1).toEqual({ x: 10, y: 20, largura: 600, altura: 500 });
    expect(lido.viewport).toEqual({ x: 5, y: 6, zoom: 0.9 });
  });

  it("gravar o layout das janelas (sem o campo) mantém o desenho já salvo", () => {
    salvarDesenho([caneta]);

    salvarLayout(layoutDosNos([novoTerminal("o2", { x: 0, y: 0 }, 600, 500)], null));

    expect(lerLayout().desenho).toEqual([caneta]);
    expect(Object.keys(lerLayout().terminais)).toEqual(["o2"]);
  });

  it("sem traços (tudo apagado), o campo sai do armazenamento", () => {
    salvarDesenho([caneta]);
    salvarDesenho([]);

    expect(lerLayout().desenho).toBeUndefined();
    expect(JSON.parse(localStorage.getItem(CHAVE) ?? "{}")).not.toHaveProperty("desenho");
  });

  it("descarta só os traços inválidos, mantendo a ordem dos bons", () => {
    const invalidos: unknown[] = [
      { ...caneta, id: "" },
      { ...caneta, id: "tipo", tipo: "circulo" },
      { ...caneta, id: "cor", cor: "#ff0000" },
      { ...caneta, id: "espessura", espessura: 4 },
      { ...caneta, id: "sem-pontos", pontos: [] },
      { ...caneta, id: "ponto-ruim", pontos: [{ x: 0, y: "1" }] },
      { ...caneta, id: "ponto-infinito", pontos: [{ x: 0, y: null }] },
      { ...seta, id: "seta-de-tres", pontos: [...seta.pontos, { x: 1, y: 1 }] },
      { ...texto, id: "texto-vazio", texto: "   " },
      { ...texto, id: "texto-sem-texto", texto: undefined },
      { ...texto, id: "texto-longo", texto: "a".repeat(501) },
      "não é traço",
      null,
    ];
    const salvo = JSON.stringify({ desenho: [caneta, ...invalidos, { ...seta, extra: "fora" }, texto] });

    expect(interpretarLayout(salvo).desenho).toEqual([caneta, seta, texto]);
  });

  it("um desenho que não é lista vale como nenhum", () => {
    expect(interpretarLayout(JSON.stringify({ desenho: { t1: caneta } })).desenho).toBeUndefined();
  });

  it("gravar as janelas (todo fim de pan) não relê o armazenamento e pula o texto igual ao já gravado", () => {
    lerLayout();
    salvarDesenho([caneta, seta]);
    const ler = vi.spyOn(Storage.prototype, "getItem");
    const gravar = vi.spyOn(Storage.prototype, "setItem");
    try {
      const janelas = layoutDosNos([novoTerminal("o1", { x: 0, y: 0 }, 600, 500)], { x: 5, y: 6, zoom: 1 });
      salvarLayout(janelas);
      salvarLayout(layoutDosNos([novoTerminal("o1", { x: 0, y: 0 }, 600, 500)], { x: 5, y: 6, zoom: 1 }));

      expect(ler).not.toHaveBeenCalled();
      expect(gravar).toHaveBeenCalledTimes(1);
      // O texto gravado é o mesmo do JSON do layout inteiro, com o desenho no fim.
      expect(localStorage.getItem(CHAVE)).toBe(JSON.stringify({ ...janelas, desenho: [caneta, seta] }));

      salvarLayout(layoutDosNos([novoTerminal("o1", { x: 0, y: 0 }, 600, 500)], { x: 50, y: 6, zoom: 1 }));
      expect(gravar).toHaveBeenCalledTimes(2);
      expect(lerLayout()).toMatchObject({ viewport: { x: 50, y: 6, zoom: 1 }, desenho: [caneta, seta] });
    } finally {
      ler.mockRestore();
      gravar.mockRestore();
    }
  });

  it("outra janela gravou o layout: o desenho dela é mantido ao gravar as janelas daqui", () => {
    lerLayout();
    salvarDesenho([caneta]);
    const daOutraJanela = JSON.stringify({ terminais: {}, notas: {}, artefatos: {}, previas: {}, shells: {}, viewport: null, desenho: [seta] });
    localStorage.setItem(CHAVE, daOutraJanela);
    window.dispatchEvent(new StorageEvent("storage", { key: CHAVE, newValue: daOutraJanela }));

    salvarLayout(layoutDosNos([novoTerminal("o1", { x: 0, y: 0 }, 600, 500)], null));

    expect(lerLayout().desenho).toEqual([seta]);
    expect(Object.keys(lerLayout().terminais)).toEqual(["o1"]);
  });
});

describe("desenho da tela cheia no armazenamento", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  const CHAVE = "orquestrador-agentes:canvas:v1:desenho-da-tela-cheia";
  const seta: TracoDoDesenho = {
    id: "t1",
    tipo: "seta",
    cor: "azul",
    espessura: 3,
    pontos: [
      { x: 20, y: 80 },
      { x: 120, y: 80 },
    ],
  };
  const retangulo: TracoDoDesenho = { ...seta, id: "t2", tipo: "retangulo" };

  it("guarda por artefato, sem misturar nem tocar o desenho do canvas", () => {
    salvarDesenhoDaTelaCheia("a1", [seta]);
    salvarDesenhoDaTelaCheia("a2", [retangulo]);

    expect(lerDesenhoDaTelaCheia("a1")).toEqual([seta]);
    expect(lerDesenhoDaTelaCheia("a2")).toEqual([retangulo]);
    expect(lerDesenhoDaTelaCheia("a3")).toEqual([]);
    expect(Object.keys(JSON.parse(localStorage.getItem(CHAVE) ?? "{}"))).toEqual(["a1", "a2"]);
    expect(localStorage.getItem("orquestrador-agentes:canvas:v1")).toBeNull();
  });

  it("sem traços, o artefato sai do armazenamento", () => {
    salvarDesenhoDaTelaCheia("a1", [seta]);
    salvarDesenhoDaTelaCheia("a2", [retangulo]);
    salvarDesenhoDaTelaCheia("a1", []);

    expect(Object.keys(JSON.parse(localStorage.getItem(CHAVE) ?? "{}"))).toEqual(["a2"]);
  });

  it.each([null, "", "não é json", "[]", "5"])("ignora conteúdo corrompido: %s", (texto) => {
    expect(interpretarDesenhosDasTelasCheias(texto)).toEqual(new Map());
  });

  it("descarta o traço corrompido e o artefato sem nenhum traço válido; o resto fica", () => {
    const texto = JSON.stringify({
      bom: [seta, { ...seta, id: "x", cor: "roxo" }, "não é traço"],
      ruim: [{ ...seta, pontos: [] }],
      lixo: "não é lista",
    });

    expect(interpretarDesenhosDasTelasCheias(texto)).toEqual(new Map([["bom", [seta]]]));
  });

  it("não quebra a tela sem armazenamento", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("localStorage bloqueado");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("cota excedida");
    });

    expect(lerDesenhoDaTelaCheia("a1")).toEqual([]);
    expect(() => salvarDesenhoDaTelaCheia("a1", [seta])).not.toThrow();
  });
});
