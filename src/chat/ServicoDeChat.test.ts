import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { ControleDeExecucoesEmMemoria } from "../infraestrutura/execucoes/ControleDeExecucoesEmMemoria";
import { Anexo } from "../orquestracao/Anexo";
import { ArmazemDeAnexos } from "../orquestracao/ArmazemDeAnexos";
import { JanelaDaCota } from "../orquestracao/EventoDeOrquestracao";
import { ConversaDoChat } from "./ConversaDoChat";
import { EventoDoChat, EventoDoChatRegistrado, SinalDoChat } from "./EventoDoChat";
import {
  EventoDoMotorDeChat,
  MotorDeChat,
  PerguntaAoMotorDeChat,
  PreparoDoMotorDeChat,
  ResultadoDaResposta,
  UsoDaResposta,
} from "./MotorDeChat";
import { PreferenciasDoChat } from "./PreferenciasDoChat";
import { ConversaDoChatArquivada, RepositorioDoChat } from "./RepositorioDoChat";
import { DependenciasDoServicoDeChat, ID_DO_CHAT, ServicoDeChat } from "./ServicoDeChat";
import { SubagenteDoChat } from "./SubagentesDoChat";

const raiz = path.resolve("/projetos");
const uso: UsoDaResposta = { duracaoMs: 5, tokensDeEntrada: 30_000, tokensDeSaida: 50, modeloUsado: "claude-opus" };

function sucesso(
  resposta: string,
  extras: Partial<Extract<ResultadoDaResposta, { sucesso: true }>> = {},
): ResultadoDaResposta {
  return { sucesso: true, resposta, uso, autorizacaoPendente: null, avisos: [], ...extras };
}

class RepositorioDoChatEmMemoria implements RepositorioDoChat {
  atual = ConversaDoChat.nova("sessao-1");
  prefs = PreferenciasDoChat.padrao();
  eventos: EventoDoChatRegistrado[] = [];
  arquivadas = 0;
  salvamentos = 0;

  conversa(): ConversaDoChat {
    return this.atual;
  }
  async salvar(conversa: ConversaDoChat): Promise<void> {
    this.atual = conversa;
    this.salvamentos += 1;
  }
  preferencias(): PreferenciasDoChat {
    return this.prefs;
  }
  async salvarPreferencias(preferencias: PreferenciasDoChat): Promise<void> {
    this.prefs = preferencias;
  }
  anexarEvento(evento: EventoDoChat): EventoDoChatRegistrado {
    const registrado = { ...evento, sequencia: this.ultimaSequencia() + 1, em: "agora" };
    this.eventos.push(registrado);
    return registrado;
  }
  arquivarConversa(conversa: ConversaDoChat, evento: EventoDoChat): ConversaDoChatArquivada {
    this.atual = conversa;
    this.arquivadas += 1;
    const registrado = { ...evento, sequencia: this.ultimaSequencia() + 1, em: "agora" };
    this.eventos = [registrado];
    return { registrado, gravacao: Promise.resolve() };
  }
  lerEventos(depois: number): readonly EventoDoChatRegistrado[] {
    return this.eventos.filter((evento) => evento.sequencia > depois);
  }
  ultimaSequencia(): number {
    return this.eventos.at(-1)?.sequencia ?? 0;
  }
  ultimaCota(): JanelaDaCota[] | null {
    for (const evento of [...this.eventos].reverse()) {
      if (evento.tipo === "uso_da_cota") {
        return evento.janelas;
      }
    }
    return null;
  }
}

/** Motor controlado pelo teste: emite eventos e termina quando mandado. */
class MotorFalso implements MotorDeChat {
  readonly perguntas: PerguntaAoMotorDeChat[] = [];
  private observar: ((evento: EventoDoMotorDeChat) => void) | null = null;
  private terminar: ((resultado: ResultadoDaResposta) => void) | null = null;

  responder(
    pergunta: PerguntaAoMotorDeChat,
    aoObservar: (evento: EventoDoMotorDeChat) => void,
    sinal: AbortSignal,
  ): Promise<ResultadoDaResposta> {
    this.perguntas.push(pergunta);
    this.observar = aoObservar;
    return new Promise((resolver) => {
      this.terminar = resolver;
      sinal.addEventListener("abort", () => resolver({ sucesso: false, motivo: "cancelado", uso: null }));
    });
  }

  emitir(evento: EventoDoMotorDeChat): void {
    this.observar?.(evento);
  }

  concluir(resultado: ResultadoDaResposta): void {
    this.terminar?.(resultado);
  }

  readonly preparos: PreparoDoMotorDeChat[] = [];
  liberacoes = 0;
  falhaDoPreparo: string | null = null;

  async preparar(preparo: PreparoDoMotorDeChat): Promise<void> {
    if (this.falhaDoPreparo !== null) {
      throw new Error(this.falhaDoPreparo);
    }
    this.preparos.push(preparo);
  }

  async liberar(): Promise<void> {
    this.liberacoes += 1;
  }
}

class ArmazemFalso implements ArmazemDeAnexos {
  readonly guardados: string[] = [];
  async guardar(id: string, anexo: Anexo): Promise<void> {
    this.guardados.push(`${id}/${anexo.arquivo}`);
  }
  caminhoDe(id: string, arquivo: string): string {
    return path.join("/dados/anexos", id, arquivo);
  }
  /** Os arquivos cujo texto foi "extraído": o armazém falso só aponta um `.txt` para eles. */
  readonly comTextoExtraido = new Set<string>();
  caminhoDoTextoDe(id: string, arquivo: string): string | null {
    return this.comTextoExtraido.has(arquivo) ? `${path.join("/dados/anexos", id, arquivo)}.txt` : null;
  }
  pastaDe(id: string): string {
    return path.join("/dados/anexos", id);
  }
  async remover(): Promise<void> {}
  async removerTodos(): Promise<void> {}
}

/**
 * Congelador do teste: finge congelar o processo do chat quando há um "vivo"
 * e, como o RegistroDeProcessos, guarda o dono congelado até descongelar.
 */
class CongeladorFalso {
  processoVivo = true;
  readonly congelados = new Set<string>();
  readonly chamadas: string[] = [];
  congelar(id: string): boolean {
    this.chamadas.push(`congelar:${id}`);
    if (!this.processoVivo) {
      return false;
    }
    this.congelados.add(id);
    return true;
  }
  descongelar(id: string): boolean {
    this.chamadas.push(`descongelar:${id}`);
    return this.congelados.delete(id);
  }
}

describe("ServicoDeChat", () => {
  let congelador: CongeladorFalso;
  let dependencias: DependenciasDoServicoDeChat;
  let repositorio: RepositorioDoChatEmMemoria;
  let motor: MotorFalso;
  let armazem: ArmazemFalso;
  let publicados: EventoDoChatRegistrado[];
  let sinais: SinalDoChat[];
  let servico: ServicoDeChat;
  let ids: number;
  let listarSubagentes: () => Promise<SubagenteDoChat[]>;

  beforeEach(() => {
    repositorio = new RepositorioDoChatEmMemoria();
    motor = new MotorFalso();
    armazem = new ArmazemFalso();
    publicados = [];
    sinais = [];
    ids = 0;
    listarSubagentes = async () => [{ nome: "revisor", descricao: "Revisa o diff procurando bugs", modelo: "herdar" }];
    congelador = new CongeladorFalso();
    dependencias = {
      repositorio,
      motor,
      projetos: {
        listarProjetos: async () => [{ nome: "painel-app", caminho: path.join(raiz, "painel-app") }],
        listarOrquestradores: async () => [
          {
            id: "o1",
            nome: "Painel",
            pasta: path.join(raiz, "painel-app"),
            situacao: "trabalhando",
            pedidoAtual: "rodar os testes",
            turnoIniciadoEm: new Date("2026-11-04T11:55:00Z"),
            tamanhoDaFila: 1,
            planoPendente: false,
            branch: "orquestrador/abc",
            alteracoesSemCommit: null,
          },
        ],
      },
      subagentes: { listarSubagentesProntos: () => listarSubagentes() },
      anexos: armazem,
      publicador: { publicar: (evento) => publicados.push(evento), sinalizar: (sinal) => sinais.push(sinal) },
      execucoes: new ControleDeExecucoesEmMemoria(congelador),
      pastaDaSessao: "/dados/chat/sessao",
      pastaDosProjetos: raiz,
      pastaDeArtefatos: "/dados/artefatos/entrada/chat",
      gerarId: () => `id${++ids}`,
      agora: () => new Date("2026-11-04T12:00:00Z"),
      podePausar: true,
    };
    servico = new ServicoDeChat(dependencias);
  });

  async function aguardarMotor(quantas = 1): Promise<void> {
    await expect.poll(() => motor.perguntas.length).toBe(quantas);
  }

  it("fluxo completo: pergunta, trechos ao vivo, ação extraída e resposta gravada", async () => {
    const { mensagemId, conclusao } = await servico.perguntar({ texto: "Abra o painel" });
    await aguardarMotor();

    const enviada = motor.perguntas[0];
    expect(enviada).toMatchObject({
      sessaoId: "sessao-1",
      sessaoIniciada: false,
      instrucoes: expect.stringContaining("Orquestrador de agentes"),
      pastaDaSessao: "/dados/chat/sessao",
      pastaDosProjetos: raiz,
      pastaDeArtefatos: "/dados/artefatos/entrada/chat",
      modelo: "sonnet",
      esforco: "medio",
      anexos: [],
      pastaDosAnexos: null,
    });
    expect(enviada?.mensagem).toMatch(/^<contexto-do-app>[\s\S]*- painel-app[\s\S]*Abra o painel$/);
    expect(enviada?.mensagem).toContain("grave UM arquivo autocontido na pasta /dados/artefatos/entrada/chat");
    expect(enviada?.mensagem).toContain(
      `- Painel → ${path.join(raiz, "painel-app")} (trabalhando há 5 min em "rodar os testes", 1 na fila, branch orquestrador/abc)`,
    );

    motor.emitir({ tipo: "trecho_da_resposta", texto: "Vou " });
    motor.emitir({ tipo: "ferramenta_do_chat", ferramenta: "WebSearch", detalhe: "node lts" });
    motor.emitir({ tipo: "trecho_da_resposta", texto: "abrir." });
    expect(servico.estado()).toMatchObject({ situacao: "respondendo" });
    expect(servico.estado().mensagens[1]?.texto).toBe("Vou abrir.");
    expect(repositorio.conversa().sessaoIniciada).toBe(true);

    motor.concluir(
      sucesso('Vou abrir.\n```acao-do-app\n{"tipo":"abrir_orquestrador","projeto":"painel-app","pedido":null}\n```'),
    );
    await conclusao;

    expect(sinais).toEqual([
      { tipo: "trecho", mensagemId, texto: "Vou " },
      { tipo: "atividade", mensagemId, ferramenta: "WebSearch", detalhe: "node lts" },
      { tipo: "trecho", mensagemId, texto: "abrir." },
    ]);
    expect(publicados.map((evento) => evento.tipo)).toEqual(["pergunta_enviada", "resposta_concluida"]);
    expect(publicados[1]).toMatchObject({
      mensagemId,
      texto: "Vou abrir.",
      acoes: [
        {
          tipo: "abrir_orquestrador",
          projeto: "painel-app",
          pasta: path.join(raiz, "painel-app"),
          pedido: null,
          novo: false,
          orquestrador: null,
          nome: null,
        },
      ],
      avisos: [],
      uso,
    });
    const estado = servico.estado();
    expect(estado.situacao).toBe("ocioso");
    expect(estado.mensagens[1]).toMatchObject({ situacao: "concluida", texto: "Vou abrir." });
    expect(estado.ultimaSequencia).toBe(2);
  });

  it("valida o orquestrador indicado na ação contra os orquestradores da pasta", async () => {
    const { conclusao } = await servico.perguntar({ texto: "Commite no painel" });
    await aguardarMotor();
    motor.concluir(
      sucesso(
        [
          "Entra na fila do Painel.",
          "```acao-do-app",
          '{"tipo":"abrir_orquestrador","projeto":"painel-app","orquestrador":"painel","pedido":"commitar"}',
          "```",
          "```acao-do-app",
          '{"tipo":"abrir_orquestrador","projeto":"painel-app","orquestrador":"Inventado","pedido":"outro"}',
          "```",
        ].join("\n"),
      ),
    );
    await conclusao;

    expect(publicados.at(-1)).toMatchObject({
      tipo: "resposta_concluida",
      acoes: [
        { pedido: "commitar", orquestrador: "Painel" },
        { pedido: "outro", orquestrador: null },
      ],
      avisos: [],
    });
  });

  it("leva os subagentes prontos ao contexto, sem o prompt, e extrai as ações de criar e editar", async () => {
    const { conclusao } = await servico.perguntar({ texto: "Crie um documentador e troque o modelo do revisor" });
    await aguardarMotor();

    const enviada = motor.perguntas[0]?.mensagem ?? "";
    expect(enviada).toContain("Subagentes prontos (nome · modelo: quando usar):\n- revisor · herdar: Revisa o diff procurando bugs");
    expect(enviada).toContain('"tipo":"criar_subagente"');

    motor.concluir(
      sucesso(
        [
          "Dois cartões:",
          "```acao-do-app",
          '{"tipo":"criar_subagente","nome":"documentador","descricao":"Atualiza o README","prompt":"Documente o que mudou."}',
          "```",
          "```acao-do-app",
          '{"tipo":"editar_subagente","nome":"revisor","modelo":"opus"}',
          "```",
        ].join("\n"),
      ),
    );
    await conclusao;

    expect(publicados.at(-1)).toMatchObject({
      tipo: "resposta_concluida",
      texto: "Dois cartões:",
      acoes: [
        { tipo: "criar_subagente", nome: "documentador", descricao: "Atualiza o README", prompt: "Documente o que mudou.", modelo: "herdar" },
        { tipo: "editar_subagente", nome: "revisor", descricao: null, prompt: null, modelo: "opus" },
      ],
      avisos: [],
    });
    expect(servico.estado().mensagens[1]?.acoes).toHaveLength(2);
  });

  it("sem a lista de subagentes, o chat responde e o contexto diz nenhum", async () => {
    listarSubagentes = async () => {
      throw new Error("preferências ilegíveis");
    };
    const { conclusao } = await servico.perguntar({ texto: "oi" });
    await aguardarMotor();

    expect(motor.perguntas[0]?.mensagem).toContain("Subagentes prontos (nome · modelo: quando usar):\n- (nenhum)");
    motor.concluir(sucesso("olá"));
    await conclusao;
    expect(publicados.at(-1)).toMatchObject({ tipo: "resposta_concluida", texto: "olá" });
  });

  it("a segunda pergunta retoma a sessão", async () => {
    const primeira = await servico.perguntar({ texto: "oi" });
    await aguardarMotor();
    motor.concluir(sucesso("olá"));
    await primeira.conclusao;

    await servico.perguntar({ texto: "e aí" });
    await aguardarMotor(2);
    expect(motor.perguntas[1]).toMatchObject({ sessaoId: "sessao-1", sessaoIniciada: true });
  });

  it("a origem da pergunta vai para a mensagem do usuário e para o evento pergunta_enviada", async () => {
    await servico.perguntar({ texto: "Qual o prazo?", origem: "escuta" });
    await aguardarMotor();

    expect(publicados[0]).toMatchObject({ tipo: "pergunta_enviada", mensagemDoUsuario: { origem: "escuta" } });
    expect(servico.estado().mensagens[0]?.origem).toBe("escuta");
    expect(servico.estado().mensagens[1]).not.toHaveProperty("origem");
    // O texto que vai ao Claude é o mesmo de uma pergunta digitada.
    expect(motor.perguntas[0]?.mensagem).toMatch(/Qual o prazo\?$/);
  });

  it("pergunta sem origem não ganha o campo", async () => {
    await servico.perguntar({ texto: "oi" });

    expect(servico.estado().mensagens[0]).not.toHaveProperty("origem");
  });

  it("pergunta da escuta no Claude Code responde com o Haiku e o esforço baixo", async () => {
    await servico.alterarPreferencias({ modelo: "opus", esforco: "maximo" });
    await servico.perguntar({ texto: "Qual o prazo?", origem: "escuta" });
    await aguardarMotor();

    expect(motor.perguntas[0]).toMatchObject({ modelo: "haiku", esforco: "baixo" });
    expect(servico.estado().preferencias).toMatchObject({ modelo: "opus", esforco: "maximo" });
  });

  it("pergunta da escuta em outro motor mantém o modelo das preferências e usa o esforço baixo", async () => {
    await servico.alterarPreferencias({ motor: "codex", modelo: "gpt-5", esforco: "alto" });
    await servico.perguntar({ texto: "Qual o prazo?", origem: "escuta" });
    await aguardarMotor();

    expect(motor.perguntas[0]).toMatchObject({ motor: "codex", modelo: "gpt-5", esforco: "baixo" });
    expect(servico.estado().preferencias).toMatchObject({ esforco: "alto" });
  });

  it("só a pergunta da escuta pede o processo pronto", async () => {
    const digitada = await servico.perguntar({ texto: "oi" });
    await aguardarMotor();
    motor.concluir(sucesso("olá"));
    await digitada.conclusao;
    await servico.perguntar({ texto: "Qual o prazo?", origem: "escuta" });
    await aguardarMotor(2);

    expect(motor.perguntas[0]?.usarProcessoPronto).toBeUndefined();
    expect(motor.perguntas[1]?.usarProcessoPronto).toBe(true);
  });

  describe("processo pronto da escuta", () => {
    it("prepararRespostaDaEscuta passa ao motor a sessão, o modelo e o esforço da resposta da escuta", async () => {
      await servico.alterarPreferencias({ modelo: "opus", esforco: "maximo" });
      motor.liberacoes = 0;
      await servico.prepararRespostaDaEscuta();

      expect(motor.preparos).toHaveLength(1);
      expect(motor.preparos[0]).toMatchObject({
        motor: "claude-code",
        sessaoId: "sessao-1",
        sessaoIniciada: false,
        modelo: "haiku",
        esforco: "baixo",
        alteracoesAutorizadas: false,
        permitirArtefatosOnline: false,
        pastaDaSessao: "/dados/chat/sessao",
      });
      expect(motor.preparos[0]).not.toHaveProperty("mensagem");
    });

    it("prepara o motor escolhido, com o modelo das preferências e o esforço baixo", async () => {
      await servico.alterarPreferencias({ motor: "codex", modelo: "gpt-5", esforco: "alto" });
      await servico.prepararRespostaDaEscuta();

      expect(motor.preparos[0]).toMatchObject({ motor: "codex", modelo: "gpt-5", esforco: "baixo" });
    });

    it("sem as operações opcionais no motor, preparar e liberar não fazem nada", async () => {
      const semProcessoPronto: MotorDeChat = { responder: motor.responder.bind(motor) };
      const outro = new ServicoDeChat({ ...dependencias, motor: semProcessoPronto });

      await expect(outro.prepararRespostaDaEscuta()).resolves.toBeUndefined();
      await expect(outro.liberarRespostaDaEscuta()).resolves.toBeUndefined();
    });

    it("falha do motor ao preparar vira motor_indisponivel com a mensagem", async () => {
      motor.falhaDoPreparo = "o CLI não está instalado";

      await expect(servico.prepararRespostaDaEscuta()).rejects.toMatchObject({
        motivo: "motor_indisponivel",
        message: expect.stringContaining("o CLI não está instalado"),
      });
    });

    it("chamadas repetidas e simultâneas chegam ao motor na ordem, sem erro", async () => {
      await Promise.all([
        servico.prepararRespostaDaEscuta(),
        servico.prepararRespostaDaEscuta(),
        servico.liberarRespostaDaEscuta(),
        servico.liberarRespostaDaEscuta(),
      ]);

      expect(motor.preparos).toHaveLength(2);
      expect(motor.liberacoes).toBe(2);
    });

    it("liberar não rejeita quando o motor falha ao encerrar", async () => {
      motor.liberar = async () => {
        throw new Error("travou");
      };
      const aviso = vi.spyOn(console, "warn").mockImplementation(() => undefined);

      await expect(servico.liberarRespostaDaEscuta()).resolves.toBeUndefined();
      aviso.mockRestore();
    });

    it("trocar de motor, de modelo ou de esforço libera o processo; repetir a mesma preferência não", async () => {
      await servico.alterarPreferencias({ motor: "codex" });
      expect(motor.liberacoes).toBe(1);
      await servico.alterarPreferencias({ modelo: "gpt-5" });
      expect(motor.liberacoes).toBe(2);
      await servico.alterarPreferencias({ esforco: "alto" });
      expect(motor.liberacoes).toBe(3);
      await servico.alterarPreferencias({ esforco: "alto" });
      expect(motor.liberacoes).toBe(3);
    });

    it("conversa nova ('/clear') libera o processo; limpar o que já está vazio não", async () => {
      await servico.limpar();
      expect(motor.liberacoes).toBe(0);

      const { conclusao } = await servico.perguntar({ texto: "oi" });
      await aguardarMotor();
      motor.concluir(sucesso("olá"));
      await conclusao;
      await servico.limpar();

      expect(motor.liberacoes).toBe(1);
    });

    it("mudar a autorização de alterações libera o processo", async () => {
      await servico.alterarAutorizacao(true);
      expect(motor.liberacoes).toBe(1);
      await servico.alterarAutorizacao(true);
      expect(motor.liberacoes).toBe(1);
    });
  });

  it("pergunta digitada mantém o modelo e o esforço das preferências", async () => {
    await servico.alterarPreferencias({ modelo: "opus", esforco: "maximo" });
    await servico.perguntar({ texto: "Qual o prazo?" });
    await aguardarMotor();

    expect(motor.perguntas[0]).toMatchObject({ modelo: "opus", esforco: "maximo" });
  });

  it("recusa outra pergunta durante a resposta", async () => {
    await servico.perguntar({ texto: "oi" });
    await expect(servico.perguntar({ texto: "de novo" })).rejects.toThrow("Já há uma resposta em andamento.");
  });

  it("cancelar interrompe o motor e registra a resposta como cancelada", async () => {
    const { mensagemId, conclusao } = await servico.perguntar({ texto: "oi" });
    await aguardarMotor();
    motor.emitir({ tipo: "trecho_da_resposta", texto: "começo" });

    await servico.cancelar();
    await conclusao;

    expect(publicados.at(-1)).toMatchObject({ tipo: "resposta_cancelada", mensagemId });
    expect(servico.estado().mensagens[1]).toMatchObject({ situacao: "cancelada", texto: "começo" });
    expect(servico.estado().situacao).toBe("ocioso");
  });

  it("cancelar após só a abertura da sessão deixa a sessão como iniciada", async () => {
    const { conclusao } = await servico.perguntar({ texto: "oi" });
    await aguardarMotor();
    motor.emitir({ tipo: "sessao_aberta" });

    await servico.cancelar();
    await conclusao;
    await servico.perguntar({ texto: "de novo" });
    await aguardarMotor(2);

    expect(motor.perguntas[1]).toMatchObject({ sessaoId: "sessao-1", sessaoIniciada: true });
  });

  it("cancelar sem resposta em andamento é recusado", async () => {
    await expect(servico.cancelar()).rejects.toMatchObject({ motivo: "sem_resposta_em_andamento" });
  });

  describe("pausar e continuar a resposta", () => {
    it("pausar congela o processo, marca a resposta e mantém a conversa em andamento", async () => {
      const { mensagemId } = await servico.perguntar({ texto: "oi" });
      await aguardarMotor();

      await expect(servico.pausar()).resolves.toEqual({ pausada: true });

      expect(congelador.congelados.has(ID_DO_CHAT)).toBe(true);
      expect(publicados.at(-1)).toMatchObject({
        tipo: "resposta_pausada",
        mensagemId,
        desde: "2026-11-04T12:00:00.000Z",
      });
      const estado = servico.estado();
      expect(estado.situacao).toBe("respondendo");
      expect(estado.mensagens[1]).toMatchObject({ situacao: "respondendo", pausadaDesde: "2026-11-04T12:00:00.000Z" });
      await expect(servico.perguntar({ texto: "outra" })).rejects.toMatchObject({ motivo: "em_andamento" });
    });

    it("continuar descongela e a resposta segue até concluir", async () => {
      const { mensagemId, conclusao } = await servico.perguntar({ texto: "oi" });
      await aguardarMotor();
      await servico.pausar();

      await expect(servico.continuar()).resolves.toEqual({ continuada: true });

      expect(congelador.congelados.size).toBe(0);
      expect(publicados.at(-1)).toMatchObject({ tipo: "resposta_continuada", mensagemId });
      expect(servico.estado().mensagens[1]).not.toHaveProperty("pausadaDesde");
      motor.concluir(sucesso("pronto"));
      await conclusao;
      expect(servico.estado().mensagens[1]).toMatchObject({ situacao: "concluida", texto: "pronto" });
    });

    it("cancelar com a resposta pausada descongela e encerra como cancelada", async () => {
      const { mensagemId, conclusao } = await servico.perguntar({ texto: "oi" });
      await aguardarMotor();
      await servico.pausar();

      await servico.cancelar();
      await conclusao;

      expect(congelador.congelados.size).toBe(0);
      expect(publicados.at(-1)).toMatchObject({ tipo: "resposta_cancelada", mensagemId });
      expect(servico.estado().mensagens[1]).toMatchObject({ situacao: "cancelada" });
      expect(servico.estado().mensagens[1]).not.toHaveProperty("pausadaDesde");
      expect(servico.estado().situacao).toBe("ocioso");
    });

    it("descongela ao fim da resposta mesmo quando ela falha pausada", async () => {
      const { conclusao } = await servico.perguntar({ texto: "oi" });
      await aguardarMotor();
      await servico.pausar();

      // O processo congelado morreu por fora: o motor devolve falha sem passar pelo continuar.
      motor.concluir({ sucesso: false, motivo: "O processo terminou.", uso: null });
      await conclusao;

      expect(congelador.congelados.size).toBe(0);
      expect(servico.estado().mensagens[1]).toMatchObject({ situacao: "falhou" });
      expect(servico.estado().mensagens[1]).not.toHaveProperty("pausadaDesde");
      // A próxima pergunta nasce com o dono "chat" livre: nada a congelar de cara.
      await servico.perguntar({ texto: "de novo" });
      await aguardarMotor(2);
      expect(congelador.congelados.size).toBe(0);
    });

    it("descongela ao fim mesmo quando o motor lança erro", async () => {
      let derrubar: (erro: Error) => void = () => undefined;
      motor.responder = (pergunta) => {
        motor.perguntas.push(pergunta);
        return new Promise((_resolver, rejeitar) => {
          derrubar = rejeitar;
        });
      };
      const { conclusao } = await servico.perguntar({ texto: "oi" });
      await aguardarMotor();
      await servico.pausar();

      derrubar(new Error("motor caiu"));
      await conclusao;

      expect(congelador.congelados.size).toBe(0);
      expect(servico.estado().mensagens[1]).toMatchObject({ situacao: "falhou" });
    });

    it("pausar sem resposta em andamento é recusado", async () => {
      await expect(servico.pausar()).rejects.toMatchObject({ motivo: "sem_resposta_em_andamento" });
      expect(congelador.chamadas).toEqual([]);
    });

    it("pausar de novo uma resposta pausada é recusado sem congelar outra vez", async () => {
      await servico.perguntar({ texto: "oi" });
      await aguardarMotor();
      await servico.pausar();

      await expect(servico.pausar()).rejects.toMatchObject({ motivo: "ja_pausada" });
      expect(congelador.chamadas.filter((chamada) => chamada.startsWith("congelar"))).toHaveLength(1);
    });

    it("pausar sem processo para congelar é recusado e não marca a resposta", async () => {
      congelador.processoVivo = false;
      await servico.perguntar({ texto: "oi" });
      await aguardarMotor();

      await expect(servico.pausar()).rejects.toMatchObject({ motivo: "pausa_indisponivel" });
      expect(servico.estado().mensagens[1]).not.toHaveProperty("pausadaDesde");
      expect(publicados.some((evento) => evento.tipo === "resposta_pausada")).toBe(false);
    });

    it("no Windows (sem como congelar) o estado avisa e pausar é recusado sem tentar", async () => {
      servico = new ServicoDeChat({ ...dependencias, podePausar: false });
      await servico.perguntar({ texto: "oi" });
      await aguardarMotor();

      expect(servico.estado().podePausar).toBe(false);
      await expect(servico.pausar()).rejects.toMatchObject({ motivo: "pausa_indisponivel" });
      expect(congelador.chamadas.filter((chamada) => chamada.startsWith("congelar"))).toEqual([]);
    });

    it("continuar sem pausa é recusado", async () => {
      await expect(servico.continuar()).rejects.toMatchObject({ motivo: "sem_pausa" });
      await servico.perguntar({ texto: "oi" });
      await aguardarMotor();
      await expect(servico.continuar()).rejects.toMatchObject({ motivo: "sem_pausa" });
    });

    it("reinício com a resposta pausada a marca como interrompida", async () => {
      await servico.perguntar({ texto: "oi" });
      await aguardarMotor();
      await servico.pausar();

      await expect(servico.interromperRespostaPendente()).resolves.toBe(true);
      expect(servico.estado().mensagens[1]).toMatchObject({ situacao: "falhou", avisos: ["interrompida"] });
      expect(servico.estado().mensagens[1]).not.toHaveProperty("pausadaDesde");
    });
  });

  it("falha do motor vira resposta_falhou com o motivo", async () => {
    const { mensagemId, conclusao } = await servico.perguntar({ texto: "oi" });
    await aguardarMotor();
    motor.concluir({ sucesso: false, motivo: "Limite atingido.", uso: null });
    await conclusao;

    expect(publicados.at(-1)).toEqual(
      expect.objectContaining({ tipo: "resposta_falhou", mensagemId, motivo: "Limite atingido.", uso: null }),
    );
    expect(servico.estado().mensagens[1]?.avisos).toEqual(["Limite atingido."]);
  });

  it("uso da cota vira evento gravado e aparece no estado", async () => {
    const { conclusao } = await servico.perguntar({ texto: "oi" });
    await aguardarMotor();
    const janelas = [{ nome: "5 horas", utilizacao: 0.4, renovaEm: null, situacao: "allowed" }];
    motor.emitir({ tipo: "uso_da_cota", janelas });
    motor.concluir(sucesso("ok"));
    await conclusao;

    expect(publicados.map((evento) => evento.tipo)).toContain("uso_da_cota");
    expect(servico.estado().cota).toEqual(janelas);
  });

  it("guarda as imagens no armazém do chat e passa os caminhos ao motor", async () => {
    await servico.perguntar({
      texto: "",
      anexos: [{ nome: "print.png", tipoDeMidia: "image/png", conteudo: new Uint8Array([1, 2, 3]) }],
    });
    await aguardarMotor();

    expect(armazem.guardados).toEqual(["chat/id1.png"]);
    expect(motor.perguntas[0]).toMatchObject({
      anexos: [
        {
          caminho: path.join("/dados/anexos", "chat", "id1.png"),
          nome: "print.png",
          categoria: "imagem",
          tipoDeMidia: "image/png",
          tamanhoEmBytes: 3,
          caminhoDoTexto: null,
          legado: false,
        },
      ],
      pastaDosAnexos: path.join("/dados/anexos", "chat"),
    });
    expect(servico.estado().mensagens[0]?.anexos).toEqual([
      { arquivo: "id1.png", nome: "print.png", tipoDeMidia: "image/png", categoria: "imagem", tamanhoEmBytes: 3 },
    ]);
    // Sem texto na pergunta, o Claude é mandado olhar os anexos.
    expect(motor.perguntas[0]?.mensagem.endsWith("Veja os anexos.")).toBe(true);
  });

  it("aceita uma pergunta só com documento e cita o caminho na mensagem ao Claude", async () => {
    armazem.comTextoExtraido.add("id1.xlsx");
    await servico.perguntar({
      texto: "",
      anexos: [{ nome: "vendas.xlsx", tipoDeMidia: "", conteudo: new Uint8Array([1, 2, 3]) }],
    });
    await aguardarMotor();

    const caminho = path.join("/dados/anexos", "chat", "id1.xlsx");
    expect(armazem.guardados).toEqual(["chat/id1.xlsx"]);
    expect(motor.perguntas[0]).toMatchObject({
      anexos: [
        {
          caminho,
          nome: "vendas.xlsx",
          categoria: "documento",
          rotulo: "Excel",
          caminhoDoTexto: `${caminho}.txt`,
          legado: false,
        },
      ],
      pastaDosAnexos: path.join("/dados/anexos", "chat"),
    });
    expect(motor.perguntas[0]?.mensagem).toContain("Arquivos anexados a esta pergunta");
    expect(motor.perguntas[0]?.mensagem).toContain(`- vendas.xlsx (Excel, 3 B): ${caminho} — texto extraído: ${caminho}.txt`);
    expect(motor.perguntas[0]?.mensagem.endsWith("Veja os anexos.")).toBe(true);
    expect(servico.estado().mensagens[0]?.anexos).toEqual([
      {
        arquivo: "id1.xlsx",
        nome: "vendas.xlsx",
        tipoDeMidia: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        categoria: "documento",
        tamanhoEmBytes: 3,
      },
    ]);
  });

  it("recusa formato não suportado, com a mensagem do domínio", async () => {
    await expect(
      servico.perguntar({ texto: "oi", anexos: [{ nome: "a.bmp", tipoDeMidia: "image/bmp", conteudo: new Uint8Array([1]) }] }),
    ).rejects.toMatchObject({ motivo: "dados_invalidos", message: expect.stringContaining("PNG, JPEG, GIF ou WebP") });
    await expect(
      servico.perguntar({ texto: "oi", anexos: [{ nome: "a.exe", tipoDeMidia: "", conteudo: new Uint8Array([1]) }] }),
    ).rejects.toMatchObject({ motivo: "dados_invalidos", message: expect.stringContaining("não dá para anexar") });
    expect(publicados).toEqual([]);
  });

  it("recusa a 6ª imagem e mais de 10 anexos, com o erro do chat", async () => {
    const imagem = { nome: "a.png", tipoDeMidia: "image/png", conteudo: new Uint8Array([1]) };
    const documento = { nome: "a.pdf", tipoDeMidia: "application/pdf", conteudo: new Uint8Array([1]) };

    await expect(servico.perguntar({ texto: "oi", anexos: Array.from({ length: 6 }, () => imagem) })).rejects.toMatchObject({
      motivo: "dados_invalidos",
      message: "Anexe até 5 imagens por mensagem.",
    });
    await expect(servico.perguntar({ texto: "oi", anexos: Array.from({ length: 11 }, () => documento) })).rejects.toMatchObject({
      motivo: "dados_invalidos",
      message: "Anexe até 10 arquivos por mensagem.",
    });
    expect(armazem.guardados).toEqual([]);
  });

  it("limpar arquiva a conversa, troca a sessão e mantém as preferências", async () => {
    await servico.alterarPreferencias({ modelo: "fable" });
    await servico.alterarAutorizacao(true);
    const { conclusao } = await servico.perguntar({ texto: "oi" });
    await aguardarMotor();
    motor.concluir(sucesso("ok"));
    await conclusao;

    expect(await servico.limpar()).toEqual({ totalDeMensagens: 0 });

    expect(repositorio.arquivadas).toBe(1);
    expect(publicados.at(-1)).toMatchObject({ tipo: "conversa_limpa" });
    const estado = servico.estado();
    expect(estado.sessaoId).not.toBe("sessao-1");
    expect(estado.mensagens).toEqual([]);
    expect(estado.preferencias).toEqual({ motor: null, modelo: "fable", esforco: "medio", permitirArtefatosOnline: false });
    expect(estado.alteracoesAutorizadas).toBe(false);
  });

  it("limpar é recusado durante a resposta e não faz nada numa conversa vazia", async () => {
    expect(await servico.limpar()).toEqual({ totalDeMensagens: 0 });
    expect(repositorio.arquivadas).toBe(0);

    await servico.perguntar({ texto: "oi" });
    await expect(servico.limpar()).rejects.toMatchObject({ motivo: "em_andamento" });
  });

  it("alterarPreferencias publica o evento e vale para a próxima pergunta", async () => {
    expect(await servico.alterarPreferencias({ esforco: "maximo" })).toEqual({
      motor: null,
      modelo: "sonnet",
      esforco: "maximo",
      permitirArtefatosOnline: false,
    });
    expect(publicados.at(-1)).toMatchObject({ tipo: "preferencias_alteradas", preferencias: { esforco: "maximo" } });

    await servico.perguntar({ texto: "oi" });
    await aguardarMotor();
    expect(motor.perguntas[0]?.esforco).toBe("maximo");
  });

  it("a pergunta leva alteracoesAutorizadas ao motor e ao bloco de contexto", async () => {
    const { conclusao } = await servico.perguntar({ texto: "edite o README" });
    await aguardarMotor();

    expect(motor.perguntas[0]?.alteracoesAutorizadas).toBe(false);
    expect(motor.perguntas[0]?.mensagem).toContain("Alterações NÃO autorizadas ainda");
    motor.concluir(sucesso("ok"));
    await conclusao;
  });

  it("alterarAutorizacao publica e grava o evento; repetir não gera outro", async () => {
    expect(await servico.alterarAutorizacao(true)).toEqual({ autorizado: true });
    expect(await servico.alterarAutorizacao(true)).toEqual({ autorizado: true });
    expect(await servico.alterarAutorizacao(false)).toEqual({ autorizado: false });
    expect(await servico.alterarAutorizacao(false)).toEqual({ autorizado: false });

    expect(publicados.map((evento) => evento.tipo)).toEqual(["alteracoes_autorizadas", "autorizacao_revogada"]);
    expect(publicados.map((evento) => evento.sequencia)).toEqual([1, 2]);
    expect(repositorio.salvamentos).toBe(2);
    expect(servico.estado().alteracoesAutorizadas).toBe(false);
  });

  it("autorizar durante uma resposta não muda essa resposta e vale na próxima pergunta", async () => {
    const primeira = await servico.perguntar({ texto: "edite o README" });
    await aguardarMotor();
    expect(motor.perguntas[0]?.alteracoesAutorizadas).toBe(false);

    expect(await servico.alterarAutorizacao(true)).toEqual({ autorizado: true });
    expect(servico.estado()).toMatchObject({ situacao: "respondendo", alteracoesAutorizadas: true });
    motor.concluir(sucesso("Preciso da autorização.", { autorizacaoPendente: { acao: "editar", detalhe: "README.md" } }));
    await primeira.conclusao;

    await servico.perguntar({ texto: "pode editar" });
    await aguardarMotor(2);
    expect(motor.perguntas[1]?.alteracoesAutorizadas).toBe(true);
    expect(motor.perguntas[1]?.mensagem).toContain("Alterações AUTORIZADAS");
  });

  it("a autorização pendente e os avisos do motor vão para a resposta concluída", async () => {
    const { mensagemId, conclusao } = await servico.perguntar({ texto: "rode os testes" });
    await aguardarMotor();
    motor.concluir(
      sucesso("Preciso da autorização para rodar comandos.", {
        autorizacaoPendente: { acao: "rodar_comando", detalhe: "npm test" },
        avisos: ["Bloqueado pelas permissões do chat: Read · .env"],
      }),
    );
    await conclusao;

    expect(publicados.at(-1)).toMatchObject({
      tipo: "resposta_concluida",
      mensagemId,
      autorizacaoPendente: { acao: "rodar_comando", detalhe: "npm test" },
      avisos: ["Bloqueado pelas permissões do chat: Read · .env"],
    });
    expect(servico.estado().mensagens[1]).toMatchObject({
      autorizacaoPendente: { acao: "rodar_comando", detalhe: "npm test" },
      avisos: ["Bloqueado pelas permissões do chat: Read · .env"],
    });
  });

  it("a pergunta leva ao Claude a regra das perguntas com opções", async () => {
    await servico.perguntar({ texto: "oi" });
    await aguardarMotor();

    expect(motor.perguntas[0]?.mensagem).toContain("```pergunta-do-app\n");
    expect(motor.perguntas[0]?.instrucoes).toContain("pergunta-do-app");
  });

  it("tira do texto as perguntas com opções, junto com as ações, e as leva ao evento e à mensagem", async () => {
    const { mensagemId, conclusao } = await servico.perguntar({ texto: "Abra o painel" });
    await aguardarMotor();
    motor.concluir(
      sucesso(
        [
          "Antes, uma decisão.",
          "```acao-do-app",
          '{"tipo":"abrir_orquestrador","projeto":"painel-app","pedido":null}',
          "```",
          "```pergunta-do-app",
          '{"perguntas":[{"pergunta":"Qual banco usar?","opcoes":[{"rotulo":"Postgres","descricao":"já usado no projeto"},"SQLite"]}]}',
          "```",
          "```pergunta-do-app",
          "{quebrado",
          "```",
        ].join("\n"),
        { avisos: ["do motor"] },
      ),
    );
    await conclusao;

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
    expect(publicados.at(-1)).toMatchObject({
      tipo: "resposta_concluida",
      mensagemId,
      texto: "Antes, uma decisão.",
      acoes: [{ projeto: "painel-app" }],
      perguntas,
      avisos: ["do motor", "O Claude fez uma pergunta com opções em formato inválido; ela foi ignorada."],
    });
    expect(servico.estado().mensagens[1]).toMatchObject({ texto: "Antes, uma decisão.", perguntas });
  });

  it("tira do texto o bloco previa-do-app e o leva ao evento como previasParaFechar, sem gravar na mensagem", async () => {
    const { conclusao } = await servico.perguntar({ texto: "teste a API" });
    await aguardarMotor();
    motor.concluir(
      sucesso(
        ["A API na porta 3000 respondeu 200.", "```previa-do-app", '{"fechar":["http://127.0.0.1:5173/"]}', "```"].join("\n"),
      ),
    );
    await conclusao;

    expect(publicados.at(-1)).toMatchObject({
      tipo: "resposta_concluida",
      texto: "A API na porta 3000 respondeu 200.",
      previasParaFechar: ["http://localhost:5173"],
    });
    expect(JSON.stringify(servico.estado().mensagens)).not.toContain("previasParaFechar");
  });

  it("sem bloco previa-do-app, o evento não traz previasParaFechar; com bloco inválido, o turno não quebra", async () => {
    const { conclusao } = await servico.perguntar({ texto: "oi" });
    await aguardarMotor();
    motor.concluir(sucesso("olá\n```previa-do-app\n{quebrado\n```"));
    await conclusao;

    expect(publicados.at(-1)).toMatchObject({ tipo: "resposta_concluida", texto: "olá" });
    expect(publicados.at(-1)).not.toHaveProperty("previasParaFechar");
  });

  it("a pergunta leva a regra da prévia e as prévias abertas ao Claude, só quando houver", async () => {
    await servico.perguntar({ texto: "oi", previasAbertas: ["http://localhost:5173", "https://exemplo.com"] });
    await aguardarMotor();

    const mensagem = motor.perguntas[0]?.mensagem ?? "";
    expect(mensagem).toContain("Prévia ao vivo: o app abre uma prévia");
    expect(mensagem).toContain(
      "Prévias abertas no canvas agora: http://localhost:5173, https://exemplo.com. Feche com o bloco previa-do-app as que não forem mais necessárias.",
    );
    expect(motor.perguntas[0]?.instrucoes).toContain("Prévia ao vivo");
  });

  it("resposta sem bloco de perguntas conclui com perguntas vazias", async () => {
    const { conclusao } = await servico.perguntar({ texto: "oi" });
    await aguardarMotor();
    motor.concluir(sucesso("olá"));
    await conclusao;

    expect(publicados.at(-1)).toMatchObject({ tipo: "resposta_concluida", texto: "olá", perguntas: [] });
  });

  it("ao subir, marca como interrompida a resposta que ficou em andamento", async () => {
    repositorio.atual.perguntar({ mensagemDoUsuarioId: "u", mensagemDoClaudeId: "c", texto: "oi", anexos: [], agora: new Date() });

    expect(await servico.interromperRespostaPendente()).toBe(true);
    expect(publicados.at(-1)).toMatchObject({ tipo: "resposta_falhou", mensagemId: "c", motivo: "interrompida" });
    expect(await servico.interromperRespostaPendente()).toBe(false);
  });
});
