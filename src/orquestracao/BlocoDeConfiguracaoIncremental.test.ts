import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  chaveDoBloco,
  ControleDoBloco,
  EstadoDoBloco,
  estadoDoBlocoDosDados,
  PEDIDOS_ATE_REENVIAR_BLOCO,
} from "./BlocoDeConfiguracaoIncremental";
import { ConfiguracaoDoOrquestrador } from "./ConfiguracaoDoOrquestrador";
import { mensagemParaOOrquestrador } from "./InstrucoesDoOrquestrador";
import { ModoDoTurno } from "./ModoDoTurno";
import { NivelDePermissao } from "./NivelDePermissao";

const PASTA_DE_ARTEFATOS = path.resolve("/dados/artefatos/o1");
const SEM_MUDANCAS = "<configuracao-do-pedido>sem mudanças; vale o último bloco completo</configuracao-do-pedido>";

function configuracao(nivel: NivelDePermissao = "leitura"): ConfiguracaoDoOrquestrador {
  return ConfiguracaoDoOrquestrador.de({
    modeloDoOrquestrador: "opus",
    modeloDosSubagentes: "haiku",
    quantidadeDeSubagentes: { modo: "automatica", limite: 3 },
    nivelDePermissao: nivel,
  });
}

/** Simula o estado da sessão entre pedidos, como o serviço faz com o Orquestrador. */
class Sessao {
  estado: EstadoDoBloco | null = null;
  chave = chaveDoBloco(["s1", "claude-code", "opus", null]);
  iniciada = false;

  enviar(
    texto: string,
    nivel: NivelDePermissao = "leitura",
    previas: readonly string[] = [],
    modo: ModoDoTurno = "execucao",
  ): string {
    const controle: ControleDoBloco = {
      anterior: this.iniciada ? this.estado : null,
      chave: this.chave,
      registrar: (estado) => {
        this.estado = estado;
      },
    };
    const mensagem = mensagemParaOOrquestrador(
      texto,
      configuracao(nivel),
      [],
      modo,
      PASTA_DE_ARTEFATOS,
      null,
      false,
      [],
      "unix",
      [],
      previas,
      null,
      false,
      [],
      null,
      [],
      [],
      controle,
    );
    this.iniciada = true;
    return mensagem;
  }
}

describe("bloco de configuração incremental", () => {
  it("o primeiro pedido da sessão leva o bloco completo", () => {
    const mensagem = new Sessao().enviar("faça X");
    expect(mensagem).toContain("Configuração vigente:");
    expect(mensagem).toContain("- Subagentes:");
    expect(mensagem.endsWith("faça X")).toBe(true);
  });

  it("sem mudanças, o pedido seguinte leva só uma linha", () => {
    const sessao = new Sessao();
    sessao.enviar("um");
    const mensagem = sessao.enviar("dois");
    expect(mensagem.startsWith(`${SEM_MUDANCAS}\n`)).toBe(true);
    expect(mensagem).not.toContain("Configuração vigente:");
    expect(mensagem.length).toBeLessThan(400);
  });

  it("com mudança parcial, só as linhas alteradas, marcadas como alteração do último bloco", () => {
    const sessao = new Sessao();
    sessao.enviar("um");
    const mensagem = sessao.enviar("dois", "edicao_e_comandos", ["http://x.test:5173"]);
    const bloco = mensagem.slice(0, mensagem.indexOf("</configuracao-do-pedido>"));
    expect(bloco).toContain("Alteração do último bloco completo");
    expect(bloco).toContain("+ - Permissões:");
    expect(bloco).toContain("- - Permissões:");
    expect(bloco).toContain("http://x.test:5173");
    expect(bloco).not.toContain("Configuração vigente:");
    expect(bloco.length).toBeLessThan(2500);
  });

  it("o bloco incremental compara com o último completo, não com o pedido anterior", () => {
    const sessao = new Sessao();
    sessao.enviar("um");
    sessao.enviar("dois", "edicao_e_comandos");
    const voltou = sessao.enviar("três", "leitura");
    expect(voltou.startsWith(`${SEM_MUDANCAS}\n`)).toBe(true);
  });

  it("reenvia o bloco completo depois de 10 pedidos", () => {
    const sessao = new Sessao();
    sessao.enviar("1");
    for (let i = 2; i <= PEDIDOS_ATE_REENVIAR_BLOCO; i++) {
      expect(sessao.enviar(String(i))).toContain(SEM_MUDANCAS);
    }
    expect(sessao.enviar("11")).toContain("Configuração vigente:");
    expect(sessao.enviar("12")).toContain(SEM_MUDANCAS);
  });

  it("reenvia completo após a compactação (estado apagado) e na troca de sessão ou modelo", () => {
    const sessao = new Sessao();
    sessao.enviar("um");
    sessao.estado = null; // o motor apaga o estado ao ver compact_boundary
    expect(sessao.enviar("dois")).toContain("Configuração vigente:");

    sessao.chave = chaveDoBloco(["s1", "claude-code", "sonnet", null]);
    expect(sessao.enviar("três")).toContain("Configuração vigente:");
    expect(sessao.enviar("quatro")).toContain(SEM_MUDANCAS);

    sessao.chave = chaveDoBloco(["s2", "claude-code", "sonnet", null]);
    sessao.iniciada = false;
    expect(sessao.enviar("cinco")).toContain("Configuração vigente:");
  });

  it("outro motor (sem controle) recebe sempre o bloco completo", () => {
    const mensagem = (): string => mensagemParaOOrquestrador("x", configuracao(), [], "execucao", PASTA_DE_ARTEFATOS);
    expect(mensagem()).toContain("Configuração vigente:");
    expect(mensagem()).toContain("Configuração vigente:");
  });

  it("estado gravado fora do formato vale ausência", () => {
    expect(estadoDoBlocoDosDados(undefined)).toBeNull();
    expect(estadoDoBlocoDosDados({ chave: 1 })).toBeNull();
    const estado = { chave: "k", hash: "h", linhas: ["a"], pedidos: 2 };
    expect(estadoDoBlocoDosDados(estado)).toEqual(estado);
  });
});
