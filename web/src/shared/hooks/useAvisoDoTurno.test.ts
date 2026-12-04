import { renderHook } from "@testing-library/react";

import { avisoDoFimDoTurno, perguntaPendenteDoTurno, type SomDoTurno, somDoFimDoTurno, useAvisoDoTurno } from "./useAvisoDoTurno";

const som = vi.hoisted(() => ({ pergunta: vi.fn(), termino: vi.fn(), erro: vi.fn() }));
vi.mock("../canvas/somDaPergunta", () => ({
  tocarSomDaPergunta: som.pergunta,
  tocarSomDoTermino: som.termino,
  tocarSomDoErro: som.erro,
}));
const notificacao = vi.hoisted(() => ({ avisar: vi.fn() }));
vi.mock("../canvas/notificacaoDoPedido", () => ({ avisarFimDoPedido: notificacao.avisar }));

const AGORA = "2026-10-28T12:00:00Z";
const TODOS_LIGADOS = { somDaPergunta: true, somDoTermino: true, somDoErro: true };

describe("perguntaPendenteDoTurno", () => {
  const turno = { id: "t1", situacao: "concluido", perguntas: [{}], encerradoEm: AGORA };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-28T12:00:02Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("só o pedido concluído com perguntas é pendente; recente é 'ao vivo'", () => {
    expect(perguntaPendenteDoTurno(turno)).toEqual({ chave: "t1", aoVivo: true });
    expect(perguntaPendenteDoTurno({ ...turno, perguntas: [] })).toBeNull();
    expect(perguntaPendenteDoTurno({ ...turno, situacao: "em_andamento" })).toBeNull();
    expect(perguntaPendenteDoTurno(undefined)).toBeNull();
  });

  it("pergunta antiga (histórico) não é ao vivo", () => {
    expect(perguntaPendenteDoTurno({ ...turno, encerradoEm: "2026-10-27T12:00:00Z" })).toEqual({ chave: "t1", aoVivo: false });
  });
});

describe("somDoFimDoTurno", () => {
  it.each<[string, boolean, SomDoTurno | null]>([
    ["concluido", true, "pergunta"],
    ["concluido", false, "termino"],
    ["falhou", false, "erro"],
    ["falhou", true, "erro"],
    ["interrompido", false, "erro"],
    ["cancelado", false, null],
    ["pausado", false, null],
    ["em_andamento", false, null],
  ])("%s (com perguntas: %s) toca %s", (situacao, temPerguntas, esperado) => {
    expect(somDoFimDoTurno(situacao, temPerguntas)).toBe(esperado);
  });
});

describe("avisoDoFimDoTurno", () => {
  const turno = { id: "t1", situacao: "concluido", perguntas: [] as unknown[], encerradoEm: AGORA };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-28T12:00:02Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("o som do último pedido terminado, ao vivo se recente", () => {
    expect(avisoDoFimDoTurno(turno)).toEqual({ chave: "t1", som: "termino", aoVivo: true });
    expect(avisoDoFimDoTurno({ ...turno, perguntas: [{}] })).toEqual({ chave: "t1", som: "pergunta", aoVivo: true });
    expect(avisoDoFimDoTurno({ ...turno, situacao: "falhou" })).toEqual({ chave: "t1", som: "erro", aoVivo: true });
    expect(avisoDoFimDoTurno({ ...turno, encerradoEm: "2026-10-27T12:00:00Z" })).toEqual({ chave: "t1", som: "termino", aoVivo: false });
  });

  it("em andamento, cancelado, pausado ou sem pedido: nada", () => {
    expect(avisoDoFimDoTurno({ ...turno, situacao: "em_andamento", encerradoEm: null })).toBeNull();
    expect(avisoDoFimDoTurno({ ...turno, situacao: "cancelado" })).toBeNull();
    expect(avisoDoFimDoTurno({ ...turno, situacao: "pausado" })).toBeNull();
    expect(avisoDoFimDoTurno(undefined)).toBeNull();
  });
});

describe("useAvisoDoTurno", () => {
  beforeEach(() => {
    som.pergunta.mockClear();
    som.termino.mockClear();
    som.erro.mockClear();
  });

  it("com o som ligado, toca uma vez por pergunta nova, mesmo re-renderizando", () => {
    type Fim = { chave: string; som: SomDoTurno; aoVivo: boolean } | null;
    const { result, rerender } = renderHook(({ f, s }) => useAvisoDoTurno(f, { ...TODOS_LIGADOS, somDaPergunta: s }), {
      initialProps: { f: null as Fim, s: true },
    });
    expect(som.pergunta).not.toHaveBeenCalled();

    rerender({ f: { chave: "t1", som: "pergunta", aoVivo: true }, s: true });
    expect(som.pergunta).toHaveBeenCalledTimes(1);
    expect(result.current.balancando).toBe(true);

    rerender({ f: { chave: "t1", som: "pergunta", aoVivo: true }, s: true });
    rerender({ f: { chave: "t1", som: "pergunta", aoVivo: true }, s: false });
    rerender({ f: { chave: "t1", som: "pergunta", aoVivo: true }, s: true });
    expect(som.pergunta).toHaveBeenCalledTimes(1);

    rerender({ f: { chave: "t2", som: "pergunta", aoVivo: true }, s: true });
    expect(som.pergunta).toHaveBeenCalledTimes(2);
  });

  it("com o som da pergunta desligado, balança mas não toca", () => {
    const { result } = renderHook(() =>
      useAvisoDoTurno({ chave: "t1", som: "pergunta", aoVivo: true }, { ...TODOS_LIGADOS, somDaPergunta: false }),
    );

    expect(som.pergunta).not.toHaveBeenCalled();
    expect(result.current.balancando).toBe(true);
  });

  it("término e erro tocam o som deles, sem balançar o nó", () => {
    const termino = renderHook(() => useAvisoDoTurno({ chave: "t1", som: "termino", aoVivo: true }, TODOS_LIGADOS));
    const erro = renderHook(() => useAvisoDoTurno({ chave: "t2", som: "erro", aoVivo: true }, TODOS_LIGADOS));

    expect(som.termino).toHaveBeenCalledTimes(1);
    expect(som.erro).toHaveBeenCalledTimes(1);
    expect(som.pergunta).not.toHaveBeenCalled();
    expect(termino.result.current.balancando).toBe(false);
    expect(erro.result.current.balancando).toBe(false);
  });

  it("cada som obedece só ao interruptor dele", () => {
    renderHook(() =>
      useAvisoDoTurno({ chave: "t1", som: "termino", aoVivo: true }, { ...TODOS_LIGADOS, somDoTermino: false }),
    );
    renderHook(() => useAvisoDoTurno({ chave: "t2", som: "erro", aoVivo: true }, { ...TODOS_LIGADOS, somDoErro: false }));

    expect(som.termino).not.toHaveBeenCalled();
    expect(som.erro).not.toHaveBeenCalled();
  });

  it("fim que já estava lá ao abrir (histórico) não avisa", () => {
    const { result } = renderHook(() => useAvisoDoTurno({ chave: "t1", som: "pergunta", aoVivo: false }, TODOS_LIGADOS));
    renderHook(() => useAvisoDoTurno({ chave: "t2", som: "termino", aoVivo: false }, TODOS_LIGADOS));
    renderHook(() => useAvisoDoTurno({ chave: "t3", som: "erro", aoVivo: false }, TODOS_LIGADOS));

    expect(som.pergunta).not.toHaveBeenCalled();
    expect(som.termino).not.toHaveBeenCalled();
    expect(som.erro).not.toHaveBeenCalled();
    expect(result.current.balancando).toBe(false);
  });

  describe("notificação no computador", () => {
    const ler = (tipo: SomDoTurno) => ({ orquestradorId: "o1", nome: "Marca", trecho: `trecho de ${tipo}` });

    beforeEach(() => notificacao.avisar.mockClear());

    it("ligada, pede a notificação uma vez por pedido, com o tipo e o trecho, mesmo com o som desligado", () => {
      const lerContado = vi.fn(ler);
      const sons = { somDaPergunta: false, somDoTermino: false, somDoErro: false, notificacaoNoComputador: true };
      const { rerender } = renderHook(({ chave }) => useAvisoDoTurno({ chave, som: "erro", aoVivo: true }, sons, lerContado), {
        initialProps: { chave: "t1" },
      });
      rerender({ chave: "t1" });

      expect(som.erro).not.toHaveBeenCalled();
      expect(lerContado).toHaveBeenCalledTimes(1);
      expect(notificacao.avisar).toHaveBeenCalledTimes(1);
      expect(notificacao.avisar).toHaveBeenCalledWith({
        chave: "t1",
        tipo: "erro",
        orquestradorId: "o1",
        nome: "Marca",
        trecho: "trecho de erro",
      });

      rerender({ chave: "t2" });
      expect(notificacao.avisar).toHaveBeenCalledTimes(2);
    });

    it("desligada, sem o campo ou sem `lerNotificacao`: não pede", () => {
      renderHook(() =>
        useAvisoDoTurno({ chave: "t1", som: "termino", aoVivo: true }, { ...TODOS_LIGADOS, notificacaoNoComputador: false }, ler),
      );
      renderHook(() => useAvisoDoTurno({ chave: "t2", som: "termino", aoVivo: true }, TODOS_LIGADOS, ler));
      renderHook(() =>
        useAvisoDoTurno({ chave: "t3", som: "termino", aoVivo: true }, { ...TODOS_LIGADOS, notificacaoNoComputador: true }),
      );

      expect(notificacao.avisar).not.toHaveBeenCalled();
      expect(som.termino).toHaveBeenCalledTimes(3);
    });

    it("histórico não notifica; ligar depois do fim também não", () => {
      renderHook(() =>
        useAvisoDoTurno({ chave: "t1", som: "pergunta", aoVivo: false }, { ...TODOS_LIGADOS, notificacaoNoComputador: true }, ler),
      );
      const { rerender } = renderHook(
        ({ ligada }) =>
          useAvisoDoTurno({ chave: "t2", som: "termino", aoVivo: true }, { ...TODOS_LIGADOS, notificacaoNoComputador: ligada }, ler),
        { initialProps: { ligada: false } },
      );
      rerender({ ligada: true });

      expect(notificacao.avisar).not.toHaveBeenCalled();
    });
  });
});
