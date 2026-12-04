import { BASE_DA_PAGINA, SCRIPT_DE_COMPATIBILIDADE } from "./compatibilidadeDoArtefato";

/**
 * O script roda dentro do iframe: aqui ele roda numa janela de mentira que
 * imita a origem opaca (ler o armazenamento e o cookie lança SecurityError).
 */
describe("SCRIPT_DE_COMPATIBILIDADE", () => {
  type OuvinteDeEnvio = (evento: unknown) => void;

  function negado(alvo: object, nome: string) {
    Object.defineProperty(alvo, nome, {
      configurable: true,
      get() {
        throw new DOMException(`Failed to read the '${nome}' property: the document is sandboxed`, "SecurityError");
      },
      set() {
        throw new DOMException(`Failed to set the '${nome}' property: the document is sandboxed`, "SecurityError");
      },
    });
  }

  function rodar({ isolado = true } = {}) {
    const ouvintes: Record<string, OuvinteDeEnvio[]> = {};
    const documento = {};
    const janela: Record<string, unknown> = {
      document: documento,
      addEventListener: (nome: string, ouvinte: OuvinteDeEnvio) => {
        (ouvintes[nome] ??= []).push(ouvinte);
      },
    };
    janela.window = janela;
    const nativo = { getItem: () => "nativo" };
    if (isolado) {
      negado(janela, "localStorage");
      negado(janela, "sessionStorage");
      negado(documento, "cookie");
    } else {
      janela.localStorage = nativo;
      janela.sessionStorage = nativo;
    }
    new Function("window", "document", `with (window) { ${SCRIPT_DE_COMPATIBILIDADE} }`)(janela, documento);

    function enviar({ metodo = "get", doBotao = null as string | null, cancelado = false } = {}) {
      const evento = {
        defaultPrevented: cancelado,
        target: { getAttribute: (nome: string) => (nome === "method" ? metodo : null) },
        submitter: doBotao === null ? null : { getAttribute: (nome: string) => (nome === "formmethod" ? doBotao : null) },
        preventDefault: vi.fn(),
      };
      for (const ouvinte of ouvintes.submit ?? []) {
        ouvinte(evento);
      }
      return evento.preventDefault;
    }

    return { janela, documento: documento as { cookie: string }, nativo, enviar };
  }

  it("sem acesso ao armazenamento, localStorage e sessionStorage viram guardados em memória, separados", () => {
    const { janela } = rodar();
    const local = janela.localStorage as Storage;
    const sessao = janela.sessionStorage as Storage;

    local.setItem("tema", "escuro");
    local.setItem("numero", 3 as unknown as string);
    expect(local.getItem("tema")).toBe("escuro");
    expect(local.getItem("numero")).toBe("3");
    expect(local.getItem("ausente")).toBeNull();
    expect(local).toHaveLength(2);
    expect(local.key(0)).toBe("tema");
    expect(local.key(5)).toBeNull();
    expect(sessao.getItem("tema")).toBeNull();

    local.removeItem("numero");
    expect(local).toHaveLength(1);
    local.clear();
    expect(local).toHaveLength(0);
  });

  it("o guardado aceita o acesso por propriedade, como o Storage de verdade", () => {
    const local = rodar().janela.localStorage as Storage & Record<string, unknown>;

    local.contador = 1;
    expect(local.getItem("contador")).toBe("1");
    expect(local.contador).toBe("1");
    expect("contador" in local).toBe(true);
    expect(Object.keys(local)).toEqual(["contador"]);
    expect(JSON.stringify(local)).toBe('{"contador":"1"}');
    delete local.contador;
    expect(local.getItem("contador")).toBeNull();
    // Os métodos não viram itens nem são trocados.
    local.getItem = (() => "outro") as Storage["getItem"];
    expect(local.getItem("getItem")).toBeNull();
  });

  it("com acesso ao armazenamento (fora do iframe isolado), não troca nada", () => {
    const { janela, nativo } = rodar({ isolado: false });
    expect(janela.localStorage).toBe(nativo);
    expect(janela.sessionStorage).toBe(nativo);
  });

  it("document.cookie vira um guardado em memória: grava, lê e apaga pelo vencimento", () => {
    const { documento } = rodar();
    documento.cookie = "tema=escuro; path=/";
    documento.cookie = "visitas=2";
    expect(documento.cookie).toBe("tema=escuro; visitas=2");

    documento.cookie = "visitas=3; Max-Age=60";
    expect(documento.cookie).toBe("tema=escuro; visitas=3");
    documento.cookie = "visitas=; max-age=0";
    documento.cookie = "tema=; expires=Thu, 01 Jan 1970 00:00:00 GMT";
    expect(documento.cookie).toBe("");
  });

  it("formulário: cancela o envio que a página não cancelou, para o srcdoc não recarregar do zero", () => {
    const { enviar } = rodar();
    expect(enviar()).toHaveBeenCalledOnce();
    expect(enviar({ metodo: "post" })).toHaveBeenCalledOnce();
    // A página já cancelou: nada a fazer.
    expect(enviar({ cancelado: true })).not.toHaveBeenCalled();
  });

  it('formulário com method="dialog" (no form ou no botão) segue: só fecha o <dialog>', () => {
    const { enviar } = rodar();
    expect(enviar({ metodo: "dialog" })).not.toHaveBeenCalled();
    expect(enviar({ metodo: "DIALOG" })).not.toHaveBeenCalled();
    expect(enviar({ doBotao: "dialog" })).not.toHaveBeenCalled();
  });
});

describe("BASE_DA_PAGINA", () => {
  it("põe os endereços relativos na própria página (about:srcdoc), não no endereço do app", () => {
    expect(BASE_DA_PAGINA).toBe('<base href="about:srcdoc">');
  });
});
