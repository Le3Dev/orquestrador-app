import { act, renderHook } from "@testing-library/react";

import { CHAVE_DAS_PREFERENCIAS_DA_TELA, usePreferenciasDaTela } from "./usePreferenciasDaTela";

const CHAVE_DO_MARCADOR = "orquestrador.preferenciasDaTela.somDaPerguntaLigadoUmaVez";
const lerGuardado =() => JSON.parse(localStorage.getItem(CHAVE_DAS_PREFERENCIAS_DA_TELA) ?? "null") as unknown;

describe("usePreferenciasDaTela", () => {
  afterEach(() => localStorage.clear());

  it("os três sons começam ligados, inclusive nas preferências antigas, sem os campos; cada um grava sozinho", () => {
    localStorage.setItem(CHAVE_DAS_PREFERENCIAS_DA_TELA, JSON.stringify({ visualizadorDeCodigo: true }));
    const { result } = renderHook(() => usePreferenciasDaTela());
    expect(result.current.preferencias).toMatchObject({ somDaPergunta: true, somDoTermino: true, somDoErro: true });

    act(() => result.current.mudarPreferencias({ somDoTermino: false }));
    expect(lerGuardado()).toMatchObject({ somDaPergunta: true, somDoTermino: false, somDoErro: true, visualizadorDeCodigo: true });
    act(() => result.current.mudarPreferencias({ somDoErro: false }));
    expect(lerGuardado()).toMatchObject({ somDaPergunta: true, somDoTermino: false, somDoErro: false });
  });

  it("a notificação no computador começa ligada (também sem o campo), grava sozinha e valor de outro tipo vale o padrão", () => {
    localStorage.setItem(CHAVE_DAS_PREFERENCIAS_DA_TELA, JSON.stringify({ somDoErro: false }));
    const { result, rerender } = renderHook(() => usePreferenciasDaTela());
    expect(result.current.preferencias.notificacaoNoComputador).toBe(true);

    act(() => result.current.mudarPreferencias({ notificacaoNoComputador: false }));
    expect(lerGuardado()).toMatchObject({ notificacaoNoComputador: false, somDoErro: false });

    localStorage.setItem(CHAVE_DAS_PREFERENCIAS_DA_TELA, JSON.stringify({ notificacaoNoComputador: "não" }));
    rerender();
    expect(result.current.preferencias.notificacaoNoComputador).toBe(true);
  });

  it("registro antigo (sem o marcador) com somDaPergunta: false vira ligado uma vez e grava o marcador; os outros sons ficam como estão", () => {
    localStorage.setItem(
      CHAVE_DAS_PREFERENCIAS_DA_TELA,
      JSON.stringify({ somDaPergunta: false, somDoErro: false, somDoTermino: "sim" }),
    );
    const { result } = renderHook(() => usePreferenciasDaTela());
    expect(result.current.preferencias).toMatchObject({ somDaPergunta: true, somDoTermino: true, somDoErro: false });
    expect(lerGuardado()).toMatchObject({ somDaPergunta: true, somDoErro: false });
    expect(localStorage.getItem(CHAVE_DO_MARCADOR)).not.toBeNull();

    // Depois da migração, desligar vale para sempre.
    act(() => result.current.mudarPreferencias({ somDaPergunta: false }));
    expect(result.current.preferencias.somDaPergunta).toBe(false);
    const outra = renderHook(() => usePreferenciasDaTela());
    expect(outra.result.current.preferencias.somDaPergunta).toBe(false);
  });

  it("registro com o marcador e somDaPergunta: false segue desligado", () => {
    localStorage.setItem(CHAVE_DO_MARCADOR, "1");
    localStorage.setItem(
      CHAVE_DAS_PREFERENCIAS_DA_TELA,
      JSON.stringify({ somDaPergunta: false, somDoErro: false, somDoTermino: "sim" }),
    );
    const { result } = renderHook(() => usePreferenciasDaTela());
    expect(result.current.preferencias).toMatchObject({ somDaPergunta: false, somDoTermino: true, somDoErro: false });
  });

  it("sem registro, tudo ligado, nada gravado nas preferências e o marcador entra", () => {
    const { result } = renderHook(() => usePreferenciasDaTela());
    expect(result.current.preferencias).toMatchObject({ somDaPergunta: true, somDoTermino: true, somDoErro: true });
    expect(localStorage.getItem(CHAVE_DAS_PREFERENCIAS_DA_TELA)).toBeNull();
    expect(localStorage.getItem(CHAVE_DO_MARCADOR)).not.toBeNull();
  });

  it("sem nada guardado, os padrões: chat fixo com 360 px e os três sons ligados", () => {
    const { result } = renderHook(() => usePreferenciasDaTela());

    expect(result.current.preferencias).toEqual({ chatFixoNaEsquerda: false, ladoDoChatFixo: "esquerda", visualizadorDeCodigo: false, larguraDoChatFixo: 360, manterBixinhosAteLimpar: false, minimapaVisivel: false, controlesDasJanelas: "automatico", chatNoModoInvisivel: null, opacidadeDoChat: 1, alturaDaConversaDoChat: null, transcricaoAberta: false, somDaPergunta: true, somDoTermino: true, somDoErro: true, notificacaoNoComputador: true, tema: "escuro" });
    expect(localStorage.getItem(CHAVE_DAS_PREFERENCIAS_DA_TELA)).toBeNull();
  });

  it("mudar uma parte grava no localStorage e mantém a outra; ao montar de novo, lê o que foi gravado", () => {
    const { result, unmount } = renderHook(() => usePreferenciasDaTela());

    act(() => result.current.mudarPreferencias({ visualizadorDeCodigo: true }));
    act(() => result.current.mudarPreferencias({ chatFixoNaEsquerda: true }));

    expect(result.current.preferencias).toEqual({ chatFixoNaEsquerda: true, ladoDoChatFixo: "esquerda", visualizadorDeCodigo: true, larguraDoChatFixo: 360, manterBixinhosAteLimpar: false, minimapaVisivel: false, controlesDasJanelas: "automatico", chatNoModoInvisivel: null, opacidadeDoChat: 1, alturaDaConversaDoChat: null, transcricaoAberta: false, somDaPergunta: true, somDoTermino: true, somDoErro: true, notificacaoNoComputador: true, tema: "escuro" });
    expect(lerGuardado()).toEqual({ chatFixoNaEsquerda: true, ladoDoChatFixo: "esquerda", visualizadorDeCodigo: true, larguraDoChatFixo: 360, manterBixinhosAteLimpar: false, minimapaVisivel: false, controlesDasJanelas: "automatico", chatNoModoInvisivel: null, opacidadeDoChat: 1, alturaDaConversaDoChat: null, transcricaoAberta: false, somDaPergunta: true, somDoTermino: true, somDoErro: true, notificacaoNoComputador: true, tema: "escuro" });
    unmount();

    const outra = renderHook(() => usePreferenciasDaTela());
    expect(outra.result.current.preferencias).toEqual({ chatFixoNaEsquerda: true, ladoDoChatFixo: "esquerda", visualizadorDeCodigo: true, larguraDoChatFixo: 360, manterBixinhosAteLimpar: false, minimapaVisivel: false, controlesDasJanelas: "automatico", chatNoModoInvisivel: null, opacidadeDoChat: 1, alturaDaConversaDoChat: null, transcricaoAberta: false, somDaPergunta: true, somDoTermino: true, somDoErro: true, notificacaoNoComputador: true, tema: "escuro" });
  });

  it("JSON inválido, outro formato ou campo de outro tipo valem o padrão (campo a campo)", () => {
    localStorage.setItem(CHAVE_DAS_PREFERENCIAS_DA_TELA, "{não é json");
    const { result, rerender } = renderHook(() => usePreferenciasDaTela());
    expect(result.current.preferencias).toEqual({ chatFixoNaEsquerda: false, ladoDoChatFixo: "esquerda", visualizadorDeCodigo: false, larguraDoChatFixo: 360, manterBixinhosAteLimpar: false, minimapaVisivel: false, controlesDasJanelas: "automatico", chatNoModoInvisivel: null, opacidadeDoChat: 1, alturaDaConversaDoChat: null, transcricaoAberta: false, somDaPergunta: true, somDoTermino: true, somDoErro: true, notificacaoNoComputador: true, tema: "escuro" });

    localStorage.setItem(CHAVE_DAS_PREFERENCIAS_DA_TELA, "[true]");
    rerender();
    expect(result.current.preferencias).toEqual({ chatFixoNaEsquerda: false, ladoDoChatFixo: "esquerda", visualizadorDeCodigo: false, larguraDoChatFixo: 360, manterBixinhosAteLimpar: false, minimapaVisivel: false, controlesDasJanelas: "automatico", chatNoModoInvisivel: null, opacidadeDoChat: 1, alturaDaConversaDoChat: null, transcricaoAberta: false, somDaPergunta: true, somDoTermino: true, somDoErro: true, notificacaoNoComputador: true, tema: "escuro" });

    localStorage.setItem(CHAVE_DAS_PREFERENCIAS_DA_TELA, JSON.stringify({ chatFixoNaEsquerda: "sim", visualizadorDeCodigo: true }));
    rerender();
    expect(result.current.preferencias).toEqual({ chatFixoNaEsquerda: false, ladoDoChatFixo: "esquerda", visualizadorDeCodigo: true, larguraDoChatFixo: 360, manterBixinhosAteLimpar: false, minimapaVisivel: false, controlesDasJanelas: "automatico", chatNoModoInvisivel: null, opacidadeDoChat: 1, alturaDaConversaDoChat: null, transcricaoAberta: false, somDaPergunta: true, somDoTermino: true, somDoErro: true, notificacaoNoComputador: true, tema: "escuro" });

    // Mudar a partir de um valor inválido grava um JSON válido.
    act(() => result.current.mudarPreferencias({ chatFixoNaEsquerda: true }));
    expect(lerGuardado()).toEqual({ chatFixoNaEsquerda: true, ladoDoChatFixo: "esquerda", visualizadorDeCodigo: true, larguraDoChatFixo: 360, manterBixinhosAteLimpar: false, minimapaVisivel: false, controlesDasJanelas: "automatico", chatNoModoInvisivel: null, opacidadeDoChat: 1, alturaDaConversaDoChat: null, transcricaoAberta: false, somDaPergunta: true, somDoTermino: true, somDoErro: true, notificacaoNoComputador: true, tema: "escuro" });
  });

  it("a largura do chat fixo: tipo errado vale o padrão; fora de 280 a 640, é limitada ao intervalo", () => {
    const guardar = (valor: unknown) =>
      localStorage.setItem(CHAVE_DAS_PREFERENCIAS_DA_TELA, JSON.stringify({ larguraDoChatFixo: valor }));
    guardar("500");
    const { result, rerender } = renderHook(() => usePreferenciasDaTela());
    expect(result.current.preferencias.larguraDoChatFixo).toBe(360);

    guardar(null);
    rerender();
    expect(result.current.preferencias.larguraDoChatFixo).toBe(360);

    guardar(100);
    rerender();
    expect(result.current.preferencias.larguraDoChatFixo).toBe(280);

    guardar(5000);
    rerender();
    expect(result.current.preferencias.larguraDoChatFixo).toBe(640);

    guardar(420.6);
    rerender();
    expect(result.current.preferencias.larguraDoChatFixo).toBe(421);
  });

  it("mudar a largura grava limitada ao intervalo e mantém o resto", () => {
    const { result } = renderHook(() => usePreferenciasDaTela());

    act(() => result.current.mudarPreferencias({ larguraDoChatFixo: 480 }));
    expect(result.current.preferencias).toEqual({
      chatFixoNaEsquerda: false,
      ladoDoChatFixo: "esquerda",
      visualizadorDeCodigo: false,
      larguraDoChatFixo: 480,
      manterBixinhosAteLimpar: false,
      minimapaVisivel: false,
      controlesDasJanelas: "automatico",
      chatNoModoInvisivel: null,
      opacidadeDoChat: 1,
      alturaDaConversaDoChat: null,
      transcricaoAberta: false,
      somDaPergunta: true,
      somDoTermino: true,
      somDoErro: true,
      notificacaoNoComputador: true,
      tema: "escuro",
    });
    expect(lerGuardado()).toEqual({ chatFixoNaEsquerda: false, ladoDoChatFixo: "esquerda", visualizadorDeCodigo: false, larguraDoChatFixo: 480, manterBixinhosAteLimpar: false, minimapaVisivel: false, controlesDasJanelas: "automatico", chatNoModoInvisivel: null, opacidadeDoChat: 1, alturaDaConversaDoChat: null, transcricaoAberta: false, somDaPergunta: true, somDoTermino: true, somDoErro: true, notificacaoNoComputador: true, tema: "escuro" });

    act(() => result.current.mudarPreferencias({ larguraDoChatFixo: 9999 }));
    expect(result.current.preferencias.larguraDoChatFixo).toBe(640);

    act(() => result.current.mudarPreferencias({ larguraDoChatFixo: 10 }));
    expect(lerGuardado()).toMatchObject({ larguraDoChatFixo: 280 });
  });

  it("o lado do chat fixo: sem o campo (preferência antiga) ou com outro valor, vale a esquerda; mudar grava", () => {
    localStorage.setItem(
      CHAVE_DAS_PREFERENCIAS_DA_TELA,
      JSON.stringify({ chatFixoNaEsquerda: true, visualizadorDeCodigo: false, larguraDoChatFixo: 420 }),
    );
    const { result, rerender } = renderHook(() => usePreferenciasDaTela());
    expect(result.current.preferencias.ladoDoChatFixo).toBe("esquerda");
    expect(result.current.preferencias.larguraDoChatFixo).toBe(420);

    localStorage.setItem(CHAVE_DAS_PREFERENCIAS_DA_TELA, JSON.stringify({ ladoDoChatFixo: "cima" }));
    rerender();
    expect(result.current.preferencias.ladoDoChatFixo).toBe("esquerda");

    act(() => result.current.mudarPreferencias({ ladoDoChatFixo: "direita" }));
    expect(result.current.preferencias.ladoDoChatFixo).toBe("direita");
    expect(lerGuardado()).toEqual({
      chatFixoNaEsquerda: false,
      ladoDoChatFixo: "direita",
      visualizadorDeCodigo: false,
      larguraDoChatFixo: 360,
      manterBixinhosAteLimpar: false,
      minimapaVisivel: false,
      controlesDasJanelas: "automatico",
      chatNoModoInvisivel: null,
      opacidadeDoChat: 1,
      alturaDaConversaDoChat: null,
      transcricaoAberta: false,
      somDaPergunta: true,
      somDoTermino: true,
      somDoErro: true,
      notificacaoNoComputador: true,
      tema: "escuro",
    });

    // Gravar o mesmo lado não grava de novo.
    const antes = localStorage.getItem(CHAVE_DAS_PREFERENCIAS_DA_TELA);
    const gravar = vi.spyOn(Storage.prototype, "setItem");
    act(() => result.current.mudarPreferencias({ ladoDoChatFixo: "direita" }));
    expect(gravar).not.toHaveBeenCalled();
    expect(localStorage.getItem(CHAVE_DAS_PREFERENCIAS_DA_TELA)).toBe(antes);
    gravar.mockRestore();
  });

  it("manter os bixinhos até limpar: começa desligada, outro tipo vale o padrão e mudar grava", () => {
    localStorage.setItem(CHAVE_DAS_PREFERENCIAS_DA_TELA, JSON.stringify({ manterBixinhosAteLimpar: "sim" }));
    const { result } = renderHook(() => usePreferenciasDaTela());
    expect(result.current.preferencias.manterBixinhosAteLimpar).toBe(false);

    act(() => result.current.mudarPreferencias({ manterBixinhosAteLimpar: true }));
    expect(result.current.preferencias.manterBixinhosAteLimpar).toBe(true);
    expect(lerGuardado()).toMatchObject({ manterBixinhosAteLimpar: true, chatFixoNaEsquerda: false });
  });

  it("o minimapa: sem o campo (preferência antiga) ou com outro tipo, fica recolhido; mudar grava", () => {
    localStorage.setItem(CHAVE_DAS_PREFERENCIAS_DA_TELA, JSON.stringify({ chatFixoNaEsquerda: true }));
    const { result, rerender } = renderHook(() => usePreferenciasDaTela());
    expect(result.current.preferencias.minimapaVisivel).toBe(false);

    localStorage.setItem(CHAVE_DAS_PREFERENCIAS_DA_TELA, JSON.stringify({ minimapaVisivel: "sim" }));
    rerender();
    expect(result.current.preferencias.minimapaVisivel).toBe(false);

    act(() => result.current.mudarPreferencias({ minimapaVisivel: true }));
    expect(result.current.preferencias.minimapaVisivel).toBe(true);
    expect(lerGuardado()).toMatchObject({ minimapaVisivel: true, chatFixoNaEsquerda: false });

    act(() => result.current.mudarPreferencias({ minimapaVisivel: false, controlesDasJanelas: "automatico" }));
    expect(lerGuardado()).toMatchObject({ minimapaVisivel: false, controlesDasJanelas: "automatico" });
  });

  it("os controles das janelas: começam em Automático; sem o campo, valor inválido ou de outro tipo valem Automático; mudar grava", () => {
    localStorage.setItem(CHAVE_DAS_PREFERENCIAS_DA_TELA, JSON.stringify({ chatFixoNaEsquerda: true }));
    const { result, rerender } = renderHook(() => usePreferenciasDaTela());
    expect(result.current.preferencias.controlesDasJanelas).toBe("automatico");

    for (const invalido of ["linux", "Mac", "", 1, true, null, ["mac"]]) {
      localStorage.setItem(CHAVE_DAS_PREFERENCIAS_DA_TELA, JSON.stringify({ controlesDasJanelas: invalido }));
      rerender();
      expect(result.current.preferencias.controlesDasJanelas).toBe("automatico");
    }

    localStorage.setItem(CHAVE_DAS_PREFERENCIAS_DA_TELA, JSON.stringify({ controlesDasJanelas: "windows" }));
    rerender();
    expect(result.current.preferencias.controlesDasJanelas).toBe("windows");

    act(() => result.current.mudarPreferencias({ controlesDasJanelas: "mac" }));
    expect(result.current.preferencias.controlesDasJanelas).toBe("mac");
    expect(lerGuardado()).toMatchObject({ controlesDasJanelas: "mac", chatFixoNaEsquerda: false });

    // Gravar o mesmo estilo não grava de novo.
    const gravar = vi.spyOn(Storage.prototype, "setItem");
    act(() => result.current.mudarPreferencias({ controlesDasJanelas: "mac" }));
    expect(gravar).not.toHaveBeenCalled();
    gravar.mockRestore();
  });

  it("guarda a posição do chat no modo invisível e descarta geometria inválida", () => {
    const { result } = renderHook(() => usePreferenciasDaTela());
    expect(result.current.preferencias.chatNoModoInvisivel).toBeNull();

    const geometria = { x: 10, y: 20, largura: 500, altura: 300 };
    act(() => result.current.mudarPreferencias({ chatNoModoInvisivel: geometria }));
    expect(result.current.preferencias.chatNoModoInvisivel).toEqual(geometria);
    expect(lerGuardado()).toMatchObject({ chatNoModoInvisivel: geometria });

    // A mesma geometria (outro objeto) não grava de novo.
    const gravar = vi.spyOn(Storage.prototype, "setItem");
    act(() => result.current.mudarPreferencias({ chatNoModoInvisivel: { ...geometria } }));
    expect(gravar).not.toHaveBeenCalled();
    gravar.mockRestore();

    act(() => result.current.mudarPreferencias({ chatNoModoInvisivel: null, opacidadeDoChat: 1, alturaDaConversaDoChat: null, transcricaoAberta: false, somDaPergunta: true }));
    expect(result.current.preferencias.chatNoModoInvisivel).toBeNull();

    localStorage.setItem(CHAVE_DAS_PREFERENCIAS_DA_TELA, JSON.stringify({ chatNoModoInvisivel: { x: "a" } }));
    const outra = renderHook(() => usePreferenciasDaTela());
    expect(outra.result.current.preferencias.chatNoModoInvisivel).toBeNull();
  });

  it("a opacidade do chat vai de 0,2 a 1 em passos de 0,1 e o padrão é 1", () => {
    const { result } = renderHook(() => usePreferenciasDaTela());
    expect(result.current.preferencias.opacidadeDoChat).toBe(1);

    act(() => result.current.mudarPreferencias({ opacidadeDoChat: 0.55 }));
    expect(result.current.preferencias.opacidadeDoChat).toBe(0.6);
    act(() => result.current.mudarPreferencias({ opacidadeDoChat: 0 }));
    expect(result.current.preferencias.opacidadeDoChat).toBe(0.2);
    act(() => result.current.mudarPreferencias({ opacidadeDoChat: 7 }));
    expect(result.current.preferencias.opacidadeDoChat).toBe(1);
    act(() => result.current.mudarPreferencias({ opacidadeDoChat: Number.NaN }));
    expect(result.current.preferencias.opacidadeDoChat).toBe(1);
    act(() => result.current.mudarPreferencias({ opacidadeDoChat: 0.7 }));
    expect(lerGuardado()).toMatchObject({ opacidadeDoChat: 0.7 });

    // Gravar a mesma não grava de novo.
    const gravar = vi.spyOn(Storage.prototype, "setItem");
    act(() => result.current.mudarPreferencias({ opacidadeDoChat: 0.7 }));
    expect(gravar).not.toHaveBeenCalled();
    gravar.mockRestore();
  });

  it("a opacidade guardada é limitada e a inválida vale o padrão", () => {
    localStorage.setItem(CHAVE_DAS_PREFERENCIAS_DA_TELA, JSON.stringify({ opacidadeDoChat: 0.05 }));
    expect(renderHook(() => usePreferenciasDaTela()).result.current.preferencias.opacidadeDoChat).toBe(0.2);
    localStorage.setItem(CHAVE_DAS_PREFERENCIAS_DA_TELA, JSON.stringify({ opacidadeDoChat: "meio" }));
    expect(renderHook(() => usePreferenciasDaTela()).result.current.preferencias.opacidadeDoChat).toBe(1);
  });

  it("a altura da conversa do chat é limitada (120 a 1200 px) e nula é o padrão", () => {
    const { result } = renderHook(() => usePreferenciasDaTela());
    expect(result.current.preferencias.alturaDaConversaDoChat).toBeNull();

    act(() => result.current.mudarPreferencias({ alturaDaConversaDoChat: 400.4 }));
    expect(result.current.preferencias.alturaDaConversaDoChat).toBe(400);
    act(() => result.current.mudarPreferencias({ alturaDaConversaDoChat: 10 }));
    expect(result.current.preferencias.alturaDaConversaDoChat).toBe(120);
    act(() => result.current.mudarPreferencias({ alturaDaConversaDoChat: 99999 }));
    expect(result.current.preferencias.alturaDaConversaDoChat).toBe(1200);
    act(() => result.current.mudarPreferencias({ alturaDaConversaDoChat: null, transcricaoAberta: false, somDaPergunta: true }));
    expect(result.current.preferencias.alturaDaConversaDoChat).toBeNull();

    localStorage.setItem(CHAVE_DAS_PREFERENCIAS_DA_TELA, JSON.stringify({ alturaDaConversaDoChat: "alta" }));
    expect(renderHook(() => usePreferenciasDaTela()).result.current.preferencias.alturaDaConversaDoChat).toBeNull();
  });

  it("o painel da transcrição começa fechado, grava a escolha e ignora valor que não é booleano", () => {
    const { result } = renderHook(() => usePreferenciasDaTela());
    expect(result.current.preferencias.transcricaoAberta).toBe(false);

    act(() => result.current.mudarPreferencias({ transcricaoAberta: true }));
    expect(result.current.preferencias.transcricaoAberta).toBe(true);
    expect(lerGuardado()).toMatchObject({ transcricaoAberta: true });

    localStorage.setItem(CHAVE_DAS_PREFERENCIAS_DA_TELA, JSON.stringify({ transcricaoAberta: "sim" }));
    expect(renderHook(() => usePreferenciasDaTela()).result.current.preferencias.transcricaoAberta).toBe(false);
  });

  it("o retrato é estável: sem mudança, o mesmo objeto a cada render", () => {
    const { result, rerender } = renderHook(() => usePreferenciasDaTela());
    const primeiro = result.current.preferencias;
    const mudar = result.current.mudarPreferencias;

    rerender();

    expect(result.current.preferencias).toBe(primeiro);
    expect(result.current.mudarPreferencias).toBe(mudar);
  });

  it("sincroniza: mudar num componente reflete nos outros da mesma aba", () => {
    const a = renderHook(() => usePreferenciasDaTela());
    const b = renderHook(() => usePreferenciasDaTela());

    act(() => a.result.current.mudarPreferencias({ chatFixoNaEsquerda: true }));

    expect(b.result.current.preferencias.chatFixoNaEsquerda).toBe(true);

    act(() => b.result.current.mudarPreferencias({ chatFixoNaEsquerda: false }));

    expect(a.result.current.preferencias.chatFixoNaEsquerda).toBe(false);
  });

  it("sincroniza com outras abas: o evento storage da chave faz reler", () => {
    const { result } = renderHook(() => usePreferenciasDaTela());

    act(() => {
      localStorage.setItem(
        CHAVE_DAS_PREFERENCIAS_DA_TELA,
        JSON.stringify({ chatFixoNaEsquerda: true, ladoDoChatFixo: "esquerda", visualizadorDeCodigo: true, larguraDoChatFixo: 360, manterBixinhosAteLimpar: false, minimapaVisivel: false, controlesDasJanelas: "automatico" }),
      );
      window.dispatchEvent(new StorageEvent("storage", { key: CHAVE_DAS_PREFERENCIAS_DA_TELA }));
    });

    expect(result.current.preferencias).toEqual({ chatFixoNaEsquerda: true, ladoDoChatFixo: "esquerda", visualizadorDeCodigo: true, larguraDoChatFixo: 360, manterBixinhosAteLimpar: false, minimapaVisivel: false, controlesDasJanelas: "automatico", chatNoModoInvisivel: null, opacidadeDoChat: 1, alturaDaConversaDoChat: null, transcricaoAberta: false, somDaPergunta: true, somDoTermino: true, somDoErro: true, notificacaoNoComputador: true, tema: "escuro" });

    // Outra aba limpou tudo (key nula): volta ao padrão.
    act(() => {
      localStorage.clear();
      window.dispatchEvent(new StorageEvent("storage", { key: null }));
    });

    expect(result.current.preferencias).toEqual({ chatFixoNaEsquerda: false, ladoDoChatFixo: "esquerda", visualizadorDeCodigo: false, larguraDoChatFixo: 360, manterBixinhosAteLimpar: false, minimapaVisivel: false, controlesDasJanelas: "automatico", chatNoModoInvisivel: null, opacidadeDoChat: 1, alturaDaConversaDoChat: null, transcricaoAberta: false, somDaPergunta: true, somDoTermino: true, somDoErro: true, notificacaoNoComputador: true, tema: "escuro" });
  });
});
