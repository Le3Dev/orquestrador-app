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

  function rodar({ isolado = true, documento = { addEventListener: () => {} } as object } = {}) {
    const ouvintes: Record<string, OuvinteDeEnvio[]> = {};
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

  describe("window.alert vira um aviso na própria página", () => {
    function comPagina({ semBody = false } = {}) {
      const pagina = document.implementation.createHTMLDocument("Artefato");
      if (semBody) {
        pagina.documentElement.removeChild(pagina.body);
      }
      const { janela } = rodar({ isolado: false, documento: pagina });
      const alerta = janela.alert as (mensagem?: unknown) => void;
      const hospedeiro = () => pagina.querySelector("subagentes-aviso-da-pagina");
      const sombra = () => hospedeiro()?.shadowRoot ?? null;
      const mensagem = () => sombra()?.querySelector(".mensagem")?.textContent ?? null;
      const contagem = () => sombra()?.querySelector(".fila")?.textContent ?? null;
      const ok = () => sombra()!.querySelector("button")!;
      const esc = () => pagina.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      return { pagina, alerta, hospedeiro, sombra, mensagem, contagem, ok, esc };
    }

    it("mostra a mensagem num aviso com OK, sem travar quem chamou, e fecha no OK", () => {
      const { pagina, alerta, hospedeiro, sombra, mensagem, ok } = comPagina();
      expect(alerta("Salvo com sucesso")).toBeUndefined();

      expect(hospedeiro()?.parentNode).toBe(pagina.body);
      expect(sombra()?.querySelector('[role="alertdialog"]')).not.toBeNull();
      expect(mensagem()).toBe("Salvo com sucesso");
      expect(ok().textContent).toBe("OK");

      ok().click();
      expect(hospedeiro()).toBeNull();
    });

    it("a mensagem entra como texto, nunca como HTML, e o estilo fica isolado na sombra", () => {
      const { pagina, alerta, sombra, mensagem } = comPagina();
      alerta('<img src=x onerror="alert(1)"><b>negrito</b>');
      expect(mensagem()).toBe('<img src=x onerror="alert(1)"><b>negrito</b>');
      expect(sombra()?.querySelector("img, b")).toBeNull();
      // O CSS do aviso mora na sombra: nada de <style> novo no documento da página.
      expect(pagina.querySelectorAll("style")).toHaveLength(0);
      expect(sombra()?.querySelector("style")?.textContent).toContain(":host");
    });

    it("avisos seguidos esperam na fila, sem perder mensagem, e o Esc fecha um por vez", () => {
      const { alerta, hospedeiro, mensagem, contagem, ok, esc } = comPagina();
      alerta("primeiro");
      alerta(2);
      alerta();
      expect(mensagem()).toBe("primeiro");
      expect(contagem()).toBe("Mais 2 avisos");

      esc();
      expect(mensagem()).toBe("2");
      expect(contagem()).toBe("Mais 1 aviso");

      ok().click();
      expect(mensagem()).toBe("");
      expect(contagem()).toBe("");

      esc();
      expect(hospedeiro()).toBeNull();
    });

    it("o Esc só é tomado com um aviso aberto", () => {
      const { pagina, alerta } = comPagina();
      const daPagina = vi.fn();
      pagina.addEventListener("keydown", daPagina);
      const tecla = () => new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });

      expect(pagina.dispatchEvent(tecla())).toBe(true);
      expect(daPagina).toHaveBeenCalledOnce();

      alerta("aberto");
      expect(pagina.dispatchEvent(tecla())).toBe(false);
      expect(daPagina).toHaveBeenCalledOnce();
    });

    it("chamado antes do <body> existir, o aviso aparece no <html> e vai para o <body> depois", () => {
      const { pagina, alerta, hospedeiro, mensagem } = comPagina({ semBody: true });
      alerta("cedo");
      expect(hospedeiro()?.parentNode).toBe(pagina.documentElement);
      expect(mensagem()).toBe("cedo");

      pagina.documentElement.appendChild(pagina.createElement("body"));
      pagina.dispatchEvent(new Event("DOMContentLoaded"));
      expect(hospedeiro()?.parentNode).toBe(pagina.body);
      expect(mensagem()).toBe("cedo");
    });
  });
});

describe("BASE_DA_PAGINA", () => {
  it("põe os endereços relativos na própria página (about:srcdoc), não no endereço do app", () => {
    expect(BASE_DA_PAGINA).toBe('<base href="about:srcdoc">');
  });
});
