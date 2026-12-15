import type { FraseDaLegenda } from "../../shared/escuta/LegendaDaEscuta";
import { escolherPerguntaEmFoco, frasesDaLegenda, perguntaAguardando, perguntaParaExibir } from "./apresentacaoDaTranscricao";

const frase = (id: string, texto: string, inicioMs: number, pergunta = false): FraseDaLegenda => ({
  id,
  texto,
  inicioMs,
  fimMs: inicioMs + 1_000,
  pergunta,
});

describe("perguntaParaExibir", () => {
  it("do enunciado com contexto, fica só a última frase terminada em ?", () => {
    const enunciado =
      "Então, para pessoas que estão nesse cenário, eles podem tolerar uma volatilidade. Por quê? Eles não vão precisar " +
      "desse dinheiro. Simples. Qual é a capital da França?";
    expect(perguntaParaExibir(enunciado)).toBe("Qual é a capital da França?");
  });

  it("pergunta curta demais leva a frase anterior junto", () => {
    expect(perguntaParaExibir("Eles toleram volatilidade. Por quê?")).toBe("Eles toleram volatilidade. Por quê?");
  });

  it("sem ?, as últimas 20 palavras com reticências; texto curto fica inteiro", () => {
    const palavras = Array.from({ length: 30 }, (_, i) => `p${i + 1}`);
    expect(perguntaParaExibir(palavras.join(" "))).toBe(`…${palavras.slice(10).join(" ")}`);
    expect(perguntaParaExibir("  me explica   o quicksort ")).toBe("me explica o quicksort");
  });

  it("a interrogação no meio vale: o que vem depois sem ? é descartado", () => {
    expect(perguntaParaExibir("Qual o prazo do projeto? Bom, vamos ver.")).toBe("Qual o prazo do projeto?");
  });
});

describe("escolherPerguntaEmFoco", () => {
  const frases = [frase("e1", "Bom dia.", 1_000), frase("e2", "Contexto longo. Qual o prazo do projeto?", 5_000, true)];

  it("sem pergunta marcada nem enviada: null", () => {
    expect(escolherPerguntaEmFoco([frase("e1", "Bom dia.", 1_000)], null)).toBeNull();
  });

  it("usa o enunciado marcado, cortado, e guarda o completo", () => {
    expect(escolherPerguntaEmFoco(frases, null)).toEqual({
      chave: "e2",
      texto: "Qual o prazo do projeto?",
      completo: "Contexto longo. Qual o prazo do projeto?",
      idDaFrase: "e2",
    });
  });

  it("prefere a reescrita pelo classificador quando ela é desta pergunta", () => {
    const foco = escolherPerguntaEmFoco(frases, { pergunta: "Qual é o prazo do projeto?", enviadaEmMs: 6_500 });
    expect(foco?.texto).toBe("Qual é o prazo do projeto?");
    expect(foco?.idDaFrase).toBe("e2");
  });

  it("uma enviada mais antiga que a pergunta marcada é ignorada", () => {
    const foco = escolherPerguntaEmFoco(frases, { pergunta: "Outra pergunta?", enviadaEmMs: 2_000 });
    expect(foco?.texto).toBe("Qual o prazo do projeto?");
  });
});

describe("perguntaAguardando", () => {
  const frases = [frase("e1", "Bom dia.", 1_000), frase("e2", "Contexto longo. Qual o prazo do projeto?", 5_000, true)];

  it("a marcada que ainda não foi entregue fica em destaque, cortada", () => {
    expect(perguntaAguardando(frases, null)?.texto).toBe("Qual o prazo do projeto?");
    expect(perguntaAguardando(frases, { pergunta: "Antiga?", enviadaEmMs: 2_000 })?.idDaFrase).toBe("e2");
  });

  it("a já entregue (enviada depois de a pergunta começar) não se repete", () => {
    expect(perguntaAguardando(frases, { pergunta: "Qual é o prazo?", enviadaEmMs: 6_500 })).toBeNull();
  });

  it("sem pergunta marcada, ou quando a fala seguiu e ela saiu da legenda: null", () => {
    expect(perguntaAguardando([frase("e1", "Bom dia.", 1_000)], null)).toBeNull();
    const depois = [frase("e3", "a.", 7_000), frase("e4", "b.", 8_000), frase("e5", "c.", 9_000)];
    expect(perguntaAguardando([...frases, ...depois], null)).toBeNull();
    expect(perguntaAguardando([...frases, ...depois.slice(0, 2)], null)?.idDaFrase).toBe("e2");
  });
});

describe("frasesDaLegenda", () => {
  const frases = [
    frase("e1", "um", 1),
    frase("e2", "dois?", 2, true),
    frase("e3", "três", 3),
    frase("e4", "quatro", 4),
    frase("e5", "cinco", 5),
    frase("e6", "seis", 6),
  ];

  it("só o que veio depois da pergunta, e no máximo as últimas 3", () => {
    expect(frasesDaLegenda(frases, "e2").map((f) => f.id)).toEqual(["e4", "e5", "e6"]);
    expect(frasesDaLegenda(frases.slice(0, 3), "e2").map((f) => f.id)).toEqual(["e3"]);
  });

  it("sem pergunta (ou com id que não está mais na legenda), as últimas", () => {
    expect(frasesDaLegenda(frases, null, 2).map((f) => f.id)).toEqual(["e5", "e6"]);
    expect(frasesDaLegenda(frases, "sumiu", 1).map((f) => f.id)).toEqual(["e6"]);
  });
});
