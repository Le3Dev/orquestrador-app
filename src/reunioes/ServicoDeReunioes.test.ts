import { beforeEach, describe, expect, it } from "vitest";

import type { GuardaDeAtas, PedidoAoRedator, RedatorDaAta, ResultadoDoRedator } from "./RedatorDaAta";
import type { RepositorioDeReunioes } from "./RepositorioDeReunioes";
import { DadosDaReuniao, Reuniao } from "./Reuniao";
import { MENSAGEM_INTERROMPIDA, MENSAGEM_SEM_FALAS, ServicoDeReunioes } from "./ServicoDeReunioes";

const RESPOSTA_BOA =
  '{"resumo":"Resumo","decisoes":["D1"],"tarefas":[{"oque":"T1","quem":"Ana","quando":null}],"emailDeRetorno":{"assunto":"A","corpo":"C"}}';

class RepositorioEmMemoria implements RepositorioDeReunioes {
  readonly dados = new Map<string, DadosDaReuniao>();
  todas(): readonly Reuniao[] {
    return [...this.dados.values()].map((dados) => Reuniao.reconstituir(dados));
  }
  buscar(id: string): Reuniao | null {
    const dados = this.dados.get(id);
    return dados === undefined ? null : Reuniao.reconstituir(dados);
  }
  async salvar(reuniao: Reuniao): Promise<void> {
    this.dados.set(reuniao.id, reuniao.paraDados());
  }
  async remover(id: string): Promise<void> {
    this.dados.delete(id);
  }
}

class RedatorFalso implements RedatorDaAta {
  pedidos: PedidoAoRedator[] = [];
  roteiro: (sinal: AbortSignal) => Promise<ResultadoDoRedator> = async () => ({ sucesso: true, texto: RESPOSTA_BOA });
  redigir(pedido: PedidoAoRedator, sinal: AbortSignal): Promise<ResultadoDoRedator> {
    this.pedidos.push(pedido);
    return this.roteiro(sinal);
  }
}

class GuardaFalsa implements GuardaDeAtas {
  salvos: { nome: string; conteudo: string }[] = [];
  async salvar(nome: string, conteudo: string): Promise<string> {
    this.salvos.push({ nome, conteudo });
    return `C:/Docs/Reuniões/${nome}`;
  }
}

class ExecucoesFalsas {
  private readonly controles = new Map<string, AbortController>();
  iniciar(id: string): AbortSignal {
    const controle = new AbortController();
    this.controles.set(id, controle);
    return controle.signal;
  }
  cancelar(id: string): boolean {
    this.controles.get(id)?.abort();
    return this.controles.has(id);
  }
  encerrar(id: string): void {
    this.controles.delete(id);
  }
}

describe("ServicoDeReunioes", () => {
  let repositorio: RepositorioEmMemoria;
  let redator: RedatorFalso;
  let guarda: GuardaFalsa;
  let servico: ServicoDeReunioes;
  let proximoId: number;

  function criarServico(tempoLimiteMs?: number): ServicoDeReunioes {
    return new ServicoDeReunioes({
      repositorio,
      redator,
      guarda,
      execucoes: new ExecucoesFalsas(),
      gerarId: () => `r${++proximoId}`,
      agora: () => new Date("2026-12-23T14:00:00.000Z"),
      ...(tempoLimiteMs === undefined ? {} : { tempoLimiteMs }),
    });
  }

  beforeEach(() => {
    repositorio = new RepositorioEmMemoria();
    redator = new RedatorFalso();
    guarda = new GuardaFalsa();
    proximoId = 0;
    servico = criarServico();
  });

  async function gravada(): Promise<string> {
    const { id } = await servico.iniciar("Daily");
    await servico.acrescentarFalas(id, [
      { origem: "outras", texto: "Vamos lançar sexta?", inicioMs: 0, fimMs: 1000 },
      { origem: "voce", texto: "Sim, a Ana revisa.", inicioMs: 1500, fimMs: 2500 },
    ]);
    return id;
  }

  it("grava, encerra e gera a ata com o modelo", async () => {
    const id = await gravada();
    const encerrada = await servico.encerrar(id);
    expect(encerrada.situacao).toBe("organizando");
    await servico.aguardarOrganizacoes();
    const pronta = servico.buscar(id);
    expect(pronta.situacao).toBe("pronta");
    expect(pronta.ata?.tarefas).toEqual([{ oque: "T1", quem: "Ana" }]);
    expect(redator.pedidos[0]?.transcricao).toContain("[00:00] Outras pessoas: Vamos lançar sexta?");
    expect(redator.pedidos[0]?.instrucoes).toMatch(/JSON/);
  });

  it("sem falas, encerra direto em erro, sem chamar o modelo", async () => {
    const { id } = await servico.iniciar();
    const reuniao = await servico.encerrar(id);
    expect(reuniao.situacao).toBe("erro");
    expect(reuniao.erro).toBe(MENSAGEM_SEM_FALAS);
    expect(redator.pedidos).toHaveLength(0);
  });

  it("falha do modelo ou JSON inválido vira erro com mensagem clara, e dá para organizar de novo", async () => {
    const id = await gravada();
    redator.roteiro = async () => ({ sucesso: false, motivo: "Limite de uso atingido." });
    await servico.encerrar(id);
    await servico.aguardarOrganizacoes();
    expect(servico.buscar(id)).toMatchObject({ situacao: "erro", erro: "Limite de uso atingido." });

    redator.roteiro = async () => ({ sucesso: true, texto: "não sei" });
    await servico.organizarDeNovo(id);
    await servico.aguardarOrganizacoes();
    expect(servico.buscar(id).erro).toMatch(/JSON/);

    redator.roteiro = async () => ({ sucesso: true, texto: RESPOSTA_BOA });
    await servico.organizarDeNovo(id);
    await servico.aguardarOrganizacoes();
    expect(servico.buscar(id).situacao).toBe("pronta");
  });

  it("aborta quando o modelo passa do tempo", async () => {
    servico = criarServico(10);
    redator.roteiro = (sinal) =>
      new Promise((resolver) => sinal.addEventListener("abort", () => resolver({ sucesso: false, motivo: "abortado" })));
    const id = await gravada();
    await servico.encerrar(id);
    await servico.aguardarOrganizacoes();
    expect(servico.buscar(id).erro).toMatch(/demorou demais/);
  });

  it("apagar durante a organização cancela e não ressuscita a reunião", async () => {
    redator.roteiro = (sinal) =>
      new Promise((resolver) => sinal.addEventListener("abort", () => resolver({ sucesso: false, motivo: "abortado" })));
    const id = await gravada();
    await servico.encerrar(id);
    await servico.apagar(id);
    await servico.aguardarOrganizacoes();
    expect(repositorio.dados.has(id)).toBe(false);
    expect(() => servico.buscar(id)).toThrow(/não encontrada/);
  });

  it("lista, salva a ata em Documentos e recusa salvar sem ata", async () => {
    const id = await gravada();
    await expect(servico.salvarAtaEmDocumentos(id)).rejects.toThrow(/ainda não está pronta/);
    await servico.encerrar(id);
    await servico.aguardarOrganizacoes();
    const { caminho } = await servico.salvarAtaEmDocumentos(id);
    expect(caminho).toMatch(/Daily\.md$/);
    expect(guarda.salvos[0]?.conteudo).toContain("# Daily");
    expect(servico.listar()).toEqual([expect.objectContaining({ id, situacao: "pronta", quantidadeDeFalas: 2, temAta: true })]);
  });

  it("recupera as reuniões interrompidas pelo fechamento do app", async () => {
    const comFalas = await gravada();
    const { id: semFalas } = await servico.iniciar();
    expect(await servico.recuperarInterrompidas()).toBe(2);
    expect(servico.buscar(comFalas)).toMatchObject({ situacao: "erro", erro: MENSAGEM_INTERROMPIDA });
    expect(servico.buscar(semFalas)).toMatchObject({ situacao: "erro", erro: MENSAGEM_SEM_FALAS });
  });

  it("recusa envio grande demais e falas em reunião encerrada", async () => {
    const id = await gravada();
    const muitas = Array.from({ length: 501 }, (_, i) => ({ origem: "voce" as const, texto: "x", inicioMs: i, fimMs: i }));
    await expect(servico.acrescentarFalas(id, muitas)).rejects.toThrow(/até 500/);
    await servico.encerrar(id);
    await expect(servico.acrescentarFalas(id, [{ origem: "voce", texto: "x", inicioMs: 9, fimMs: 9 }])).rejects.toMatchObject({
      motivo: "situacao_invalida",
    });
  });
});
