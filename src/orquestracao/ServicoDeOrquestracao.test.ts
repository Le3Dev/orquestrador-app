import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { ContaDoClaude } from "../contas-do-claude/ContaDoClaude";
import {
  AutenticacaoDoClaude,
  RepositorioDeContasDoClaude,
  ServicoDeContasDoClaude,
} from "../contas-do-claude/ServicoDeContasDoClaude";
import { CongeladorDeProcessos, ControleDeExecucoesEmMemoria } from "../infraestrutura/execucoes/ControleDeExecucoesEmMemoria";
import { Anexo } from "./Anexo";
import { ArmazemDeAnexos } from "./ArmazemDeAnexos";
import { DadosDaConfiguracao } from "./ConfiguracaoDoOrquestrador";
import { ConsumoDoTurno } from "./ConsumoDoTurno";
import { AlvoDoDiagnostico, DiagnosticadorDoClaude, DiagnosticoDoClaude } from "./DiagnosticoDoClaude";
import { ConsultaDeEsforcoHerdado, EsforcoDaMaquina } from "./EsforcoDaMaquina";
import { EsforcoHerdado } from "./EsforcoHerdado";
import { EventoDeOrquestracao, EventoDoMotor, EventoRegistrado, SinalDeVida } from "./EventoDeOrquestracao";
import { MARCADOR_DE_PLANO, PEDIDO_DE_COMMIT_AO_FINAL } from "./InstrucoesDoOrquestrador";
import { MedidorDeConsumo, PeriodoDoTurno } from "./MedidorDeConsumo";
import { UsoDeTokens } from "./UsoDeTokens";
import { CausaDaFalha, MotorDeAgentes, PedidoDeTurno, ResultadoDoTurno } from "./MotorDeAgentes";
import { Orquestrador } from "./Orquestrador";
import { PastaDeTrabalho } from "./PastaDeTrabalho";
import { PedidoNaFila } from "./PedidoNaFila";
import { GerenciadorDeWorktrees, PreparoDeWorktree } from "./PreparoDeWorktree";
import { PreferenciasGlobais } from "./PreferenciasGlobais";
import { formatarHora } from "./RecuperacaoDoTurno";
import { ConversaArquivada, RepositorioDeOrquestradores } from "./RepositorioDeOrquestradores";
import { RepositorioDePreferencias } from "./RepositorioDePreferencias";
import { MensagemEnviada, ServicoDeOrquestracao } from "./ServicoDeOrquestracao";
import { AgendadorDeTarefas } from "./VigiaDoTurno";

/** Preferências globais em memória: `atuais` devolve o que o teste definiu. */
class PreferenciasEmMemoria implements RepositorioDePreferencias {
  preferencias = PreferenciasGlobais.vazias();
  atuais(): PreferenciasGlobais {
    return this.preferencias;
  }
  async salvar(preferencias: PreferenciasGlobais): Promise<void> {
    this.preferencias = preferencias;
  }
}

class RepositorioEmMemoria implements RepositorioDeOrquestradores {
  readonly orquestradores = new Map<string, Orquestrador>();
  readonly eventos: EventoRegistrado[] = [];

  listar(): readonly Orquestrador[] {
    return [...this.orquestradores.values()];
  }
  buscarPorId(id: string): Orquestrador | null {
    return this.orquestradores.get(id) ?? null;
  }
  async salvar(orquestrador: Orquestrador): Promise<void> {
    this.orquestradores.set(orquestrador.id, orquestrador);
  }
  async remover(id: string): Promise<void> {
    this.orquestradores.delete(id);
  }
  anexarEvento(_orquestradorId: string, evento: EventoDeOrquestracao): EventoRegistrado {
    const registrado = { ...evento, sequencia: this.eventos.length + 1, em: "agora" };
    this.eventos.push(registrado);
    return registrado;
  }
  /** Ids dos Orquestradores cujas conversas foram arquivadas, na ordem. */
  readonly arquivamentos: string[] = [];
  arquivarConversa(orquestrador: Orquestrador, evento: EventoDeOrquestracao): ConversaArquivada {
    this.orquestradores.set(orquestrador.id, orquestrador);
    this.arquivamentos.push(orquestrador.id);
    return { registrado: this.anexarEvento(orquestrador.id, evento), gravacao: Promise.resolve() };
  }
  lerEventos(): readonly EventoRegistrado[] {
    return this.eventos;
  }
}

function resultadoComResposta(resposta: string): ResultadoDoTurno {
  return {
    sucesso: true,
    resposta,
    uso: { duracaoMs: 10, tokensDeEntrada: 1, tokensDeSaida: 1, subagentesLancados: 0 },
  };
}

/** Motor que emite os eventos combinados e só termina quando liberado ou abortado. */
class MotorFalso implements MotorDeAgentes {
  pedidos: PedidoDeTurno[] = [];
  eventos: EventoDoMotor[] = [];
  resultado: ResultadoDoTurno = {
    sucesso: true,
    resposta: "síntese",
    uso: { duracaoMs: 10, tokensDeEntrada: 1, tokensDeSaida: 1, subagentesLancados: 1 },
  };
  // Preparar o worktree introduz awaits antes de `executarTurno`, então o
  // `terminar` do teste pode chegar antes de o turno começar. Casamos pedidos
  // de término (`terminacoes`) com turnos iniciados por um contador: cada turno
  // libera quando houver um término correspondente.
  private readonly liberadores: Array<() => void> = [];
  private terminacoes = 0;

  executarTurno(
    pedido: PedidoDeTurno,
    aoObservar: (evento: EventoDoMotor) => void,
    sinal: AbortSignal,
  ): Promise<ResultadoDoTurno> {
    this.pedidos.push(pedido);
    this.eventos.forEach(aoObservar);
    return new Promise((resolver) => {
      if (sinal.aborted) {
        resolver({ sucesso: false, motivo: "morto", uso: null });
        return;
      }
      sinal.addEventListener("abort", () => resolver({ sucesso: false, motivo: "morto", uso: null }));
      const liberar = (): void => resolver(this.resultado);
      if (this.terminacoes > 0) {
        this.terminacoes -= 1;
        liberar();
      } else {
        this.liberadores.push(liberar);
      }
    });
  }

  terminar(): void {
    const liberar = this.liberadores.shift();
    if (liberar === undefined) {
      this.terminacoes += 1;
      return;
    }
    liberar();
  }
}

class ArmazemEmMemoria implements ArmazemDeAnexos {
  readonly guardados = new Map<string, Uint8Array>();
  removidos: string[] = [];

  async guardar(orquestradorId: string, anexo: Anexo, conteudo: Uint8Array): Promise<void> {
    this.guardados.set(this.caminhoDe(orquestradorId, anexo.arquivo), conteudo);
  }
  caminhoDe(orquestradorId: string, arquivo: string): string {
    return `${this.pastaDe(orquestradorId)}/${arquivo}`;
  }
  /** Os arquivos cujo texto foi "extraído": o armazém em memória só aponta um `.txt` para eles. */
  readonly comTextoExtraido = new Set<string>();
  caminhoDoTextoDe(orquestradorId: string, arquivo: string): string | null {
    return this.comTextoExtraido.has(arquivo) ? `${this.caminhoDe(orquestradorId, arquivo)}.txt` : null;
  }
  pastaDe(orquestradorId: string): string {
    return `/anexos/${orquestradorId}`;
  }
  /** Os arquivos de anexos apagados um a um (`orquestradorId/arquivo`). */
  readonly anexosRemovidos: string[] = [];
  async remover(orquestradorId: string, anexo: Anexo): Promise<void> {
    this.guardados.delete(this.caminhoDe(orquestradorId, anexo.arquivo));
    this.anexosRemovidos.push(`${orquestradorId}/${anexo.arquivo}`);
  }
  async removerTodos(orquestradorId: string): Promise<void> {
    this.removidos.push(orquestradorId);
  }
}

/** Por padrão não há worktree (pasta sem git): o turno roda na própria pasta. */
class GerenciadorDeWorktreesFalso implements GerenciadorDeWorktrees {
  preparo: PreparoDeWorktree | null = null;
  removerAoConcluir = false;
  concluidos: string[] = [];

  async preparar(_id: string, pastaDeTrabalho: string): Promise<PreparoDeWorktree> {
    return this.preparo ?? { cwd: pastaDeTrabalho, worktree: null };
  }
  async concluir(id: string): Promise<boolean> {
    this.concluidos.push(id);
    return this.removerAoConcluir;
  }
}

const configuracao: DadosDaConfiguracao = {
  modeloDoOrquestrador: "opus",
  modeloDosSubagentes: "haiku",
  quantidadeDeSubagentes: { modo: "fixa", limite: 2 },
  nivelDePermissao: "edicao",
};

describe("ServicoDeOrquestracao", () => {
  let repositorio: RepositorioEmMemoria;
  let motor: MotorFalso;
  let armazem: ArmazemEmMemoria;
  let sinais: SinalDeVida[];
  let publicados: EventoRegistrado[];
  let worktrees: GerenciadorDeWorktreesFalso;
  let servico: ServicoDeOrquestracao;
  let preferencias: PreferenciasEmMemoria;
  let ids: number;

  beforeEach(() => {
    repositorio = new RepositorioEmMemoria();
    motor = new MotorFalso();
    preferencias = new PreferenciasEmMemoria();
    armazem = new ArmazemEmMemoria();
    sinais = [];
    publicados = [];
    worktrees = new GerenciadorDeWorktreesFalso();
    ids = 0;
    servico = new ServicoDeOrquestracao({
      repositorio,
      motor,
      execucoes: new ControleDeExecucoesEmMemoria(),
      publicador: {
        publicar: (_id, evento) => publicados.push(evento),
        sinalizar: (_id, sinal) => sinais.push(sinal),
      },
      anexos: armazem,
      worktrees,
      pastaDeArtefatos: (orquestradorId) => `/dados/artefatos/entrada/orquestradores/${orquestradorId}`,
      preferencias,
      gerarId: () => `id${++ids}`,
      agora: () => new Date("2026-10-28T12:00:00Z"),
    });
  });

  async function criar(nome = "Painel"): Promise<Orquestrador> {
    return servico.criarOrquestrador({
      nome,
      pastaDeTrabalho: PastaDeTrabalho.dentroDe(path.resolve("/projetos"), "painel"),
      configuracao,
    });
  }

  it("executa um turno completo e grava os eventos na ordem", async () => {
    const orquestrador = await criar();
    motor.eventos = [
      { tipo: "sessao_iniciada" },
      { tipo: "subagente_iniciado", subagenteId: "a", descricao: "Ler", tarefa: "ler tudo" },
      { tipo: "subagente_concluido", subagenteId: "a", situacao: "concluido", resumo: "ok", tokens: 5, duracaoMs: 9 },
    ];

    const { conclusao } = await servico.enviarMensagem(orquestrador.id, "analise");
    motor.terminar();
    await conclusao;

    expect(repositorio.eventos.map((evento) => evento.tipo)).toEqual([
      "turno_iniciado",
      "sessao_iniciada",
      "subagente_iniciado",
      "subagente_concluido",
      "turno_concluido",
    ]);
    expect(orquestrador.ultimoTurno?.resposta).toBe("síntese");
    expect(orquestrador.situacao).toBe("ocioso");
  });

  it("cria a sessão no primeiro turno e a retoma no seguinte", async () => {
    const orquestrador = await criar();
    motor.eventos = [{ tipo: "sessao_iniciada" }];

    const primeiro = await servico.enviarMensagem(orquestrador.id, "um");
    motor.terminar();
    await primeiro.conclusao;
    const segundo = await servico.enviarMensagem(orquestrador.id, "dois");
    motor.terminar();
    await segundo.conclusao;

    expect(motor.pedidos.map((pedido) => pedido.sessaoIniciada)).toEqual([false, true]);
    expect(motor.pedidos[1]?.texto).toBe("dois");
  });

  it("passa ao motor a pasta de artefatos do próprio Orquestrador, mesmo rodando num worktree", async () => {
    const orquestrador = await criar();
    worktrees.preparo = {
      cwd: path.resolve("/dados/worktrees/x"),
      worktree: { branch: "orquestrador/x", caminho: path.resolve("/dados/worktrees/x") },
    };

    const { conclusao } = await servico.enviarMensagem(orquestrador.id, "monte um relatório");
    motor.terminar();
    await conclusao;

    expect(motor.pedidos[0]?.pastaDeArtefatos).toBe(`/dados/artefatos/entrada/orquestradores/${orquestrador.id}`);
    expect(motor.pedidos[0]?.pastaDeTrabalho.caminho).toBe(path.resolve("/dados/worktrees/x"));
  });

  it("cancelar aborta o motor e registra o turno como cancelado", async () => {
    const orquestrador = await criar();
    const { conclusao } = await servico.enviarMensagem(orquestrador.id, "analise");

    await servico.cancelar(orquestrador.id);
    await conclusao;

    expect(repositorio.eventos.at(-1)?.tipo).toBe("turno_cancelado");
    expect(orquestrador.ultimoTurno?.situacao).toBe("cancelado");
  });

  it("registra a falha do motor com o motivo", async () => {
    const orquestrador = await criar();
    motor.resultado = { sucesso: false, motivo: "Limite de uso atingido.", uso: null };

    const { conclusao } = await servico.enviarMensagem(orquestrador.id, "analise");
    motor.terminar();
    await conclusao;

    expect(repositorio.eventos.at(-1)).toMatchObject({ tipo: "turno_falhou", motivo: "Limite de uso atingido." });
  });

  it("não deixa excluir nem cancelar fora de hora", async () => {
    const orquestrador = await criar();

    await expect(servico.cancelar(orquestrador.id)).rejects.toMatchObject({ motivo: "sem_turno_em_andamento" });

    const { conclusao } = await servico.enviarMensagem(orquestrador.id, "analise");
    await expect(servico.remover(orquestrador.id)).rejects.toMatchObject({ motivo: "turno_em_andamento" });
    await expect(servico.enviarMensagem(orquestrador.id, "outra")).rejects.toMatchObject({
      motivo: "turno_em_andamento",
    });

    motor.terminar();
    await conclusao;
    await servico.remover(orquestrador.id);
    expect(repositorio.buscarPorId(orquestrador.id)).toBeNull();
    expect(armazem.removidos).toEqual([orquestrador.id]);
  });

  it("ao remover, chama o aoRemover com o id certo, e uma falha nele não desfaz a remoção", async () => {
    const removidos: string[] = [];
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    servico = new ServicoDeOrquestracao({
      repositorio,
      motor,
      execucoes: new ControleDeExecucoesEmMemoria(),
      publicador: { publicar: () => undefined, sinalizar: () => undefined },
      anexos: armazem,
      worktrees,
      pastaDeArtefatos: (orquestradorId) => `/dados/artefatos/entrada/orquestradores/${orquestradorId}`,
      preferencias,
      gerarId: () => `id${++ids}`,
      agora: () => new Date("2026-10-28T12:00:00Z"),
      aoRemover: async (orquestradorId) => {
        removidos.push(orquestradorId);
        throw new Error("taskkill sumiu");
      },
    });
    const primeiro = await criar();
    const segundo = await criar("Outro");

    await servico.remover(segundo.id);
    await new Promise((resolver) => setTimeout(resolver, 0));

    expect(removidos).toEqual([segundo.id]);
    expect(repositorio.buscarPorId(segundo.id)).toBeNull();
    expect(repositorio.buscarPorId(primeiro.id)).not.toBeNull();
    expect(aviso).toHaveBeenCalled();
    aviso.mockRestore();
  });

  it("não chama o aoRemover quando a remoção é recusada (turno em andamento)", async () => {
    const removidos: string[] = [];
    servico = new ServicoDeOrquestracao({
      repositorio,
      motor,
      execucoes: new ControleDeExecucoesEmMemoria(),
      publicador: { publicar: () => undefined, sinalizar: () => undefined },
      anexos: armazem,
      worktrees,
      pastaDeArtefatos: (orquestradorId) => `/dados/artefatos/entrada/orquestradores/${orquestradorId}`,
      preferencias,
      gerarId: () => `id${++ids}`,
      agora: () => new Date("2026-10-28T12:00:00Z"),
      aoRemover: async (orquestradorId) => {
        removidos.push(orquestradorId);
      },
    });
    const orquestrador = await criar();
    const { conclusao } = await servico.enviarMensagem(orquestrador.id, "analise");

    await expect(servico.remover(orquestrador.id)).rejects.toMatchObject({ motivo: "turno_em_andamento" });
    expect(removidos).toEqual([]);

    motor.terminar();
    await conclusao;
  });

  it("repassa o sinal de vida para a tela sem gravá-lo no histórico", async () => {
    const orquestrador = await criar();
    motor.eventos = [{ tipo: "sinal_de_vida", tokensPensando: 1234 }];

    const { turnoId, conclusao } = await servico.enviarMensagem(orquestrador.id, "analise");
    motor.terminar();
    await conclusao;

    expect(sinais).toEqual([{ turnoId, em: "2026-10-28T12:00:00.000Z", tokensPensando: 1234 }]);
    expect(repositorio.eventos.map((evento) => evento.tipo)).toEqual(["turno_iniciado", "turno_concluido"]);
  });

  it("grava e publica a lista de tarefas do orquestrador com o turno", async () => {
    const orquestrador = await criar();
    const tarefas = [
      { texto: "Ler o código", situacao: "concluida" as const },
      { texto: "Rodando os testes", situacao: "em_andamento" as const },
    ];
    motor.eventos = [{ tipo: "tarefas_atualizadas", tarefas }];

    const { turnoId, conclusao } = await servico.enviarMensagem(orquestrador.id, "analise");
    motor.terminar();
    await conclusao;

    expect(repositorio.eventos[1]).toMatchObject({ tipo: "tarefas_atualizadas", turnoId, tarefas });
    expect(publicados.filter((evento) => evento.tipo === "tarefas_atualizadas")).toHaveLength(1);
  });

  it("guarda as imagens e as entrega ao motor pelo caminho em disco", async () => {
    const orquestrador = await criar();
    const conteudo = new Uint8Array([1, 2, 3]);

    const { conclusao } = await servico.enviarMensagem(orquestrador.id, "veja o print", [
      { nome: "tela.png", tipoDeMidia: "image/png", conteudo },
    ]);
    motor.terminar();
    await conclusao;

    const pedido = motor.pedidos[0];
    expect(pedido?.anexos).toEqual([
      {
        caminho: `/anexos/${orquestrador.id}/id4.png`,
        nome: "tela.png",
        categoria: "imagem",
        tipoDeMidia: "image/png",
        rotulo: "Imagem",
        tamanhoEmBytes: 3,
        caminhoDoTexto: null,
        legado: false,
      },
    ]);
    expect(pedido?.pastaDosAnexos).toBe(`/anexos/${orquestrador.id}`);
    expect(armazem.guardados.get(`/anexos/${orquestrador.id}/id4.png`)).toBe(conteudo);
    expect(repositorio.eventos[0]).toMatchObject({
      tipo: "turno_iniciado",
      anexos: [{ nome: "tela.png", tipoDeMidia: "image/png", tamanhoEmBytes: 3, arquivo: "id4.png", categoria: "imagem" }],
    });
  });

  it("aceita uma mensagem só com documentos e os entrega ao motor com o texto extraído e o aviso de formato antigo", async () => {
    const orquestrador = await criar();
    armazem.comTextoExtraido.add("id4.xlsx");

    const { conclusao } = await servico.enviarMensagem(orquestrador.id, "resuma", [
      { nome: "vendas.xlsx", tipoDeMidia: "", conteudo: new Uint8Array([1, 2, 3, 4]) },
      { nome: "antigo.doc", tipoDeMidia: "application/msword", conteudo: new Uint8Array([1, 2]) },
      { nome: "notas.md", tipoDeMidia: "", conteudo: new Uint8Array([1]) },
    ]);
    motor.terminar();
    await conclusao;

    const pasta = `/anexos/${orquestrador.id}`;
    expect(motor.pedidos[0]?.anexos).toEqual([
      {
        caminho: `${pasta}/id4.xlsx`,
        nome: "vendas.xlsx",
        categoria: "documento",
        tipoDeMidia: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        rotulo: "Excel",
        tamanhoEmBytes: 4,
        caminhoDoTexto: `${pasta}/id4.xlsx.txt`,
        legado: false,
      },
      {
        caminho: `${pasta}/id5.doc`,
        nome: "antigo.doc",
        categoria: "documento",
        tipoDeMidia: "application/msword",
        rotulo: "Word (formato antigo)",
        tamanhoEmBytes: 2,
        caminhoDoTexto: null,
        legado: true,
      },
      expect.objectContaining({ caminho: `${pasta}/id6.md`, tipoDeMidia: "text/markdown", rotulo: "Markdown" }),
    ]);
    expect(motor.pedidos[0]?.pastaDosAnexos).toBe(pasta);
    expect([...armazem.guardados.keys()]).toEqual([`${pasta}/id4.xlsx`, `${pasta}/id5.doc`, `${pasta}/id6.md`]);
    expect(repositorio.eventos[0]).toMatchObject({
      tipo: "turno_iniciado",
      anexos: [
        { arquivo: "id4.xlsx", categoria: "documento" },
        { arquivo: "id5.doc", categoria: "documento" },
        { arquivo: "id6.md", categoria: "documento" },
      ],
    });
  });

  it("recusa formato não suportado antes de iniciar o turno", async () => {
    const orquestrador = await criar();

    await expect(
      servico.enviarMensagem(orquestrador.id, "veja", [
        { nome: "programa.exe", tipoDeMidia: "application/x-msdownload", conteudo: new Uint8Array([1]) },
      ]),
    ).rejects.toMatchObject({ motivo: "dados_invalidos", message: expect.stringContaining("não dá para anexar") });
    expect(orquestrador.situacao).toBe("ocioso");
    expect(armazem.guardados.size).toBe(0);
  });

  it("recusa mais de 10 anexos e a 6ª imagem antes de iniciar o turno", async () => {
    const orquestrador = await criar();
    const documento = { nome: "a.pdf", tipoDeMidia: "application/pdf", conteudo: new Uint8Array([1]) };
    const imagem = { nome: "a.png", tipoDeMidia: "image/png", conteudo: new Uint8Array([1]) };

    await expect(
      servico.enviarMensagem(orquestrador.id, "veja", Array.from({ length: 11 }, () => documento)),
    ).rejects.toMatchObject({ motivo: "dados_invalidos", message: "Anexe até 10 arquivos por mensagem." });
    await expect(
      servico.enviarMensagem(orquestrador.id, "veja", Array.from({ length: 6 }, () => imagem)),
    ).rejects.toMatchObject({ motivo: "dados_invalidos", message: "Anexe até 5 imagens por mensagem." });
    expect(orquestrador.situacao).toBe("ocioso");
    expect(armazem.guardados.size).toBe(0);
  });

  it("roda o turno no worktree e o remove quando não houve alterações", async () => {
    const orquestrador = await criar();
    worktrees.preparo = {
      cwd: path.resolve("/dados/worktrees/abc"),
      worktree: { branch: "orquestrador/id1", caminho: path.resolve("/dados/worktrees/abc") },
    };
    worktrees.removerAoConcluir = true;

    const { conclusao } = await servico.enviarMensagem(orquestrador.id, "analise");
    motor.terminar();
    await conclusao;

    expect(motor.pedidos[0]?.pastaDeTrabalho.caminho).toBe(path.resolve("/dados/worktrees/abc"));
    expect(worktrees.concluidos).toEqual([orquestrador.id]);
    expect(orquestrador.worktree).toBeNull();
  });

  it("mantém o worktree com alterações, marcado como inativo entre turnos", async () => {
    const orquestrador = await criar();
    worktrees.preparo = {
      cwd: path.resolve("/dados/worktrees/abc"),
      worktree: { branch: "orquestrador/id1", caminho: path.resolve("/dados/worktrees/abc") },
    };
    worktrees.removerAoConcluir = false;

    const { conclusao } = await servico.enviarMensagem(orquestrador.id, "analise");
    motor.terminar();
    await conclusao;

    expect(orquestrador.worktree).toEqual({
      branch: "orquestrador/id1",
      caminho: path.resolve("/dados/worktrees/abc"),
      ativo: false,
    });
  });

  it("sem repo git, roda na própria pasta e não expõe worktree", async () => {
    const orquestrador = await criar();

    const { conclusao } = await servico.enviarMensagem(orquestrador.id, "analise");
    motor.terminar();
    await conclusao;

    expect(motor.pedidos[0]?.pastaDeTrabalho.caminho).toBe(orquestrador.pastaDeTrabalho.caminho);
    expect(worktrees.concluidos).toEqual([]);
    expect(orquestrador.worktree).toBeNull();
  });

  it("sem anexos, o motor não recebe pasta de anexos", async () => {
    const orquestrador = await criar();

    const { conclusao } = await servico.enviarMensagem(orquestrador.id, "analise");
    motor.terminar();
    await conclusao;

    expect(motor.pedidos[0]).toMatchObject({ anexos: [], pastaDosAnexos: null, orquestradorId: orquestrador.id });
  });

  describe("renomear", () => {
    it("troca o nome, grava e publica orquestrador_renomeado", async () => {
      const orquestrador = await criar();
      const salvar = vi.spyOn(repositorio, "salvar");

      const renomeado = await servico.renomear(orquestrador.id, "  Backlog  ");

      expect(renomeado.nome).toBe("Backlog");
      expect(salvar).toHaveBeenCalledWith(orquestrador);
      expect(repositorio.eventos.at(-1)).toMatchObject({ tipo: "orquestrador_renomeado", nome: "Backlog" });
      expect(publicados.at(-1)).toMatchObject({ tipo: "orquestrador_renomeado", nome: "Backlog" });
    });

    it("vale com um pedido em andamento, que segue rodando", async () => {
      const orquestrador = await criar();
      const { conclusao } = await servico.enviarMensagem(orquestrador.id, "analise");

      await servico.renomear(orquestrador.id, "Durante o pedido");

      expect(orquestrador.nome).toBe("Durante o pedido");
      expect(orquestrador.situacao).toBe("trabalhando");
      motor.terminar();
      await conclusao;
      expect(orquestrador.ultimoTurno?.situacao).toBe("concluido");
    });

    it("o mesmo nome não grava nem publica", async () => {
      const orquestrador = await criar();
      const salvar = vi.spyOn(repositorio, "salvar");

      await servico.renomear(orquestrador.id, "Painel");

      expect(salvar).not.toHaveBeenCalled();
      expect(publicados).toEqual([]);
    });

    it("recusa nome inválido e orquestrador inexistente", async () => {
      const orquestrador = await criar();

      await expect(servico.renomear(orquestrador.id, " ")).rejects.toMatchObject({ motivo: "dados_invalidos" });
      await expect(servico.renomear("nao-existe", "Outro")).rejects.toMatchObject({ motivo: "nao_encontrado" });
      expect(publicados).toEqual([]);
    });
  });

  describe("nome único na pasta", () => {
    function criarCom(nome: string, pasta = "painel"): Promise<Orquestrador> {
      return servico.criarOrquestrador({
        nome,
        pastaDeTrabalho: PastaDeTrabalho.dentroDe(path.resolve("/projetos"), pasta),
        configuracao,
      });
    }

    it.each([
      ["o nome exato", "Painel"],
      ["só com maiúsculas diferentes", "pAINEL"],
      ["com espaços nas pontas", "  painel  "],
    ])("recusa criar com %s de outro da mesma pasta, sem gravar", async (_caso, nome) => {
      await criar();
      const salvar = vi.spyOn(repositorio, "salvar");

      await expect(criarCom(nome)).rejects.toMatchObject({
        motivo: "nome_repetido",
        message: `Já existe um orquestrador chamado "${nome.trim()}" nesta pasta.`,
      });
      expect(salvar).not.toHaveBeenCalled();
      expect(repositorio.listar()).toHaveLength(1);
    });

    it("recusa a pasta escrita de outro jeito (maiúsculas e barra final)", async () => {
      await criar();

      await expect(
        servico.criarOrquestrador({
          nome: "Painel",
          pastaDeTrabalho: PastaDeTrabalho.qualquer(`${path.resolve("/projetos", "PAINEL")}${path.sep}`),
          configuracao,
        }),
      ).rejects.toMatchObject({ motivo: "nome_repetido" });
    });

    it("o mesmo nome em outra pasta pode", async () => {
      await criar();

      const outro = await criarCom("Painel", "site");

      expect(outro.nome).toBe("Painel");
      expect(repositorio.listar()).toHaveLength(2);
    });

    it("recusa renomear para o nome de outro da mesma pasta e mantém o nome", async () => {
      await criar();
      const segundo = await criarCom("Backlog");

      await expect(servico.renomear(segundo.id, " PAINEL ")).rejects.toMatchObject({
        motivo: "nome_repetido",
        message: 'Já existe um orquestrador chamado "PAINEL" nesta pasta.',
      });
      expect(segundo.nome).toBe("Backlog");
      expect(publicados).toEqual([]);
    });

    it("renomear para o próprio nome, mesmo mudando maiúsculas, pode", async () => {
      const orquestrador = await criar();

      await servico.renomear(orquestrador.id, "Painel");
      const renomeado = await servico.renomear(orquestrador.id, "PAINEL");

      expect(renomeado.nome).toBe("PAINEL");
    });

    it("homônimos gravados antes da regra continuam listados", async () => {
      const primeiro = await criar();
      // Gravado direto no repositório, como um homônimo que veio do disco.
      const gravado = Orquestrador.criar({
        id: "antigo",
        nome: "painel",
        pastaDeTrabalho: primeiro.pastaDeTrabalho,
        sessaoId: "sessao-antiga",
        configuracao: primeiro.configuracao,
        agora: new Date("2026-10-28T12:00:00Z"),
      });
      await repositorio.salvar(gravado);

      expect(repositorio.listar().map((item) => item.nome)).toEqual(["Painel", "painel"]);
      await expect(servico.renomear(gravado.id, "Livre")).resolves.toMatchObject({ nome: "Livre" });
    });
  });

  describe("modo de planejamento", () => {
    async function planejar(orquestrador: Orquestrador): Promise<string> {
      motor.eventos = [{ tipo: "sessao_iniciada" }];
      const { turnoId, conclusao } = await servico.enviarMensagem(orquestrador.id, "planeje", [], "planejamento");
      motor.terminar();
      await conclusao;
      motor.eventos = [];
      return turnoId;
    }

    it("o pedido chega ao motor em planejamento e o plano fica pendente", async () => {
      const orquestrador = await criar();

      const turnoId = await planejar(orquestrador);

      expect(motor.pedidos[0]?.modo).toBe("planejamento");
      expect(repositorio.eventos[0]).toMatchObject({ tipo: "turno_iniciado", turnoId, modo: "planejamento" });
      expect(orquestrador.turnoComPlanoPendente?.id).toBe(turnoId);
    });

    it("sem modo informado, o pedido é de execução", async () => {
      const orquestrador = await criar();

      const { conclusao } = await servico.enviarMensagem(orquestrador.id, "analise");
      motor.terminar();
      await conclusao;

      expect(motor.pedidos[0]?.modo).toBe("execucao");
      expect(orquestrador.turnoComPlanoPendente).toBeNull();
    });

    it("aprovar publica a decisão e abre um turno de execução que retoma a sessão", async () => {
      const orquestrador = await criar();
      const turnoDoPlano = await planejar(orquestrador);

      const { turnoId, conclusao } = await servico.aprovarPlano(orquestrador.id, "sem mexer nos testes");
      motor.terminar();
      await conclusao;

      expect(turnoId).not.toBe(turnoDoPlano);
      expect(repositorio.eventos.map((evento) => evento.tipo)).toEqual([
        "turno_iniciado",
        "sessao_iniciada",
        "turno_concluido",
        "plano_aprovado",
        "turno_iniciado",
        "turno_concluido",
      ]);
      expect(repositorio.eventos[3]).toMatchObject({ tipo: "plano_aprovado", turnoId: turnoDoPlano });
      expect(repositorio.eventos[4]).toMatchObject({ tipo: "turno_iniciado", turnoId, modo: "execucao" });

      const execucao = motor.pedidos[1];
      expect(execucao).toMatchObject({ modo: "execucao", sessaoIniciada: true, sessaoId: orquestrador.sessaoId });
      expect(execucao?.texto).toMatch(/^Plano aprovado\. Execute agora o plano/);
      expect(execucao?.texto).toContain("Observações do usuário: sem mexer nos testes");

      const turnos = repositorio.buscarPorId(orquestrador.id)?.paraDados().turnos;
      expect(turnos?.map((turno) => [turno.modo, turno.decisaoDoPlano])).toEqual([
        ["planejamento", "aprovado"],
        ["execucao", null],
      ]);
    });

    it("o planejamento e a execução rodam no mesmo worktree, onde está a sessão", async () => {
      const orquestrador = await criar();
      const caminho = path.resolve("/dados/worktrees/abc");
      worktrees.preparo = { cwd: caminho, worktree: { branch: "orquestrador/id1", caminho } };
      worktrees.removerAoConcluir = true;

      await planejar(orquestrador);
      const { conclusao } = await servico.aprovarPlano(orquestrador.id);
      motor.terminar();
      await conclusao;

      expect(motor.pedidos.map((pedido) => [pedido.modo, pedido.pastaDeTrabalho.caminho])).toEqual([
        ["planejamento", caminho],
        ["execucao", caminho],
      ]);
      expect(worktrees.concluidos).toEqual([orquestrador.id, orquestrador.id]);
    });

    it("commitar ao final pede o commit por feature na aprovação quando a configuração libera", async () => {
      const orquestrador = await criar();
      await servico.alterarConfiguracao(orquestrador.id, {
        permitirCommitEPush: true,
        nivelDePermissao: "edicao_e_comandos",
      });
      await planejar(orquestrador);

      const { conclusao } = await servico.aprovarPlano(orquestrador.id, "sem mexer nos testes", true);
      motor.terminar();
      await conclusao;

      const texto = motor.pedidos[1]?.texto ?? "";
      expect(texto).toMatch(/^Plano aprovado\. Execute agora o plano/);
      expect(texto).toContain(PEDIDO_DE_COMMIT_AO_FINAL);
      expect(texto).toContain("Observações do usuário: sem mexer nos testes");
    });

    it.each<[string, Partial<DadosDaConfiguracao>]>([
      ["com commit desligado", { permitirCommitEPush: false, nivelDePermissao: "edicao_e_comandos" }],
      ["sem terminal no nível", { permitirCommitEPush: true, nivelDePermissao: "edicao" }],
    ])("commitar ao final é ignorado %s", async (_caso, alteracoes) => {
      const orquestrador = await criar();
      await servico.alterarConfiguracao(orquestrador.id, alteracoes);
      await planejar(orquestrador);

      const { conclusao } = await servico.aprovarPlano(orquestrador.id, "", true);
      motor.terminar();
      await conclusao;

      expect(motor.pedidos[1]?.texto).not.toContain(PEDIDO_DE_COMMIT_AO_FINAL);
    });

    it("sem commitar ao final, a aprovação não pede commit mesmo com ele liberado", async () => {
      const orquestrador = await criar();
      await servico.alterarConfiguracao(orquestrador.id, {
        permitirCommitEPush: true,
        nivelDePermissao: "edicao_e_comandos",
      });
      await planejar(orquestrador);

      const { conclusao } = await servico.aprovarPlano(orquestrador.id);
      motor.terminar();
      await conclusao;

      expect(motor.pedidos[1]?.texto).not.toContain(PEDIDO_DE_COMMIT_AO_FINAL);
    });

    it("descartar publica a decisão e não inicia turno", async () => {
      const orquestrador = await criar();
      const turnoDoPlano = await planejar(orquestrador);

      await servico.descartarPlano(orquestrador.id);

      expect(repositorio.eventos.at(-1)).toEqual(
        expect.objectContaining({ tipo: "plano_descartado", turnoId: turnoDoPlano }),
      );
      expect(motor.pedidos).toHaveLength(1);
      expect(orquestrador.situacao).toBe("ocioso");
      expect(repositorio.buscarPorId(orquestrador.id)?.paraDados().turnos[0]?.decisaoDoPlano).toBe("descartado");
    });

    it("não aprova sem plano pendente nem duas vezes", async () => {
      const orquestrador = await criar();

      await expect(servico.aprovarPlano(orquestrador.id)).rejects.toMatchObject({ motivo: "sem_plano_pendente" });

      await planejar(orquestrador);
      const { conclusao } = await servico.aprovarPlano(orquestrador.id);
      await expect(servico.aprovarPlano(orquestrador.id)).rejects.toMatchObject({ motivo: "sem_plano_pendente" });
      await expect(servico.descartarPlano(orquestrador.id)).rejects.toMatchObject({ motivo: "sem_plano_pendente" });
      motor.terminar();
      await conclusao;
    });

    it("o marcador sai da resposta de um planejamento, que fica pendente como sempre", async () => {
      const orquestrador = await criar();
      motor.resultado = resultadoComResposta(`O plano.\n${MARCADOR_DE_PLANO}`);

      await planejar(orquestrador);

      expect(orquestrador.ultimoTurno?.resposta).not.toContain(MARCADOR_DE_PLANO);
      expect(orquestrador.turnoComPlanoPendente).not.toBeNull();
      expect(publicados.at(-1)).toMatchObject({ tipo: "turno_concluido", planoPendente: true });
    });
  });

  describe("plano proposto num turno de execução", () => {
    const respostaComPlano = `Proponho:\n1. separar o módulo\n2. migrar os testes\n${MARCADOR_DE_PLANO}`;

    async function executar(orquestrador: Orquestrador, antesDeTerminar?: () => Promise<unknown>): Promise<void> {
      const { conclusao } = await servico.enviarMensagem(orquestrador.id, "refatore o projeto inteiro");
      await antesDeTerminar?.();
      motor.terminar();
      await conclusao;
    }

    beforeEach(() => {
      motor.resultado = resultadoComResposta(respostaComPlano);
    });

    it("com a opção ligada, o plano fica pendente e o marcador sai da resposta", async () => {
      const orquestrador = await criar();

      await executar(orquestrador);

      const turno = orquestrador.ultimoTurno;
      expect(turno?.modo).toBe("execucao");
      expect(orquestrador.turnoComPlanoPendente?.id).toBe(turno?.id);
      expect(turno?.resposta).toContain("Proponho:");
      expect(turno?.resposta).not.toContain(MARCADOR_DE_PLANO);
      const concluido = publicados.at(-1);
      expect(concluido).toMatchObject({ tipo: "turno_concluido", planoPendente: true });
      expect(concluido?.tipo === "turno_concluido" ? concluido.resposta : "").not.toContain(MARCADOR_DE_PLANO);
    });

    it("o plano proposto é aprovado como o de um planejamento", async () => {
      const orquestrador = await criar();
      await executar(orquestrador);
      motor.resultado = resultadoComResposta("feito");

      const { conclusao } = await servico.aprovarPlano(orquestrador.id);
      motor.terminar();
      await conclusao;

      expect(motor.pedidos[1]?.texto).toMatch(/^Plano aprovado\./);
      expect(orquestrador.turnoComPlanoPendente).toBeNull();
    });

    it("um orquestrador salvo com as opções antigas desligadas passa a deixar o plano pendente", async () => {
      const criado = await criar();
      const dados = criado.paraDados();
      // Como ficava o orquestrador.json quando trivial e plano eram opções da tela.
      const gravado = JSON.parse(
        JSON.stringify({
          ...dados,
          configuracao: { ...dados.configuracao, permitirTrabalhoDireto: false, proporPlanoEmPedidosGrandes: false },
        }),
      ) as typeof dados;
      const orquestrador = Orquestrador.reconstituir(gravado);
      repositorio.orquestradores.set(orquestrador.id, orquestrador);

      await executar(orquestrador);

      expect(orquestrador.turnoComPlanoPendente).not.toBeNull();
      expect(publicados.at(-1)).toMatchObject({ tipo: "turno_concluido", planoPendente: true });
      expect(motor.pedidos[0]?.configuracao.propoePlanoEmPedidosGrandes("execucao")).toBe(true);
      // Ao salvar de novo, os campos antigos somem.
      expect(orquestrador.paraDados().configuracao).not.toHaveProperty("permitirTrabalhoDireto");
      expect(orquestrador.paraDados().configuracao).not.toHaveProperty("proporPlanoEmPedidosGrandes");
    });

    it("o plano proposto fica pendente mesmo se a configuração muda enquanto o turno roda", async () => {
      const orquestrador = await criar();

      await executar(orquestrador, () => servico.alterarConfiguracao(orquestrador.id, { nivelDePermissao: "leitura" }));

      expect(orquestrador.turnoComPlanoPendente).not.toBeNull();
      expect(motor.pedidos[0]?.configuracao.nivelDePermissao).toBe("edicao");
      expect(orquestrador.configuracao.nivelDePermissao).toBe("leitura");
    });

    describe("pedidos de ativação de opções", () => {
      const comBloco = (json: string): ResultadoDoTurno =>
        resultadoComResposta("Preciso disso.\n\n```permissao-do-app\n" + json + "\n```");

      async function pedirNoNivel(nivel: "leitura" | "edicao" | "edicao_e_comandos", json: string, nome = "Painel"): Promise<Orquestrador> {
        const orquestrador = await servico.criarOrquestrador({
          nome,
          pastaDeTrabalho: PastaDeTrabalho.dentroDe(path.resolve("/projetos"), "painel"),
          configuracao: { ...configuracao, nivelDePermissao: nivel },
        });
        motor.resultado = comBloco(json);
        const { conclusao } = await servico.enviarMensagem(orquestrador.id, "edite o arquivo");
        motor.terminar();
        await conclusao;
        return orquestrador;
      }

      async function permitir(orquestrador: Orquestrador): Promise<void> {
        const pedido = orquestrador.ultimoTurno?.permissoes[0];
        expect(pedido).toBeDefined();
        motor.resultado = resultadoComResposta("feito");
        await servico.resolverPermissao(orquestrador.id, pedido?.id ?? "", "permitida");
        motor.terminar();
        await esvaziar();
      }

      it("pede a edição no nível leitura; permitir sobe o nível e retoma com a mensagem de continuação", async () => {
        const orquestrador = await pedirNoNivel("leitura", '{"opcao":"edicao","motivo":"Editar o arquivo"}');
        expect(orquestrador.ultimoTurno?.permissoes).toEqual([
          expect.objectContaining({ tipo: "opcao", opcao: "edicao", nomeDaOpcao: "Edição de arquivos", estado: "pendente" }),
        ]);

        await permitir(orquestrador);

        expect(orquestrador.configuracao.nivelDePermissao).toBe("edicao");
        expect(publicados.some((evento) => evento.tipo === "configuracao_alterada")).toBe(true);
        expect(motor.pedidos.at(-1)?.texto).toBe('"Edição de arquivos" ativado. Retome agora o pedido do usuário: "edite o arquivo".');
        expect(orquestrador.ultimoTurno?.origem).toBe("continuacao");
        expect(publicados.some((evento) => evento.tipo === "turno_iniciado" && evento.origem === "continuacao")).toBe(true);
        expect(orquestrador.paraDados().turnos.at(-1)?.origem).toBe("continuacao");
        expect(orquestrador.paraDados().turnos[0]?.origem).toBeUndefined();
      });

      it("recusar uma opção retoma o pedido sem ela, como continuação", async () => {
        const orquestrador = await pedirNoNivel("leitura", '{"opcao":"edicao","motivo":"Editar o arquivo"}');
        const pedido = orquestrador.ultimoTurno?.permissoes[0];
        motor.resultado = resultadoComResposta("feito");
        await servico.resolverPermissao(orquestrador.id, pedido?.id ?? "", "recusada");
        motor.terminar();
        await esvaziar();

        expect(orquestrador.configuracao.nivelDePermissao).toBe("leitura");
        expect(motor.pedidos.at(-1)?.texto).toBe(
          'O usuário não ativou "Edição de arquivos". Continue sem isso: faça o que der por outro caminho permitido ou explique em uma frase o que não dá para fazer.',
        );
        expect(orquestrador.ultimoTurno?.origem).toBe("continuacao");
      });

      it("opção já ligada ou que rebaixaria o nível é descartada", async () => {
        const jaLigada = await pedirNoNivel("edicao_e_comandos", '{"opcao":"edicao","motivo":"x"}');
        expect(jaLigada.ultimoTurno?.permissoes).toEqual([]);
        const naoRebaixa = await pedirNoNivel("edicao", '{"opcao":"edicao","motivo":"x"}', "Outro");
        expect(naoRebaixa.ultimoTurno?.permissoes).toEqual([]);
      });

      it.each([
        ["edicao_e_comandos", "leitura", { nivelDePermissao: "edicao_e_comandos" }],
        ["commit_e_push", "edicao", { nivelDePermissao: "edicao_e_comandos", permitirCommitEPush: true }],
        ["navegador", "leitura", { nivelDePermissao: "edicao_e_comandos", navegadorDoAgente: true }],
        ["artefatos_online", "edicao", { nivelDePermissao: "edicao", permitirArtefatosOnline: true }],
      ] as const)("permitir %s a partir de %s altera a configuração", async (opcao, nivel, esperado) => {
        const orquestrador = await pedirNoNivel(nivel, `{"opcao":"${opcao}","motivo":"x"}`);
        await permitir(orquestrador);
        expect(orquestrador.configuracao).toMatchObject(esperado);
      });

      it("permitir commit e push não rebaixa o nível edicao_e_comandos", async () => {
        const orquestrador = await pedirNoNivel("edicao_e_comandos", '{"opcao":"commit_e_push","motivo":"x"}');
        await permitir(orquestrador);
        expect(orquestrador.configuracao).toMatchObject({ nivelDePermissao: "edicao_e_comandos", permitirCommitEPush: true });
      });

      it("permitir o computador liga só a opção, sem mexer no nível", async () => {
        const orquestrador = await pedirNoNivel("leitura", '{"opcao":"computador","motivo":"x"}');
        await permitir(orquestrador);
        expect(orquestrador.configuracao).toMatchObject({ nivelDePermissao: "leitura", controleDoComputador: true });
      });

      describe("aplicativos do controle do computador", () => {
        let contador = 0;
        const comComputador = async (ligado: boolean, json: string): Promise<Orquestrador> => {
          const orquestrador = await servico.criarOrquestrador({
            nome: `Painel ${(contador += 1)}`,
            pastaDeTrabalho: PastaDeTrabalho.dentroDe(path.resolve("/projetos"), "painel"),
            configuracao: { ...configuracao, controleDoComputador: ligado },
          });
          motor.resultado = comBloco(json);
          const { conclusao } = await servico.enviarMensagem(orquestrador.id, "abra o chrome");
          motor.terminar();
          await conclusao;
          return orquestrador;
        };

        it("com a opção desligada ou para o próprio app, o pedido é descartado", async () => {
          const desligada = await comComputador(false, '{"aplicativo":"chrome","motivo":"x"}');
          expect(desligada.ultimoTurno?.permissoes).toEqual([]);
          const proprio = await comComputador(true, '{"aplicativo":"Electron.exe","motivo":"x"}');
          expect(proprio.ultimoTurno?.permissoes).toEqual([]);
        });

        it("permitir libera o aplicativo normalizado e retoma; a continuação não zera, a mensagem do usuário zera", async () => {
          const orquestrador = await comComputador(true, '{"aplicativo":" Chrome.exe","motivo":"Abrir o site"}');
          expect(orquestrador.ultimoTurno?.permissoes).toEqual([
            expect.objectContaining({ tipo: "aplicativo", aplicativo: "chrome", estado: "pendente" }),
          ]);
          expect(servico.aplicativoPermitido(orquestrador.id, "chrome")).toBe(false);

          await permitir(orquestrador);

          expect(motor.pedidos.at(-1)?.texto).toBe('Aplicativo "chrome" liberado. Retome agora o pedido do usuário: "abra o chrome".');
          expect(servico.aplicativoPermitido(orquestrador.id, "CHROME.exe")).toBe(true);
          expect(servico.aplicativoPermitido(orquestrador.id, "notepad")).toBe(false);

          motor.resultado = resultadoComResposta("ok");
          const { conclusao } = await servico.enviarMensagem(orquestrador.id, "outra coisa");
          motor.terminar();
          await conclusao;
          expect(servico.aplicativoPermitido(orquestrador.id, "chrome")).toBe(false);
        });

        it("recusar o aplicativo retoma sem liberá-lo, como continuação", async () => {
          const orquestrador = await comComputador(true, '{"aplicativo":"chrome","motivo":"x"}');
          const pedido = orquestrador.ultimoTurno?.permissoes[0];
          motor.resultado = resultadoComResposta("ok");
          await servico.resolverPermissao(orquestrador.id, pedido?.id ?? "", "recusada");
          motor.terminar();
          await esvaziar();
          expect(servico.aplicativoPermitido(orquestrador.id, "chrome")).toBe(false);
          expect(motor.pedidos.at(-1)?.texto).toBe(
            'O usuário não ativou Aplicativo "chrome". Continue sem isso: faça o que der por outro caminho permitido ou explique em uma frase o que não dá para fazer.',
          );
          expect(orquestrador.ultimoTurno?.origem).toBe("continuacao");
        });

        it("desligar a opção zera os aplicativos liberados", async () => {
          const orquestrador = await comComputador(true, '{"aplicativo":"chrome","motivo":"x"}');
          await permitir(orquestrador);
          expect(servico.aplicativoPermitido(orquestrador.id, "chrome")).toBe(true);
          await servico.alterarConfiguracao(orquestrador.id, { controleDoComputador: false });
          expect(servico.aplicativoPermitido(orquestrador.id, "chrome")).toBe(false);
        });

        it("permissão do macOS faltando vira evento no pedido em andamento; sem pedido, nada", async () => {
          const orquestrador = await servico.criarOrquestrador({
            nome: `Painel ${(contador += 1)}`,
            pastaDeTrabalho: PastaDeTrabalho.dentroDe(path.resolve("/projetos"), "painel"),
            configuracao: { ...configuracao, controleDoComputador: true },
          });
          motor.resultado = resultadoComResposta("ok");
          const { turnoId, conclusao } = await servico.enviarMensagem(orquestrador.id, "veja a tela");
          servico.avisarPermissaoDoComputadorFaltando(orquestrador.id, "gravacaoDeTela");
          expect(publicados.at(-1)).toMatchObject({ tipo: "permissao_do_computador_faltando", permissao: "gravacaoDeTela", turnoId });
          motor.terminar();
          await conclusao;

          const antes = publicados.length;
          servico.avisarPermissaoDoComputadorFaltando(orquestrador.id, "acessibilidade");
          servico.avisarPermissaoDoComputadorFaltando("nao-existe", "acessibilidade");
          expect(publicados).toHaveLength(antes);
        });
      });
    });

    it("os eventos que levam a configuração não trazem mais as opções", async () => {
      const orquestrador = await criar();
      await servico.alterarConfiguracao(orquestrador.id, { nivelDePermissao: "leitura" });

      await executar(orquestrador);

      const comConfiguracao = publicados.filter(
        (evento) => evento.tipo === "turno_iniciado" || evento.tipo === "configuracao_alterada",
      );
      expect(comConfiguracao.map((evento) => evento.tipo).sort()).toEqual(["configuracao_alterada", "turno_iniciado"]);
      for (const evento of comConfiguracao) {
        const configuracaoDoEvento = "configuracao" in evento ? evento.configuracao : null;
        expect(configuracaoDoEvento).not.toBeNull();
        expect(configuracaoDoEvento).not.toHaveProperty("permitirTrabalhoDireto");
        expect(configuracaoDoEvento).not.toHaveProperty("proporPlanoEmPedidosGrandes");
      }
    });

    it("o bloco de perguntas sai da resposta, vira perguntas no evento e no turno e convive com o plano", async () => {
      const orquestrador = await criar();
      motor.resultado = resultadoComResposta(
        [
          "Proponho:",
          "1. separar o módulo",
          "```pergunta-do-app",
          '{"perguntas":[{"pergunta":"Qual banco usar?","opcoes":[{"rotulo":"Postgres","descricao":"já usado no projeto"},"SQLite"],"multipla":false}]}',
          "```",
          "```pergunta-do-app",
          "{quebrado",
          "```",
          MARCADOR_DE_PLANO,
        ].join("\n"),
      );

      await executar(orquestrador);

      const perguntas = [
        {
          pergunta: "Qual banco usar?",
          opcoes: [
            { rotulo: "Postgres", descricao: "já usado no projeto" },
            { rotulo: "SQLite", descricao: null },
          ],
          multipla: false,
        },
      ];
      const concluido = publicados.at(-1);
      expect(concluido).toMatchObject({
        tipo: "turno_concluido",
        resposta: "Proponho:\n1. separar o módulo",
        planoPendente: true,
        perguntas,
      });
      expect(orquestrador.ultimoTurno?.resposta).toBe("Proponho:\n1. separar o módulo");
      expect(repositorio.buscarPorId(orquestrador.id)?.paraDados().turnos[0]?.perguntas).toEqual(perguntas);
    });

    it("sem bloco de perguntas, o turno conclui com perguntas vazias", async () => {
      const orquestrador = await criar();
      motor.resultado = resultadoComResposta("feito");

      await executar(orquestrador);

      expect(publicados.at(-1)).toMatchObject({ tipo: "turno_concluido", resposta: "feito", perguntas: [] });
    });

    it("o bloco previa-do-app sai da resposta e vira previasParaFechar só no evento final", async () => {
      const orquestrador = await criar();
      motor.resultado = resultadoComResposta(
        [
          "A API na porta 3000 respondeu 200.",
          "```previa-do-app",
          '{"fechar":["http://127.0.0.1:5173/","javascript:alert(1)"]}',
          "```",
        ].join("\n"),
      );

      await executar(orquestrador);

      expect(publicados.at(-1)).toMatchObject({
        tipo: "turno_concluido",
        resposta: "A API na porta 3000 respondeu 200.",
        previasParaFechar: ["http://localhost:5173"],
      });
      expect(orquestrador.ultimoTurno?.resposta).toBe("A API na porta 3000 respondeu 200.");
      expect(JSON.stringify(repositorio.buscarPorId(orquestrador.id)?.paraDados())).not.toContain("previasParaFechar");
    });

    it("sem o bloco, ou com ele inválido, o evento final não traz previasParaFechar e o turno não quebra", async () => {
      const orquestrador = await criar();
      motor.resultado = resultadoComResposta("feito\n```previa-do-app\n{quebrado\n```");

      await executar(orquestrador);

      const concluido = publicados.at(-1);
      expect(concluido).toMatchObject({ tipo: "turno_concluido", resposta: "feito" });
      expect(concluido).not.toHaveProperty("previasParaFechar");
    });

    it("as prévias abertas do pedido vão ao motor, na mensagem e vindas da fila", async () => {
      const orquestrador = await criar();

      const { conclusao } = await servico.enviarMensagem(orquestrador.id, "oi", [], "execucao", [], ["http://localhost:5173"]);
      motor.terminar();
      await conclusao;
      expect(motor.pedidos.at(-1)?.previasAbertas).toEqual(["http://localhost:5173"]);

      const { pedidoId } = await servico.enfileirarPedido(orquestrador.id, "depois", "execucao", [], ["http://localhost:4173"]);
      expect(orquestrador.fila[0]?.paraDados().previasAbertas).toEqual(["http://localhost:4173"]);
      const { conclusao: daFila } = await servico.enviarDaFila(orquestrador.id, pedidoId);
      motor.terminar();
      await daFila;
      expect(motor.pedidos.at(-1)?.previasAbertas).toEqual(["http://localhost:4173"]);
    });

    it("sem o marcador, o turno de execução conclui sem plano pendente", async () => {
      const orquestrador = await criar();
      motor.resultado = resultadoComResposta("feito");

      await executar(orquestrador);

      expect(orquestrador.ultimoTurno?.resposta).toBe("feito");
      expect(orquestrador.turnoComPlanoPendente).toBeNull();
    });
  });

  describe("limpar a conversa", () => {
    async function conversar(orquestrador: Orquestrador, texto: string): Promise<void> {
      const { conclusao } = await servico.enviarMensagem(orquestrador.id, texto);
      motor.terminar();
      await conclusao;
    }

    it("o pedido seguinte abre uma sessão nova, com outro id, que os próximos retomam", async () => {
      const orquestrador = await criar();
      motor.eventos = [{ tipo: "sessao_iniciada" }];
      await conversar(orquestrador, "um");
      const sessaoAnterior = orquestrador.sessaoId;

      await servico.limparConversa(orquestrador.id);
      await conversar(orquestrador, "dois");
      await conversar(orquestrador, "três");

      expect(orquestrador.sessaoId).not.toBe(sessaoAnterior);
      expect(motor.pedidos.map((pedido) => [pedido.sessaoIniciada, pedido.sessaoId])).toEqual([
        [false, sessaoAnterior],
        [false, orquestrador.sessaoId],
        [true, orquestrador.sessaoId],
      ]);
      expect(orquestrador.totalDeTurnos).toBe(2);
    });

    it("arquiva, publica conversa_limpa e descarta o plano pendente", async () => {
      const orquestrador = await criar();
      motor.eventos = [{ tipo: "sessao_iniciada" }];
      const { conclusao } = await servico.enviarMensagem(orquestrador.id, "planeje", [], "planejamento");
      motor.terminar();
      await conclusao;

      const limpo = await servico.limparConversa(orquestrador.id);

      expect(limpo).toBe(orquestrador);
      expect(limpo.totalDeTurnos).toBe(0);
      expect(limpo.sessaoIniciada).toBe(false);
      expect(repositorio.arquivamentos).toEqual([orquestrador.id]);
      expect(publicados.at(-1)).toEqual({
        tipo: "conversa_limpa",
        turnosAnteriores: 1,
        planoDescartado: true,
        worktreeComAlteracoes: false,
        sequencia: repositorio.eventos.length,
        em: "agora",
      });
      await expect(servico.aprovarPlano(orquestrador.id)).rejects.toMatchObject({ motivo: "sem_plano_pendente" });
    });

    it("sem conversa para limpar, não arquiva nem publica nada", async () => {
      const orquestrador = await criar();
      const sessao = orquestrador.sessaoId;

      await servico.limparConversa(orquestrador.id);
      await conversar(orquestrador, "um");
      await servico.limparConversa(orquestrador.id);
      const depoisDaPrimeira = repositorio.eventos.length;
      await servico.limparConversa(orquestrador.id);

      expect(repositorio.arquivamentos).toEqual([orquestrador.id]);
      expect(repositorio.eventos).toHaveLength(depoisDaPrimeira);
      expect(motor.pedidos[0]?.sessaoId).toBe(sessao);
    });

    it("recusa limpar com um pedido em andamento", async () => {
      const orquestrador = await criar();
      const { conclusao } = await servico.enviarMensagem(orquestrador.id, "analise");

      await expect(servico.limparConversa(orquestrador.id)).rejects.toMatchObject({ motivo: "turno_em_andamento" });
      expect(repositorio.arquivamentos).toEqual([]);

      motor.terminar();
      await conclusao;
      expect(orquestrador.totalDeTurnos).toBe(1);
    });

    it("recusa orquestrador inexistente", async () => {
      await expect(servico.limparConversa("nao-existe")).rejects.toMatchObject({ motivo: "nao_encontrado" });
    });
  });

  describe("fila de pedidos", () => {
    const mensagemDeTurnoEmAndamento = '"Painel" ainda está trabalhando no pedido anterior. Aguarde terminar ou cancele.';

    function tipos(): string[] {
      return repositorio.eventos.map((evento) => evento.tipo);
    }

    it("enfileirar publica pedido_enfileirado, grava e, sem turno, o pedido fica parado", async () => {
      const orquestrador = await criar();

      const { pedidoId } = await servico.enfileirarPedido(orquestrador.id, "  rode os testes  ", "planejamento");

      expect(publicados.at(-1)).toMatchObject({
        tipo: "pedido_enfileirado",
        pedido: { id: pedidoId, texto: "rode os testes", modo: "planejamento", enfileiradoEm: "2026-10-28T12:00:00.000Z" },
      });
      expect(repositorio.buscarPorId(orquestrador.id)?.paraDados().fila?.map((pedido) => pedido.id)).toEqual([pedidoId]);
      expect(motor.pedidos).toHaveLength(0);
      expect(orquestrador.situacao).toBe("ocioso");
    });

    it("recusa pedido vazio e orquestrador inexistente", async () => {
      const orquestrador = await criar();

      await expect(servico.enfileirarPedido(orquestrador.id, "   ")).rejects.toMatchObject({
        motivo: "dados_invalidos",
        message: "Escreva o pedido.",
      });
      await expect(servico.enfileirarPedido("nao-existe", "oi")).rejects.toMatchObject({ motivo: "nao_encontrado" });
      expect(orquestrador.fila).toHaveLength(0);
    });

    it("turno concluído envia o primeiro da fila, que sai antes de o turno dele começar", async () => {
      const orquestrador = await criar();
      const { conclusao, envioDaFila } = await servico.enviarMensagem(orquestrador.id, "primeiro");
      const { pedidoId } = await servico.enfileirarPedido(orquestrador.id, "segundo");
      await servico.enfileirarPedido(orquestrador.id, "terceiro", "planejamento");

      motor.terminar();
      await conclusao;
      await envioDaFila;

      expect(tipos()).toEqual([
        "turno_iniciado",
        "pedido_enfileirado",
        "pedido_enfileirado",
        "turno_concluido",
        "pedido_retirado_da_fila",
        "turno_iniciado",
      ]);
      expect(repositorio.eventos[4]).toMatchObject({ tipo: "pedido_retirado_da_fila", pedidoId, motivo: "enviado" });
      expect(repositorio.eventos[5]).toMatchObject({ tipo: "turno_iniciado", texto: "segundo", modo: "execucao" });
      expect(orquestrador.fila.map((pedido) => pedido.texto)).toEqual(["terceiro"]);
      expect(orquestrador.situacao).toBe("trabalhando");
      await vi.waitFor(() => expect(motor.pedidos.map((pedido) => pedido.texto)).toEqual(["primeiro", "segundo"]));

      // E a fila segue andando: o terceiro sai quando o segundo termina, no modo dele.
      motor.terminar();
      await vi.waitFor(() => expect(motor.pedidos).toHaveLength(3));
      expect(motor.pedidos[2]).toMatchObject({ texto: "terceiro", modo: "planejamento" });
      expect(orquestrador.fila).toEqual([]);
    });

    it.each<[string, (orquestradorId: string) => Promise<MensagemEnviada>]>([
      [
        "cancelado",
        async (orquestradorId) => {
          const enviada = await servico.enviarMensagem(orquestradorId, "primeiro");
          await servico.enfileirarPedido(orquestradorId, "segundo");
          await servico.cancelar(orquestradorId);
          return enviada;
        },
      ],
      [
        "com falha",
        async (orquestradorId) => {
          motor.resultado = { sucesso: false, motivo: "Limite de uso atingido.", uso: null };
          const enviada = await servico.enviarMensagem(orquestradorId, "primeiro");
          await servico.enfileirarPedido(orquestradorId, "segundo");
          motor.terminar();
          return enviada;
        },
      ],
      [
        "com plano pendente de um planejamento",
        async (orquestradorId) => {
          const enviada = await servico.enviarMensagem(orquestradorId, "primeiro", [], "planejamento");
          await servico.enfileirarPedido(orquestradorId, "segundo");
          motor.terminar();
          return enviada;
        },
      ],
      [
        "com plano proposto numa execução",
        async (orquestradorId) => {
          motor.resultado = resultadoComResposta(`Proponho mudar tudo.\n${MARCADOR_DE_PLANO}`);
          const enviada = await servico.enviarMensagem(orquestradorId, "primeiro");
          await servico.enfileirarPedido(orquestradorId, "segundo");
          motor.terminar();
          return enviada;
        },
      ],
    ])("turno %s não envia nada da fila", async (_situacao, encerrarTurno) => {
      const orquestrador = await criar();

      const { conclusao, envioDaFila } = await encerrarTurno(orquestrador.id);
      await conclusao;
      await envioDaFila;

      expect(motor.pedidos).toHaveLength(1);
      expect(tipos()).not.toContain("pedido_retirado_da_fila");
      expect(orquestrador.fila.map((pedido) => pedido.texto)).toEqual(["segundo"]);
      expect(orquestrador.situacao).toBe("ocioso");
    });

    it("enviar agora sem turno retira o pedido e inicia o turno com o texto e o modo dele", async () => {
      const orquestrador = await criar();
      const { pedidoId } = await servico.enfileirarPedido(orquestrador.id, "planeje a migração", "planejamento");

      const { turnoId, conclusao } = await servico.enviarDaFila(orquestrador.id, pedidoId);

      expect(tipos()).toEqual(["pedido_enfileirado", "pedido_retirado_da_fila", "turno_iniciado"]);
      expect(repositorio.eventos[1]).toMatchObject({ pedidoId, motivo: "enviado" });
      expect(repositorio.eventos[2]).toMatchObject({ turnoId, texto: "planeje a migração", modo: "planejamento" });
      expect(orquestrador.fila).toEqual([]);
      expect(repositorio.buscarPorId(orquestrador.id)?.paraDados().fila).toEqual([]);
      motor.terminar();
      await conclusao;
      expect(motor.pedidos[0]).toMatchObject({ texto: "planeje a migração", modo: "planejamento" });
    });

    it("enviar agora com turno em andamento é recusado como uma mensagem, e o pedido continua na fila", async () => {
      const orquestrador = await criar();
      const { conclusao } = await servico.enviarMensagem(orquestrador.id, "primeiro");
      const { pedidoId } = await servico.enfileirarPedido(orquestrador.id, "segundo");

      await expect(servico.enviarDaFila(orquestrador.id, pedidoId)).rejects.toMatchObject({
        motivo: "turno_em_andamento",
        message: mensagemDeTurnoEmAndamento,
      });

      expect(orquestrador.fila.map((pedido) => pedido.id)).toEqual([pedidoId]);
      expect(tipos()).not.toContain("pedido_retirado_da_fila");
      expect(orquestrador.totalDeTurnos).toBe(1);
      await servico.cancelar(orquestrador.id);
      await conclusao;
    });

    it("enviar ou remover um pedido que não está na fila responde não encontrado", async () => {
      const orquestrador = await criar();

      await expect(servico.enviarDaFila(orquestrador.id, "nao-existe")).rejects.toMatchObject({
        motivo: "nao_encontrado",
        message: "Pedido não encontrado na fila.",
      });
      await expect(servico.removerDaFila(orquestrador.id, "nao-existe")).rejects.toMatchObject({
        motivo: "nao_encontrado",
        message: "Pedido não encontrado na fila.",
      });
      await expect(servico.enviarDaFila("nao-existe", "p1")).rejects.toMatchObject({
        message: "Orquestrador não encontrado.",
      });
    });

    it("remover publica a retirada como removido e grava a fila sem o pedido", async () => {
      const orquestrador = await criar();
      const { pedidoId } = await servico.enfileirarPedido(orquestrador.id, "um");
      const outro = await servico.enfileirarPedido(orquestrador.id, "dois");

      await servico.removerDaFila(orquestrador.id, pedidoId);

      expect(repositorio.eventos.at(-1)).toMatchObject({ tipo: "pedido_retirado_da_fila", pedidoId, motivo: "removido" });
      expect(repositorio.buscarPorId(orquestrador.id)?.paraDados().fila?.map((pedido) => pedido.id)).toEqual([
        outro.pedidoId,
      ]);
    });

    describe("com anexos", () => {
      const tela = { nome: "tela.png", tipoDeMidia: "image/png", conteudo: new Uint8Array([1, 2, 3]) };

      it("enfileirar grava o arquivo e o pedido leva os dados do anexo no evento e no orquestrador.json", async () => {
        const orquestrador = await criar();

        const { pedidoId } = await servico.enfileirarPedido(orquestrador.id, "veja", "execucao", [], [], null, [tela]);

        const arquivo = `/anexos/${orquestrador.id}/id4.png`;
        expect(armazem.guardados.get(arquivo)).toBe(tela.conteudo);
        const dadosDoAnexo = { nome: "tela.png", tipoDeMidia: "image/png", tamanhoEmBytes: 3, arquivo: "id4.png", categoria: "imagem" };
        expect(publicados.at(-1)).toMatchObject({ tipo: "pedido_enfileirado", pedido: { id: pedidoId, anexos: [dadosDoAnexo] } });
        expect(repositorio.buscarPorId(orquestrador.id)?.paraDados().fila?.[0]?.anexos).toEqual([
          expect.objectContaining(dadosDoAnexo),
        ]);
      });

      it("recusa anexo inválido sem gravar nada e sem enfileirar", async () => {
        const orquestrador = await criar();

        await expect(
          servico.enfileirarPedido(orquestrador.id, "veja", "execucao", [], [], null, [tela, { nome: "a.exe", tipoDeMidia: "", conteudo: tela.conteudo }]),
        ).rejects.toMatchObject({ motivo: "dados_invalidos" });

        expect(armazem.guardados.size).toBe(0);
        expect(orquestrador.fila).toHaveLength(0);
      });

      it("apaga o que gravou se a gravação do orquestrador falhar", async () => {
        const orquestrador = await criar();
        vi.spyOn(repositorio, "salvar").mockRejectedValueOnce(new Error("disco cheio"));

        await expect(
          servico.enfileirarPedido(orquestrador.id, "veja", "execucao", [], [], null, [tela]),
        ).rejects.toThrow("disco cheio");

        expect(armazem.anexosRemovidos).toEqual([`${orquestrador.id}/id4.png`]);
        expect(armazem.guardados.size).toBe(0);
      });

      it("enviar da fila leva os anexos ao turno sem gravar os arquivos de novo", async () => {
        const orquestrador = await criar();
        const { pedidoId } = await servico.enfileirarPedido(orquestrador.id, "veja", "execucao", [], [], null, [tela]);
        const guardar = vi.spyOn(armazem, "guardar");

        const { conclusao } = await servico.enviarDaFila(orquestrador.id, pedidoId);
        motor.terminar();
        await conclusao;

        expect(guardar).not.toHaveBeenCalled();
        expect(orquestrador.ultimoTurno?.anexos.map((anexo) => anexo.arquivo)).toEqual(["id4.png"]);
        expect(motor.pedidos[0]?.anexos.map((anexo) => [anexo.nome, anexo.caminho])).toEqual([
          ["tela.png", `/anexos/${orquestrador.id}/id4.png`],
        ]);
        expect(armazem.anexosRemovidos).toEqual([]);
      });

      it("a saída automática da fila também leva os anexos", async () => {
        const orquestrador = await criar();
        const { conclusao, envioDaFila } = await servico.enviarMensagem(orquestrador.id, "primeiro");
        await servico.enfileirarPedido(orquestrador.id, "segundo", "execucao", [], [], null, [tela]);

        motor.terminar();
        await conclusao;
        await envioDaFila;

        expect(orquestrador.ultimoTurno?.anexos.map((anexo) => anexo.nome)).toEqual(["tela.png"]);
        expect(orquestrador.fila).toHaveLength(0);
      });

      it("remover da fila apaga os arquivos dos anexos do pedido", async () => {
        const orquestrador = await criar();
        const { pedidoId } = await servico.enfileirarPedido(orquestrador.id, "veja", "execucao", [], [], null, [tela]);

        await servico.removerDaFila(orquestrador.id, pedidoId);

        expect(armazem.anexosRemovidos).toEqual([`${orquestrador.id}/id4.png`]);
        expect(armazem.guardados.size).toBe(0);
      });
    });

    it("se o usuário inicia outro turno antes do envio automático, nada sai e o pedido fica para depois", async () => {
      const orquestrador = await criar();
      const { envioDaFila } = await servico.enviarMensagem(orquestrador.id, "primeiro");
      await servico.enfileirarPedido(orquestrador.id, "da fila");
      // O pedido do usuário chega logo depois do fim do turno, antes do envio automático.
      const doUsuario: Array<Promise<MensagemEnviada>> = [];
      const anexar = repositorio.anexarEvento.bind(repositorio);
      const espiao = vi.spyOn(repositorio, "anexarEvento").mockImplementation((id, evento) => {
        const registrado = anexar(id, evento);
        if (evento.tipo === "turno_concluido" && doUsuario.length === 0) {
          doUsuario.push(servico.enviarMensagem(orquestrador.id, "do usuário"));
        }
        return registrado;
      });

      motor.terminar();
      await envioDaFila;

      expect(orquestrador.ultimoTurno?.texto).toBe("do usuário");
      expect(orquestrador.fila.map((pedido) => pedido.texto)).toEqual(["da fila"]);
      expect(tipos()).not.toContain("pedido_retirado_da_fila");

      // Quando o turno do usuário termina bem, a fila anda.
      const turnoDoUsuario = await doUsuario[0];
      motor.terminar();
      await turnoDoUsuario?.envioDaFila;
      expect(tipos().slice(-2)).toEqual(["pedido_retirado_da_fila", "turno_iniciado"]);
      expect(orquestrador.ultimoTurno?.texto).toBe("da fila");
      espiao.mockRestore();
    });

    it("um erro no envio automático vira aviso no log, e o pedido fica como turno com falha", async () => {
      const orquestrador = await criar();
      const { conclusao, envioDaFila } = await servico.enviarMensagem(orquestrador.id, "primeiro");
      await servico.enfileirarPedido(orquestrador.id, "segundo");
      const avisos = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const salvar = repositorio.salvar.bind(repositorio);
      const espiao = vi.spyOn(repositorio, "salvar").mockImplementation(async (alvo) => {
        if (alvo.ultimoTurno?.texto === "segundo") {
          throw new Error("disco cheio");
        }
        return salvar(alvo);
      });

      motor.terminar();
      await conclusao;
      await expect(envioDaFila).resolves.toBeUndefined();

      expect(avisos).toHaveBeenCalledWith(expect.stringContaining("próximo pedido da fila"), "disco cheio");
      expect(orquestrador.ultimoTurno?.texto).toBe("segundo");
      expect(orquestrador.ultimoTurno?.situacao).toBe("falhou");
      expect(orquestrador.situacao).toBe("ocioso");
      espiao.mockRestore();
      avisos.mockRestore();
    });

    it("ao subir o servidor, o turno interrompido não tira nada da fila", async () => {
      const orquestrador = await criar();
      orquestrador.iniciarTurno("t-antigo", "analise", new Date("2026-10-28T11:00:00Z"));
      orquestrador.enfileirarPedido(
        PedidoNaFila.criar({ id: "p1", texto: "depois", modo: "execucao", enfileiradoEm: new Date("2026-10-28T11:00:00Z") }),
      );

      expect(await servico.interromperTurnosPendentes()).toBe(1);
      await new Promise((resolver) => setTimeout(resolver, 0));

      expect(tipos()).toEqual(["turno_interrompido"]);
      expect(motor.pedidos).toHaveLength(0);
      expect(orquestrador.fila.map((pedido) => pedido.id)).toEqual(["p1"]);
    });

    it("limpar a conversa mantém a fila", async () => {
      const orquestrador = await criar();
      const { conclusao } = await servico.enviarMensagem(orquestrador.id, "planeje", [], "planejamento");
      await servico.enfileirarPedido(orquestrador.id, "depois");
      motor.terminar();
      await conclusao;

      await servico.limparConversa(orquestrador.id);

      expect(orquestrador.totalDeTurnos).toBe(0);
      expect(repositorio.buscarPorId(orquestrador.id)?.paraDados().fila?.map((pedido) => pedido.texto)).toEqual([
        "depois",
      ]);
    });
  });

  describe("instruções personalizadas", () => {
    async function pedidoDoTurno(id: string, texto = "analise"): Promise<PedidoDeTurno> {
      const { conclusao } = await servico.enviarMensagem(id, texto);
      motor.terminar();
      await conclusao;
      const pedido = motor.pedidos.at(-1);
      if (pedido === undefined) {
        throw new Error("o motor não recebeu o pedido");
      }
      return pedido;
    }

    it("sem instruções próprias nem padrão, o pedido vai sem instruções", async () => {
      const orquestrador = await criar();
      expect((await pedidoDoTurno(orquestrador.id)).instrucoes).toBeNull();
    });

    it("sem instruções próprias, vale o padrão global", async () => {
      preferencias.preferencias = PreferenciasGlobais.de({ instrucoesPadrao: "Responda curto." });
      const orquestrador = await criar();
      expect((await pedidoDoTurno(orquestrador.id)).instrucoes).toEqual({ texto: "Responda curto.", origem: "padrao" });
    });

    it("as próprias vencem o padrão global, e editá-las vale no pedido seguinte", async () => {
      preferencias.preferencias = PreferenciasGlobais.de({ instrucoesPadrao: "Responda curto." });
      const orquestrador = await criar();
      await servico.alterarConfiguracao(orquestrador.id, { instrucoesPersonalizadas: "Comece com PIRULITO." });
      expect((await pedidoDoTurno(orquestrador.id)).instrucoes).toEqual({
        texto: "Comece com PIRULITO.",
        origem: "orquestrador",
      });

      await servico.alterarConfiguracao(orquestrador.id, { instrucoesPersonalizadas: "" });
      expect((await pedidoDoTurno(orquestrador.id)).instrucoes?.origem).toBe("padrao");
    });

    it("não vazam de um orquestrador para outro", async () => {
      const comInstrucoes = await criar();
      await servico.alterarConfiguracao(comInstrucoes.id, { instrucoesPersonalizadas: "Só deste." });
      const outro = await criar("Outro");

      expect((await pedidoDoTurno(comInstrucoes.id)).instrucoes?.texto).toBe("Só deste.");
      expect((await pedidoDoTurno(outro.id)).instrucoes).toBeNull();
    });

    it("um turno em andamento segue com as instruções com que começou", async () => {
      preferencias.preferencias = PreferenciasGlobais.de({ instrucoesPadrao: "Antes." });
      const orquestrador = await criar();
      const { conclusao } = await servico.enviarMensagem(orquestrador.id, "analise");
      preferencias.preferencias = PreferenciasGlobais.de({ instrucoesPadrao: "Depois." });
      motor.terminar();
      await conclusao;

      expect(motor.pedidos.at(-1)?.instrucoes?.texto).toBe("Antes.");
    });

    it("apagá-las no meio da conversa revoga as anteriores, só uma vez por conversa nova", async () => {
      const orquestrador = await criar();
      expect((await pedidoDoTurno(orquestrador.id)).revogarInstrucoesAnteriores).toBe(false);

      await servico.alterarConfiguracao(orquestrador.id, { instrucoesPersonalizadas: "Comece com PIRULITO." });
      expect((await pedidoDoTurno(orquestrador.id)).revogarInstrucoesAnteriores).toBe(false);

      await servico.alterarConfiguracao(orquestrador.id, { instrucoesPersonalizadas: "" });
      const semInstrucoes = await pedidoDoTurno(orquestrador.id);
      expect(semInstrucoes).toMatchObject({ instrucoes: null, revogarInstrucoesAnteriores: true });
      // O histórico ainda tem as instruções antigas: o aviso segue em todo pedido sem instruções.
      expect((await pedidoDoTurno(orquestrador.id)).revogarInstrucoesAnteriores).toBe(true);

      await servico.limparConversa(orquestrador.id);
      expect((await pedidoDoTurno(orquestrador.id)).revogarInstrucoesAnteriores).toBe(false);
    });

    it("o pedido leva os subagentes prontos capturados quando o turno começou", async () => {
      const revisor = { nome: "revisor", descricao: "Revisa.", prompt: "Aponte bugs.", modelo: "herdar" as const, ativo: true };
      const orquestrador = await criar();
      expect((await pedidoDoTurno(orquestrador.id)).subagentesProntos).toEqual([]);

      preferencias.preferencias = PreferenciasGlobais.de({ subagentesProntos: [revisor] });
      const { conclusao } = await servico.enviarMensagem(orquestrador.id, "analise");
      preferencias.preferencias = PreferenciasGlobais.vazias();
      motor.terminar();
      await conclusao;

      expect(motor.pedidos.at(-1)?.subagentesProntos).toEqual([revisor]);
    });

    it("o pedido leva só os subagentes prontos que a configuração escolhe", async () => {
      const pronto = (nome: string) => ({ nome, descricao: `Faz ${nome}.`, prompt: "x", modelo: "herdar" as const, ativo: true });
      const [revisor, testador, documentador] = [pronto("revisor"), pronto("testador"), pronto("documentador")];
      preferencias.preferencias = PreferenciasGlobais.de({ subagentesProntos: [revisor, testador, documentador] });
      const orquestrador = await criar();

      // Sem a escolha (como os orquestradores antigos): todos.
      expect((await pedidoDoTurno(orquestrador.id)).subagentesProntos).toEqual([revisor, testador, documentador]);

      await servico.alterarConfiguracao(orquestrador.id, { subagentesProntos: "nenhum" });
      expect((await pedidoDoTurno(orquestrador.id)).subagentesProntos).toEqual([]);

      // Na ordem da biblioteca; o nome que não existe mais é ignorado.
      await servico.alterarConfiguracao(orquestrador.id, { subagentesProntos: ["documentador", "apagado", "revisor"] });
      expect((await pedidoDoTurno(orquestrador.id)).subagentesProntos).toEqual([revisor, documentador]);

      await servico.alterarConfiguracao(orquestrador.id, { subagentesProntos: "todos" });
      expect((await pedidoDoTurno(orquestrador.id)).subagentesProntos).toEqual([revisor, testador, documentador]);

      // Desligado pelo usuário: fica fora do pedido, mesmo escolhido.
      preferencias.preferencias = PreferenciasGlobais.de({
        subagentesProntos: [revisor, { ...testador, ativo: false }, documentador],
      });
      expect((await pedidoDoTurno(orquestrador.id)).subagentesProntos).toEqual([revisor, documentador]);
      await servico.alterarConfiguracao(orquestrador.id, { subagentesProntos: ["testador"] });
      expect((await pedidoDoTurno(orquestrador.id)).subagentesProntos).toEqual([]);
      preferencias.preferencias = PreferenciasGlobais.vazias();
    });

    it("{{pasta}} vira a pasta do turno (o worktree) e {{nome}} o nome do orquestrador", async () => {
      const orquestrador = await criar();
      const caminho = path.resolve("/dados/worktrees/abc");
      worktrees.preparo = { cwd: caminho, worktree: { branch: "orquestrador/id1", caminho } };
      await servico.alterarConfiguracao(orquestrador.id, {
        instrucoesPersonalizadas: "Trabalhe só em {{pasta}}. Assine como {{ nome }}. {{projeto}}",
      });

      const pedido = await pedidoDoTurno(orquestrador.id);

      expect(pedido.pastaDeTrabalho.caminho).toBe(caminho);
      expect(pedido.instrucoes).toEqual({
        texto: `Trabalhe só em ${caminho}. Assine como Painel. {{projeto}}`,
        origem: "orquestrador",
      });
      // Guardadas sem trocar: o próximo turno troca de novo, com a pasta dele.
      expect(orquestrador.configuracao.instrucoesPersonalizadas).toContain("{{pasta}}");
    });

    it("sem worktree, {{pasta}} vira a pasta de trabalho; vale também nas instruções gerais", async () => {
      preferencias.preferencias = PreferenciasGlobais.de({ instrucoesPadrao: "Pasta: {{pasta}}; nome: {{nome}}." });
      const orquestrador = await criar();

      const pedido = await pedidoDoTurno(orquestrador.id);

      expect(pedido.instrucoes).toEqual({
        texto: `Pasta: ${orquestrador.pastaDeTrabalho.caminho}; nome: Painel.`,
        origem: "padrao",
      });
    });

    it("instrucoesPara diz o que o próximo pedido receberia", async () => {
      const orquestrador = await criar();
      expect(servico.instrucoesPara(orquestrador.configuracao)).toBeNull();
      preferencias.preferencias = PreferenciasGlobais.de({ instrucoesPadrao: "Global." });
      expect(servico.instrucoesPara(orquestrador.configuracao)?.origem).toBe("padrao");
    });
  });
});

/** Medidor que devolve o consumo combinado (ou falha) e guarda os períodos pedidos. */
class MedidorFalso implements MedidorDeConsumo {
  periodos: PeriodoDoTurno[] = [];
  consumo: ConsumoDoTurno | null = ConsumoDoTurno.criar({
    principal: UsoDeTokens.criar({ entrada: 6, criacaoDeCache: 33062, leituraDeCache: 62885, saida: 383 }),
    subagentes: UsoDeTokens.criar({ entrada: 1, criacaoDeCache: 0, leituraDeCache: 0, saida: 1 }),
    subagentesMedidos: 1,
    parcial: false,
    modeloDoPrincipal: "claude-opus-5-5",
  });
  falha: Error | null = null;

  async medirTurno(periodo: PeriodoDoTurno): Promise<ConsumoDoTurno | null> {
    this.periodos.push(periodo);
    if (this.falha !== null) {
      throw this.falha;
    }
    return this.consumo;
  }
}

class EsforcoDaMaquinaFalso implements EsforcoDaMaquina {
  consultas: ConsultaDeEsforcoHerdado[] = [];
  falha: Error | null = null;

  async herdadoPara(consulta: ConsultaDeEsforcoHerdado): Promise<EsforcoHerdado | null> {
    this.consultas.push(consulta);
    if (this.falha !== null) {
      throw this.falha;
    }
    return consulta.modelo === "opus"
      ? EsforcoHerdado.criar({ nivel: "extra_alto", origem: "CLAUDE_CODE_EFFORT_LEVEL", modelo: consulta.modeloReal })
      : null;
  }
}

describe("ServicoDeOrquestracao e a economia de tokens", () => {
  let repositorio: RepositorioEmMemoria;
  let motor: MotorFalso;
  let medidor: MedidorFalso;
  let esforco: EsforcoDaMaquinaFalso;
  let worktrees: GerenciadorDeWorktreesFalso;
  let servico: ServicoDeOrquestracao;
  let ids: number;
  const inicio = new Date("2026-10-28T12:00:00Z");
  const fim = new Date("2026-10-28T12:05:00Z");
  let relogio: Date;

  beforeEach(() => {
    repositorio = new RepositorioEmMemoria();
    motor = new MotorFalso();
    medidor = new MedidorFalso();
    esforco = new EsforcoDaMaquinaFalso();
    worktrees = new GerenciadorDeWorktreesFalso();
    ids = 0;
    relogio = inicio;
    servico = new ServicoDeOrquestracao({
      repositorio,
      motor,
      execucoes: new ControleDeExecucoesEmMemoria(),
      publicador: { publicar: () => undefined, sinalizar: () => undefined },
      anexos: new ArmazemEmMemoria(),
      worktrees,
      pastaDeArtefatos: (orquestradorId) => `/dados/artefatos/entrada/orquestradores/${orquestradorId}`,
      preferencias: new PreferenciasEmMemoria(),
      gerarId: () => `id${++ids}`,
      agora: () => relogio,
      medidor,
      esforcoDaMaquina: esforco,
    });
  });

  async function criar(): Promise<Orquestrador> {
    return servico.criarOrquestrador({
      nome: "Painel",
      pastaDeTrabalho: PastaDeTrabalho.dentroDe(path.resolve("/projetos"), "painel"),
      configuracao,
    });
  }

  it("mede o turno concluído depois do fim, com sessão, pasta e horário do turno", async () => {
    const orquestrador = await criar();
    worktrees.preparo = {
      cwd: path.resolve("/dados/worktrees/abc"),
      worktree: { branch: "orquestrador/id1", caminho: path.resolve("/dados/worktrees/abc") },
    };

    const { turnoId, conclusao, medicao } = await servico.enviarMensagem(orquestrador.id, "analise");
    relogio = fim;
    motor.terminar();
    await conclusao;
    await medicao;

    expect(medidor.periodos).toEqual([
      { sessaoId: orquestrador.sessaoId, pastaDeTrabalho: path.resolve("/dados/worktrees/abc"), inicio, fim },
    ]);
    expect(repositorio.eventos.map((evento) => evento.tipo)).toEqual([
      "turno_iniciado",
      "turno_concluido",
      "consumo_do_turno_medido",
    ]);
    expect(repositorio.eventos.at(-1)).toMatchObject({
      tipo: "consumo_do_turno_medido",
      turnoId,
      consumo: { parcial: false, indiceDeCusto: 49543, subagentesMedidos: 1, modeloDoPrincipal: "claude-opus-5-5" },
    });
  });

  it("sem worktree, mede na pasta do projeto", async () => {
    const orquestrador = await criar();

    const { medicao } = await servico.enviarMensagem(orquestrador.id, "analise");
    motor.terminar();
    await medicao;

    expect(medidor.periodos[0]?.pastaDeTrabalho).toBe(orquestrador.pastaDeTrabalho.caminho);
  });

  it("marca como parcial o consumo de um turno com falha", async () => {
    const orquestrador = await criar();
    motor.resultado = { sucesso: false, motivo: "Limite de uso atingido.", uso: null };

    const { medicao } = await servico.enviarMensagem(orquestrador.id, "analise");
    motor.terminar();
    await medicao;

    expect(repositorio.eventos.map((evento) => evento.tipo).slice(-2)).toEqual([
      "turno_falhou",
      "consumo_do_turno_medido",
    ]);
    expect(repositorio.eventos.at(-1)).toMatchObject({ consumo: { parcial: true } });
  });

  it("marca como parcial o consumo de um turno cancelado", async () => {
    const orquestrador = await criar();

    const { medicao } = await servico.enviarMensagem(orquestrador.id, "analise");
    await servico.cancelar(orquestrador.id);
    await medicao;

    expect(repositorio.eventos.map((evento) => evento.tipo).slice(-2)).toEqual([
      "turno_cancelado",
      "consumo_do_turno_medido",
    ]);
    expect(repositorio.eventos.at(-1)).toMatchObject({ consumo: { parcial: true } });
  });

  it("sem transcrição, não registra consumo", async () => {
    const orquestrador = await criar();
    medidor.consumo = null;

    const { medicao } = await servico.enviarMensagem(orquestrador.id, "analise");
    motor.terminar();
    await medicao;

    expect(medidor.periodos).toHaveLength(1);
    expect(repositorio.eventos.map((evento) => evento.tipo)).toEqual(["turno_iniciado", "turno_concluido"]);
  });

  it("um erro do medidor não quebra o turno nem o próximo pedido", async () => {
    const orquestrador = await criar();
    medidor.falha = new Error("transcrição corrompida");
    const avisos = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const primeiro = await servico.enviarMensagem(orquestrador.id, "analise");
    motor.terminar();
    await primeiro.conclusao;
    await primeiro.medicao;
    const segundo = await servico.enviarMensagem(orquestrador.id, "de novo");
    motor.terminar();
    await segundo.conclusao;

    expect(orquestrador.ultimoTurno?.situacao).toBe("concluido");
    expect(repositorio.eventos.some((evento) => evento.tipo === "consumo_do_turno_medido")).toBe(false);
    expect(avisos).toHaveBeenCalled();
    avisos.mockRestore();
  });

  it("o envio automático da fila não atrapalha a medição do turno que terminou", async () => {
    const orquestrador = await criar();
    const { turnoId, medicao, envioDaFila } = await servico.enviarMensagem(orquestrador.id, "analise");
    await servico.enfileirarPedido(orquestrador.id, "depois");

    relogio = fim;
    motor.terminar();
    await envioDaFila;
    await medicao;

    expect(orquestrador.ultimoTurno?.texto).toBe("depois");
    expect(repositorio.eventos.filter((evento) => evento.tipo === "consumo_do_turno_medido")).toEqual([
      expect.objectContaining({ turnoId, consumo: expect.objectContaining({ parcial: false }) }),
    ]);
    expect(medidor.periodos[0]).toMatchObject({ inicio, fim });
  });

  it("aplica a predefinição, publica configuracao_alterada e mantém a configuração editável", async () => {
    const orquestrador = await criar();

    await servico.aplicarPredefinicao(orquestrador.id, "economico");

    expect(repositorio.eventos.at(-1)).toMatchObject({ tipo: "configuracao_alterada", predefinicao: "economico" });
    expect(orquestrador.predefinicaoCorrespondente).toBe("economico");
    expect(orquestrador.configuracao.nivelDePermissao).toBe("edicao");

    await servico.alterarConfiguracao(orquestrador.id, { modeloDosSubagentes: "haiku" });
    expect(orquestrador.predefinicaoCorrespondente).toBeNull();
  });

  it("recusa predefinição desconhecida e orquestrador inexistente", async () => {
    const orquestrador = await criar();

    await expect(servico.aplicarPredefinicao(orquestrador.id, "turbo")).rejects.toMatchObject({
      motivo: "dados_invalidos",
      message: "Predefinição desconhecida.",
    });
    await expect(servico.aplicarPredefinicao("nao-existe", "economico")).rejects.toMatchObject({
      motivo: "nao_encontrado",
    });
  });

  it("o esforço herdado usa os modelos atuais e o modelo real do último consumo medido", async () => {
    const orquestrador = await criar();
    const antes = await servico.esforcoHerdadoDe(orquestrador.id);

    const { medicao } = await servico.enviarMensagem(orquestrador.id, "analise");
    motor.terminar();
    await medicao;
    const depois = await servico.esforcoHerdadoDe(orquestrador.id);

    expect(antes.orquestrador?.modelo).toBeNull();
    expect(antes.subagentes).toBeNull();
    expect(depois.orquestrador?.paraDados()).toEqual({
      nivel: "extra_alto",
      origem: "CLAUDE_CODE_EFFORT_LEVEL",
      modelo: "claude-opus-5-5",
      deveAvisar: true,
    });
    expect(esforco.consultas.at(-1)).toEqual({
      modelo: "haiku",
      pastaDoProjeto: orquestrador.pastaDeTrabalho.caminho,
      modeloReal: null,
    });
  });

  it("um erro ao ler o esforço herdado vira null", async () => {
    const orquestrador = await criar();
    esforco.falha = new Error("settings.json inválido");
    const avisos = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    expect(await servico.esforcoHerdadoDe(orquestrador.id)).toEqual({ orquestrador: null, subagentes: null });
    avisos.mockRestore();
  });
});

const SEGUNDO = 1_000;
const MINUTO = 60 * SEGUNDO;

const esvaziar = (): Promise<void> => new Promise((resolver) => setImmediate(resolver));

/** Relógio e agendador falsos: o tempo só anda com `avancar`, rodando as tarefas na ordem. */
class RelogioFalso implements AgendadorDeTarefas {
  agoraMs = Date.parse("2026-11-08T12:00:00Z");
  private tarefas: Array<{ em: number; tarefa: () => void }> = [];

  agora = (): Date => new Date(this.agoraMs);

  agendar(ms: number, tarefa: () => void): () => void {
    const item = { em: this.agoraMs + ms, tarefa };
    this.tarefas.push(item);
    return () => {
      this.tarefas = this.tarefas.filter((outro) => outro !== item);
    };
  }

  get pendentes(): number {
    return this.tarefas.length;
  }

  async avancar(ms: number): Promise<void> {
    const alvo = this.agoraMs + ms;
    for (;;) {
      this.tarefas.sort((a, b) => a.em - b.em);
      const proxima = this.tarefas[0];
      if (proxima === undefined || proxima.em > alvo) {
        break;
      }
      this.tarefas.shift();
      this.agoraMs = proxima.em;
      proxima.tarefa();
      await esvaziar();
    }
    this.agoraMs = alvo;
    await esvaziar();
  }
}

/** Claude parado: vivo, sem CPU, sem comando e sem transcrição crescendo. */
class DiagnosticadorParado implements DiagnosticadorDoClaude {
  readonly esquecidos: string[] = [];
  readonly alvos: AlvoDoDiagnostico[] = [];
  /** Falso imita o Windows, onde o sistema não deixa ver os processos. */
  processosConhecidos = true;
  async diagnosticar(alvo: AlvoDoDiagnostico): Promise<DiagnosticoDoClaude> {
    this.alvos.push(alvo);
    return {
      processoVivo: true,
      processosConhecidos: this.processosConhecidos,
      cpuDoClaude: 0,
      filhos: [],
      transcricoesCrescendo: false,
      ultimaEscritaEm: null,
    };
  }
  esquecer(orquestradorId: string): void {
    this.esquecidos.push(orquestradorId);
  }
}

const SUCESSO: ResultadoDoTurno = {
  sucesso: true,
  resposta: "feito",
  uso: { duracaoMs: 1, tokensDeEntrada: 1, tokensDeSaida: 1, subagentesLancados: 0 },
};

function falhaPor(causa: CausaDaFalha, liberaEm?: string): ResultadoDoTurno {
  return {
    sucesso: false,
    motivo: `falhou: ${causa}`,
    uso: null,
    causa,
    ...(liberaEm === undefined ? {} : { liberaEm }),
  };
}

/**
 * Motor que segue um roteiro, um passo por turno: um resultado na hora, ou
 * "rodando" (fica calado até ser abortado). Abortado com "silencio",
 * responde como o motor de verdade: falha com `causa: "silencio"`.
 */
class MotorRoteirizado implements MotorDeAgentes {
  readonly pedidos: PedidoDeTurno[] = [];
  roteiro: Array<ResultadoDoTurno | "rodando"> = [];

  executarTurno(
    pedido: PedidoDeTurno,
    aoObservar: (evento: EventoDoMotor) => void,
    sinal: AbortSignal,
  ): Promise<ResultadoDoTurno> {
    this.pedidos.push(pedido);
    aoObservar({ tipo: "sessao_iniciada" });
    const passo = this.roteiro.shift() ?? "rodando";
    return new Promise((resolver) => {
      sinal.addEventListener("abort", () =>
        resolver(
          sinal.reason === "silencio"
            ? { sucesso: false, motivo: "encerrado", uso: null, causa: "silencio" }
            : { sucesso: false, motivo: "morto", uso: null },
        ),
      );
      if (passo !== "rodando") {
        resolver(passo);
      }
    });
  }
}

describe("ServicoDeOrquestracao e a autorrecuperação (ADR-36)", () => {
  let repositorio: RepositorioEmMemoria;
  let motor: MotorRoteirizado;
  let relogio: RelogioFalso;
  let diagnosticador: DiagnosticadorParado;
  let preferencias: PreferenciasEmMemoria;
  let sinais: SinalDeVida[];
  let servico: ServicoDeOrquestracao;
  let ids: number;

  beforeEach(() => {
    repositorio = new RepositorioEmMemoria();
    motor = new MotorRoteirizado();
    relogio = new RelogioFalso();
    diagnosticador = new DiagnosticadorParado();
    preferencias = new PreferenciasEmMemoria();
    sinais = [];
    ids = 0;
    servico = new ServicoDeOrquestracao({
      repositorio,
      motor,
      execucoes: new ControleDeExecucoesEmMemoria(),
      publicador: { publicar: () => undefined, sinalizar: (_id, sinal) => sinais.push(sinal) },
      anexos: new ArmazemEmMemoria(),
      worktrees: new GerenciadorDeWorktreesFalso(),
      pastaDeArtefatos: (orquestradorId) => `/dados/artefatos/entrada/orquestradores/${orquestradorId}`,
      preferencias,
      gerarId: () => `id${++ids}`,
      agora: relogio.agora,
      diagnosticador,
      agendador: relogio,
    });
  });

  async function criar(nome = "Painel"): Promise<Orquestrador> {
    return servico.criarOrquestrador({
      nome,
      pastaDeTrabalho: PastaDeTrabalho.dentroDe(path.resolve("/projetos"), "painel"),
      configuracao,
    });
  }

  /** As etapas da recuperação publicadas, como "etapa tentativa/de". */
  function etapas(): string[] {
    return repositorio.eventos.flatMap((evento) =>
      evento.tipo === "recuperacao_do_turno" ? [`${evento.etapa} ${evento.tentativa}/${evento.de}`] : [],
    );
  }

  function ultimaRecuperacao(): EventoRegistrado | undefined {
    return repositorio.eventos.filter((evento) => evento.tipo === "recuperacao_do_turno").at(-1);
  }

  it("turno travado: encerra com o motivo, espera, e retoma a mesma sessão num turno novo", async () => {
    const orquestrador = await criar();
    motor.roteiro = ["rodando", SUCESSO];
    const primeiro = await servico.enviarMensagem(orquestrador.id, "faça o painel");
    await esvaziar();

    await relogio.avancar(5 * MINUTO);
    await primeiro.conclusao;
    await primeiro.recuperacao;

    expect(sinais[0]).toEqual({
      turnoId: primeiro.turnoId,
      em: "2026-11-08T12:01:30.000Z",
      tokensPensando: 0,
      diagnostico: { situacao: "suspeito", resumo: "sem saída há 1 min, sem CPU" },
    });
    expect(repositorio.eventos.map((evento) => evento.tipo)).toEqual([
      "turno_iniciado",
      "sessao_iniciada",
      "recuperacao_do_turno",
      "turno_falhou",
      "recuperacao_do_turno",
    ]);
    expect(repositorio.eventos[2]).toMatchObject({
      turnoId: primeiro.turnoId,
      etapa: "encerrado",
      causa: "silencio",
      tentativa: 1,
      de: 2,
      resumo: "sem saída há 5 min, sem CPU e sem transcrição crescendo",
      retomaEm: null,
    });
    expect(repositorio.eventos[3]).toMatchObject({
      tipo: "turno_falhou",
      motivo:
        "O app encerrou o turno porque o Claude ficou sem dar notícias (sem saída há 5 min, sem CPU e sem transcrição crescendo).",
    });
    expect(repositorio.eventos[4]).toMatchObject({
      turnoId: primeiro.turnoId,
      etapa: "aguardando",
      tentativa: 1,
      de: 2,
      retomaEm: "2026-11-08T12:05:30.000Z",
    });
    expect(diagnosticador.esquecidos).toEqual([orquestrador.id]);

    await relogio.avancar(30 * SEGUNDO - 1);
    expect(motor.pedidos).toHaveLength(1);
    await relogio.avancar(1);
    await vi.waitFor(() => expect(orquestrador.ultimoTurno?.situacao).toBe("concluido"));

    expect(ultimaRecuperacao()).toMatchObject({ etapa: "retomando", turnoId: primeiro.turnoId, tentativa: 1 });
    const retomada = repositorio.eventos.filter((evento) => evento.tipo === "turno_iniciado").at(-1);
    expect(retomada).toMatchObject({ retomada: { deTurnoId: primeiro.turnoId, tentativa: 1 }, modo: "execucao" });
    expect(motor.pedidos[1]).toMatchObject({ sessaoId: orquestrador.sessaoId, sessaoIniciada: true });
    expect(motor.pedidos[1]?.sessaoId).toBe(motor.pedidos[0]?.sessaoId);
    expect(motor.pedidos[1]?.texto).toContain(
      "Você foi interrompido pelo app porque ficou sem dar notícias. Confira o estado atual da pasta de trabalho",
    );
    expect(orquestrador.totalDeTurnos).toBe(2);
  });

  it("silêncio: 2 retomadas (30 s e 2 min) e então desiste com o diagnóstico", async () => {
    const orquestrador = await criar();
    motor.roteiro = ["rodando", "rodando", "rodando"];
    const primeiro = await servico.enviarMensagem(orquestrador.id, "faça");
    await esvaziar();

    await relogio.avancar(5 * MINUTO); // trava o 1º
    await primeiro.recuperacao;
    await relogio.avancar(30 * SEGUNDO); // retoma
    await relogio.avancar(5 * MINUTO); // trava o 2º
    await vi.waitFor(() => expect(etapas().at(-1)).toBe("aguardando 2/2"));
    expect(ultimaRecuperacao()).toMatchObject({ retomaEm: new Date(relogio.agoraMs + 2 * MINUTO).toISOString() });
    await relogio.avancar(2 * MINUTO); // retoma
    await relogio.avancar(5 * MINUTO); // trava o 3º
    await vi.waitFor(() => expect(etapas().at(-1)).toBe("desistiu 2/2"));

    expect(etapas()).toEqual([
      "encerrado 1/2",
      "aguardando 1/2",
      "retomando 1/2",
      "encerrado 2/2",
      "aguardando 2/2",
      "retomando 2/2",
      "encerrado 2/2",
      "desistiu 2/2",
    ]);
    const desistencia = ultimaRecuperacao() as { resumo: string };
    expect(desistencia.resumo).toContain("o Claude ficou sem dar notícias");
    expect(desistencia.resumo).toContain("com esperas de 30 s, 2 min");
    expect(desistencia.resumo).toContain("sem saída há 5 min, sem CPU e sem transcrição crescendo");
    expect(motor.pedidos).toHaveLength(3);
    expect(relogio.pendentes).toBe(0);
  });

  it("limite de uso: espera até liberar mais 1 min, mesmo horas depois", async () => {
    const orquestrador = await criar();
    const liberaEm = new Date(relogio.agoraMs + 3 * 60 * MINUTO).toISOString();
    motor.roteiro = [falhaPor("limite_de_uso", liberaEm), SUCESSO];

    const primeiro = await servico.enviarMensagem(orquestrador.id, "faça");
    await primeiro.recuperacao;

    expect(repositorio.eventos.at(-2)).toMatchObject({ tipo: "turno_falhou", motivo: "falhou: limite_de_uso" });
    expect(ultimaRecuperacao()).toMatchObject({
      etapa: "aguardando",
      causa: "limite_de_uso",
      tentativa: 1,
      de: 3,
      resumo: `limite de uso, libera às ${formatarHora(new Date(liberaEm))}`,
      retomaEm: new Date(Date.parse(liberaEm) + MINUTO).toISOString(),
    });

    await relogio.avancar(3 * 60 * MINUTO);
    expect(motor.pedidos).toHaveLength(1);
    await relogio.avancar(MINUTO);
    await vi.waitFor(() => expect(orquestrador.ultimoTurno?.situacao).toBe("concluido"));
    expect(motor.pedidos[1]?.texto).toContain("limite de uso da assinatura foi atingido");
  });

  it("limite de uso sem horário: tenta de novo em 15 min", async () => {
    const orquestrador = await criar();
    motor.roteiro = [falhaPor("limite_de_uso")];

    const primeiro = await servico.enviarMensagem(orquestrador.id, "faça");
    await primeiro.recuperacao;

    expect(ultimaRecuperacao()).toMatchObject({
      etapa: "aguardando",
      retomaEm: new Date(relogio.agoraMs + 15 * MINUTO).toISOString(),
    });
  });

  it("sobrecarga: 3 tentativas (1, 3 e 5 min) e então desiste", async () => {
    const orquestrador = await criar();
    motor.roteiro = [falhaPor("sobrecarga"), falhaPor("sobrecarga"), falhaPor("sobrecarga"), falhaPor("sobrecarga")];

    const primeiro = await servico.enviarMensagem(orquestrador.id, "faça");
    await primeiro.recuperacao;
    await relogio.avancar(MINUTO);
    await vi.waitFor(() => expect(etapas().at(-1)).toBe("aguardando 2/3"));
    await relogio.avancar(3 * MINUTO);
    await vi.waitFor(() => expect(etapas().at(-1)).toBe("aguardando 3/3"));
    await relogio.avancar(5 * MINUTO);
    await vi.waitFor(() => expect(etapas().at(-1)).toBe("desistiu 3/3"));

    expect(etapas()).toEqual([
      "aguardando 1/3",
      "retomando 1/3",
      "aguardando 2/3",
      "retomando 2/3",
      "aguardando 3/3",
      "retomando 3/3",
      "desistiu 3/3",
    ]);
    expect((ultimaRecuperacao() as { resumo: string }).resumo).toBe(
      "O app desistiu de retomar sozinho: API do Claude sobrecarregada. Retomou a mesma sessão 3 vezes, " +
        "com esperas de 1 min, 3 min, 5 min, e o turno falhou de novo. Última falha: falhou: sobrecarga",
    );
    expect(motor.pedidos).toHaveLength(4);
    expect(orquestrador.ultimoTurno?.situacao).toBe("falhou");
  });

  it("as tentativas zeram quando um turno conclui", async () => {
    const orquestrador = await criar();
    motor.roteiro = [falhaPor("rede"), SUCESSO, falhaPor("rede")];

    const primeiro = await servico.enviarMensagem(orquestrador.id, "faça");
    await primeiro.recuperacao;
    await relogio.avancar(MINUTO);
    await vi.waitFor(() => expect(orquestrador.ultimoTurno?.situacao).toBe("concluido"));
    const segundo = await servico.enviarMensagem(orquestrador.id, "outra");
    await segundo.recuperacao;

    expect(etapas()).toEqual(["aguardando 1/3", "retomando 1/3", "aguardando 1/3"]);
  });

  it("cancelar durante a espera cancela a retomada; sem nada agendado, volta o 409", async () => {
    const orquestrador = await criar();
    motor.roteiro = [falhaPor("rede")];
    const primeiro = await servico.enviarMensagem(orquestrador.id, "faça");
    await primeiro.recuperacao;

    await servico.cancelar(orquestrador.id);

    expect(ultimaRecuperacao()).toMatchObject({
      etapa: "cancelada",
      turnoId: primeiro.turnoId,
      resumo: "retomada cancelada: o usuário cancelou",
      retomaEm: null,
    });
    await relogio.avancar(10 * MINUTO);
    expect(motor.pedidos).toHaveLength(1);
    await expect(servico.cancelar(orquestrador.id)).rejects.toMatchObject({ motivo: "sem_turno_em_andamento" });
  });

  it("uma mensagem do usuário durante a espera cancela a retomada antes de o turno dela começar", async () => {
    const orquestrador = await criar();
    motor.roteiro = [falhaPor("rede"), SUCESSO];
    const primeiro = await servico.enviarMensagem(orquestrador.id, "faça");
    await primeiro.recuperacao;

    const segundo = await servico.enviarMensagem(orquestrador.id, "deixa, faça outra coisa");
    await segundo.conclusao;
    await relogio.avancar(10 * MINUTO);

    expect(repositorio.eventos.map((evento) => evento.tipo).slice(-4)).toEqual([
      "recuperacao_do_turno",
      "turno_iniciado",
      "sessao_iniciada",
      "turno_concluido",
    ]);
    expect(ultimaRecuperacao()).toMatchObject({ etapa: "cancelada", resumo: "retomada cancelada: um novo pedido começou" });
    expect(repositorio.eventos.at(-3)).not.toHaveProperty("retomada");
    expect(motor.pedidos.map((pedido) => pedido.texto)).toEqual(["faça", "deixa, faça outra coisa"]);
  });

  it("limpar a conversa durante a espera cancela a retomada", async () => {
    const orquestrador = await criar();
    motor.roteiro = [falhaPor("rede")];
    const primeiro = await servico.enviarMensagem(orquestrador.id, "faça");
    await primeiro.recuperacao;

    await servico.limparConversa(orquestrador.id);
    await relogio.avancar(10 * MINUTO);

    expect(repositorio.eventos.map((evento) => evento.tipo).slice(-2)).toEqual(["recuperacao_do_turno", "conversa_limpa"]);
    expect(ultimaRecuperacao()).toMatchObject({ etapa: "cancelada", resumo: "retomada cancelada: a conversa foi limpa" });
    expect(motor.pedidos).toHaveLength(1);
  });

  it("falha por outra causa (ou sem causa) não retoma", async () => {
    const orquestrador = await criar();
    motor.roteiro = [falhaPor("outro"), { sucesso: false, motivo: "sem causa", uso: null }];

    const primeiro = await servico.enviarMensagem(orquestrador.id, "faça");
    await primeiro.recuperacao;
    const segundo = await servico.enviarMensagem(orquestrador.id, "de novo");
    await segundo.recuperacao;

    expect(etapas()).toEqual([]);
    expect(relogio.pendentes).toBe(0);
  });

  it("cancelamento do usuário no meio do turno é cancelamento, não falha: não retoma", async () => {
    const orquestrador = await criar();
    motor.roteiro = ["rodando"];
    const primeiro = await servico.enviarMensagem(orquestrador.id, "faça");
    await esvaziar();

    await servico.cancelar(orquestrador.id);
    await primeiro.recuperacao;

    expect(orquestrador.ultimoTurno?.situacao).toBe("cancelado");
    expect(etapas()).toEqual([]);
  });

  it("sem lista de processos (Windows), só mostra o diagnóstico: não encerra nem retoma", async () => {
    diagnosticador.processosConhecidos = false;
    const orquestrador = await criar();
    motor.roteiro = ["rodando"];
    const primeiro = await servico.enviarMensagem(orquestrador.id, "rode o npm test");
    await esvaziar();

    await relogio.avancar(20 * MINUTO);
    expect(orquestrador.situacao).toBe("trabalhando");
    expect(sinais.at(-1)?.diagnostico).toEqual({
      situacao: "suspeito",
      resumo: "sem saída há 20 min; não dá para ver os processos neste sistema, então o app não encerra o pedido sozinho",
      semRetomadaAutomatica: true,
    });
    expect(etapas()).toEqual([]);
    expect(motor.pedidos).toHaveLength(1);

    await servico.cancelar(orquestrador.id);
    await primeiro.recuperacao;
    expect(etapas()).toEqual([]);
  });

  it("com a autorrecuperação desligada, só mostra o diagnóstico: não encerra nem retoma", async () => {
    preferencias.preferencias = PreferenciasGlobais.de({ autorrecuperacao: false });
    const orquestrador = await criar();
    motor.roteiro = ["rodando"];
    const primeiro = await servico.enviarMensagem(orquestrador.id, "faça");
    await esvaziar();

    await relogio.avancar(20 * MINUTO);
    expect(orquestrador.situacao).toBe("trabalhando");
    expect(sinais.at(-1)?.diagnostico).toEqual({ situacao: "suspeito", resumo: "sem saída há 20 min, sem CPU" });

    await servico.cancelar(orquestrador.id);
    await primeiro.recuperacao;
    expect(etapas()).toEqual([]);

    // Falha por rede também não é retomada.
    motor.roteiro = [falhaPor("rede")];
    const segundo = await servico.enviarMensagem(orquestrador.id, "de novo");
    await segundo.recuperacao;
    expect(etapas()).toEqual([]);
    expect(relogio.pendentes).toBe(0);
  });

  describe("retomada gravada e o reinício do app", () => {
    /** Um Orquestrador cujo último turno falhou, com a retomada gravada como ficou no disco. */
    async function comRetomadaGravada(
      retomada: Partial<{ deTurnoId: string; causa: "silencio" | "rede"; tentativa: number; retomarEm: string }> = {},
    ): Promise<Orquestrador> {
      // Nome único: o teste grava mais de uma retomada na mesma pasta.
      const orquestrador = await criar(`Painel ${repositorio.listar().length + 1}`);
      const turnoId = `t-${orquestrador.id}`;
      orquestrador.iniciarTurno(turnoId, "faça", relogio.agora());
      orquestrador.falharTurno(turnoId, "falhou", relogio.agora());
      orquestrador.agendarRetomada({
        deTurnoId: turnoId,
        causa: "rede",
        tentativa: 1,
        retomarEm: new Date(relogio.agoraMs + 2 * MINUTO).toISOString(),
        ...retomada,
      });
      return orquestrador;
    }

    function aguardando(): Array<{ turnoId: string; retomaEm: string | null }> {
      return repositorio.eventos.flatMap((evento) =>
        evento.tipo === "recuperacao_do_turno" && evento.etapa === "aguardando"
          ? [{ turnoId: evento.turnoId, retomaEm: evento.retomaEm }]
          : [],
      );
    }

    it("ao agendar, a retomada fica no agregado; cancelar a tira", async () => {
      const orquestrador = await criar();
      motor.roteiro = [falhaPor("rede")];
      const primeiro = await servico.enviarMensagem(orquestrador.id, "faça");
      await primeiro.recuperacao;

      expect(orquestrador.retomadaPendente).toEqual({
        deTurnoId: primeiro.turnoId,
        causa: "rede",
        tentativa: 1,
        retomarEm: new Date(relogio.agoraMs + MINUTO).toISOString(),
      });

      await servico.cancelar(orquestrador.id);
      expect(orquestrador.retomadaPendente).toBeNull();
    });

    it("reagenda com a tentativa gravada, registra no log do turno e retoma na hora marcada", async () => {
      const retomarEm = new Date(relogio.agoraMs + 2 * MINUTO).toISOString();
      const orquestrador = await comRetomadaGravada({ tentativa: 3, retomarEm });
      const turnoId = `t-${orquestrador.id}`;
      motor.roteiro = [falhaPor("rede")];

      expect(await servico.reagendarRetomadasPendentes()).toBe(1);

      expect(ultimaRecuperacao()).toMatchObject({
        turnoId,
        etapa: "aguardando",
        causa: "rede",
        tentativa: 3,
        de: 3,
        resumo: `retomada reagendada após o reinício do app; retoma às ${formatarHora(new Date(retomarEm))}`,
        retomaEm: retomarEm,
      });
      expect(orquestrador.retomadaPendente).toMatchObject({ deTurnoId: turnoId, tentativa: 3, retomarEm });

      await relogio.avancar(2 * MINUTO - 1);
      expect(motor.pedidos).toHaveLength(0);
      await relogio.avancar(1);
      // A contagem voltou com a tentativa gravada: a falha seguinte já é a desistência.
      await vi.waitFor(() => expect(etapas().at(-1)).toBe("desistiu 3/3"));

      expect(etapas()).toEqual(["aguardando 3/3", "retomando 3/3", "desistiu 3/3"]);
      expect(repositorio.eventos.find((evento) => evento.tipo === "turno_iniciado")).toMatchObject({
        retomada: { deTurnoId: turnoId, tentativa: 3 },
      });
      expect(motor.pedidos[0]?.texto).toContain("Você foi interrompido por uma falha de rede");
      expect(orquestrador.retomadaPendente).toBeNull();
    });

    it("as que venceram durante o reinício saem logo, uma de cada vez", async () => {
      const vencida = new Date(relogio.agoraMs - MINUTO).toISOString();
      await comRetomadaGravada({ causa: "silencio", retomarEm: vencida });
      await comRetomadaGravada({ causa: "silencio", retomarEm: vencida });
      motor.roteiro = [SUCESSO, SUCESSO];

      expect(await servico.reagendarRetomadasPendentes()).toBe(2);
      expect(aguardando().map((evento) => evento.retomaEm)).toEqual([
        new Date(relogio.agoraMs + 10 * SEGUNDO).toISOString(),
        new Date(relogio.agoraMs + 20 * SEGUNDO).toISOString(),
      ]);

      await relogio.avancar(10 * SEGUNDO);
      await vi.waitFor(() => expect(motor.pedidos).toHaveLength(1));
      await relogio.avancar(10 * SEGUNDO);
      await vi.waitFor(() => expect(motor.pedidos).toHaveLength(2));
    });

    it("com a autorrecuperação desligada, só tira a retomada e registra no log do turno", async () => {
      preferencias.preferencias = PreferenciasGlobais.de({ autorrecuperacao: false });
      const orquestrador = await comRetomadaGravada();

      expect(await servico.reagendarRetomadasPendentes()).toBe(0);

      expect(orquestrador.retomadaPendente).toBeNull();
      expect(ultimaRecuperacao()).toMatchObject({
        turnoId: `t-${orquestrador.id}`,
        etapa: "cancelada",
        resumo: "retomada cancelada: a autorrecuperação está desligada (o app foi reiniciado durante a espera)",
        retomaEm: null,
      });
      await relogio.avancar(10 * MINUTO);
      expect(motor.pedidos).toHaveLength(0);
    });

    it("a de um turno que já não é o último só sai, sem evento", async () => {
      const orquestrador = await comRetomadaGravada({ deTurnoId: "t-de-outra-vez" });

      expect(await servico.reagendarRetomadasPendentes()).toBe(0);

      expect(orquestrador.retomadaPendente).toBeNull();
      expect(etapas()).toEqual([]);
      expect(relogio.pendentes).toBe(0);
    });
  });
});

describe("ServicoDeOrquestracao e a reserva de motores", () => {
  let repositorio: RepositorioEmMemoria;
  let motor: MotorRoteirizado;
  let relogio: RelogioFalso;
  let diagnosticador: DiagnosticadorParado;
  let medidor: MedidorFalso;
  let esforco: EsforcoDaMaquinaFalso;
  let armazem: ArmazemEmMemoria;
  let preferencias: PreferenciasEmMemoria;
  let sinais: SinalDeVida[];
  let servico: ServicoDeOrquestracao;
  let ids: number;

  const comReserva: DadosDaConfiguracao = { ...configuracao, ordemDeReserva: ["codex", "copilot"] };
  const noCodex: DadosDaConfiguracao = {
    ...configuracao,
    motorDoOrquestrador: "codex",
    modeloDoOrquestrador: "padrao",
    motorDosSubagentes: "codex",
    modeloDosSubagentes: "padrao",
  };

  beforeEach(() => {
    repositorio = new RepositorioEmMemoria();
    motor = new MotorRoteirizado();
    relogio = new RelogioFalso();
    diagnosticador = new DiagnosticadorParado();
    medidor = new MedidorFalso();
    esforco = new EsforcoDaMaquinaFalso();
    armazem = new ArmazemEmMemoria();
    preferencias = new PreferenciasEmMemoria();
    sinais = [];
    ids = 0;
    servico = new ServicoDeOrquestracao({
      repositorio,
      motor,
      execucoes: new ControleDeExecucoesEmMemoria(),
      publicador: { publicar: () => undefined, sinalizar: (_id, sinal) => sinais.push(sinal) },
      anexos: armazem,
      worktrees: new GerenciadorDeWorktreesFalso(),
      pastaDeArtefatos: (orquestradorId) => `/dados/artefatos/entrada/orquestradores/${orquestradorId}`,
      preferencias,
      gerarId: () => `id${++ids}`,
      agora: relogio.agora,
      diagnosticador,
      agendador: relogio,
      medidor,
      esforcoDaMaquina: esforco,
    });
  });

  async function criar(dados: DadosDaConfiguracao = comReserva): Promise<Orquestrador> {
    return servico.criarOrquestrador({
      nome: "Painel",
      pastaDeTrabalho: PastaDeTrabalho.dentroDe(path.resolve("/projetos"), "painel"),
      configuracao: dados,
    });
  }

  // O consumo medido chega depois do fim do turno, em segundo plano: fica fora da ordem esperada.
  const tipos = (): string[] => repositorio.eventos.map((evento) => evento.tipo).filter((tipo) => tipo !== "consumo_do_turno_medido");
  const trocas = (): EventoRegistrado[] => repositorio.eventos.filter((evento) => evento.tipo === "motor_trocado");
  const iniciados = (): EventoRegistrado[] => repositorio.eventos.filter((evento) => evento.tipo === "turno_iniciado");
  const liberaEm = (minutos: number): string => new Date(relogio.agoraMs + minutos * MINUTO).toISOString();
  const motoresDosPedidos = (): string[] => motor.pedidos.map((pedido) => pedido.motor);
  const etapas = (): string[] =>
    repositorio.eventos.flatMap((evento) =>
      evento.tipo === "recuperacao_do_turno" ? [`${evento.etapa} ${evento.tentativa}/${evento.de}`] : [],
    );
  /** Espera o turno aberto pela reserva (ou pela retomada) terminar. */
  async function esperarTurnos(orquestrador: Orquestrador, total: number): Promise<void> {
    await vi.waitFor(() => {
      expect(orquestrador.totalDeTurnos).toBe(total);
      expect(orquestrador.turnoEmAndamento).toBeNull();
    });
  }

  it("com a configuração padrão, tudo roda no Claude Code com a sessão do app, sem contexto e sem troca", async () => {
    const orquestrador = await criar(configuracao);
    motor.roteiro = [SUCESSO, SUCESSO];

    await (await servico.enviarMensagem(orquestrador.id, "um")).conclusao;
    await (await servico.enviarMensagem(orquestrador.id, "dois")).conclusao;

    expect(motor.pedidos.map((pedido) => [pedido.motor, pedido.sessaoId, pedido.sessaoIniciada, pedido.contextoDaTroca])).toEqual([
      ["claude-code", orquestrador.sessaoId, false, null],
      ["claude-code", orquestrador.sessaoId, true, null],
    ]);
    expect(motor.pedidos[0]?.configuracao).toBe(orquestrador.configuracao);
    expect(iniciados()).toMatchObject([{ motor: "claude-code" }, { motor: "claude-code" }]);
    expect(trocas()).toEqual([]);
  });

  describe("quando o turno falha por limite de uso ou sobrecarga", () => {
    it("limite de uso: grava o motor_trocado e reenvia o mesmo pedido ao Codex, com o contexto, sem esperar", async () => {
      const orquestrador = await criar();
      const libera = liberaEm(120);
      motor.roteiro = [falhaPor("limite_de_uso", libera), { ...SUCESSO, sessaoDoMotor: "thread-1" }];

      const primeiro = await servico.enviarMensagem(orquestrador.id, "faça o painel");
      await primeiro.recuperacao;
      await esperarTurnos(orquestrador, 2);

      expect(tipos()).toEqual([
        "turno_iniciado",
        "sessao_iniciada",
        "turno_falhou",
        "motor_trocado",
        "turno_iniciado",
        "sessao_iniciada",
        "turno_concluido",
      ]);
      expect(trocas()).toMatchObject([
        { turnoId: primeiro.turnoId, de: "claude-code", para: "codex", causa: "limite_de_uso", liberaEm: libera },
      ]);

      const [doClaude, doCodex] = motor.pedidos;
      expect(doClaude).toMatchObject({ motor: "claude-code", contextoDaTroca: null });
      expect(doCodex).toMatchObject({ motor: "codex", texto: "faça o painel", sessaoId: "", sessaoIniciada: false });
      expect(doCodex?.configuracao.paraDados()).toMatchObject({
        motorDoOrquestrador: "codex",
        modeloDoOrquestrador: "padrao",
        ordemDeReserva: [],
      });
      expect(doCodex?.contextoDaTroca).toContain("[Pedido 1, atendido por Claude Code]");
      expect(doCodex?.contextoDaTroca).toContain("faça o painel");
      expect(doCodex?.contextoDaTroca).toContain("o turno falhou (falhou: limite_de_uso)");

      expect(iniciados()).toMatchObject([
        { motor: "claude-code", configuracao: { motorDoOrquestrador: "claude-code" } },
        { motor: "codex", texto: "faça o painel", configuracao: { motorDoOrquestrador: "codex" } },
      ]);
      expect(orquestrador.paraDados().turnos.map((turno) => [turno.situacao, turno.motor])).toEqual([
        ["falhou", "claude-code"],
        ["concluido", "codex"],
      ]);
      // O limite do Claude fica no agregado, e a sessão que o Codex criou também.
      expect(orquestrador.liberaEmDoMotor("claude-code")).toBe(libera);
      expect(orquestrador.liberaEmDoMotor("codex")).toBeNull();
      expect(orquestrador.sessaoDoMotor("codex")).toEqual({ id: "thread-1", iniciada: true });
      expect(orquestrador.paraDados().sessoesDosMotores).toEqual({ codex: "thread-1" });
      // Nada de espera nem de retomada: a reserva resolveu.
      expect(etapas()).toEqual([]);
      expect(relogio.pendentes).toBe(0);
      expect(orquestrador.retomadaPendente).toBeNull();
    });

    it("sobrecarga: troca do mesmo jeito, mas sem liberaEm (e sem registrar limite)", async () => {
      const orquestrador = await criar();
      motor.roteiro = [falhaPor("sobrecarga"), SUCESSO];

      await (await servico.enviarMensagem(orquestrador.id, "faça")).recuperacao;
      await esperarTurnos(orquestrador, 2);

      expect(trocas()).toMatchObject([{ de: "claude-code", para: "codex", causa: "sobrecarga" }]);
      expect(trocas()[0]).not.toHaveProperty("liberaEm");
      expect(orquestrador.liberaEmDoMotor("claude-code")).toBeNull();
      expect(etapas()).toEqual([]);
    });

    it("segue a ordem da reserva: se o Codex também falha, o Copilot assume, e cada motor só é tentado uma vez", async () => {
      const orquestrador = await criar();
      motor.roteiro = [falhaPor("limite_de_uso", liberaEm(60)), falhaPor("sobrecarga"), SUCESSO];

      await (await servico.enviarMensagem(orquestrador.id, "faça")).recuperacao;
      await esperarTurnos(orquestrador, 3);

      expect(motoresDosPedidos()).toEqual(["claude-code", "codex", "copilot"]);
      expect(motor.pedidos.map((pedido) => pedido.texto)).toEqual(["faça", "faça", "faça"]);
      expect(trocas().map((evento) => [(evento as { de: string }).de, (evento as { para: string }).para])).toEqual([
        ["claude-code", "codex"],
        ["codex", "copilot"],
      ]);
      expect(trocas()[1]).toMatchObject({ causa: "sobrecarga" });
      // O Copilot recebe o que nenhuma sessão dele viu: os dois turnos que falharam.
      expect(motor.pedidos[2]?.contextoDaTroca).toContain("atendido por Claude Code");
      expect(motor.pedidos[2]?.contextoDaTroca).toContain("atendido por Codex");
      expect(orquestrador.ultimoTurno?.situacao).toBe("concluido");
    });

    it("esgotada a reserva, volta o comportamento de sempre: espera até o liberaEm do último motor e retoma a sessão dele", async () => {
      const orquestrador = await criar({ ...configuracao, ordemDeReserva: ["codex"] });
      const libera = liberaEm(180);
      motor.roteiro = [
        falhaPor("limite_de_uso", liberaEm(120)),
        { ...falhaPor("limite_de_uso", libera), sessaoDoMotor: "thread-1" },
        SUCESSO,
      ];

      await (await servico.enviarMensagem(orquestrador.id, "faça")).recuperacao;
      await vi.waitFor(() => expect(etapas()).toEqual(["aguardando 1/3"]));

      expect(trocas()).toHaveLength(1);
      expect(repositorio.eventos.filter((evento) => evento.tipo === "recuperacao_do_turno")[0]).toMatchObject({
        turnoId: orquestrador.ultimoTurno?.id,
        causa: "limite_de_uso",
        retomaEm: new Date(Date.parse(libera) + MINUTO).toISOString(),
      });

      await relogio.avancar(180 * MINUTO);
      expect(motor.pedidos).toHaveLength(2);
      await relogio.avancar(MINUTO);
      await esperarTurnos(orquestrador, 3);

      // A retomada continua na sessão do Codex, o motor do turno que falhou por último.
      expect(motor.pedidos[2]).toMatchObject({ motor: "codex", sessaoId: "thread-1", sessaoIniciada: true });
      expect(motor.pedidos[2]?.texto).toContain("limite de uso da assinatura foi atingido");
      expect(iniciados().at(-1)).toMatchObject({ motor: "codex", retomada: { tentativa: 1 } });
      expect(trocas()).toHaveLength(1);
    });

    it("depois de esgotada, a retomada que falha de novo não volta a trocar de motor: segue as tentativas", async () => {
      const orquestrador = await criar({ ...configuracao, ordemDeReserva: ["codex"] });
      motor.roteiro = [
        falhaPor("limite_de_uso", liberaEm(120)),
        falhaPor("limite_de_uso", liberaEm(180)),
        falhaPor("limite_de_uso", liberaEm(400)),
      ];

      await (await servico.enviarMensagem(orquestrador.id, "faça")).recuperacao;
      await vi.waitFor(() => expect(etapas()).toEqual(["aguardando 1/3"]));
      await relogio.avancar(181 * MINUTO);
      await vi.waitFor(() => expect(etapas()).toEqual(["aguardando 1/3", "retomando 1/3", "aguardando 2/3"]));

      expect(trocas()).toHaveLength(1);
      expect(motoresDosPedidos()).toEqual(["claude-code", "codex", "codex"]);
    });

    it("sem reserva, a falha por limite de uso espera como sempre: sem troca e retomando no Claude Code", async () => {
      const orquestrador = await criar(configuracao);
      motor.roteiro = [falhaPor("limite_de_uso", liberaEm(30)), SUCESSO];

      await (await servico.enviarMensagem(orquestrador.id, "faça")).recuperacao;
      expect(etapas()).toEqual(["aguardando 1/3"]);
      await relogio.avancar(31 * MINUTO);
      await esperarTurnos(orquestrador, 2);

      expect(trocas()).toEqual([]);
      expect(motoresDosPedidos()).toEqual(["claude-code", "claude-code"]);
      expect(motor.pedidos[1]).toMatchObject({ sessaoId: orquestrador.sessaoId, sessaoIniciada: true, contextoDaTroca: null });
    });

    it.each([["rede" as const], ["outro" as const]])(
      "a causa %s não aciona a reserva: rede espera e retoma no mesmo motor; outro só falha",
      async (causa) => {
        const orquestrador = await criar();
        motor.roteiro = [falhaPor(causa), SUCESSO];

        await (await servico.enviarMensagem(orquestrador.id, "faça")).recuperacao;

        expect(trocas()).toEqual([]);
        if (causa === "rede") {
          expect(etapas()).toEqual(["aguardando 1/3"]);
          await relogio.avancar(MINUTO);
          await esperarTurnos(orquestrador, 2);
          expect(motoresDosPedidos()).toEqual(["claude-code", "claude-code"]);
        } else {
          expect(etapas()).toEqual([]);
          expect(motor.pedidos).toHaveLength(1);
        }
      },
    );

    it("vale também com a autorrecuperação desligada: a reserva é uma escolha da configuração do Orquestrador", async () => {
      preferencias.preferencias = PreferenciasGlobais.de({ autorrecuperacao: false });
      const orquestrador = await criar();
      motor.roteiro = [falhaPor("limite_de_uso", liberaEm(60)), SUCESSO];

      await (await servico.enviarMensagem(orquestrador.id, "faça")).recuperacao;
      await esperarTurnos(orquestrador, 2);

      expect(motoresDosPedidos()).toEqual(["claude-code", "codex"]);
      expect(trocas()).toHaveLength(1);
    });

    it("o pedido reenviado leva o modo e os mesmos anexos, sem gravá-los de novo", async () => {
      const orquestrador = await criar();
      const conteudo = new Uint8Array([1, 2, 3]);
      motor.roteiro = [falhaPor("sobrecarga"), SUCESSO];

      await (
        await servico.enviarMensagem(orquestrador.id, "veja o print", [{ nome: "tela.png", tipoDeMidia: "image/png", conteudo }], "planejamento")
      ).recuperacao;
      await esperarTurnos(orquestrador, 2);

      expect(motor.pedidos[1]).toMatchObject({ modo: "planejamento", texto: "veja o print" });
      expect(motor.pedidos[1]?.anexos).toEqual(motor.pedidos[0]?.anexos);
      expect(armazem.guardados.size).toBe(1);
      expect([...armazem.guardados.values()][0]).toBe(conteudo);
      expect(iniciados()[1]).toMatchObject({ modo: "planejamento", anexos: [{ nome: "tela.png" }] });
    });
  });

  describe("o motor com que um pedido novo começa", () => {
    it("com o limite do principal ainda de pé, começa direto na reserva e anuncia a troca antes do turno", async () => {
      const orquestrador = await criar();
      const libera = liberaEm(60);
      motor.roteiro = [falhaPor("limite_de_uso", libera), { ...SUCESSO, sessaoDoMotor: "thread-1" }, SUCESSO];
      await (await servico.enviarMensagem(orquestrador.id, "um")).recuperacao;
      await esperarTurnos(orquestrador, 2);

      const segundo = await servico.enviarMensagem(orquestrador.id, "dois");
      await segundo.conclusao;

      expect(motoresDosPedidos()).toEqual(["claude-code", "codex", "codex"]);
      expect(trocas()[1]).toMatchObject({
        turnoId: segundo.turnoId,
        de: "claude-code",
        para: "codex",
        causa: "limite_de_uso",
        liberaEm: libera,
      });
      const aposATroca = repositorio.eventos.slice(repositorio.eventos.indexOf(trocas()[1] as EventoRegistrado) + 1);
      expect(aposATroca[0]).toMatchObject({ tipo: "turno_iniciado", turnoId: segundo.turnoId, motor: "codex", texto: "dois" });
      // O Codex retoma a sessão que criou, e já viu tudo o que aconteceu na conversa dele.
      expect(motor.pedidos[2]).toMatchObject({ sessaoId: "thread-1", sessaoIniciada: true, contextoDaTroca: null });
    });

    it("depois que o limite libera, volta ao motor principal, com o que a sessão dele não viu", async () => {
      const orquestrador = await criar();
      motor.roteiro = [falhaPor("limite_de_uso", liberaEm(60)), SUCESSO, SUCESSO, SUCESSO];
      await (await servico.enviarMensagem(orquestrador.id, "um")).recuperacao;
      await esperarTurnos(orquestrador, 2);
      await (await servico.enviarMensagem(orquestrador.id, "dois")).conclusao;
      expect(orquestrador.liberaEmDoMotor("claude-code")).not.toBeNull();

      await relogio.avancar(61 * MINUTO);
      const terceiro = await servico.enviarMensagem(orquestrador.id, "tres");
      await terceiro.conclusao;

      expect(motoresDosPedidos()).toEqual(["claude-code", "codex", "codex", "claude-code"]);
      expect(trocas()).toHaveLength(2);
      expect(motor.pedidos[3]).toMatchObject({ sessaoId: orquestrador.sessaoId, sessaoIniciada: true });
      // O Claude não viu os dois turnos do Codex.
      expect(motor.pedidos[3]?.contextoDaTroca).toContain("atendido por Codex");
      expect(motor.pedidos[3]?.contextoDaTroca).toContain("dois");
      // Respondeu bem: o limite que se conhecia dele já não vale.
      expect(orquestrador.liberaEmDoMotor("claude-code")).toBeNull();
    });

    it("a execução de um Plano segue no motor que o propôs, mesmo com o principal já liberado", async () => {
      const orquestrador = await criar();
      motor.roteiro = [falhaPor("limite_de_uso", liberaEm(60)), { ...SUCESSO, sessaoDoMotor: "thread-1" }, SUCESSO];
      await (await servico.enviarMensagem(orquestrador.id, "planeje", [], "planejamento")).recuperacao;
      await esperarTurnos(orquestrador, 2);
      expect(orquestrador.turnoComPlanoPendente?.motor).toBe("codex");

      await relogio.avancar(61 * MINUTO);
      await (await servico.aprovarPlano(orquestrador.id)).conclusao;

      expect(motor.pedidos[2]).toMatchObject({ motor: "codex", modo: "execucao", sessaoId: "thread-1", sessaoIniciada: true });
      // O principal já tinha liberado: não é uma troca por limite.
      expect(trocas()).toHaveLength(1);
    });

    it("sem reserva, o limite conhecido não muda nada: o pedido segue para o principal e entra na espera de sempre", async () => {
      const orquestrador = await criar(configuracao);
      motor.roteiro = [falhaPor("limite_de_uso", liberaEm(60)), falhaPor("limite_de_uso", liberaEm(60))];
      await (await servico.enviarMensagem(orquestrador.id, "um")).recuperacao;
      await servico.cancelar(orquestrador.id);

      await (await servico.enviarMensagem(orquestrador.id, "dois")).recuperacao;

      expect(motoresDosPedidos()).toEqual(["claude-code", "claude-code"]);
      expect(trocas()).toEqual([]);
    });
  });

  describe("um Orquestrador que tem outro motor como principal", () => {
    it("cada motor guarda a própria sessão: o id que ele devolve é o que volta no turno seguinte", async () => {
      const orquestrador = await criar(noCodex);
      motor.roteiro = [{ ...SUCESSO, sessaoDoMotor: "thread-7" }, SUCESSO];

      await (await servico.enviarMensagem(orquestrador.id, "um")).conclusao;
      await (await servico.enviarMensagem(orquestrador.id, "dois")).conclusao;

      expect(motor.pedidos.map((pedido) => [pedido.motor, pedido.sessaoId, pedido.sessaoIniciada])).toEqual([
        ["codex", "", false],
        ["codex", "thread-7", true],
      ]);
      expect(motor.pedidos[0]?.configuracao.paraDados()).toMatchObject({ motorDoOrquestrador: "codex", modeloDoOrquestrador: "padrao" });
      // A sessão do Claude Code não foi tocada.
      expect(orquestrador.sessaoDoMotor("claude-code")).toEqual({ id: orquestrador.sessaoId, iniciada: false });
    });

    it("uma falha também devolve a sessão que o motor criou antes de falhar", async () => {
      const orquestrador = await criar(noCodex);
      motor.roteiro = [{ ...falhaPor("outro"), sessaoDoMotor: "thread-8" }, SUCESSO];

      await (await servico.enviarMensagem(orquestrador.id, "um")).conclusao;
      await (await servico.enviarMensagem(orquestrador.id, "dois")).conclusao;

      expect(motor.pedidos[1]).toMatchObject({ sessaoId: "thread-8", sessaoIniciada: true });
    });

    it("a medição do índice de custo é só do Claude Code; o uso de tokens que o motor informa chega ao turno", async () => {
      const orquestrador = await criar(noCodex);
      const comTokens: ResultadoDoTurno = {
        sucesso: true,
        resposta: "feito",
        uso: { duracaoMs: 5, tokensDeEntrada: 1_200, tokensDeSaida: 340, subagentesLancados: 0 },
      };
      motor.roteiro = [comTokens];

      const primeiro = await servico.enviarMensagem(orquestrador.id, "um");
      await primeiro.conclusao;
      await primeiro.medicao;

      expect(medidor.periodos).toEqual([]);
      expect(repositorio.eventos.find((evento) => evento.tipo === "turno_concluido")).toMatchObject({
        uso: { tokensDeEntrada: 1_200, tokensDeSaida: 340 },
      });
      expect(repositorio.eventos.some((evento) => evento.tipo === "consumo_do_turno_medido")).toBe(false);
    });

    it("a vigia de silêncio também vale no Codex: acha o processo pela sessão dele e o motivo cita o Codex", async () => {
      const orquestrador = await criar(noCodex);
      motor.roteiro = [{ ...SUCESSO, sessaoDoMotor: "thread-9" }, "rodando", SUCESSO];
      await (await servico.enviarMensagem(orquestrador.id, "um")).conclusao;

      const segundo = await servico.enviarMensagem(orquestrador.id, "dois");
      await esvaziar();
      await relogio.avancar(5 * MINUTO);
      await segundo.conclusao;
      await segundo.recuperacao;

      expect(diagnosticador.alvos[0]).toMatchObject({ orquestradorId: orquestrador.id, sessaoId: "thread-9", motor: "codex" });
      expect(sinais[0]?.diagnostico).toEqual({ situacao: "suspeito", resumo: "sem saída há 1 min, sem CPU" });
      expect(repositorio.eventos.find((evento) => evento.tipo === "turno_falhou")).toMatchObject({
        motivo: "O app encerrou o turno porque o Codex ficou sem dar notícias (sem saída há 5 min, sem CPU).",
      });
      expect(repositorio.eventos.filter((evento) => evento.tipo === "recuperacao_do_turno").at(-1)).toMatchObject({
        etapa: "aguardando",
        causa: "silencio",
        resumo: expect.stringMatching(/^o Codex ficou sem dar notícias; retoma às /),
      });
      // A retomada continua na sessão do Codex.
      await relogio.avancar(30 * SEGUNDO);
      await esperarTurnos(orquestrador, 3);
      expect(motor.pedidos[2]).toMatchObject({ motor: "codex", sessaoId: "thread-9", sessaoIniciada: true });
    });

    it("com o Claude Code, a medição segue valendo", async () => {
      const orquestrador = await criar(configuracao);
      motor.roteiro = [SUCESSO];

      const { conclusao, medicao } = await servico.enviarMensagem(orquestrador.id, "um");
      await conclusao;
      await medicao;

      expect(medidor.periodos).toHaveLength(1);
      expect(medidor.periodos[0]?.sessaoId).toBe(orquestrador.sessaoId);
    });

    it("trocar o motor com a conversa em curso: o novo motor recebe o que a sessão dele não viu", async () => {
      const orquestrador = await criar(configuracao);
      motor.roteiro = [SUCESSO, SUCESSO];
      await (await servico.enviarMensagem(orquestrador.id, "primeiro, no Claude")).conclusao;

      await servico.alterarConfiguracao(orquestrador.id, { motorDoOrquestrador: "codex" });
      await (await servico.enviarMensagem(orquestrador.id, "segundo, no Codex")).conclusao;

      expect(motor.pedidos[1]).toMatchObject({ motor: "codex", sessaoId: "", sessaoIniciada: false });
      expect(motor.pedidos[1]?.contextoDaTroca).toContain("primeiro, no Claude");
      expect(motor.pedidos[1]?.contextoDaTroca).toContain("atendido por Claude Code");
    });
  });

  describe("o esforço herdado da máquina é do Claude Code", () => {
    it("um papel em outro motor não consulta a máquina e volta nulo", async () => {
      const orquestrador = await criar({ ...configuracao, motorDoOrquestrador: "codex", modeloDoOrquestrador: "padrao" });

      const herdado = await servico.esforcoHerdadoDe(orquestrador.id);

      expect(herdado.orquestrador).toBeNull();
      expect(herdado.subagentes).toBeNull();
      // Só os subagentes (Claude Code, haiku) foram consultados.
      expect(esforco.consultas.map((consulta) => consulta.modelo)).toEqual(["haiku"]);
    });

    it("no formulário de criação, sem motor vale o Claude Code; com motor, só ele é consultado", async () => {
      const antes = await servico.esforcoHerdadoPara({
        modeloDoOrquestrador: "opus",
        modeloDosSubagentes: "sonnet",
        pastaDoProjeto: "/projetos/painel",
      });
      const depois = await servico.esforcoHerdadoPara({
        motorDoOrquestrador: "copilot",
        modeloDoOrquestrador: "padrao",
        motorDosSubagentes: "claude-code",
        modeloDosSubagentes: "opus",
        pastaDoProjeto: "/projetos/painel",
      });

      expect(antes.orquestrador?.nivel).toBe("extra_alto");
      expect(depois.orquestrador).toBeNull();
      expect(depois.subagentes?.nivel).toBe("extra_alto");
      expect(esforco.consultas.map((consulta) => consulta.modelo)).toEqual(["opus", "sonnet", "opus"]);
    });
  });

  it("reiniciado o app, a retomada agendada continua no motor do turno que falhou", async () => {
    const orquestrador = await criar(noCodex);
    const turnoId = "t-codex";
    orquestrador.iniciarTurno(turnoId, "faça", relogio.agora(), [], "execucao", "codex");
    orquestrador.falharTurno(turnoId, "falhou", relogio.agora());
    orquestrador.agendarRetomada({
      deTurnoId: turnoId,
      causa: "rede",
      tentativa: 1,
      retomarEm: new Date(relogio.agoraMs + MINUTO).toISOString(),
    });
    motor.roteiro = [SUCESSO];

    expect(await servico.reagendarRetomadasPendentes()).toBe(1);
    await relogio.avancar(2 * MINUTO);
    await esperarTurnos(orquestrador, 2);

    expect(motor.pedidos[0]).toMatchObject({ motor: "codex" });
    expect(iniciados().at(-1)).toMatchObject({ motor: "codex", retomada: { deTurnoId: turnoId } });
  });
});

/** Repositório das contas do Claude em memória, com as pastas fixas `/contas/<conta>`. */
class RepositorioDeContasEmMemoria implements RepositorioDeContasDoClaude {
  readonly esgotadas = new Map<ContaDoClaude, string>();
  pastaDeConfiguracao = (conta: ContaDoClaude): string => `/contas/${conta}`;
  esgotadaAte = (conta: ContaDoClaude): string | null => this.esgotadas.get(conta) ?? null;
  async registrarEsgotada(conta: ContaDoClaude, ate: string): Promise<void> {
    this.esgotadas.set(conta, ate);
  }
  async limparEsgotada(conta: ContaDoClaude): Promise<void> {
    this.esgotadas.delete(conta);
  }
}

describe("ServicoDeOrquestracao e as contas do Claude (ADR-62)", () => {
  let repositorio: RepositorioEmMemoria;
  let motor: MotorRoteirizado;
  let relogio: RelogioFalso;
  let contas: RepositorioDeContasEmMemoria;
  let conectadas: Set<ContaDoClaude>;
  let servico: ServicoDeOrquestracao;
  let ids: number;

  const comReserva: DadosDaConfiguracao = { ...configuracao, ordemDeReserva: ["codex"] };

  beforeEach(() => {
    repositorio = new RepositorioEmMemoria();
    motor = new MotorRoteirizado();
    relogio = new RelogioFalso();
    contas = new RepositorioDeContasEmMemoria();
    conectadas = new Set<ContaDoClaude>(["principal", "secundaria"]);
    ids = 0;
    const autenticacao: AutenticacaoDoClaude = {
      status: async (pasta) => ({
        conectada: conectadas.has(pasta.endsWith("principal") ? "principal" : "secundaria"),
        email: null,
        plano: null,
      }),
      iniciarLogin: async () => undefined,
      sair: async () => undefined,
    };
    servico = new ServicoDeOrquestracao({
      repositorio,
      motor,
      execucoes: new ControleDeExecucoesEmMemoria(),
      publicador: { publicar: () => undefined, sinalizar: () => undefined },
      anexos: new ArmazemEmMemoria(),
      worktrees: new GerenciadorDeWorktreesFalso(),
      pastaDeArtefatos: (orquestradorId) => `/dados/artefatos/entrada/orquestradores/${orquestradorId}`,
      preferencias: new PreferenciasEmMemoria(),
      gerarId: () => `id${++ids}`,
      agora: relogio.agora,
      agendador: relogio,
      contasDoClaude: new ServicoDeContasDoClaude(autenticacao, contas, relogio.agora),
    });
  });

  async function criar(dados: DadosDaConfiguracao = comReserva): Promise<Orquestrador> {
    return servico.criarOrquestrador({
      nome: "Painel",
      pastaDeTrabalho: PastaDeTrabalho.dentroDe(path.resolve("/projetos"), "painel"),
      configuracao: dados,
    });
  }

  const eventosDo = (tipo: string): EventoRegistrado[] => repositorio.eventos.filter((evento) => evento.tipo === tipo);
  const liberaEm = (minutos: number): string => new Date(relogio.agoraMs + minutos * MINUTO).toISOString();
  const pastas = (): Array<string | null | undefined> => motor.pedidos.map((pedido) => pedido.pastaDeConfiguracaoDoClaude);
  async function esperarTurnos(orquestrador: Orquestrador, total: number): Promise<void> {
    await vi.waitFor(() => {
      expect(orquestrador.totalDeTurnos).toBe(total);
      expect(orquestrador.turnoEmAndamento).toBeNull();
    });
  }
  async function enviar(orquestrador: Orquestrador, texto: string): Promise<MensagemEnviada> {
    const enviada = await servico.enviarMensagem(orquestrador.id, texto);
    await enviada.recuperacao;
    return enviada;
  }

  it("passa a pasta da conta principal ao motor (CLAUDE_CONFIG_DIR) e registra a conta que atendeu o turno", async () => {
    const orquestrador = await criar(configuracao);
    motor.roteiro = [SUCESSO, SUCESSO];

    await (await enviar(orquestrador, "um")).conclusao;
    await (await enviar(orquestrador, "dois")).conclusao;

    expect(pastas()).toEqual(["/contas/principal", "/contas/principal"]);
    expect(motor.pedidos.map((pedido) => [pedido.sessaoIniciada, pedido.contextoDaTroca])).toEqual([
      [false, null],
      [true, null],
    ]);
    expect(eventosDo("turno_iniciado")).toMatchObject([{ contaDoClaude: "principal" }, { contaDoClaude: "principal" }]);
    expect(orquestrador.paraDados().turnos.map((turno) => turno.conta)).toEqual(["principal", "principal"]);
    expect(eventosDo("conta_do_claude_trocada")).toEqual([]);
  });

  it("limite de uso na principal: marca a conta esgotada e continua o MESMO pedido na secundária, com o contexto", async () => {
    const orquestrador = await criar();
    const libera = liberaEm(120);
    motor.roteiro = [falhaPor("limite_de_uso", libera), SUCESSO];

    const primeiro = await enviar(orquestrador, "faça o painel");
    await esperarTurnos(orquestrador, 2);

    expect(repositorio.eventos.map((evento) => evento.tipo).filter((tipo) => tipo !== "consumo_do_turno_medido")).toEqual([
      "turno_iniciado",
      "sessao_iniciada",
      "turno_falhou",
      "conta_do_claude_trocada",
      "turno_iniciado",
      "sessao_iniciada",
      "turno_concluido",
    ]);
    expect(eventosDo("conta_do_claude_trocada")).toMatchObject([
      { turnoId: primeiro.turnoId, de: "principal", para: "secundaria", causa: "limite_de_uso", esgotadaAte: libera },
    ]);
    // Mesmo motor: não houve reserva de motor.
    expect(eventosDo("motor_trocado")).toEqual([]);
    expect(pastas()).toEqual(["/contas/principal", "/contas/secundaria"]);
    expect(contas.esgotadas.get("principal")).toBe(libera);
    expect(eventosDo("turno_iniciado")).toMatchObject([{ contaDoClaude: "principal" }, { contaDoClaude: "secundaria" }]);

    // A sessão da principal não abre na secundária: sessão nova, com a conversa repassada.
    const [naPrincipal, naSecundaria] = motor.pedidos;
    expect(naPrincipal).toMatchObject({ motor: "claude-code", sessaoIniciada: false, contextoDaTroca: null });
    expect(naSecundaria).toMatchObject({ motor: "claude-code", texto: "faça o painel", sessaoIniciada: false });
    expect(naSecundaria?.contextoDaTroca).toContain("[Pedido 1, atendido por Claude Code (conta principal)]");
    expect(naSecundaria?.contextoDaTroca).toContain("o turno falhou (falhou: limite_de_uso)");
    // Com a secundária livre, o Claude Code não fica no limite como motor.
    expect(orquestrador.liberaEmDoMotor("claude-code")).toBeNull();
  });

  it("volta automática: no pedido novo, com a renovação da principal vencida, volta a ela repassando o que a sessão dela não viu", async () => {
    const orquestrador = await criar();
    motor.roteiro = [falhaPor("limite_de_uso", liberaEm(120)), SUCESSO, SUCESSO, SUCESSO];
    await enviar(orquestrador, "um");
    await esperarTurnos(orquestrador, 2);

    // Ainda esgotada: o pedido novo segue na secundária, sem aviso de troca (já estava nela).
    await (await enviar(orquestrador, "dois")).conclusao;
    expect(pastas()).toEqual(["/contas/principal", "/contas/secundaria", "/contas/secundaria"]);
    expect(motor.pedidos[2]).toMatchObject({ sessaoIniciada: true, contextoDaTroca: null });
    expect(eventosDo("conta_do_claude_trocada")).toHaveLength(1);

    await relogio.avancar(121 * MINUTO);
    const terceiro = await enviar(orquestrador, "três");
    await terceiro.conclusao;

    expect(pastas().at(-1)).toBe("/contas/principal");
    const volta = eventosDo("conta_do_claude_trocada").at(-1);
    expect(volta).toMatchObject({ turnoId: terceiro.turnoId, de: "secundaria", para: "principal", causa: "principal_liberada" });
    expect(volta).not.toHaveProperty("esgotadaAte");
    const naVolta = motor.pedidos.at(-1);
    // A sessão da principal existe (o primeiro turno a anunciou): retoma; e recebe o que ela não viu.
    expect(naVolta).toMatchObject({ sessaoIniciada: true });
    expect(naVolta?.contextoDaTroca).toContain("[Pedido 2, atendido por Claude Code (conta secundária)]");
    expect(naVolta?.contextoDaTroca).toContain("dois");
    // Respondeu bem: o limite guardado da principal some.
    expect(contas.esgotadas.has("principal")).toBe(false);
  });

  it("sem horário de renovação: usa a secundária neste pedido e tenta a principal de novo no seguinte", async () => {
    const orquestrador = await criar();
    motor.roteiro = [falhaPor("limite_de_uso"), SUCESSO, SUCESSO];

    await enviar(orquestrador, "um");
    await esperarTurnos(orquestrador, 2);
    expect(eventosDo("conta_do_claude_trocada")).toMatchObject([{ de: "principal", para: "secundaria" }]);
    expect(contas.esgotadas.size).toBe(0);

    await (await enviar(orquestrador, "dois")).conclusao;
    expect(pastas()).toEqual(["/contas/principal", "/contas/secundaria", "/contas/principal"]);
  });

  it("sem conta livre: as duas esgotadas, o pedido segue para o próximo motor da reserva e o Claude Code fica no limite", async () => {
    const orquestrador = await criar();
    const primeira = liberaEm(60);
    motor.roteiro = [falhaPor("limite_de_uso", primeira), falhaPor("limite_de_uso", liberaEm(120)), SUCESSO];

    await (await servico.enviarMensagem(orquestrador.id, "faça o painel")).recuperacao;
    await vi.waitFor(() => expect(motor.pedidos).toHaveLength(2));
    await vi.waitFor(async () => {
      await esvaziar();
      expect(motor.pedidos).toHaveLength(3);
    });
    await esperarTurnos(orquestrador, 3);

    expect(motor.pedidos.map((pedido) => pedido.motor)).toEqual(["claude-code", "claude-code", "codex"]);
    expect(pastas()).toEqual(["/contas/principal", "/contas/secundaria", null]);
    expect(eventosDo("conta_do_claude_trocada")).toHaveLength(1);
    expect(eventosDo("motor_trocado")).toMatchObject([{ de: "claude-code", para: "codex", causa: "limite_de_uso" }]);
    // O Claude Code só fica no limite quando TODAS as contas esgotaram: vale a renovação mais próxima.
    expect(orquestrador.liberaEmDoMotor("claude-code")).toBe(primeira);
    expect(motor.pedidos[2]?.contextoDaTroca).toContain("faça o painel");
  });

  it("sem conta conectada: nada muda (login padrão, sem CLAUDE_CONFIG_DIR) e o limite vai direto à reserva de motor", async () => {
    conectadas.clear();
    const orquestrador = await criar();
    motor.roteiro = [falhaPor("limite_de_uso", liberaEm(60)), SUCESSO];

    await enviar(orquestrador, "faça o painel");
    await esperarTurnos(orquestrador, 2);

    expect(pastas()).toEqual([null, null]);
    expect(motor.pedidos.map((pedido) => pedido.motor)).toEqual(["claude-code", "codex"]);
    expect(eventosDo("conta_do_claude_trocada")).toEqual([]);
    expect(eventosDo("turno_iniciado").every((evento) => !("contaDoClaude" in evento))).toBe(true);
    expect(orquestrador.paraDados().turnos.some((turno) => "conta" in turno)).toBe(false);
    expect(orquestrador.sessaoIniciada).toBe(true);
  });

  it("só a secundária conectada: ela atende os pedidos, sem aviso de troca", async () => {
    conectadas.delete("principal");
    const orquestrador = await criar(configuracao);
    motor.roteiro = [SUCESSO];

    await (await enviar(orquestrador, "um")).conclusao;

    expect(pastas()).toEqual(["/contas/secundaria"]);
    expect(eventosDo("conta_do_claude_trocada")).toEqual([]);
  });
});

/** Congelador falso: registra as chamadas; `podeCongelar` falso imita o Windows (ou nenhum processo vivo). */
class CongeladorFalso implements CongeladorDeProcessos {
  podeCongelar = true;
  readonly congelados = new Set<string>();
  readonly chamadas: string[] = [];
  congelar(orquestradorId: string): boolean {
    this.chamadas.push("congelar");
    if (!this.podeCongelar) {
      return false;
    }
    this.congelados.add(orquestradorId);
    return true;
  }
  descongelar(orquestradorId: string): boolean {
    const havia = this.congelados.delete(orquestradorId);
    if (havia) {
      this.chamadas.push("descongelar");
    }
    return havia;
  }
}

describe("ServicoDeOrquestracao e a pausa (ADR-51)", () => {
  let repositorio: RepositorioEmMemoria;
  let motor: MotorFalso;
  let congelador: CongeladorFalso;
  let execucoes: ControleDeExecucoesEmMemoria;
  let servico: ServicoDeOrquestracao;
  let ids: number;

  beforeEach(() => {
    repositorio = new RepositorioEmMemoria();
    motor = new MotorFalso();
    motor.eventos = [{ tipo: "sessao_iniciada" }];
    congelador = new CongeladorFalso();
    execucoes = new ControleDeExecucoesEmMemoria(congelador);
    ids = 0;
    servico = new ServicoDeOrquestracao({
      repositorio,
      motor,
      execucoes,
      publicador: { publicar: () => undefined, sinalizar: () => undefined },
      anexos: new ArmazemEmMemoria(),
      worktrees: new GerenciadorDeWorktreesFalso(),
      pastaDeArtefatos: (orquestradorId) => `/dados/artefatos/entrada/orquestradores/${orquestradorId}`,
      preferencias: new PreferenciasEmMemoria(),
      gerarId: () => `id${++ids}`,
      agora: () => new Date("2026-11-18T12:00:00Z"),
    });
  });

  async function trabalhando(): Promise<{ orquestrador: Orquestrador; primeiro: MensagemEnviada }> {
    const orquestrador = await servico.criarOrquestrador({
      nome: "Painel",
      pastaDeTrabalho: PastaDeTrabalho.dentroDe(path.resolve("/projetos"), "painel"),
      configuracao,
    });
    const primeiro = await servico.enviarMensagem(orquestrador.id, "faça o painel");
    await vi.waitFor(() => expect(motor.pedidos).toHaveLength(1));
    return { orquestrador, primeiro };
  }

  function tipos(): string[] {
    return repositorio.eventos.map((evento) => evento.tipo);
  }

  it("congela e continua o mesmo turno: SIGSTOP, SIGCONT e o turno conclui normalmente", async () => {
    const { orquestrador, primeiro } = await trabalhando();

    const pausa = await servico.pausar(orquestrador.id);

    expect(pausa).toEqual({ desde: "2026-11-18T12:00:00.000Z", modo: "congelado" });
    expect(orquestrador.situacao).toBe("pausado");
    expect(orquestrador.turnoEmAndamento?.id).toBe(primeiro.turnoId);
    expect(repositorio.eventos.at(-1)).toMatchObject({ tipo: "orquestrador_pausado", turnoId: primeiro.turnoId, pausa });

    expect(await servico.continuar(orquestrador.id)).toEqual({ modo: "congelado" });
    expect(congelador.chamadas).toEqual(["congelar", "descongelar"]);
    expect(repositorio.eventos.at(-1)).toMatchObject({ tipo: "orquestrador_continuado", modo: "congelado" });
    motor.terminar();
    await primeiro.conclusao;

    expect(orquestrador.ultimoTurno?.situacao).toBe("concluido");
    expect(orquestrador.situacao).toBe("ocioso");
    expect(motor.pedidos).toHaveLength(1);
  });

  it("mensagem com anexos durante a pausa congelada entra na frente da fila com os anexos e sai com eles", async () => {
    const { orquestrador, primeiro } = await trabalhando();
    await servico.pausar(orquestrador.id);

    const enviada = await servico.enviarMensagem(orquestrador.id, "veja", [
      { nome: "tela.png", tipoDeMidia: "image/png", conteudo: new Uint8Array([1, 2, 3]) },
    ]);

    expect(enviada.pedidoId).toBeDefined();
    expect(orquestrador.fila[0]?.anexos.map((anexo) => anexo.nome)).toEqual(["tela.png"]);
    motor.terminar();
    await primeiro.conclusao;
    await primeiro.envioDaFila;
    await vi.waitFor(() => expect(motor.pedidos).toHaveLength(2));
    expect(orquestrador.ultimoTurno?.anexos.map((anexo) => anexo.nome)).toEqual(["tela.png"]);
    expect(orquestrador.fila).toHaveLength(0);
  });

  it("recusa pausar sem pedido em andamento ou já pausado, e continuar sem pausa (409)", async () => {
    const orquestrador = await servico.criarOrquestrador({
      nome: "Painel",
      pastaDeTrabalho: PastaDeTrabalho.dentroDe(path.resolve("/projetos"), "painel"),
      configuracao,
    });
    await expect(servico.pausar(orquestrador.id)).rejects.toMatchObject({ motivo: "sem_turno_em_andamento" });
    await expect(servico.continuar(orquestrador.id)).rejects.toMatchObject({ motivo: "sem_pausa" });

    await servico.enviarMensagem(orquestrador.id, "faça");
    await servico.pausar(orquestrador.id);
    await expect(servico.pausar(orquestrador.id)).rejects.toMatchObject({ motivo: "orquestrador_pausado" });
    expect(congelador.chamadas).toEqual(["congelar"]);
  });

  it("sem como congelar (Windows): encerra com o motivo pausa, o turno fica pausado e a fila não anda", async () => {
    congelador.podeCongelar = false;
    const { orquestrador, primeiro } = await trabalhando();
    await servico.enfileirarPedido(orquestrador.id, "depois");

    expect(await servico.pausar(orquestrador.id)).toMatchObject({ modo: "retomada" });
    await primeiro.conclusao;
    await primeiro.envioDaFila;
    await primeiro.recuperacao;

    expect(orquestrador.ultimoTurno?.situacao).toBe("pausado");
    expect(orquestrador.pausa).toMatchObject({ modo: "retomada" });
    expect(orquestrador.fila).toHaveLength(1);
    expect(motor.pedidos).toHaveLength(1);
    expect(tipos()).not.toContain("turno_cancelado");
  });

  it("continuar no modo retomada abre um turno na mesma sessão com a nota; a fila volta a andar depois", async () => {
    congelador.podeCongelar = false;
    const { orquestrador, primeiro } = await trabalhando();
    await servico.enfileirarPedido(orquestrador.id, "depois");
    await servico.pausar(orquestrador.id);
    await primeiro.conclusao;

    expect(await servico.continuar(orquestrador.id)).toEqual({ modo: "retomada" });

    expect(orquestrador.pausa).toBeNull();
    expect(motor.pedidos[1]).toMatchObject({ sessaoId: motor.pedidos[0]?.sessaoId, sessaoIniciada: true });
    expect(motor.pedidos[1]?.texto).toContain("Você foi pausado pelo usuário no meio do trabalho.");
    const continuado = tipos().lastIndexOf("orquestrador_continuado");
    expect(continuado).toBeGreaterThan(0);
    expect(tipos()[continuado + 1]).toBe("turno_iniciado");

    // O primeiro término vai para o turno abortado (o motor falso os casa na ordem).
    motor.terminar();
    motor.terminar();
    await vi.waitFor(() => expect(motor.pedidos).toHaveLength(3));
    expect(motor.pedidos[2]?.texto).toBe("depois");
  });

  it("o processo congelado que morre vira retomada, com outro orquestrador_pausado", async () => {
    const { orquestrador, primeiro } = await trabalhando();
    await servico.pausar(orquestrador.id);

    motor.resultado = { sucesso: false, motivo: "morto por fora", uso: null };
    motor.terminar();
    await primeiro.conclusao;
    await primeiro.recuperacao;

    expect(orquestrador.ultimoTurno?.situacao).toBe("pausado");
    expect(orquestrador.pausa).toMatchObject({ modo: "retomada" });
    const pausados = repositorio.eventos.filter((evento) => evento.tipo === "orquestrador_pausado");
    expect(pausados.map((evento) => (evento.tipo === "orquestrador_pausado" ? evento.pausa.modo : null))).toEqual([
      "congelado",
      "retomada",
    ]);
    expect(tipos()).not.toContain("turno_falhou");
    expect(tipos()).not.toContain("recuperacao_do_turno");
  });

  it("mensagem com o orquestrador congelado: SIGCONT, entra na frente da fila e sai mesmo que o turno falhe", async () => {
    const { orquestrador, primeiro } = await trabalhando();
    await servico.enfileirarPedido(orquestrador.id, "antiga");
    await servico.pausar(orquestrador.id);

    const enviada = await servico.enviarMensagem(orquestrador.id, "mude a cor para azul");

    expect(enviada.turnoId).toBe(primeiro.turnoId);
    expect(orquestrador.pausa).toBeNull();
    expect(orquestrador.fila.map((pedido) => pedido.texto)).toEqual(["mude a cor para azul", "antiga"]);
    expect(congelador.chamadas).toEqual(["congelar", "descongelar"]);
    expect(tipos().slice(-2)).toEqual(["pedido_enfileirado", "orquestrador_continuado"]);
    expect(repositorio.eventos.at(-2)).toMatchObject({ naFrente: true, pedido: { id: enviada.pedidoId } });

    motor.resultado = { sucesso: false, motivo: "erro qualquer", uso: null };
    motor.terminar();
    await primeiro.envioDaFila;

    expect(motor.pedidos[1]?.texto).toBe("mude a cor para azul");
    expect(orquestrador.fila.map((pedido) => pedido.texto)).toEqual(["antiga"]);
  });

  it("mensagem com o orquestrador em retomada: o turno de continuação leva a nota e a mensagem", async () => {
    congelador.podeCongelar = false;
    const { orquestrador, primeiro } = await trabalhando();
    await servico.pausar(orquestrador.id);
    await primeiro.conclusao;

    await servico.enviarMensagem(orquestrador.id, "use a cor azul");

    expect(orquestrador.pausa).toBeNull();
    expect(motor.pedidos[1]?.texto).toMatch(/^Você foi pausado pelo usuário[\s\S]*Mensagem do usuário ao continuar:\nuse a cor azul$/);
  });

  describe("o pedido que não chegou ao motor vai de novo, em vez da nota", () => {
    const NOTA = "Você foi pausado pelo usuário no meio do trabalho.";

    async function novo(): Promise<Orquestrador> {
      return servico.criarOrquestrador({
        nome: "Painel",
        pastaDeTrabalho: PastaDeTrabalho.dentroDe(path.resolve("/projetos"), "painel"),
        configuracao,
      });
    }

    /** O app reabre o Orquestrador do disco: a marca da sessão do turno tem de sobreviver. */
    function reaberto(orquestrador: Orquestrador): void {
      repositorio.orquestradores.set(orquestrador.id, Orquestrador.reconstituir(orquestrador.paraDados()));
    }

    it("pausa antes de o processo nascer: reenvia o pedido com o modo e os anexos dele", async () => {
      congelador.podeCongelar = false;
      motor.eventos = [];
      const orquestrador = await novo();
      const primeiro = await servico.enviarMensagem(
        orquestrador.id,
        "crie a.txt",
        [{ nome: "tela.png", tipoDeMidia: "image/png", conteudo: new Uint8Array([1]) }],
        "planejamento",
      );
      await servico.pausar(orquestrador.id);
      await primeiro.conclusao;
      expect(orquestrador.ultimoTurno).toMatchObject({ situacao: "pausado", sessaoIniciada: false });
      reaberto(orquestrador);

      await servico.continuar(orquestrador.id);

      const continuacao = motor.pedidos.at(-1);
      expect(continuacao).toMatchObject({ texto: "crie a.txt", modo: "planejamento", sessaoIniciada: false });
      expect(continuacao?.anexos.map((anexo) => anexo.nome)).toEqual(["tela.png"]);
    });

    it("pausa depois de a sessão ser anunciada no próprio turno: manda a nota", async () => {
      congelador.podeCongelar = false;
      const { orquestrador, primeiro } = await trabalhando();
      await servico.pausar(orquestrador.id);
      await primeiro.conclusao;
      expect(orquestrador.ultimoTurno?.sessaoIniciada).toBe(true);
      reaberto(orquestrador);

      await servico.continuar(orquestrador.id);

      expect(motor.pedidos.at(-1)?.texto).toContain(NOTA);
      expect(motor.pedidos.at(-1)?.texto).not.toContain("faça o painel");
    });

    it("sessão iniciada em turnos anteriores, mas não no pausado: reenvia o pedido na mesma sessão", async () => {
      const { orquestrador, primeiro } = await trabalhando();
      motor.terminar();
      await primeiro.conclusao;
      expect(orquestrador.sessaoIniciada).toBe(true);

      congelador.podeCongelar = false;
      motor.eventos = [];
      const segundo = await servico.enviarMensagem(orquestrador.id, "crie b.txt");
      await servico.pausar(orquestrador.id);
      await segundo.conclusao;

      await servico.continuar(orquestrador.id);

      expect(motor.pedidos.at(-1)).toMatchObject({
        texto: "crie b.txt",
        sessaoId: motor.pedidos[0]?.sessaoId,
        sessaoIniciada: true,
      });
    });

    it("mensagem durante a pausa: o pedido vai de novo com a mensagem, e os anexos dos dois", async () => {
      congelador.podeCongelar = false;
      motor.eventos = [];
      const orquestrador = await novo();
      const primeiro = await servico.enviarMensagem(orquestrador.id, "crie c.txt", [
        { nome: "antes.png", tipoDeMidia: "image/png", conteudo: new Uint8Array([1]) },
      ]);
      await servico.pausar(orquestrador.id);
      await primeiro.conclusao;

      await servico.enviarMensagem(orquestrador.id, "use a cor azul", [
        { nome: "depois.png", tipoDeMidia: "image/png", conteudo: new Uint8Array([2]) },
      ]);

      const continuacao = motor.pedidos.at(-1);
      expect(continuacao?.texto).toBe("crie c.txt\n\nMensagem do usuário ao continuar:\nuse a cor azul");
      expect(continuacao?.anexos.map((anexo) => anexo.nome)).toEqual(["antes.png", "depois.png"]);
      expect(orquestrador.pausa).toBeNull();
    });
  });

  it("cancelar congelado descongela e cancela; cancelar em retomada só tira a pausa", async () => {
    const { orquestrador, primeiro } = await trabalhando();
    await servico.pausar(orquestrador.id);

    await servico.cancelar(orquestrador.id);
    await primeiro.conclusao;

    expect(congelador.chamadas).toEqual(["congelar", "descongelar"]);
    expect(orquestrador.ultimoTurno?.situacao).toBe("cancelado");
    expect(orquestrador.pausa).toBeNull();
    expect(repositorio.eventos.find((evento) => evento.tipo === "orquestrador_continuado")).toMatchObject({ cancelado: true });

    congelador.podeCongelar = false;
    const segundo = await servico.enviarMensagem(orquestrador.id, "outro");
    await servico.pausar(orquestrador.id);
    await segundo.conclusao;
    await servico.cancelar(orquestrador.id);

    expect(orquestrador.ultimoTurno?.situacao).toBe("pausado");
    expect(orquestrador.situacao).toBe("ocioso");
  });

  it("fechar o app com o turno congelado: descongela, encerra e grava a pausa em retomada", async () => {
    const { orquestrador, primeiro } = await trabalhando();
    await servico.pausar(orquestrador.id);

    execucoes.cancelarTodas();
    await primeiro.conclusao;

    expect(congelador.chamadas).toEqual(["congelar", "descongelar"]);
    expect(orquestrador.ultimoTurno?.situacao).toBe("pausado");
    expect(orquestrador.pausa).toMatchObject({ modo: "retomada" });
  });

  it("ao subir, o turno que ficou congelado vira pausado (retomada), não interrompido", async () => {
    const { orquestrador } = await trabalhando();
    await servico.pausar(orquestrador.id);
    repositorio.orquestradores.set(orquestrador.id, Orquestrador.reconstituir(orquestrador.paraDados()));

    expect(await servico.interromperTurnosPendentes()).toBe(1);

    const reaberto = repositorio.buscarPorId(orquestrador.id);
    expect(reaberto?.ultimoTurno?.situacao).toBe("pausado");
    expect(reaberto?.pausa).toMatchObject({ modo: "retomada" });
    expect(tipos()).not.toContain("turno_interrompido");
  });
});

describe("ServicoDeOrquestracao, a pausa e a vigia do turno", () => {
  it("a vigia fica parada durante o congelamento e recomeça do zero ao continuar", async () => {
    const relogio = new RelogioFalso();
    const motor = new MotorRoteirizado();
    motor.roteiro = ["rodando"];
    const congelador = new CongeladorFalso();
    const repositorio = new RepositorioEmMemoria();
    const preferencias = new PreferenciasEmMemoria();
    let ids = 0;
    const servico = new ServicoDeOrquestracao({
      repositorio,
      motor,
      execucoes: new ControleDeExecucoesEmMemoria(congelador),
      publicador: { publicar: () => undefined, sinalizar: () => undefined },
      anexos: new ArmazemEmMemoria(),
      worktrees: new GerenciadorDeWorktreesFalso(),
      pastaDeArtefatos: (orquestradorId) => `/dados/artefatos/entrada/orquestradores/${orquestradorId}`,
      preferencias,
      gerarId: () => `id${++ids}`,
      agora: relogio.agora,
      diagnosticador: new DiagnosticadorParado(),
      agendador: relogio,
    });
    const orquestrador = await servico.criarOrquestrador({
      nome: "Painel",
      pastaDeTrabalho: PastaDeTrabalho.dentroDe(path.resolve("/projetos"), "painel"),
      configuracao,
    });
    const turno = await servico.enviarMensagem(orquestrador.id, "faça");
    await esvaziar();
    await relogio.avancar(MINUTO);

    await servico.pausar(orquestrador.id);
    await relogio.avancar(30 * MINUTO);
    expect(orquestrador.turnoEmAndamento?.id).toBe(turno.turnoId);

    await servico.continuar(orquestrador.id);
    // O silêncio conta de novo a partir do continuar: sem isso, 4 min já passariam dos 5 de antes.
    await relogio.avancar(4 * MINUTO);
    expect(orquestrador.turnoEmAndamento?.id).toBe(turno.turnoId);

    await relogio.avancar(2 * MINUTO);
    await turno.conclusao;
    expect(orquestrador.paraDados().turnos[0]?.situacao).toBe("falhou");
  });
});
