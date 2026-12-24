import { describe, expect, it } from "vitest";

import { ErroDeRotina } from "./ErroDeRotina";
import { eventoDeTeste } from "./duplasDeTeste";
import {
  DadosDoGatilho,
  Gatilho,
  MAXIMO_DE_CANAIS_VIGIADOS,
  MAXIMO_DE_REPOSITORIOS_VIGIADOS,
  MENSAGEM_DE_CANAIS_INVALIDOS,
  MENSAGEM_DE_EVENTO_DO_GATILHO_INVALIDO,
  MENSAGEM_DE_FILTRO_INVALIDO,
  MENSAGEM_DE_PALAVRA_CHAVE_INVALIDA,
  MENSAGEM_DE_REPOSITORIOS_INVALIDOS,
} from "./Gatilho";

const GITHUB: DadosDoGatilho = { tipo: "evento", fonte: "github", evento: "pr_aberto", filtro: { repositorios: ["dono/repo"] } };
const SLACK: DadosDoGatilho = { tipo: "evento", fonte: "slack", evento: "mensagem", filtro: { canais: ["C123"] } };
const INICIO = new Date("2026-11-17T08:00:00Z");

function mensagemDe(dados: unknown): string {
  try {
    Gatilho.criar(dados as DadosDoGatilho);
  } catch (erro) {
    if (erro instanceof ErroDeRotina) {
      expect(erro.motivo).toBe("dados_invalidos");
      return erro.message;
    }
    throw erro;
  }
  throw new Error("Esperava que o gatilho fosse recusado.");
}

describe("Gatilho: evento", () => {
  it("completa o filtro (ignorarMinhasMensagens vale true) e guarda cópias", () => {
    const gatilho = Gatilho.criar(GITHUB);

    expect(gatilho.tipo).toBe("evento");
    expect(gatilho.porEvento).toBe(true);
    expect(gatilho.paraDados()).toEqual({
      tipo: "evento",
      fonte: "github",
      evento: "pr_aberto",
      filtro: { repositorios: ["dono/repo"], ignorarMinhasMensagens: true },
    });
    const copia = gatilho.paraDados();
    if (copia.tipo === "evento") {
      copia.filtro?.repositorios?.push("outro/repo");
    }
    expect(gatilho.dadosDoEvento()?.filtro.repositorios).toEqual(["dono/repo"]);
  });

  it("não tem horário: não há próxima ocorrência, e os gatilhos de horário não são por evento", () => {
    expect(Gatilho.criar(GITHUB).proximaOcorrencia(INICIO)).toBeNull();
    expect(Gatilho.criar({ tipo: "intervalo", minutos: 15 }).porEvento).toBe(false);
    expect(Gatilho.criar({ tipo: "intervalo", minutos: 15 }).dadosDoEvento()).toBeNull();
  });

  it("normaliza: repete só uma vez, apara a palavra-chave e aceita ignorarMinhasMensagens falso", () => {
    const gatilho = Gatilho.criar({
      ...SLACK,
      filtro: { canais: ["C1", " C1 ", "C2"], palavraChave: "  deploy  ", ignorarMinhasMensagens: false },
    });

    expect(gatilho.paraDados()).toMatchObject({ filtro: { canais: ["C1", "C2"], palavraChave: "deploy", ignorarMinhasMensagens: false } });
  });

  it("dois gatilhos com os mesmos dados são iguais; filtros diferentes não", () => {
    expect(Gatilho.criar(GITHUB).igualA(Gatilho.criar(GITHUB))).toBe(true);
    expect(Gatilho.criar(GITHUB).igualA(Gatilho.criar({ ...GITHUB, evento: "issue_nova" }))).toBe(false);
    expect(Gatilho.criar(GITHUB).igualA(Gatilho.criar({ ...GITHUB, filtro: { repositorios: ["dono/outro"] } }))).toBe(false);
  });

  it.each([
    ["fonte desconhecida", { tipo: "evento", fonte: "jira", evento: "pr_aberto" }, MENSAGEM_DE_EVENTO_DO_GATILHO_INVALIDO],
    ["evento que a fonte não tem", { ...SLACK, evento: "pr_aberto" }, MENSAGEM_DE_EVENTO_DO_GATILHO_INVALIDO],
    ["GitHub sem repositórios", { tipo: "evento", fonte: "github", evento: "ci_quebrado" }, MENSAGEM_DE_REPOSITORIOS_INVALIDOS],
    ["repositório sem dono", { ...GITHUB, filtro: { repositorios: ["repo"] } }, MENSAGEM_DE_REPOSITORIOS_INVALIDOS],
    [
      "repositórios demais",
      { ...GITHUB, filtro: { repositorios: Array.from({ length: MAXIMO_DE_REPOSITORIOS_VIGIADOS + 1 }, (_, i) => `dono/r${i}`) } },
      MENSAGEM_DE_REPOSITORIOS_INVALIDOS,
    ],
    ["Slack sem canais", { tipo: "evento", fonte: "slack", evento: "mensagem" }, MENSAGEM_DE_CANAIS_INVALIDOS],
    [
      "canais demais",
      { ...SLACK, filtro: { canais: Array.from({ length: MAXIMO_DE_CANAIS_VIGIADOS + 1 }, (_, i) => `C${i}`) } },
      MENSAGEM_DE_CANAIS_INVALIDOS,
    ],
    ["canal com caracteres estranhos", { ...SLACK, filtro: { canais: ["#geral"] } }, MENSAGEM_DE_CANAIS_INVALIDOS],
    ["canais no GitHub", { ...GITHUB, filtro: { repositorios: ["dono/repo"], canais: ["C1"] } }, MENSAGEM_DE_FILTRO_INVALIDO],
    ["repositórios no Slack", { ...SLACK, filtro: { canais: ["C1"], repositorios: ["dono/repo"] } }, MENSAGEM_DE_FILTRO_INVALIDO],
    ["filtro que não é objeto", { ...GITHUB, filtro: "dono/repo" }, MENSAGEM_DE_FILTRO_INVALIDO],
    ["palavra-chave que não é texto", { ...GITHUB, filtro: { repositorios: ["dono/repo"], palavraChave: 7 } }, MENSAGEM_DE_PALAVRA_CHAVE_INVALIDA],
    [
      "palavra-chave longa demais",
      { ...GITHUB, filtro: { repositorios: ["dono/repo"], palavraChave: "x".repeat(101) } },
      MENSAGEM_DE_PALAVRA_CHAVE_INVALIDA,
    ],
    ["ignorarMinhasMensagens que não é booleano", { ...SLACK, filtro: { canais: ["C1"], ignorarMinhasMensagens: "sim" } }, MENSAGEM_DE_FILTRO_INVALIDO],
  ])("recusa: %s", (_nome, dados, mensagem) => {
    expect(mensagemDe(dados)).toBe(mensagem);
  });

  describe("aceita", () => {
    it("confere fonte, tipo, repositório (sem diferenciar maiúsculas) e canal", () => {
      const github = Gatilho.criar(GITHUB);
      const slack = Gatilho.criar(SLACK);

      expect(github.aceita(eventoDeTeste(INICIO, 1))).toBe(true);
      expect(github.aceita(eventoDeTeste(INICIO, 1, { repositorio: "DONO/Repo" }))).toBe(true);
      expect(github.aceita(eventoDeTeste(INICIO, 1, { repositorio: "dono/outro" }))).toBe(false);
      expect(github.aceita(eventoDeTeste(INICIO, 1, { tipo: "issue_nova" }))).toBe(false);
      const mensagem = { fonte: "slack", tipo: "mensagem", repositorio: null, titulo: null, texto: "oi" } as const;
      expect(slack.aceita(eventoDeTeste(INICIO, 1, { ...mensagem, canal: "C123" }))).toBe(true);
      expect(slack.aceita(eventoDeTeste(INICIO, 1, { ...mensagem, canal: "C999" }))).toBe(false);
      expect(slack.aceita(eventoDeTeste(INICIO, 1, { ...mensagem, canal: null }))).toBe(false);
      expect(github.aceita(eventoDeTeste(INICIO, 1, { ...mensagem, canal: "C123" }))).toBe(false);
    });

    it("a palavra-chave procura no título e no texto, sem diferenciar maiúsculas", () => {
      const gatilho = Gatilho.criar({ ...GITHUB, filtro: { repositorios: ["dono/repo"], palavraChave: "Urgente" } });

      expect(gatilho.aceita(eventoDeTeste(INICIO, 1, { titulo: "URGENTE: servidor caiu", texto: "" }))).toBe(true);
      expect(gatilho.aceita(eventoDeTeste(INICIO, 1, { titulo: "Ajuste", texto: "isto é urgente" }))).toBe(true);
      expect(gatilho.aceita(eventoDeTeste(INICIO, 1, { titulo: "Ajuste", texto: "sem pressa" }))).toBe(false);
    });

    it("gatilho de horário nunca aceita evento", () => {
      expect(Gatilho.criar({ tipo: "intervalo", minutos: 15 }).aceita(eventoDeTeste(INICIO, 1))).toBe(false);
    });
  });
});
