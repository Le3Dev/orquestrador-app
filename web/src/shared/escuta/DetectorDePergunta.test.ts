import {
  ALUCINACOES_CONHECIDAS,
  avaliar,
  DetectorDePergunta,
  ehAlucinacao,
  ehAlucinacaoConhecida,
  ehRepeticaoEmLaco,
  EXPRESSOES_DE_PEDIDO,
  EXPRESSOES_DE_PERGUNTA_FORTE,
  MINIMO_DE_PALAVRAS_DO_SINAL_FORTE,
  PALAVRAS_INTERROGATIVAS,
  perguntasFortesNoTexto,
  sinalForte,
  terminaEmInterrogacao,
  TERMOS_TECNICOS,
} from "./DetectorDePergunta";

describe("DetectorDePergunta.avaliar", () => {
  it("interrogação no fim, mesmo com espaços e aspas depois", () => {
    expect(avaliar("Você já trabalhou com Kubernetes?")).toEqual({ candidata: true, motivo: "interrogacao", sinalForte: false });
    expect(avaliar('Ele disse "isso escala?"  ')).toEqual({ candidata: true, motivo: "interrogacao", sinalForte: false });
    // O "?" no meio não conta como interrogação; aqui a frase passa pela interrogativa ("será").
    expect(avaliar("Será? Acho que não.")).toEqual({ candidata: true, motivo: "interrogativa", sinalForte: false });
    expect(avaliar("Sério? Acho que não.")).toEqual({ candidata: false, motivo: null, sinalForte: false });
  });

  it("palavra interrogativa em qualquer posição, com 4+ palavras, é candidata (motivo interrogativa)", () => {
    for (const texto of [
      "pessoal agora eu queria saber quem vai apresentar hoje",
      "e aí quando a gente sobe o servidor",
      "então você sabe onde fica o arquivo de configuração",
      "so tell me what you think about it",
      "Quando a gente sobe o servidor", // no começo, sem "?"
    ]) {
      expect(avaliar(texto)).toEqual({ candidata: true, motivo: "interrogativa", sinalForte: false });
    }
  });

  it("a interrogativa precisa ser palavra inteira e o texto ter ao menos 4 palavras", () => {
    expect(MINIMO_DE_PALAVRAS_DO_SINAL_FORTE).toBe(4);
    expect(avaliar("saber quem foi")).toEqual({ candidata: false, motivo: null, sinalForte: false }); // 3 palavras
    expect(avaliar("uma comoção geral no evento")).toEqual({ candidata: false, motivo: null, sinalForte: false }); // "como" só como pedaço
    expect(avaliar("a qualidade ficou ótima hoje")).toEqual({ candidata: false, motivo: null, sinalForte: false }); // "qual" só como pedaço
  });

  it("pedido e termo técnico vêm antes da interrogativa na ordem dos motivos", () => {
    expect(avaliar("Como faço pra subir o servidor")).toEqual({ candidata: true, motivo: "pedido", sinalForte: false });
    expect(avaliar("onde fica o array de inteiros")).toEqual({ candidata: true, motivo: "termo_tecnico", sinalForte: false });
  });

  it("pedidos em português, com e sem acento, sem diferenciar maiúsculas", () => {
    for (const texto of [
      "Resolva esse exercício pra mim",
      "Agora implemente a função de cadastro",
      "EXPLICA melhor essa parte",
      "Como faço pra subir o servidor",
      "como eu faco isso no git",
      "Então qual é a melhor abordagem.",
      "o que e uma closure",
      "me ajuda aqui com esse erro",
      "a gente precisa resolver esse bug hoje",
      "crie uma tabela de usuários",
    ]) {
      expect(avaliar(texto)).toEqual({ candidata: true, motivo: "pedido", sinalForte: false });
    }
  });

  it("pedidos em inglês", () => {
    for (const texto of [
      "Solve this one for me",
      "Please implement the cache layer",
      "how does the event loop work",
      "What's the difference here",
      "what is a closure",
      "Can you walk me through it",
      "Write a function that returns the sum",
    ]) {
      expect(avaliar(texto)).toEqual({ candidata: true, motivo: "pedido", sinalForte: false });
    }
  });

  it("termos técnicos de entrevista", () => {
    for (const texto of [
      "esse é um problema clássico do LeetCode",
      "temos um array de inteiros ordenado",
      "isso roda em O de N no pior caso",
      "dá pra usar programação dinâmica aqui",
      "a árvore binária precisa estar balanceada",
      "the classic two sum problem",
    ]) {
      expect(avaliar(texto)).toEqual({ candidata: true, motivo: "termo_tecnico", sinalForte: false });
    }
  });

  it("casa por palavra inteira, não por pedaço de palavra", () => {
    expect(avaliar("eu criei o projeto ontem")).toEqual({ candidata: false, motivo: null, sinalForte: false });
    expect(avaliar("resolvido o problema da reunião")).toEqual({ candidata: false, motivo: null, sinalForte: false });
    expect(avaliar("o arrayzinho ficou bonito")).toEqual({ candidata: false, motivo: null, sinalForte: false });
  });

  it("conversa comum não é candidata", () => {
    expect(avaliar("Bom dia, pessoal, vamos começar a reunião.")).toEqual({ candidata: false, motivo: null, sinalForte: false });
    expect(avaliar("Ontem choveu bastante aqui em São Paulo.")).toEqual({ candidata: false, motivo: null, sinalForte: false });
  });

  it("alucinação nunca é candidata, mesmo com interrogação", () => {
    expect(avaliar("Obrigado.")).toEqual({ candidata: false, motivo: null, sinalForte: false });
    expect(avaliar("Qual?")).toEqual({ candidata: false, motivo: null, sinalForte: false });
    expect(avaliar("[Música]")).toEqual({ candidata: false, motivo: null, sinalForte: false });
    expect(avaliar("Legendas pela comunidade Amara.org, qual é a próxima")).toEqual({ candidata: false, motivo: null, sinalForte: false });
  });

  it("pergunta com o sinal forte sai marcada na avaliação", () => {
    expect(avaliar("Qual a complexidade do quicksort?")).toEqual({ candidata: true, motivo: "interrogacao", sinalForte: true });
  });

  it("expressão de pergunta forte no meio dá sinal forte só com o ? no fim", () => {
    expect(avaliar("pessoal queria saber qual a complexidade do quicksort?")).toEqual({
      candidata: true,
      motivo: "interrogacao",
      sinalForte: true,
    });
    expect(avaliar("pessoal queria saber qual a complexidade do quicksort").sinalForte).toBe(false);
  });

  it("interrogativa solta no meio, mesmo com o ? no fim, continua indo ao servidor", () => {
    expect(avaliar("pessoal queria saber quando sai a versão?")).toEqual({
      candidata: true,
      motivo: "interrogacao",
      sinalForte: false,
    });
  });

  it("o objeto do serviço expõe as mesmas funções", () => {
    expect(DetectorDePergunta.avaliar).toBe(avaliar);
    expect(DetectorDePergunta.ehAlucinacao).toBe(ehAlucinacao);
    expect(DetectorDePergunta.ehAlucinacaoConhecida).toBe(ehAlucinacaoConhecida);
    expect(DetectorDePergunta.sinalForte).toBe(sinalForte);
    expect(DetectorDePergunta.terminaEmInterrogacao).toBe(terminaEmInterrogacao);
  });
});

describe("DetectorDePergunta.terminaEmInterrogacao", () => {
  it("termina em ? (ou ？), ignorando espaços e aspas no fim; o ? no meio não conta", () => {
    expect(terminaEmInterrogacao("Qual a complexidade?")).toBe(true);
    expect(terminaEmInterrogacao('Ele disse "isso escala?"  ')).toBe(true);
    expect(terminaEmInterrogacao("Tudo bem？")).toBe(true);
    expect(terminaEmInterrogacao("Será? Acho que não.")).toBe(false);
    expect(terminaEmInterrogacao("")).toBe(false);
  });
});

describe("DetectorDePergunta.sinalForte", () => {
  it("termina em ?, tem 4+ palavras e começa por palavra interrogativa, em português ou inglês", () => {
    expect(MINIMO_DE_PALAVRAS_DO_SINAL_FORTE).toBe(4);
    for (const texto of [
      "Qual a complexidade do quicksort?",
      "Como inverter uma lista ligada?",
      "Por que isso acontece aqui?",
      "O que é uma closure?",
      "Quanto tempo leva isso?",
      "Será que dá pra otimizar?",
      "What is a closure exactly?",
      "How does the event loop work?",
      "Can you explain dynamic programming?",
      "  qual é a diferença entre eles?  ",
    ]) {
      expect(sinalForte(texto)).toBe(true);
    }
  });

  it("termina em ?, tem 4+ palavras e uma expressão de pergunta forte em qualquer posição", () => {
    for (const texto of [
      "Me explica como inverter uma lista ligada?",
      "E como funciona um heap?",
      "Pessoal, qual a diferença entre TCP e UDP?",
      "Então você pode resolver o two sum?",
      "Tá, e por que isso estoura a pilha?",
      "Ok so what is a closure?",
      "Alright, can you explain the event loop?",
      "And how does garbage collection work?",
    ]) {
      expect(sinalForte(texto)).toBe(true);
    }
  });

  it("sem o ?, com menos de 4 palavras ou sem interrogativa no começo nem expressão forte, não é sinal forte", () => {
    for (const texto of [
      "Qual a complexidade do quicksort", // sem "?"
      "Me explica como inverter uma lista ligada", // expressão forte, mas sem "?"
      "Como assim, cara?", // 3 palavras
      "Qual é?",
      "E por que?", // expressão forte, mas 3 palavras
      "Você já trabalhou com Kubernetes?", // não começa por interrogativa
      "Comoção geral no evento hoje?", // "como" só como pedaço de palavra
      "Isso é assim como eu falei?", // "como" solto no meio é ambíguo
      "Ele sabe quando volta hoje?", // "quando" solto no meio é ambíguo
      "Você explicou isso ontem, né?", // "explicou" não é "explique"
      "That is the plan, right?", // "is" solto no meio não conta
    ]) {
      expect(sinalForte(texto)).toBe(false);
    }
  });

  it("vale a última frase que começa por interrogativa, com ou sem um vocativo curto antes", () => {
    for (const texto of [
      "Pessoal, quantos planetas existem no sistema solar?",
      "Gente, como faz pra subir o servidor?",
      "E aí, quanto custa esse plano anual?",
      "Bom, vamos lá. Quando sai a versão nova?",
      "Isso eu entendi. Pessoal, onde fica o arquivo de configuração?",
    ]) {
      expect(sinalForte(texto)).toBe(true);
    }
  });

  it("o vocativo não conta para o mínimo de palavras, e oração longa antes da vírgula não é vocativo", () => {
    for (const texto of [
      "Pessoal, como assim mesmo?", // 3 palavras depois do vocativo
      "Bom, vamos lá. Gente, quando sai?",
      "Você explicou isso ontem, quando foi mesmo?", // 4 palavras antes da vírgula: não é vocativo
    ]) {
      expect(sinalForte(texto)).toBe(false);
    }
  });

  it("alucinação nunca é sinal forte, nem com expressão forte e ? no fim", () => {
    for (const texto of [
      "Legendas pela comunidade Amara.org, qual é?",
      "Legendas pela comunidade Amara.org, o que é isso?",
      "Thanks for watching, what is next?",
      "Inscreva-se no canal, você pode me ajudar?",
      "O que é? O que é? O que é?", // laço do Whisper
      "[Música] qual é?", // marcação de som + texto curto demais
    ]) {
      expect(sinalForte(texto)).toBe(false);
    }
  });

  it("a lista de expressões fortes é congelada e tem português e inglês", () => {
    expect(Object.isFrozen(EXPRESSOES_DE_PERGUNTA_FORTE)).toBe(true);
    expect(EXPRESSOES_DE_PERGUNTA_FORTE).toEqual(expect.arrayContaining(["qual a", "por que", "what is", "can you"]));
  });

  it("a lista de interrogativas é congelada e tem português e inglês", () => {
    expect(Object.isFrozen(PALAVRAS_INTERROGATIVAS)).toBe(true);
    expect(PALAVRAS_INTERROGATIVAS).toEqual(expect.arrayContaining(["qual", "como", "por que", "what", "how"]));
  });
});

describe("DetectorDePergunta.perguntasFortesNoTexto", () => {
  it("acha as perguntas fortes, na ordem, mesmo com o texto continuando depois delas", () => {
    expect(perguntasFortesNoTexto("Pessoal, qual é a capital da França? E aí, vamos")).toEqual([
      { texto: "Pessoal, qual é a capital da França?", frase: "pessoal qual e a capital da franca" },
    ]);
    expect(
      perguntasFortesNoTexto("Bom dia. Quantos planetas existem no sistema solar? Legal, né? Como funciona a gravidade lá?"),
    ).toEqual([
      { texto: "Bom dia. Quantos planetas existem no sistema solar?", frase: "quantos planetas existem no sistema solar" },
      {
        texto: "Bom dia. Quantos planetas existem no sistema solar? Legal, né? Como funciona a gravidade lá?",
        frase: "como funciona a gravidade la",
      },
    ]);
  });

  it("só a frase da pergunta conta: expressão forte numa frase anterior não basta", () => {
    expect(perguntasFortesNoTexto("O que é o nitro? É. Você sabe?")).toEqual([{ texto: "O que é o nitro?", frase: "o que e o nitro" }]);
    expect(perguntasFortesNoTexto("É. Você sabe? Sei")).toEqual([]);
    expect(perguntasFortesNoTexto("Pessoal, qual é?")).toEqual([]);
    expect(perguntasFortesNoTexto("Hoje vamos falar de estruturas de dados")).toEqual([]);
    expect(perguntasFortesNoTexto("Você já trabalhou com Kubernetes? Legal")).toEqual([]);
    expect(DetectorDePergunta.perguntasFortesNoTexto("Legendas pela comunidade Amara.org, o que é isso?")).toEqual([]);
  });
});

describe("DetectorDePergunta.ehAlucinacaoConhecida", () => {
  it("só as invenções conhecidas, sem a regra do texto curto (uma passada pode estar começando)", () => {
    for (const texto of ["Obrigado.", "Thanks for watching!", "[Música]", "♪", "...", "", "Legendas pela comunidade Amara.org"]) {
      expect(ehAlucinacaoConhecida(texto)).toBe(true);
    }
    expect(ehAlucinacaoConhecida("Bom")).toBe(false);
    expect(ehAlucinacao("Bom")).toBe(true);
    expect(ehAlucinacaoConhecida("la la")).toBe(false);
    expect(ehAlucinacao("la la")).toBe(true);
  });

  it("repetição em laço: o texto todo é o mesmo trecho curto repetido (3 vezes ou mais)", () => {
    for (const texto of ["Sim. Sim. Sim.", "la la la", "e aí, e aí, e aí", "Não é isso. Não é isso. Não é isso. Não é isso."]) {
      expect(ehRepeticaoEmLaco(texto)).toBe(true);
      expect(ehAlucinacaoConhecida(texto)).toBe(true);
    }
  });

  it("repetição que não é laço continua valendo como fala", () => {
    for (const texto of ["Sim. Sim.", "Sim. Sim. Não.", "Qual a complexidade? Qual a complexidade do quicksort?"]) {
      expect(ehRepeticaoEmLaco(texto)).toBe(false);
    }
    expect(ehAlucinacaoConhecida("Sim. Sim. Não.")).toBe(false);
  });

  it("variantes pt/en de créditos e despedidas, com acento, caixa e pontuação diferentes", () => {
    for (const texto of [
      "OBRIGADO POR ASSISTIR!",
      "Obrigada por assistir, até a próxima",
      "Legendas pela comunidade Amara.org.",
      "Legendado por Fulano de Tal",
      "Inscreva-se no canal e ative o sininho",
      "Se inscreva no canal!",
      "Thank you for watching, see you next time",
      "Subtitles by the Amara.org community",
      "Please subscribe.",
      "Até o próximo vídeo!",
      "[Música] Obrigado por assistir",
    ]) {
      expect(ehAlucinacaoConhecida(texto)).toBe(true);
    }
    expect(ehAlucinacaoConhecida("Obrigado pela explicação, ficou claro.")).toBe(false);
  });
});

describe("DetectorDePergunta.ehAlucinacao", () => {
  it("reconhece o que o Whisper inventa em silêncio ou música", () => {
    for (const texto of [
      "Obrigado.",
      "Obrigada.",
      "Legendas pela comunidade Amara.org",
      "Thank you.",
      "Thanks for watching!",
      "Inscreva-se",
      "♪",
      "♪ la la la ♪",
      "[Música]",
      "(música)",
      "you",
      "...",
      "",
    ]) {
      expect(ehAlucinacao(texto)).toBe(true);
    }
  });

  it("créditos de legenda no meio de outro texto também", () => {
    expect(ehAlucinacao("Legendas pela comunidade Amara.org e mais nada")).toBe(true);
  });

  it("fala de verdade não é alucinação", () => {
    expect(ehAlucinacao("Obrigado pela explicação, ficou claro.")).toBe(false);
    expect(ehAlucinacao("[Música] Qual a complexidade disso?")).toBe(false);
    expect(ehAlucinacao("thank you for the question")).toBe(false);
  });

  it("as listas são constantes congeladas", () => {
    expect(Object.isFrozen(EXPRESSOES_DE_PEDIDO)).toBe(true);
    expect(Object.isFrozen(TERMOS_TECNICOS)).toBe(true);
    expect(Object.isFrozen(ALUCINACOES_CONHECIDAS)).toBe(true);
  });
});
