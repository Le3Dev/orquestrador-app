import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { ControleDeExecucoesEmMemoria } from "../infraestrutura/execucoes/ControleDeExecucoesEmMemoria";
import { ArmazemDeAnexos } from "./ArmazemDeAnexos";
import { EstadoDoBloco } from "./BlocoDeConfiguracaoIncremental";
import { ComandoDoPrompt, listaDoClaude, listaDoCodex, MOTIVO_SEM_COMANDOS, MOTIVO_SKILL_NO_PLANEJAMENTO } from "./ComandosDoMotor";
import { DadosDaConfiguracao } from "./ConfiguracaoDoOrquestrador";
import { EventoDeOrquestracao, EventoDoMotor, EventoRegistrado } from "./EventoDeOrquestracao";
import { MARCADOR_DE_PLANO } from "./InstrucoesDoOrquestrador";
import { MotorDeAgentes, PedidoDeTurno, ResultadoDoTurno } from "./MotorDeAgentes";
import { Orquestrador } from "./Orquestrador";
import { PastaDeTrabalho } from "./PastaDeTrabalho";
import { ExecutorDePerguntaDeLado, PedidoDaPerguntaDeLado, ResultadoDaPerguntaDeLado } from "./PerguntaDeLado";
import { PreferenciasGlobais } from "./PreferenciasGlobais";
import { ConversaArquivada, RepositorioDeOrquestradores } from "./RepositorioDeOrquestradores";
import { ErroDeComando, FonteDeComandos, MAXIMO_DE_BTW_SIMULTANEOS, ServicoDeComandos } from "./ServicoDeComandos";
import { ServicoDeOrquestracao } from "./ServicoDeOrquestracao";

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
  arquivarConversa(orquestrador: Orquestrador, evento: EventoDeOrquestracao): ConversaArquivada {
    return { registrado: this.anexarEvento(orquestrador.id, evento), gravacao: Promise.resolve() };
  }
  lerEventos(): readonly EventoRegistrado[] {
    return this.eventos;
  }
}

/** Motor que responde na hora; `segurar` deixa o próximo turno em andamento até `soltar`. */
class MotorFalso implements MotorDeAgentes {
  pedidos: PedidoDeTurno[] = [];
  eventos: EventoDoMotor[] = [{ tipo: "sessao_iniciada" }];
  resultado: ResultadoDoTurno = { sucesso: true, resposta: "feito", uso: { duracaoMs: 1, tokensDeEntrada: 1, tokensDeSaida: 1, subagentesLancados: 0 } };
  /** O que o motor "envia" do bloco (como faria o Claude Code num pedido normal). */
  blocoEnviado: EstadoDoBloco | null = null;
  private segurando: (() => void) | null = null;
  segurar = false;

  async executarTurno(pedido: PedidoDeTurno, aoObservar: (evento: EventoDoMotor) => void): Promise<ResultadoDoTurno> {
    this.pedidos.push(pedido);
    this.eventos.forEach(aoObservar);
    if (this.segurar) {
      await new Promise<void>((resolver) => {
        this.segurando = resolver;
      });
    }
    if ((pedido.comando ?? null) === null && this.blocoEnviado !== null) {
      pedido.aoEnviarBloco?.(this.blocoEnviado);
    }
    return this.resultado;
  }

  soltar(): void {
    this.segurar = false;
    this.segurando?.();
  }
}

const armazem: ArmazemDeAnexos = {
  guardar: async () => undefined,
  caminhoDe: (id, arquivo) => `/anexos/${id}/${arquivo}`,
  caminhoDoTextoDe: () => null,
  pastaDe: (id) => `/anexos/${id}`,
  remover: async () => undefined,
  removerTodos: async () => undefined,
};

const configuracao: DadosDaConfiguracao = {
  modeloDoOrquestrador: "opus",
  modeloDosSubagentes: "haiku",
  quantidadeDeSubagentes: { modo: "fixa", limite: 2 },
  nivelDePermissao: "edicao",
};

class PerguntaFalsa implements ExecutorDePerguntaDeLado {
  pedidos: PedidoDaPerguntaDeLado[] = [];
  parciais: string[] = ["A ", "A resposta"];
  resultado: ResultadoDaPerguntaDeLado = { sucesso: true, texto: "A resposta." };
  private liberar: (() => void) | null = null;
  segurar = false;

  async perguntar(pedido: PedidoDaPerguntaDeLado, aoParcial: (acumulado: string) => void): Promise<ResultadoDaPerguntaDeLado> {
    this.pedidos.push(pedido);
    for (const parcial of this.parciais) {
      aoParcial(parcial);
    }
    if (this.segurar) {
      await new Promise<void>((resolver) => {
        this.liberar = resolver;
      });
    }
    return this.resultado;
  }

  soltar(): void {
    this.liberar?.();
  }
}

describe("ServicoDeComandos", () => {
  let repositorio: RepositorioEmMemoria;
  let motor: MotorFalso;
  let orquestracao: ServicoDeOrquestracao;
  let comandos: ServicoDeComandos;
  let pergunta: PerguntaFalsa;
  let avisos: { orquestradorId: string; nome: string; dados: unknown }[];
  let fonte: FonteDeComandos & { consultas: Parameters<FonteDeComandos["listar"]>[0][] };
  let ids: number;

  beforeEach(() => {
    repositorio = new RepositorioEmMemoria();
    motor = new MotorFalso();
    pergunta = new PerguntaFalsa();
    avisos = [];
    ids = 0;
    const preferencias = PreferenciasGlobais.vazias();
    orquestracao = new ServicoDeOrquestracao({
      repositorio,
      motor,
      execucoes: new ControleDeExecucoesEmMemoria(),
      publicador: { publicar: () => undefined, sinalizar: () => undefined },
      anexos: armazem,
      worktrees: { preparar: async (_id, pasta) => ({ cwd: pasta, worktree: null }), concluir: async () => false },
      pastaDeArtefatos: (id) => `/artefatos/${id}`,
      preferencias: { atuais: () => preferencias, salvar: async () => undefined },
      gerarId: () => `id${++ids}`,
      agora: () => new Date("2026-12-18T12:00:00Z"),
    });
    fonte = {
      consultas: [],
      async listar(consulta): Promise<ComandoDoPrompt[]> {
        this.consultas.push(consulta);
        return consulta.motor === "codex"
          ? listaDoCodex([])
          : listaDoClaude({
              init: null,
              descobertos: [{ nome: "deploy", descricao: "Sobe para homolog", tipo: "comando" }],
              modo: consulta.modo,
              nivelDePermissao: consulta.nivelDePermissao,
            });
      },
    };
    comandos = new ServicoDeComandos({
      repositorio,
      orquestracao,
      fonte,
      perguntaDeLado: { "claude-code": pergunta, codex: pergunta },
      avisos: { avisar: (orquestradorId, nome, dados) => avisos.push({ orquestradorId, nome, dados }) },
      gerarId: () => `btw${++ids}`,
      intervaloDosParciaisMs: 0,
    });
  });

  async function criar(motorDoOrquestrador: string = "claude-code"): Promise<Orquestrador> {
    return orquestracao.criarOrquestrador({
      nome: "Painel",
      pastaDeTrabalho: PastaDeTrabalho.dentroDe(path.resolve("/projetos"), "painel"),
      configuracao: { ...configuracao, motorDoOrquestrador: motorDoOrquestrador } as DadosDaConfiguracao,
    });
  }

  async function conversar(orquestrador: Orquestrador, texto = "oi"): Promise<void> {
    const { conclusao } = await orquestracao.enviarMensagem(orquestrador.id, texto);
    await conclusao;
  }

  describe("listar", () => {
    it("pede a lista à fonte com o motor, a pasta, o modo e o nível", async () => {
      const orquestrador = await criar();
      const lista = await comandos.listar(orquestrador.id, "planejamento");

      expect(lista.motor).toBe("claude-code");
      expect(lista.comandos.some((comando) => comando.nome === "compact")).toBe(true);
      expect(fonte.consultas[0]).toMatchObject({ orquestradorId: orquestrador.id, motor: "claude-code", modo: "planejamento", nivelDePermissao: "edicao" });
    });

    it("motor sem comandos de barra: lista vazia com o motivo, sem consultar a fonte", async () => {
      const orquestrador = await criar("antigravity");
      expect(await comandos.listar(orquestrador.id)).toEqual({ motor: "antigravity", comandos: [], motivo: MOTIVO_SEM_COMANDOS, codigoDoMotivo: "sem-comandos" });
      expect(fonte.consultas).toHaveLength(0);
    });
  });

  describe("executar", () => {
    it("manda o comando cru num turno marcado, sem o estado do bloco nem as instruções", async () => {
      const orquestrador = await criar();
      motor.blocoEnviado = { chave: "k", hash: "h", linhas: ["- Modelo: opus"], pedidos: 1 };
      await conversar(orquestrador);
      const blocoAntes = orquestrador.blocoDaSessao;

      const enviada = await comandos.executar(orquestrador.id, "  /compact foco no plano ");
      await enviada.conclusao;

      const pedido = motor.pedidos.at(-1);
      expect(pedido?.texto).toBe("/compact foco no plano");
      expect(pedido?.comando).toEqual({ nome: "compact", argumento: "foco no plano", acao: "turno", grupo: "motor" });
      expect(pedido?.revogarInstrucoesAnteriores).toBe(false);
      expect(repositorio.eventos.find((evento) => evento.tipo === "turno_iniciado" && evento.turnoId === enviada.turnoId)).toMatchObject({
        comando: "compact",
        texto: "/compact foco no plano",
      });
      expect(orquestrador.ultimoTurno?.comando).toBe("compact");
      // O próximo pedido normal recebe o mesmo bloco que receberia sem o comando.
      expect(orquestrador.blocoDaSessao).toEqual(blocoAntes);
      await conversar(orquestrador, "segue");
      expect(motor.pedidos.at(-1)?.blocoDaSessao).toEqual(blocoAntes);
      expect(motor.pedidos.at(-1)?.comando ?? null).toBeNull();
    });

    it("a resposta do comando vai como veio, sem virar Plano", async () => {
      const orquestrador = await criar();
      motor.resultado = { ...motor.resultado, resposta: `## Context Usage\n${MARCADOR_DE_PLANO}` } as ResultadoDoTurno;
      await (await comandos.executar(orquestrador.id, "/context")).conclusao;
      expect(orquestrador.ultimoTurno?.resposta).toBe(`## Context Usage\n${MARCADOR_DE_PLANO}`);
      expect(orquestrador.ultimoTurno?.planoPendente).toBe(false);
    });

    it("recusa com 400 os do app, o btw, os bloqueados e os desconhecidos", async () => {
      const orquestrador = await criar();
      const casos: [string, string][] = [
        ["/clear", "comando_do_app"],
        ["/btw oi", "comando_do_btw"],
        ["/config theme=dark", "comando_bloqueado"],
        ["/nao-existe", "comando_desconhecido"],
        ["/btw", "argumento_obrigatorio"],
        ["texto comum", "nao_e_comando"],
      ];
      for (const [texto, codigo] of casos) {
        await expect(comandos.executar(orquestrador.id, texto)).rejects.toMatchObject({ codigo, status: 400 });
      }
      expect(motor.pedidos).toHaveLength(0);
    });

    it("recusa com 400 e o motivo um comando personalizado no planejamento", async () => {
      const orquestrador = await criar();
      await expect(comandos.executar(orquestrador.id, "/deploy", "planejamento")).rejects.toMatchObject({
        codigo: "comando_bloqueado",
        status: 400,
        motivo: MOTIVO_SKILL_NO_PLANEJAMENTO,
      });
      expect(motor.pedidos).toHaveLength(0);
    });

    it("com o Orquestrador ocupado, recusa (409) e não enfileira", async () => {
      const orquestrador = await criar();
      motor.segurar = true;
      const emAndamento = await orquestracao.enviarMensagem(orquestrador.id, "trabalhe");

      await expect(comandos.executar(orquestrador.id, "/context")).rejects.toMatchObject({ motivo: "turno_em_andamento" });
      expect(orquestrador.fila).toHaveLength(0);
      motor.soltar();
      await emAndamento.conclusao;
    });

    it("um comando que falhou não é retomado", async () => {
      const orquestrador = await criar();
      motor.resultado = { sucesso: false, motivo: "rede caiu", uso: null, causa: "rede" };
      await (await comandos.executar(orquestrador.id, "/compact")).conclusao;
      expect(orquestrador.ultimoTurno?.situacao).toBe("falhou");
      expect(orquestrador.retomadaPendente).toBeNull();
    });

    it.each([
      ["claude-code", "turno"],
      ["codex", "protocolo"],
    ] as const)("sem argumento, o /compact vai (%s)", async (motorDoOrquestrador, acao) => {
      const orquestrador = await criar(motorDoOrquestrador);
      await (await comandos.executar(orquestrador.id, "/compact")).conclusao;
      expect(motor.pedidos.at(-1)?.comando).toEqual({ nome: "compact", argumento: "", acao, grupo: "motor" });
    });

    it("no Codex, os do protocolo vão como protocolo", async () => {
      const orquestrador = await criar("codex");
      await (await comandos.executar(orquestrador.id, "/review só o backend")).conclusao;
      expect(motor.pedidos.at(-1)?.comando).toEqual({ nome: "review", argumento: "só o backend", acao: "protocolo", grupo: "motor" });
    });

    it("turnos de comando não entram no contexto da troca de motor", async () => {
      const orquestrador = await criar();
      await (await comandos.executar(orquestrador.id, "/context")).conclusao;
      expect(orquestrador.contextoDaTroca("codex")).toBeNull();
    });
  });

  describe("segurança: vinculados nunca executam comando", () => {
    it("a mensagem de um vinculado que começa com / segue como pedido normal (embrulhado pelo motor)", async () => {
      const orquestrador = await criar();
      await orquestracao.receberDeVinculado(orquestrador.id, "/config theme=dark", { orquestradorId: "outro", nome: "Outro", saltos: 1 });
      await vi.waitFor(() => expect(motor.pedidos).toHaveLength(1));

      expect(motor.pedidos[0]?.texto).toBe("/config theme=dark");
      expect(motor.pedidos[0]?.comando ?? null).toBeNull();
    });
  });

  describe("perguntarDeLado (/btw)", () => {
    it("sem conversa começada, recusa com 409", async () => {
      const orquestrador = await criar();
      expect(() => comandos.perguntarDeLado(orquestrador.id, "o que falta?")).toThrow(ErroDeComando);
      expect(() => comandos.perguntarDeLado(orquestrador.id, "o que falta?")).toThrow(expect.objectContaining({ status: 409, codigo: "btw_sem_conversa" }));
    });

    it("motor sem /btw: 400", async () => {
      const orquestrador = await criar("antigravity");
      expect(() => comandos.perguntarDeLado(orquestrador.id, "oi")).toThrow(expect.objectContaining({ status: 400, codigo: "btw_indisponivel" }));
    });

    it("manda a sessão atual e avisa os parciais e o fim, sem tocar no histórico nem na sessão", async () => {
      const orquestrador = await criar();
      await conversar(orquestrador);
      const eventosAntes = repositorio.eventos.length;
      const sessaoAntes = orquestrador.sessaoDoMotor("claude-code");
      const turnosAntes = orquestrador.totalDeTurnos;

      const { btwId, conclusao } = comandos.perguntarDeLado(orquestrador.id, "  o que falta?  ");
      await conclusao;

      expect(pergunta.pedidos[0]).toMatchObject({
        orquestradorId: orquestrador.id,
        btwId,
        motor: "claude-code",
        sessaoId: sessaoAntes.id,
        pergunta: "o que falta?",
        pastaDeConfiguracaoDoClaude: null,
      });
      expect(avisos.map((aviso) => [aviso.nome, (aviso.dados as { tipo: string }).tipo])).toEqual([
        ["btw", "btw_parcial"],
        ["btw", "btw_parcial"],
        ["btw", "btw_concluido"],
      ]);
      expect(avisos.at(-1)?.dados).toEqual({ tipo: "btw_concluido", btwId, texto: "A resposta." });
      expect(repositorio.eventos).toHaveLength(eventosAntes);
      expect(orquestrador.sessaoDoMotor("claude-code")).toEqual(sessaoAntes);
      expect(orquestrador.totalDeTurnos).toBe(turnosAntes);
    });

    it("roda com o Orquestrador trabalhando e avisa a falha", async () => {
      const orquestrador = await criar();
      await conversar(orquestrador);
      motor.segurar = true;
      const emAndamento = await orquestracao.enviarMensagem(orquestrador.id, "trabalhe");
      pergunta.resultado = { sucesso: false, motivo: "sem rede" };

      const { btwId, conclusao } = comandos.perguntarDeLado(orquestrador.id, "e aí?");
      await conclusao;

      expect(avisos.at(-1)?.dados).toEqual({ tipo: "btw_falhou", btwId, motivo: "sem rede" });
      motor.soltar();
      await emAndamento.conclusao;
    });

    it(`no máximo ${MAXIMO_DE_BTW_SIMULTANEOS} ao mesmo tempo por Orquestrador`, async () => {
      const orquestrador = await criar();
      await conversar(orquestrador);
      pergunta.segurar = true;
      const primeiras = Array.from({ length: MAXIMO_DE_BTW_SIMULTANEOS }, () => comandos.perguntarDeLado(orquestrador.id, "?"));

      expect(() => comandos.perguntarDeLado(orquestrador.id, "?")).toThrow(expect.objectContaining({ codigo: "btw_em_excesso", status: 409 }));
      pergunta.segurar = false;
      pergunta.soltar();
      await Promise.race(primeiras.map((primeira) => primeira.conclusao));
    });

    it("no Codex, usa a thread que o motor criou", async () => {
      const orquestrador = await criar("codex");
      motor.eventos = [{ tipo: "sessao_iniciada", sessaoDoMotor: "thread-1" }];
      await conversar(orquestrador);

      await comandos.perguntarDeLado(orquestrador.id, "?").conclusao;
      expect(pergunta.pedidos[0]).toMatchObject({ motor: "codex", sessaoId: "thread-1" });
    });
  });
});
