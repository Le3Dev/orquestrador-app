import { beforeEach, describe, expect, it } from "vitest";

import { ControleDeExecucoesEmMemoria } from "../infraestrutura/execucoes/ControleDeExecucoesEmMemoria";
import type { ArmazemDeAnexos } from "../orquestracao/ArmazemDeAnexos";
import type { JanelaDaCota } from "../orquestracao/EventoDeOrquestracao";
import type { Motor } from "../orquestracao/Motor";
import { ConversaDoChat } from "./ConversaDoChat";
import type { EventoDoChat, EventoDoChatRegistrado } from "./EventoDoChat";
import type { EventoDoMotorDeChat, MotorDeChat, PerguntaAoMotorDeChat, ResultadoDaResposta } from "./MotorDeChat";
import { PreferenciasDoChat } from "./PreferenciasDoChat";
import type { ConversaDoChatArquivada, RepositorioDoChat } from "./RepositorioDoChat";
import { ServicoDeChat } from "./ServicoDeChat";

const uso = { duracaoMs: 1, tokensDeEntrada: 1, tokensDeSaida: 1, modeloUsado: null };

class RepositorioEmMemoria implements RepositorioDoChat {
  atual = ConversaDoChat.nova("sessao-1");
  prefs = PreferenciasDoChat.padrao();
  eventos: EventoDoChatRegistrado[] = [];
  conversa(): ConversaDoChat {
    return this.atual;
  }
  async salvar(conversa: ConversaDoChat): Promise<void> {
    this.atual = conversa;
  }
  preferencias(): PreferenciasDoChat {
    return this.prefs;
  }
  async salvarPreferencias(preferencias: PreferenciasDoChat): Promise<void> {
    this.prefs = preferencias;
  }
  anexarEvento(evento: EventoDoChat): EventoDoChatRegistrado {
    const registrado = { ...evento, sequencia: this.eventos.length + 1, em: "agora" };
    this.eventos.push(registrado);
    return registrado;
  }
  arquivarConversa(conversa: ConversaDoChat, evento: EventoDoChat): ConversaDoChatArquivada {
    this.atual = conversa;
    return { registrado: this.anexarEvento(evento), gravacao: Promise.resolve() };
  }
  lerEventos(depois: number): readonly EventoDoChatRegistrado[] {
    return this.eventos.filter((evento) => evento.sequencia > depois);
  }
  ultimaSequencia(): number {
    return this.eventos.length;
  }
  ultimaCota(): JanelaDaCota[] | null {
    return null;
  }
}

/** Responde na hora: emite os eventos dados e conclui com o texto. */
class MotorQueResponde implements MotorDeChat {
  readonly perguntas: PerguntaAoMotorDeChat[] = [];
  eventos: (pergunta: PerguntaAoMotorDeChat) => EventoDoMotorDeChat[] = () => [];

  async responder(pergunta: PerguntaAoMotorDeChat, aoObservar: (evento: EventoDoMotorDeChat) => void): Promise<ResultadoDaResposta> {
    this.perguntas.push(pergunta);
    for (const evento of this.eventos(pergunta)) {
      aoObservar(evento);
    }
    return { sucesso: true, resposta: `resposta ${this.perguntas.length} do ${pergunta.motor}`, uso, autorizacaoPendente: null, avisos: [] };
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

describe("ServicoDeChat em qualquer motor", () => {
  let repositorio: RepositorioEmMemoria;
  let motor: MotorQueResponde;
  let padrao: Motor;
  let servico: ServicoDeChat;
  let dependencias: ConstructorParameters<typeof ServicoDeChat>[0];
  let ids: number;

  beforeEach(() => {
    repositorio = new RepositorioEmMemoria();
    motor = new MotorQueResponde();
    padrao = "claude-code";
    ids = 0;
    dependencias = {
      repositorio,
      motor,
      motorPadrao: async () => padrao,
      projetos: { listarProjetos: async () => [], listarOrquestradores: async () => [] },
      subagentes: { listarSubagentesProntos: async () => [] },
      anexos: armazem,
      publicador: { publicar: () => undefined, sinalizar: () => undefined },
      execucoes: new ControleDeExecucoesEmMemoria({ congelar: () => false, descongelar: () => false }),
      pastaDaSessao: "/dados/chat/sessao",
      pastaDosProjetos: "/projetos",
      pastaDeArtefatos: "/dados/artefatos/entrada/chat",
      gerarId: () => `id${++ids}`,
      agora: () => new Date("2026-11-30T12:00:00Z"),
      podePausar: false,
    };
    servico = new ServicoDeChat(dependencias);
  });

  async function perguntar(texto: string): Promise<PerguntaAoMotorDeChat> {
    const { conclusao } = await servico.perguntar({ texto });
    await conclusao;
    const enviada = motor.perguntas.at(-1);
    if (enviada === undefined) {
      throw new Error("O motor não recebeu a pergunta.");
    }
    return enviada;
  }

  it("no Automático, pergunta ao motor padrão efetivo com o modelo do CLI, sem artefatos online nem a ferramenta Agent", async () => {
    padrao = "codex";
    repositorio.prefs = PreferenciasDoChat.padrao().com({ modelo: "opus", permitirArtefatosOnline: true });

    const enviada = await perguntar("oi");

    expect(enviada).toMatchObject({ motor: "codex", modelo: "padrao", sessaoDoMotor: null, permitirArtefatosOnline: false });
    expect(enviada.historico).toEqual({ trocas: [], vistasPelaSessao: 0 });
    expect(enviada.instrucoes).not.toContain("ferramenta Agent");
    expect(enviada.mensagem).not.toContain("ferramenta Agent");
    expect(enviada.mensagem).not.toContain("claude.ai");
  });

  it("no Automático com o Claude Code, vale o modelo do Claude e as regras de sempre", async () => {
    repositorio.prefs = PreferenciasDoChat.padrao().com({ modelo: "opus", permitirArtefatosOnline: true });

    const enviada = await perguntar("oi");

    expect(enviada).toMatchObject({ motor: "claude-code", modelo: "opus", permitirArtefatosOnline: true, sessaoDoMotor: null });
    expect(enviada.instrucoes).toContain("ferramenta Agent");
  });

  it("o motor escolhido vence o padrão, e a sessão que ele abre é retomada na pergunta seguinte", async () => {
    padrao = "codex";
    repositorio.prefs = PreferenciasDoChat.padrao().com({ motor: "antigravity", modelo: "antigravity-2.5-pro" });
    motor.eventos = () => [{ tipo: "sessao_aberta", sessaoDoMotor: "sessao-do-antigravity" }];

    const primeira = await perguntar("um");
    const segunda = await perguntar("dois");

    expect(primeira).toMatchObject({ motor: "antigravity", modelo: "antigravity-2.5-pro", sessaoDoMotor: null });
    expect(segunda).toMatchObject({ motor: "antigravity", sessaoDoMotor: "sessao-do-antigravity" });
    expect(segunda.historico).toEqual({ trocas: [{ pergunta: "um", resposta: "resposta 1 do antigravity" }], vistasPelaSessao: 1 });
    // A sessão do Claude Code (a `sessaoId`) continua sem existir.
    expect(repositorio.conversa().sessaoIniciada).toBe(false);
    expect(repositorio.conversa().paraDados().sessoesDosMotores).toEqual({ antigravity: { sessao: "sessao-do-antigravity", trocasVistas: 2 } });
  });

  it("trocando de motor no meio da conversa, cada um recebe as trocas que não viu", async () => {
    motor.eventos = (pergunta) => [
      pergunta.motor === "claude-code" ? { tipo: "sessao_aberta" } : { tipo: "sessao_aberta", sessaoDoMotor: "thread-1" },
    ];

    await perguntar("no claude");
    repositorio.prefs = repositorio.prefs.com({ motor: "codex" });
    const noCodex = await perguntar("no codex");
    repositorio.prefs = repositorio.prefs.com({ motor: "claude-code" });
    const deVolta = await perguntar("de volta");

    expect(noCodex).toMatchObject({ motor: "codex", sessaoDoMotor: null });
    expect(noCodex.historico).toEqual({ trocas: [{ pergunta: "no claude", resposta: "resposta 1 do claude-code" }], vistasPelaSessao: 0 });
    expect(deVolta).toMatchObject({ motor: "claude-code", sessaoIniciada: true, sessaoDoMotor: "sessao-1" });
    expect(deVolta.historico.trocas).toHaveLength(2);
    expect(deVolta.historico.vistasPelaSessao).toBe(1);
  });

  it("um comando de barra da lista vai cru ao Claude Code, e o histórico que a sessão não viu fica para a próxima pergunta", async () => {
    const lista = ["cost", "usage", "context", "compact"].map((nome) => ({ nome, descricao: "", grupo: "motor", acao: "turno", disponivel: true }) as const);
    servico = new ServicoDeChat({ ...dependencias, comandos: { listar: async () => lista.map((comando) => ({ ...comando })) } });
    motor.eventos = (pergunta) => [
      pergunta.motor === "claude-code" ? { tipo: "sessao_aberta" } : { tipo: "sessao_aberta", sessaoDoMotor: "thread-1" },
    ];

    // O caso do usuário: uma troca no Codex que a sessão do Claude não viu, e então /cost no Claude.
    repositorio.prefs = repositorio.prefs.com({ motor: "codex" });
    await perguntar("no codex");
    repositorio.prefs = repositorio.prefs.com({ motor: "claude-code" });
    const custo = await perguntar("/cost");
    const contexto = await perguntar("/context");
    const depois = await perguntar("e agora?");

    expect(custo).toMatchObject({ motor: "claude-code", mensagem: "/cost", historico: { trocas: [], vistasPelaSessao: 0 } });
    expect(contexto).toMatchObject({ mensagem: "/context", sessaoIniciada: true, historico: { trocas: [], vistasPelaSessao: 0 } });
    // A troca do Codex (e as dos comandos) continuam não vistas: vão no histórico da pergunta comum.
    expect(depois.mensagem).toContain("<contexto-do-app>");
    expect(depois.historico.trocas.map((troca) => troca.pergunta)).toEqual(["no codex", "/cost", "/context"]);
    expect(depois.historico.vistasPelaSessao).toBe(0);

    // Texto que só começa com barra, um comando fora da lista e o /clear não vão crus.
    for (const texto of ["/Users/pedro explica", "/config", "/clear"]) {
      expect((await perguntar(texto)).mensagem).not.toBe(texto);
    }
  });

  it("limpar a conversa esquece as sessões dos motores", async () => {
    repositorio.prefs = PreferenciasDoChat.padrao().com({ motor: "codex" });
    motor.eventos = () => [{ tipo: "sessao_aberta", sessaoDoMotor: "thread-1" }];
    await perguntar("um");

    await servico.limpar();
    const depois = await perguntar("dois");

    expect(depois).toMatchObject({ motor: "codex", sessaoDoMotor: null, historico: { trocas: [], vistasPelaSessao: 0 } });
  });

  it("diz os motores de agora: o do Automático, o do chat e o das chamadas curtas (sem o do chat instalado, o padrão)", async () => {
    padrao = "copilot";
    expect(await servico.motores()).toEqual({ automatico: "copilot", chat: "copilot", chamadasCurtas: "copilot" });

    repositorio.prefs = PreferenciasDoChat.padrao().com({ motor: "codex" });
    expect(await servico.motores()).toEqual({ automatico: "copilot", chat: "codex", chamadasCurtas: "codex" });

    servico = new ServicoDeChat({ ...dependencias, motorInstalado: async (motor) => motor !== "codex" });
    expect(await servico.motores()).toEqual({ automatico: "copilot", chat: "codex", chamadasCurtas: "copilot" });
  });

  it("uma falha ao consultar o motor padrão vale o Claude Code", async () => {
    servico = new ServicoDeChat({
      ...dependencias,
      motorPadrao: async () => {
        throw new Error("catálogo fora do ar");
      },
    });

    expect(await perguntar("oi")).toMatchObject({ motor: "claude-code", modelo: "sonnet" });
  });
});
