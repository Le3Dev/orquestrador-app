import { afterEach, describe, expect, it } from "vitest";

import { fixarModoDoAppParaTestes } from "../shared/modoDoApp";
import { DICIONARIO_EN, DICIONARIO_PT } from "./dicionarios";
import * as vocabularioSimples from "./dicionarios/vocabularioSimples";
import { fixarIdiomaParaTestes, t } from ".";

describe("vocabulário do Modo Simples", () => {
  afterEach(() => {
    fixarModoDoAppParaTestes("avancado");
    fixarIdiomaParaTestes("pt-BR");
  });

  it("no Avançado, os termos técnicos de sempre", () => {
    fixarModoDoAppParaTestes("avancado");
    expect(t("canvasConfiguracoes.menuNovo.novoOrquestrador")).toBe("Novo orquestrador");
    expect(t("chatETelas.fmt.permLeituraNome")).toBe("Somente leitura");
    expect(t("canvasConfiguracoes.menuNovo.subagentes")).toBe("Subagentes");
  });

  it("no Simples, o vocabulário do dia a dia em pt e en, com variáveis", () => {
    fixarModoDoAppParaTestes("simples");
    expect(t("canvasConfiguracoes.menuNovo.novoOrquestrador")).toBe("Nova tarefa");
    expect(t("chatETelas.fmt.permLeituraNome")).toBe("Só olhar");
    expect(t("chatETelas.fmt.permEdicaoNome")).toBe("Pode criar e alterar arquivos");
    expect(t("chatETelas.fmt.permComandosNome")).toBe("Pode usar o computador");
    expect(t("canvasConfiguracoes.menuNovo.orqVarios", { total: 2 })).toBe("2 assistentes");
    expect(t("canvasNos.terminal.objetoJanela")).toBe("a conversa");

    fixarIdiomaParaTestes("en");
    expect(t("canvasConfiguracoes.menuNovo.novoOrquestrador")).toBe("New task");
    expect(t("canvasConfiguracoes.menuNovo.subagentes")).toBe("Helpers");
  });

  it("no Simples, chave sem variante cai no texto normal", () => {
    fixarModoDoAppParaTestes("simples");
    expect(t("comum.salvar")).toBe("Salvar");
  });

  it("toda variante existe nos dicionários normais e nenhuma fica vazia", () => {
    for (const chave of Object.keys(vocabularioSimples.pt) as (keyof typeof vocabularioSimples.pt)[]) {
      expect(DICIONARIO_PT[chave]).toBeDefined();
      expect(DICIONARIO_EN[chave]).toBeDefined();
      expect(vocabularioSimples.pt[chave].trim()).not.toBe("");
      expect(vocabularioSimples.en[chave].trim()).not.toBe("");
    }
  });
});
