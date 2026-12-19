// O vitest não pode ser carregado por require(); o resto do arquivo segue em CommonJS.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createContext, runInContext } from "node:vm";
import { afterEach, describe, expect, it } from "vitest";

const { TEXTOS, definirIdioma, idiomaDoLocale, t } = require("./textos");

afterEach(() => definirIdioma("pt-BR"));

describe("textos do Electron", () => {
  it("pt* vira pt-BR e o resto vira en", () => {
    expect(idiomaDoLocale("pt-BR")).toBe("pt-BR");
    expect(idiomaDoLocale("pt_PT")).toBe("pt-BR");
    expect(idiomaDoLocale("en-US")).toBe("en");
    expect(idiomaDoLocale("de")).toBe("en");
    expect(idiomaDoLocale(undefined)).toBe("pt-BR");
  });

  it("traduz e substitui variáveis", () => {
    expect(t("bandeja.sair")).toBe("Sair");
    definirIdioma("en");
    expect(t("bandeja.sair")).toBe("Quit");
    expect(t("atualizacao.atualizando", { versao: "1.2.3" })).toBe("Updating to version 1.2.3…");
  });

  it("os dois idiomas têm as mesmas chaves", () => {
    expect(Object.keys(TEXTOS.en).sort()).toEqual(Object.keys(TEXTOS["pt-BR"]).sort());
  });
});

const ler = (nome) => readFileSync(join(__dirname, nome), "utf8");

describe("páginas locais antes do React", () => {
  it.each(["ativacao", "primeiraAbertura", "carregando"])("traduz os textos e atributos de %s", (nome) => {
    const html = ler(nome + ".html");
    expect(html).toContain('<script src="textos.js"></script>');
    const chaves = [...html.matchAll(/data-(?:texto|aria-label|placeholder)="([^"]+)"/g)];
    expect(chaves.length).toBeGreaterThan(0);
    for (const [, chave] of chaves) {
      expect(TEXTOS.en[chave]).toBeTruthy();
      expect(TEXTOS["pt-BR"][chave]).toBeTruthy();
    }
    if (nome !== "carregando") {
      expect(html).toContain("data-aria-label=");
      expect(html).toContain("data-placeholder=");
    }
  });

  it.each([
    ["en", "Sign in", "Enter the email", "last used on unknown date"],
    ["pt-BR", "Entrar", "Informe o e-mail", "último uso em data desconhecida"],
  ])("ativa em %s sem trocar de computador automaticamente", async (idioma, titulo, aviso, confirmacao) => {
    const elementos = {};
    const getElementById = (id) => elementos[id] ??= {
      dataset: {}, value: "", addEventListener() {}, focus() {}, classList: { add() {} },
    };
    const title = { dataset: { texto: "entrada.titulo" } };
    const document = {
      documentElement: {}, getElementById,
      querySelectorAll: (seletor) => seletor === "[data-texto]" ? [title] : [],
    };
    const pedidos = [];
    const licenca = {
      bloqueio: () => null, links: () => ({}), status: () => null,
      ativar(dados) {
        pedidos.push(dados);
        return { motivo: "limite-de-maquinas", outraMaquina: { nome: "PC 2" } };
      },
    };
    const contexto = createContext({
      document, window: { electron: { licenca }, addEventListener() {} }, URLSearchParams, location: { search: "?idioma=" + idioma },
    });
    runInContext(ler("textos.js"), contexto);
    runInContext(ler("ativacao.html").match(/<script>([^]*?)<\/script>/)[1], contexto);
    expect(document.documentElement.lang).toBe(idioma);
    expect(title.textContent).toBe(titulo);
    await contexto.ativar(false);
    expect(elementos.msg.textContent).toContain(aviso);
    elementos.emailCliente.value = "user@example.org";
    elementos.codigo.value = "ORQ-1234-1234-1234";
    await contexto.ativar(false);
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0].substituirOutraMaquina).toBe(false);
    expect(elementos.textoConfirma.textContent).toContain("PC 2");
    expect(elementos.textoConfirma.textContent).toContain(confirmacao);
  });

  it("inclui os erros de configuração nos dois idiomas", () => {
    for (const idioma of ["pt-BR", "en"]) {
      definirIdioma(idioma);
      expect(t("config.corrija", { erros: "A\nB" })).toMatch(/^A\nB\n/);
    }
  });
});
