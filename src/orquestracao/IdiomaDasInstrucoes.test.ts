import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { instrucoesDoChat, separarAcoesDoApp } from "../chat/InstrucoesDoChat";
import { definirIdiomaDoApp } from "../idioma/IdiomaDoApp";
import { ConfiguracaoDoOrquestrador } from "./ConfiguracaoDoOrquestrador";
import { instrucoesDoOrquestrador, instrucoesDoSubagente, mensagemParaOOrquestrador } from "./InstrucoesDoOrquestrador";
import { PastaDeTrabalho } from "./PastaDeTrabalho";

const pasta = PastaDeTrabalho.dentroDe(path.resolve("/projetos"), "painel");

function pedidoComCommit(): string {
  const configuracao = ConfiguracaoDoOrquestrador.de({
    modeloDoOrquestrador: "opus",
    modeloDosSubagentes: "haiku",
    quantidadeDeSubagentes: { modo: "automatica", limite: 3 },
    nivelDePermissao: "edicao_e_comandos",
    permitirCommitEPush: true,
  });
  return mensagemParaOOrquestrador("faça algo", configuracao, [], "execucao", null);
}

afterEach(() => definirIdiomaDoApp("pt-BR"));

describe("idioma do app nas instruções enviadas aos agentes", () => {
  it("traduz avisos sem alterar o protocolo, o nome do projeto ou a resposta", () => {
    const resposta = [
      "Texto original",
      "```acao-do-app", "{}", "```",
      "```acao-do-app", '{"tipo":"abrir_orquestrador","projeto":"São João","pedido":"Faça isso"}', "```",
    ].join("\n");
    definirIdiomaDoApp("en");
    const { texto, avisos } = separarAcoesDoApp(resposta, []);
    expect(texto).toBe("Texto original");
    expect(avisos[0]).toContain("invalid format");
    expect(avisos[1]).toContain('Project "São João"');
    definirIdiomaDoApp("pt-BR");
    expect(separarAcoesDoApp(resposta, []).avisos[1]).toContain('O projeto "São João"');
  });

  it("atualiza a preferência a cada chamada e respeita pedidos explícitos", () => {
    for (const idioma of ["pt-BR", "en", "pt-BR"] as const) {
      definirIdiomaDoApp(idioma);
      const regra = idioma === "en"
        ? "Reply in English unless the user explicitly requests another language."
        : "Responda em português, salvo se o usuário pedir explicitamente outro idioma.";
      for (const texto of [instrucoesDoChat(), instrucoesDoOrquestrador(pasta), instrucoesDoSubagente(pasta), instrucoesDoSubagente(pasta, true)]) {
        expect(texto).toContain(regra);
        expect(texto).toContain(idioma === "en" ? "commit messages" : "mensagens de commit");
        expect(texto).not.toContain("Responda sempre");
        expect(texto).not.toContain(idioma === "en" ? "Responda em português" : "Reply in English");
      }
      for (const texto of [pedidoComCommit(), instrucoesDoSubagente(pasta, true)]) {
        expect(texto).toContain("Conventional Commits.");
      }
      expect(pedidoComCommit()).toContain(`Idioma padrão: ${idioma}.`);
      expect(pedidoComCommit()).toContain("faça algo");
    }
  });
});
