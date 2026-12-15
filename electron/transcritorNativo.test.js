"use strict";

import { afterEach, describe, expect, it, vi } from "vitest";

const path = require("node:path");
const {
  LIMITE_DA_PRIORIDADE_MS,
  OCIOSIDADE_MS,
  configuracaoDoParakeet,
  criarFila,
  dispositivosDaPlataforma,
  escolherModeloDaEscuta,
  escolherMotorDoDitado,
  idiomaDoParakeet,
  idiomaDoPedido,
  iniciarMotor,
  lerTokensDeIdioma,
  mediana,
  paraAudio,
  parakeetCabeNoLimite,
  parakeetVenceOBase,
  precisoesDoDispositivo,
  segmentosDaSaida,
  segmentosDoSherpa,
} = require("./transcritorNativo");

const PARAKEET = "csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8";

describe("dispositivos e precisões", () => {
  it("tenta webgpu, dml e cpu no Windows; webgpu e cpu no macOS", () => {
    expect(dispositivosDaPlataforma("win32")).toEqual(["webgpu", "dml", "cpu"]);
    expect(dispositivosDaPlataforma("darwin")).toEqual(["webgpu", "cpu"]);
    expect(dispositivosDaPlataforma("linux")).toEqual(["cpu"]);
  });

  it("usa fp16 no WebGPU, fp32 no DML e fp32 com q8 de reserva na CPU", () => {
    expect(precisoesDoDispositivo("webgpu")).toEqual(["fp16"]);
    expect(precisoesDoDispositivo("dml")).toEqual(["fp32"]);
    expect(precisoesDoDispositivo("cpu", "base")).toEqual(["fp32", "q8"]);
    expect(precisoesDoDispositivo("cpu", "small")).toEqual(["fp32", "q8"]);
    expect(precisoesDoDispositivo("cpu", "turbo")).toEqual(["q8"]);
    expect(precisoesDoDispositivo("webgpu", "turbo")).toEqual(["fp16"]);
  });
});

describe("escolha do modelo da escuta por B", () => {
  it("velocidade (limite 1.900 ms): turbo se 7·B ≤ 1900, small se 2,9·B ≤ 1900, senão base", () => {
    expect(LIMITE_DA_PRIORIDADE_MS).toEqual({ velocidade: 1900, precisao: 2500 });
    expect(escolherModeloDaEscuta(271)).toBe("turbo"); // 1897
    expect(escolherModeloDaEscuta(272)).toBe("small"); // 1904
    expect(escolherModeloDaEscuta(500)).toBe("small"); // máquina comum: small, não mais base
    expect(escolherModeloDaEscuta(655, "velocidade")).toBe("small"); // 1899,5
    expect(escolherModeloDaEscuta(656, "velocidade")).toBe("base"); // 1902,4
    expect(escolherModeloDaEscuta(2000, "velocidade")).toBe("base");
  });

  it("precisão (limite 2.500 ms)", () => {
    expect(escolherModeloDaEscuta(357, "precisao")).toBe("turbo"); // 2499
    expect(escolherModeloDaEscuta(358, "precisao")).toBe("small"); // 2506
    expect(escolherModeloDaEscuta(862, "precisao")).toBe("small"); // 2499,8
    expect(escolherModeloDaEscuta(863, "precisao")).toBe("base"); // 2502,7
  });

  it("prioridade desconhecida vira velocidade; B inválido fica no base", () => {
    expect(escolherModeloDaEscuta(300, "qualquer")).toBe("small");
    expect(escolherModeloDaEscuta(Number.NaN)).toBe("base");
    expect(escolherModeloDaEscuta(0)).toBe("base");
  });

  it("mediana das passadas", () => {
    expect(mediana([300, 100, 200])).toBe(200);
    expect(mediana([100, 400])).toBe(250);
    expect(mediana([])).toBeNaN();
  });
});

describe("motor do ditado", () => {
  it("nunca o base: reaproveita Parakeet, small ou turbo da escuta; senão Parakeet na CPU", () => {
    expect(escolherMotorDoDitado({ modelo: "parakeet" })).toEqual({ reaproveitar: true });
    expect(escolherMotorDoDitado({ modelo: "turbo" })).toEqual({ reaproveitar: true });
    expect(escolherMotorDoDitado({ modelo: "small" })).toEqual({ reaproveitar: true });
    expect(escolherMotorDoDitado({ modelo: "base" })).toEqual({ reaproveitar: false, modelo: "parakeet", dispositivo: "cpu" });
    expect(escolherMotorDoDitado(null)).toEqual({ reaproveitar: false, modelo: "parakeet", dispositivo: "cpu" });
  });

  it("sem o Parakeet, a reserva é o small na CPU", () => {
    expect(escolherMotorDoDitado({ modelo: "base" }, false)).toEqual({ reaproveitar: false, modelo: "small", dispositivo: "cpu" });
    expect(escolherMotorDoDitado(null, false)).toEqual({ reaproveitar: false, modelo: "small", dispositivo: "cpu" });
    expect(escolherMotorDoDitado({ modelo: "small" }, false)).toEqual({ reaproveitar: true });
  });
});

describe("Parakeet", () => {
  it("serve para a escuta se P cabe no limite da prioridade", () => {
    expect(parakeetCabeNoLimite(1900)).toBe(true);
    expect(parakeetCabeNoLimite(1901)).toBe(false);
    expect(parakeetCabeNoLimite(1901, "precisao")).toBe(true);
    expect(parakeetCabeNoLimite(2500, "precisao")).toBe(true);
    expect(parakeetCabeNoLimite(2501, "precisao")).toBe(false);
    expect(parakeetCabeNoLimite(1000, "qualquer")).toBe(true);
    expect(parakeetCabeNoLimite(Number.NaN)).toBe(false);
    expect(parakeetCabeNoLimite(0)).toBe(false);
  });

  it("acima do limite, ainda vence o base se P ≤ B", () => {
    expect(parakeetVenceOBase(2400, 2400)).toBe(true);
    expect(parakeetVenceOBase(2400, 3000)).toBe(true);
    expect(parakeetVenceOBase(2401, 2400)).toBe(false);
    expect(parakeetVenceOBase(null, 2400)).toBe(false);
    expect(parakeetVenceOBase(2400, Number.NaN)).toBe(false);
    expect(parakeetVenceOBase(0, 2400)).toBe(false);
  });

  it('devolve o idioma pedido, ou "automatico" quando a tela pediu detecção', () => {
    expect(idiomaDoParakeet("portuguese")).toBe("pt");
    expect(idiomaDoParakeet("")).toBe("pt");
    expect(idiomaDoParakeet("en")).toBe("en");
    expect(idiomaDoParakeet("automatico")).toBe("automatico");
  });

  it("monta a configuração do sherpa-onnx com os arquivos int8 da pasta", () => {
    const configuracao = configuracaoDoParakeet("C:/modelos/parakeet", 3);
    expect(configuracao.modelConfig).toEqual({
      transducer: {
        encoder: path.join("C:/modelos/parakeet", "encoder.int8.onnx"),
        decoder: path.join("C:/modelos/parakeet", "decoder.int8.onnx"),
        joiner: path.join("C:/modelos/parakeet", "joiner.int8.onnx"),
      },
      tokens: path.join("C:/modelos/parakeet", "tokens.txt"),
      numThreads: 3,
      provider: "cpu",
      debug: 0,
      modelType: "nemo_transducer",
    });
    expect(configuracao.featConfig).toEqual({ sampleRate: 16000, featureDim: 80 });
  });

  it("monta um segmento por frase com o início do primeiro token e o fim do último", () => {
    const resultado = {
      text: "Olá, tudo bem? Sim",
      tokens: [" O", "lá", ",", " tudo", " bem", "?", " Sim"],
      timestamps: [0.2, 0.3, 0.5, 0.8, 1.1, 1.3, 2],
      durations: [0.1, 0.2, 0.1, 0.2, 0.2, 0.08, 0.24],
    };
    expect(segmentosDoSherpa(resultado, 3)).toEqual({
      texto: "Olá, tudo bem? Sim",
      segmentos: [
        { texto: "Olá, tudo bem?", inicioS: 0.2, fimS: 1.38 },
        { texto: "Sim", inicioS: 2, fimS: 2.24 },
      ],
    });
  });

  it("sem tokens, o texto vira um segmento do áudio todo; sem texto, nenhum", () => {
    expect(segmentosDoSherpa({ text: " oi " }, 1.5)).toEqual({ texto: "oi", segmentos: [{ texto: "oi", inicioS: 0, fimS: 1.5 }] });
    expect(segmentosDoSherpa({ text: "", tokens: [], timestamps: [] }, 2)).toEqual({ texto: "", segmentos: [] });
    expect(segmentosDoSherpa(null, 2)).toEqual({ texto: "", segmentos: [] });
  });
});

describe("idioma", () => {
  it('"portuguese" e vazio viram pt; código é repassado; "automatico" detecta', () => {
    expect(idiomaDoPedido("portuguese")).toEqual({ detectar: false, language: "portuguese", codigo: "pt" });
    expect(idiomaDoPedido("")).toEqual({ detectar: false, language: "portuguese", codigo: "pt" });
    expect(idiomaDoPedido(undefined)).toEqual({ detectar: false, language: "portuguese", codigo: "pt" });
    expect(idiomaDoPedido("en")).toEqual({ detectar: false, language: "en", codigo: "en" });
    expect(idiomaDoPedido("automatico")).toEqual({ detectar: true });
  });

  it("lê os tokens de idioma do generation_config", () => {
    const tokens = lerTokensDeIdioma({ decoder_start_token_id: 50258, lang_to_id: { "<|en|>": 50259, "<|pt|>": 50267, ruim: 1 } });
    expect(tokens.inicio).toBe(50258);
    expect([...tokens.idiomas]).toEqual([
      [50259, "en"],
      [50267, "pt"],
    ]);
    expect(lerTokensDeIdioma({})).toBeNull();
  });
});

describe("saída do pipeline", () => {
  it("devolve texto e segmentos em segundos", () => {
    const saida = {
      text: " Olá mundo. Tudo bem?",
      chunks: [
        { text: " Olá mundo.", timestamp: [0, 1.234] },
        { text: " Tudo bem?", timestamp: [1.5, null] },
        { text: "  ", timestamp: [2, 3] },
      ],
    };
    expect(segmentosDaSaida(saida, 4)).toEqual({
      texto: "Olá mundo. Tudo bem?",
      segmentos: [
        { texto: "Olá mundo.", inicioS: 0, fimS: 1.23 },
        { texto: "Tudo bem?", inicioS: 1.5, fimS: 4 },
      ],
    });
  });

  it("aceita o áudio como Float32Array, buffer ou array", () => {
    const original = new Float32Array([0.1, -0.2]);
    expect(paraAudio(original)).toBe(original);
    expect(Array.from(paraAudio(original.buffer))).toEqual(Array.from(original));
    expect(paraAudio([0.5, 1]).length).toBe(2);
    expect(paraAudio("x")).toBeNull();
  });
});

// ── Fila ──────────────────────────────────────────────────────────────────
function itemControlado(origem, registro, extras = {}) {
  let terminar;
  const pronto = new Promise((resolver) => {
    terminar = resolver;
  });
  return {
    origem,
    ...extras,
    terminar: () => terminar(),
    executar: () => {
      registro.push(`${origem}:${extras.nome ?? ""}`);
      return pronto;
    },
  };
}

describe("fila serial", () => {
  it("o ditado passa na frente da escuta, mantendo a ordem dentro de cada origem", async () => {
    const ordem = [];
    const fila = criarFila();
    const primeiro = itemControlado("escuta", ordem, { nome: "1" });
    fila.adicionar(primeiro);
    const itens = [
      itemControlado("escuta", ordem, { nome: "2" }),
      itemControlado("escuta", ordem, { nome: "3" }),
      itemControlado("ditado", ordem, { nome: "a" }),
      itemControlado("ditado", ordem, { nome: "b" }),
    ];
    for (const item of itens) fila.adicionar(item);
    expect(fila.tamanho).toBe(5);
    primeiro.terminar();
    for (const item of [itens[2], itens[3], itens[0], itens[1]]) {
      await vi.waitFor(() => expect(ordem.at(-1)).toBe(`${item.origem}:${item.nome ?? ""}`));
      item.terminar();
    }
    expect(ordem).toEqual(["escuta:1", "ditado:a", "ditado:b", "escuta:2", "escuta:3"]);
  });

  it("o descartável só entra com a fila vazia e nada em andamento", async () => {
    const aoFicarOciosa = vi.fn();
    const fila = criarFila({ aoFicarOciosa });
    const registro = [];
    const andamento = itemControlado("ditado", registro);
    expect(fila.adicionar(andamento)).toBe(true);
    expect(fila.adicionar(itemControlado("escuta", registro, { descartavel: true }))).toBe(false);
    andamento.terminar();
    await vi.waitFor(() => expect(aoFicarOciosa).toHaveBeenCalled());
    expect(fila.ociosa()).toBe(true);
    const descartavel = itemControlado("escuta", registro, { descartavel: true });
    expect(fila.adicionar(descartavel)).toBe(true);
    descartavel.terminar();
  });

  it("descarta pendentes de uma porta que fechou", () => {
    const fila = criarFila();
    const registro = [];
    fila.adicionar(itemControlado("escuta", registro, { porta: "a" }));
    fila.adicionar(itemControlado("escuta", registro, { porta: "a" }));
    fila.adicionar(itemControlado("escuta", registro, { porta: "b" }));
    expect(fila.descartar((item) => item.porta === "a")).toHaveLength(1);
    expect(fila.tamanho).toBe(2);
  });
});

// ── Motor (com parentPort e porta falsos) ──────────────────────────────────
function montarMotor(opcoes = {}) {
  const doPrincipal = [];
  let aoMensagem = null;
  const parentPort = {
    postMessage: vi.fn((mensagem) => doPrincipal.push(mensagem)),
    on: (_evento, ouvinte) => {
      aoMensagem = ouvinte;
    },
  };
  const motor = iniciarMotor(parentPort, { pastaDosModelos: "C:/modelos", plataforma: "win32", ...opcoes });
  const paraATela = [];
  const ouvintes = {};
  const porta = {
    postMessage: vi.fn((mensagem) => paraATela.push(mensagem)),
    on: (evento, ouvinte) => {
      ouvintes[evento] = ouvinte;
    },
    start: vi.fn(),
  };
  aoMensagem({ data: { tipo: "porta", prioridadeDaEscuta: "precisao" }, ports: [porta] });
  const daTela = (dados) => ouvintes.message({ data: dados });
  return { motor, doPrincipal, paraATela, daTela, porta };
}

// Um sherpa-onnx falso: o reconhecedor devolve sempre o mesmo resultado.
function sherpaFalso() {
  const configuracoes = [];
  const decodificar = vi.fn(async () => ({
    text: "Olá mundo.",
    tokens: [" Olá", " mundo", "."],
    timestamps: [0.1, 0.5, 0.9],
    durations: [0.3, 0.3, 0.1],
  }));
  const carregar = vi.fn(() => ({
    OfflineRecognizer: {
      createAsync: vi.fn(async (configuracao) => {
        configuracoes.push(configuracao);
        return { createStream: () => ({ acceptWaveform: vi.fn() }), decodeAsync: decodificar };
      }),
    },
  }));
  return { carregar, configuracoes, decodificar };
}

const pedidosDeModelo = (doPrincipal) => doPrincipal.filter((m) => m.tipo === "modelo");

describe("motor no utilitário", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("responde erro com descartado: true quando o descartável chega com o motor ocupado", () => {
    const { doPrincipal, paraATela, daTela } = montarMotor();
    daTela({ tipo: "transcrever", id: 1, origem: "escuta", audio: new Float32Array(1600), idioma: "portuguese", descartavel: false });
    // O primeiro pedido prepara a escuta: pede o Parakeet ao principal e espera.
    expect(doPrincipal).toContainEqual(
      expect.objectContaining({ tipo: "modelo", repositorio: PARAKEET, precisao: "int8", dispositivo: "cpu" }),
    );
    daTela({ tipo: "transcrever", id: 2, origem: "escuta", audio: new Float32Array(1600), idioma: "portuguese", descartavel: true });
    expect(paraATela).toContainEqual({ tipo: "erro", id: 2, mensagem: "Motor ocupado; trecho descartado.", descartado: true });
  });

  it("escuta no Parakeet: transcreve com ele e devolve segmentos e o idioma pedido", async () => {
    const sherpa = sherpaFalso();
    const { doPrincipal, paraATela, daTela, motor } = montarMotor({ carregarSherpa: sherpa.carregar });
    daTela({ tipo: "transcrever", id: 7, origem: "escuta", audio: new Float32Array(16000), idioma: "automatico", descartavel: false });
    await vi.waitFor(() => expect(pedidosDeModelo(doPrincipal)).toHaveLength(1));
    motor.aoMensagemDoPrincipal({ data: { tipo: "modelo:pronto", pedido: pedidosDeModelo(doPrincipal)[0].pedido } });
    await vi.waitFor(() => expect(paraATela.some((m) => m.tipo === "resultado")).toBe(true));
    expect(paraATela).toContainEqual({
      tipo: "motor",
      origem: "escuta",
      motor: { dispositivo: "cpu", modelo: PARAKEET, precisao: "int8", nativo: true },
    });
    expect(paraATela.find((m) => m.tipo === "resultado")).toEqual({
      tipo: "resultado",
      id: 7,
      texto: "Olá mundo.",
      segmentos: [{ texto: "Olá mundo.", inicioS: 0.1, fimS: 1 }],
      idioma: "automatico",
      duracaoDaPassadaMs: expect.any(Number),
    });
    expect(sherpa.configuracoes[0].modelConfig.transducer.encoder).toBe(
      path.join("C:/modelos", "csukuangfj", "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8", "encoder.int8.onnx"),
    );
    // Só o Parakeet foi pedido: o Whisper não é baixado.
    expect(pedidosDeModelo(doPrincipal)).toHaveLength(1);
    expect(doPrincipal).toContainEqual(expect.objectContaining({ tipo: "pronto", origem: "escuta", mediaDoParakeetMs: expect.any(Number) }));
  });

  it("o ditado reaproveita o Parakeet da escuta", async () => {
    const sherpa = sherpaFalso();
    const { doPrincipal, paraATela, daTela, motor } = montarMotor({ carregarSherpa: sherpa.carregar });
    daTela({ tipo: "preparar", origem: "escuta", prioridade: "velocidade" });
    daTela({ tipo: "preparar", origem: "ditado" });
    await vi.waitFor(() => expect(pedidosDeModelo(doPrincipal)).toHaveLength(1));
    motor.aoMensagemDoPrincipal({ data: { tipo: "modelo:pronto", pedido: pedidosDeModelo(doPrincipal)[0].pedido } });
    await vi.waitFor(() => expect(paraATela.filter((m) => m.tipo === "pronto")).toHaveLength(2));
    expect(paraATela.filter((m) => m.tipo === "motor").map((m) => m.motor.modelo)).toEqual([PARAKEET, PARAKEET]);
    expect(sherpa.carregar).toHaveBeenCalledTimes(1);
    expect(pedidosDeModelo(doPrincipal)).toHaveLength(1);
  });

  it("sem o addon do sherpa-onnx, o ditado cai no small na CPU", async () => {
    const carregarSherpa = vi.fn(() => {
      throw new Error("Could not find sherpa-onnx-node");
    });
    const { doPrincipal, daTela, motor } = montarMotor({ carregarSherpa });
    daTela({ tipo: "preparar", origem: "ditado" });
    await vi.waitFor(() => expect(pedidosDeModelo(doPrincipal)).toHaveLength(1));
    motor.aoMensagemDoPrincipal({ data: { tipo: "modelo:pronto", pedido: pedidosDeModelo(doPrincipal)[0].pedido } });
    await vi.waitFor(() => expect(pedidosDeModelo(doPrincipal)).toHaveLength(2));
    expect(pedidosDeModelo(doPrincipal)[1]).toMatchObject({ repositorio: "onnx-community/whisper-small", precisao: "fp32", dispositivo: "cpu" });
    expect(doPrincipal).toContainEqual({
      tipo: "registro",
      texto: "Parakeet indisponível (Could not find sherpa-onnx-node); fica o Whisper.",
    });
  });

  it("Parakeet lento para a prioridade: a escuta cai no Whisper (pede o base)", async () => {
    const sherpa = sherpaFalso();
    // Cada leitura do relógio avança 3 s: toda passada medida dura 3.000 ms (P > 2.500).
    let agora = 0;
    vi.spyOn(performance, "now").mockImplementation(() => (agora += 3000));
    const { doPrincipal, daTela, motor } = montarMotor({ carregarSherpa: sherpa.carregar });
    daTela({ tipo: "preparar", origem: "escuta", prioridade: "precisao" });
    await vi.waitFor(() => expect(pedidosDeModelo(doPrincipal)).toHaveLength(1));
    motor.aoMensagemDoPrincipal({ data: { tipo: "modelo:pronto", pedido: pedidosDeModelo(doPrincipal)[0].pedido } });
    await vi.waitFor(() => expect(pedidosDeModelo(doPrincipal)).toHaveLength(2));
    expect(pedidosDeModelo(doPrincipal)[1]).toMatchObject({ repositorio: "onnx-community/whisper-base", dispositivo: "webgpu" });
    expect(doPrincipal).toContainEqual({
      tipo: "registro",
      texto: "Parakeet lento para a escuta (precisao: P 3000 ms > 2500 ms); fica o Whisper.",
    });
  });

  it("download do Parakeet com erro: cai no Whisper; erro do download do Whisper vira erro do pedido", async () => {
    const { doPrincipal, paraATela, daTela, motor } = montarMotor();
    daTela({ tipo: "preparar", origem: "escuta", prioridade: "velocidade" });
    await vi.waitFor(() => expect(pedidosDeModelo(doPrincipal)).toHaveLength(1));
    const doParakeet = pedidosDeModelo(doPrincipal)[0];
    expect(doParakeet).toMatchObject({ repositorio: PARAKEET, precisao: "int8", dispositivo: "cpu" });
    motor.aoMensagemDoPrincipal({ data: { tipo: "modelo:progresso", pedido: doParakeet.pedido, progresso: 10, totalMb: 640.5 } });
    expect(paraATela).toContainEqual({ tipo: "baixando", origem: "escuta", progresso: 10, totalMb: 640.5 });
    motor.aoMensagemDoPrincipal({ data: { tipo: "modelo:erro", pedido: doParakeet.pedido, mensagem: "sem rede" } });
    // A reserva: o base do Whisper, como antes.
    await vi.waitFor(() => expect(pedidosDeModelo(doPrincipal)).toHaveLength(2));
    const { pedido } = pedidosDeModelo(doPrincipal)[1];
    expect(pedidosDeModelo(doPrincipal)[1]).toMatchObject({ repositorio: "onnx-community/whisper-base", precisao: "fp16", dispositivo: "webgpu" });
    expect(paraATela.some((m) => m.tipo === "erro")).toBe(false);
    motor.aoMensagemDoPrincipal({ data: { tipo: "modelo:progresso", pedido, progresso: 40, totalMb: 139.5 } });
    expect(paraATela).toContainEqual({ tipo: "baixando", origem: "escuta", progresso: 40, totalMb: 139.5 });
    motor.aoMensagemDoPrincipal({ data: { tipo: "modelo:erro", pedido, mensagem: "sem rede" } });
    await vi.waitFor(() => expect(paraATela.some((m) => m.tipo === "erro")).toBe(true));
    expect(paraATela.find((m) => m.tipo === "erro")).toEqual({
      tipo: "erro",
      id: null,
      mensagem: expect.stringContaining("sem rede"),
    });
  });

  it("depois de 3 min parado avisa o principal com quantas mensagens recebeu", async () => {
    vi.useFakeTimers();
    const { doPrincipal, daTela } = montarMotor();
    daTela({ tipo: "descarregar" });
    await vi.advanceTimersByTimeAsync(0);
    expect(doPrincipal).toContainEqual({ tipo: "ocioso", recebidas: 1 });
    doPrincipal.length = 0;
    await vi.advanceTimersByTimeAsync(OCIOSIDADE_MS);
    expect(doPrincipal).toContainEqual({ tipo: "ocioso", recebidas: 1 });
  });
});
