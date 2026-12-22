import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { ConfiguracaoDoOrquestrador, DadosDaConfiguracao } from "../orquestracao/ConfiguracaoDoOrquestrador";
import { ErroDeOrquestracao } from "../orquestracao/ErroDeOrquestracao";
import { Orquestrador } from "../orquestracao/Orquestrador";
import { NovoPedidoDeOrquestrador } from "../orquestracao/ServicoDeOrquestracao";
import { ConfiguracaoDoComandoPorVoz, RepositorioDaConfiguracaoDoComandoPorVoz } from "./ConfiguracaoDoComandoPorVoz";
import { ErroDeComandoPorVoz } from "./ErroDeComandoPorVoz";
import {
  INSTRUCAO_DA_RESPOSTA_FALADA,
  MENSAGEM_DE_OCUPADO,
  NOME_DO_ASSISTENTE,
  ServicoDeComandoPorVoz,
} from "./ServicoDeComandoPorVoz";

const PASTA = path.resolve("/dados/assistente-do-computador");

interface Falso {
  id: string;
  nome: string;
  pastaDeTrabalho: { caminho: string };
  configuracao: ConfiguracaoDoOrquestrador;
  turnoEmAndamento: object | null;
}

function montar({ nomeRepetidoNaCriacao = false } = {}) {
  const orquestradores = new Map<string, Falso>();
  let configuracao = ConfiguracaoDoComandoPorVoz.padrao();
  const configuracoes: RepositorioDaConfiguracaoDoComandoPorVoz = {
    atual: () => configuracao,
    salvar: vi.fn(async (nova: ConfiguracaoDoComandoPorVoz) => {
      configuracao = nova;
    }),
  };
  let contador = 0;
  const criar = (pedido: NovoPedidoDeOrquestrador): Falso => {
    contador += 1;
    const falso: Falso = {
      id: `o${contador}`,
      nome: pedido.nome,
      pastaDeTrabalho: { caminho: pedido.pastaDeTrabalho.caminho },
      configuracao: ConfiguracaoDoOrquestrador.de(pedido.configuracao),
      turnoEmAndamento: null,
    };
    orquestradores.set(falso.id, falso);
    return falso;
  };
  const orquestracao = {
    criarOrquestrador: vi.fn(async (pedido: NovoPedidoDeOrquestrador) => {
      if (nomeRepetidoNaCriacao) {
        criar(pedido); // outro pedido criou antes
        throw new ErroDeOrquestracao("nome_repetido", "Já existe.");
      }
      return criar(pedido) as unknown as Orquestrador;
    }),
    enviarMensagem: vi.fn(async (id: string, texto: string) => {
      void texto;
      const falso = orquestradores.get(id);
      if (falso) falso.turnoEmAndamento = {};
      return { turnoId: "t", conclusao: Promise.resolve(), medicao: Promise.resolve(), envioDaFila: Promise.resolve(), recuperacao: Promise.resolve() };
    }),
    alterarConfiguracao: vi.fn(async (id: string, alteracoes: Partial<DadosDaConfiguracao>) => {
      const falso = orquestradores.get(id) as Falso;
      falso.configuracao = ConfiguracaoDoOrquestrador.de({ ...falso.configuracao.paraDados(), ...alteracoes } as DadosDaConfiguracao);
      return falso as unknown as Orquestrador;
    }),
  };
  const servico = new ServicoDeComandoPorVoz({
    orquestracao,
    orquestradores: {
      buscarPorId: (id) => (orquestradores.get(id) as unknown as Orquestrador) ?? null,
      listar: () => [...orquestradores.values()] as unknown as Orquestrador[],
    },
    configuracoes,
    pastaDoAssistente: PASTA,
  });
  return { servico, orquestracao, orquestradores, configuracoes };
}

describe("ServicoDeComandoPorVoz", () => {
  it("cria o assistente uma vez, com o controle do computador, e reaproveita depois", async () => {
    const { servico, orquestracao, orquestradores } = montar();
    const primeiro = await servico.enviarPedido("abra a calculadora");
    expect(primeiro).toEqual({ orquestradorId: "o1" });
    const criado = orquestradores.get("o1") as Falso;
    expect(criado.nome).toBe(NOME_DO_ASSISTENTE);
    expect(criado.pastaDeTrabalho.caminho).toBe(PASTA);
    expect(criado.configuracao.controleDoComputador).toBe(true);
    expect(criado.configuracao.modeloDoOrquestrador).toBe("sonnet");
    expect(servico.configuracao().orquestradorId).toBe("o1");

    criado.turnoEmAndamento = null;
    expect(await servico.enviarPedido("feche a calculadora")).toEqual({ orquestradorId: "o1" });
    expect(orquestracao.criarOrquestrador).toHaveBeenCalledTimes(1);
  });

  it("manda o pedido com a instrução da resposta curta ao fim", async () => {
    const { servico, orquestracao } = montar();
    await servico.enviarPedido("  que horas são?  ");
    expect(orquestracao.enviarMensagem).toHaveBeenCalledWith("o1", `que horas são?\n\n${INSTRUCAO_DA_RESPOSTA_FALADA}`);
  });

  it("recusa texto vazio e pedido com o assistente ocupado", async () => {
    const { servico, orquestracao } = montar();
    await expect(servico.enviarPedido("   ")).rejects.toMatchObject({ motivo: "texto-vazio" });
    await servico.enviarPedido("primeiro");
    const ocupado = servico.enviarPedido("segundo");
    await expect(ocupado).rejects.toBeInstanceOf(ErroDeComandoPorVoz);
    await expect(ocupado).rejects.toMatchObject({ motivo: "ocupado", message: MENSAGEM_DE_OCUPADO });
    expect(orquestracao.enviarMensagem).toHaveBeenCalledTimes(1);
  });

  it("criação concorrente: reaproveita o assistente que o outro pedido criou", async () => {
    const { servico } = montar({ nomeRepetidoNaCriacao: true });
    expect(await servico.enviarPedido("oi")).toEqual({ orquestradorId: "o1" });
  });

  it("assistente removido: cria outro", async () => {
    const { servico, orquestradores, orquestracao } = montar();
    await servico.enviarPedido("oi");
    orquestradores.clear();
    expect(await servico.enviarPedido("oi de novo")).toEqual({ orquestradorId: "o2" });
    expect(orquestracao.criarOrquestrador).toHaveBeenCalledTimes(2);
  });

  it("configuração padrão, alterada e o modelo novo aplicado no próximo pedido", async () => {
    const { servico, orquestradores, orquestracao } = montar();
    expect(servico.configuracao()).toEqual({ respostaFalada: true, modelo: "sonnet", orquestradorId: null });
    await servico.enviarPedido("oi");
    (orquestradores.get("o1") as Falso).turnoEmAndamento = null;

    expect(await servico.alterarConfiguracao({ respostaFalada: false, modelo: "opus" })).toEqual({
      respostaFalada: false,
      modelo: "opus",
      orquestradorId: "o1",
    });
    await servico.enviarPedido("de novo");
    expect(orquestracao.alterarConfiguracao).toHaveBeenCalledWith("o1", { modeloDoOrquestrador: "opus", controleDoComputador: true });
    expect((orquestradores.get("o1") as Falso).configuracao.modeloDoOrquestrador).toBe("opus");

    await expect(servico.alterarConfiguracao({ modelo: "gpt" })).rejects.toMatchObject({ motivo: "dados-invalidos" });
    await expect(servico.alterarConfiguracao({ respostaFalada: "sim" as unknown as boolean })).rejects.toMatchObject({
      motivo: "dados-invalidos",
    });
  });

  it("dados gravados inválidos valem o padrão", () => {
    expect(ConfiguracaoDoComandoPorVoz.de({ respostaFalada: "x", modelo: 3, orquestradorId: "" }).paraDados()).toEqual({
      respostaFalada: true,
      modelo: "sonnet",
      orquestradorId: null,
    });
  });
});
