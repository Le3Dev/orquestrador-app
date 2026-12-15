import { Anexo } from "../orquestracao/Anexo";
import type { ArmazemDeAnexos } from "../orquestracao/ArmazemDeAnexos";
import type { ControleDeExecucoes } from "../orquestracao/ControleDeExecucoes";
import { ErroDeOrquestracao } from "../orquestracao/ErroDeOrquestracao";
import type { JanelaDaCota } from "../orquestracao/EventoDeOrquestracao";
import { Motor, MOTOR_PADRAO } from "../orquestracao/Motor";
import { separarPerguntasDoApp } from "../perguntas/PerguntaDoApp";
import { separarPreviasDoApp } from "../previas/PreviaDoApp";
import { ConversaDoChat, SituacaoDaConversa } from "./ConversaDoChat";
import { ErroDoChat } from "./ErroDoChat";
import type { EventoDoChat, EventoDoChatRegistrado, PublicadorDoChat } from "./EventoDoChat";
import { instrucoesDoChat, mensagemParaOChat, separarAcoesDoApp } from "./InstrucoesDoChat";
import type { DadosDaMensagemDoChat, ResolucaoDaAcao } from "./MensagemDoChat";
import type { AnexoDaPergunta, EventoDoMotorDeChat, MotorDeChat, ResultadoDaResposta } from "./MotorDeChat";
import { modeloDaRespostaDaEscuta, motorDaPergunta, motorDasChamadasCurtas, MotorEModelo } from "./MotorDoChat";
import type { OrigemDaPergunta } from "./OrigemDaPergunta";
import { AlteracoesDasPreferenciasDoChat, DadosDasPreferenciasDoChat, PreferenciasDoChat } from "./PreferenciasDoChat";
import { projetoDaPergunta, type OrquestradorExistente, type ProjetoDoChat, type ProjetosDoChat } from "./ProjetosDoChat";
import type { RepositorioDoChat } from "./RepositorioDoChat";
import type { SubagenteDoChat, SubagentesDoChat } from "./SubagentesDoChat";

/** Chave do chat no controle de execuções e no armazém de anexos. */
export const ID_DO_CHAT = "chat";

export interface DependenciasDoServicoDeChat {
  repositorio: RepositorioDoChat;
  /** Quem responde: um roteador que escolhe a implementação pelo `pergunta.motor`. */
  motor: MotorDeChat;
  /**
   * O motor padrão efetivo (`ServicoDoMotorPadrao.efetivo`), para o chat no
   * Automático; lido a cada pergunta. Sem ele, o Automático é o Claude Code.
   */
  motorPadrao?: () => Promise<Motor>;
  /** Se o CLI do motor está instalado (nulo sem como saber), para o motor das chamadas curtas em `motores`. */
  motorInstalado?: (motor: Motor) => Promise<boolean | null>;
  projetos: ProjetosDoChat;
  subagentes: SubagentesDoChat;
  anexos: ArmazemDeAnexos;
  publicador: PublicadorDoChat;
  execucoes: ControleDeExecucoes;
  /** Pasta onde o processo do Claude Code roda (`<PASTA_DADOS>/chat/sessao`). */
  pastaDaSessao: string;
  /** Raiz dos projetos: leitura sempre; edição e comandos só com a autorização do usuário. */
  pastaDosProjetos: string;
  /**
   * Pasta de entrada dos artefatos do chat, absoluta
   * (`<PASTA_DADOS>/artefatos/entrada/chat`): gravar nela não depende da
   * autorização do usuário.
   */
  pastaDeArtefatos: string;
  gerarId: () => string;
  agora: () => Date;
  /**
   * Se a resposta pode ser pausada (congelando o processo). Sem o campo, vale
   * fora do Windows: lá não há como congelar.
   */
  podePausar?: boolean;
}

/** Arquivo (imagem ou documento) como chega do usuário, antes de ser guardado. */
export interface AnexoRecebidoNoChat {
  nome: string;
  tipoDeMidia: string;
  conteudo: Uint8Array;
}

export interface PerguntaDoUsuario {
  texto: string;
  anexos?: readonly AnexoRecebidoNoChat[];
  /** De onde veio a pergunta, quando não foi digitada (ex.: "escuta"); vai junto na mensagem. */
  origem?: OrigemDaPergunta;
  /** Os endereços das prévias ao vivo abertas no canvas agora; vão só na mensagem deste turno ao Claude. */
  previasAbertas?: readonly string[];
}

export interface PerguntaEnviada {
  /** A mensagem de resposta do Claude: é a que recebe os trechos ao vivo. */
  mensagemId: string;
  /** Resolve quando a resposta termina (concluída, cancelada ou com falha). Nunca rejeita. */
  conclusao: Promise<void>;
}

/** Os motores do chat agora, para a tela dizer quem responde. */
export interface MotoresDoChat {
  /** O motor padrão efetivo: o que o Automático usa. */
  automatico: Motor;
  /** Quem responde a próxima pergunta: o escolhido ou o do Automático. */
  chat: Motor;
  /** Quem faz a melhoria de prompt e a escuta: o do chat, se instalado; senão o padrão efetivo. */
  chamadasCurtas: Motor;
}

export interface EstadoDoChat {
  sessaoId: string;
  situacao: SituacaoDaConversa;
  /** Se o chat pode editar arquivos e rodar comandos (vale a partir da próxima pergunta). */
  alteracoesAutorizadas: boolean;
  preferencias: DadosDasPreferenciasDoChat;
  mensagens: DadosDaMensagemDoChat[];
  ultimaSequencia: number;
  cota: JanelaDaCota[] | null;
  /** Se a tela oferece pausar a resposta: falso no Windows, onde não há como congelar o processo. */
  podePausar: boolean;
}

function descreverErro(erro: unknown): string {
  return erro instanceof Error ? erro.message : String(erro);
}

/**
 * Casos de uso do chat rápido: perguntar, cancelar, limpar a conversa,
 * trocar modelo e esforço e autorizar (ou não) alterações.
 *
 * Não guarda estado: a conversa vem do repositório e a resposta em execução
 * fica no `ControleDeExecucoes`.
 */
export class ServicoDeChat {
  /** Só ordena preparar/liberar do processo pronto; não guarda dados do chat. */
  private filaDoProcessoPronto: Promise<void> = Promise.resolve();

  constructor(private readonly dependencias: DependenciasDoServicoDeChat) {}

  estado(): EstadoDoChat {
    const { repositorio } = this.dependencias;
    const conversa = repositorio.conversa();
    return {
      sessaoId: conversa.sessaoId,
      situacao: conversa.situacao,
      alteracoesAutorizadas: conversa.alteracoesAutorizadas,
      preferencias: repositorio.preferencias().paraDados(),
      mensagens: conversa.mensagens,
      ultimaSequencia: repositorio.ultimaSequencia(),
      cota: repositorio.ultimaCota(),
      podePausar: this.podePausar,
    };
  }

  private get podePausar(): boolean {
    return this.dependencias.podePausar ?? process.platform !== "win32";
  }

  /** Lê a preferência e a situação dos motores agora (a consulta do catálogo é guardada por um tempo). */
  async motores(): Promise<MotoresDoChat> {
    const { repositorio, motorPadrao, motorInstalado } = this.dependencias;
    const preferencias = repositorio.preferencias();
    const padrao = motorPadrao ?? (async () => MOTOR_PADRAO);
    const [automatico, curtas] = await Promise.all([
      motorDaPergunta(PreferenciasDoChat.padrao(), padrao),
      motorDasChamadasCurtas(preferencias, { instalado: motorInstalado ?? (async () => null), motorPadrao: padrao }),
    ]);
    return { automatico: automatico.motor, chat: preferencias.motor ?? automatico.motor, chamadasCurtas: curtas.motor };
  }

  eventosDepoisDe(sequencia: number): readonly EventoDoChatRegistrado[] {
    return this.dependencias.repositorio.lerEventos(sequencia);
  }

  /**
   * Registra a pergunta e devolve assim que ela é aceita; a resposta segue em
   * segundo plano e é acompanhada pelos eventos.
   */
  async perguntar(pergunta: PerguntaDoUsuario): Promise<PerguntaEnviada> {
    const { repositorio, execucoes, anexos, gerarId, agora } = this.dependencias;
    const conversa = repositorio.conversa();
    const anexosRecebidos = pergunta.anexos ?? [];

    const anexosDaPergunta = anexosRecebidos.map((recebido) => this.validarAnexo(recebido, gerarId()));
    const anexosDaMensagem = anexosDaPergunta.map((anexo) => ({
      arquivo: anexo.arquivo,
      nome: anexo.nome,
      tipoDeMidia: anexo.tipoDeMidia,
      categoria: anexo.categoria,
      tamanhoEmBytes: anexo.tamanhoEmBytes,
    }));
    const mensagemId = gerarId();
    const inicio = conversa.perguntar({
      mensagemDoUsuarioId: gerarId(),
      mensagemDoClaudeId: mensagemId,
      texto: pergunta.texto,
      anexos: anexosDaMensagem,
      agora: agora(),
      ...(pergunta.origem === undefined ? {} : { origem: pergunta.origem }),
    });
    // Valem do começo ao fim desta resposta, mesmo que o usuário as troque no meio.
    const preferencias = repositorio.preferencias();
    const alteracoesAutorizadas = conversa.alteracoesAutorizadas;
    // O sinal nasce antes de qualquer espera: um cancelamento que chegue
    // enquanto a pergunta é gravada já encontra a execução registrada.
    const sinal = execucoes.iniciar(ID_DO_CHAT);
    this.publicar(inicio);

    try {
      for (const [indice, anexo] of anexosDaPergunta.entries()) {
        await anexos.guardar(ID_DO_CHAT, anexo, anexosRecebidos[indice]?.conteudo ?? new Uint8Array());
      }
      await repositorio.salvar(conversa);
    } catch (erro) {
      execucoes.descongelar(ID_DO_CHAT);
      execucoes.encerrar(ID_DO_CHAT);
      this.publicar(conversa.falhar(`Não foi possível gravar a pergunta: ${descreverErro(erro)}`, null));
      await repositorio.salvar(conversa).catch(() => undefined);
      throw erro;
    }

    const conclusao = this.responder(
      conversa,
      mensagemId,
      anexosDaPergunta,
      preferencias,
      alteracoesAutorizadas,
      sinal,
      pergunta.previasAbertas ?? [],
      pergunta.origem,
    ).finally(() => {
      // Sempre: um dono ainda congelado congelaria na hora o processo da próxima pergunta.
      execucoes.descongelar(ID_DO_CHAT);
      execucoes.encerrar(ID_DO_CHAT);
    });
    return { mensagemId, conclusao };
  }

  /**
   * Pausa a resposta em andamento congelando o processo do Claude Code
   * (SIGSTOP); numa pausa curta, continuar segue exatamente de onde parou.
   * Numa pausa longa (mais de ~2 min; no QA de 22/11, 90 s seguiu e 180 s não)
   * a conexão com a API cai e, ao continuar, o Claude Code refaz a chamada em
   * andamento: a resposta pode recomeçar do zero (a tela avisa). Sem processo
   * para congelar (ainda abrindo, já terminando, ou Windows), é recusado: não
   * há plano B.
   */
  async pausar(): Promise<{ pausada: true }> {
    const { repositorio, execucoes, agora } = this.dependencias;
    const conversa = repositorio.conversa();
    if (conversa.respostaEmAndamento === null) {
      throw new ErroDoChat("sem_resposta_em_andamento", "Não há resposta em andamento.");
    }
    conversa.conferirPausa();
    if (!this.podePausar || !execucoes.congelar(ID_DO_CHAT)) {
      throw new ErroDoChat("pausa_indisponivel", "Não dá para pausar a resposta agora.");
    }
    this.publicar(conversa.pausar(agora()));
    await repositorio.salvar(conversa);
    return { pausada: true };
  }

  /** Descongela o processo (SIGCONT) e a resposta segue de onde parou. */
  async continuar(): Promise<{ continuada: true }> {
    const { repositorio, execucoes } = this.dependencias;
    const conversa = repositorio.conversa();
    const evento = conversa.continuar();
    execucoes.descongelar(ID_DO_CHAT);
    this.publicar(evento);
    await repositorio.salvar(conversa);
    return { continuada: true };
  }

  /** Também com a resposta pausada: o controle descongela antes de pedir a parada. */
  async cancelar(): Promise<void> {
    const { repositorio, execucoes } = this.dependencias;
    const conversa = repositorio.conversa();
    if (conversa.respostaEmAndamento === null) {
      throw new ErroDoChat("sem_resposta_em_andamento", "Não há resposta em andamento.");
    }
    if (execucoes.cancelar(ID_DO_CHAT)) {
      // A resposta é encerrada por `responder`, quando o motor terminar de parar.
      return;
    }
    // Resposta marcada como em andamento sem processo por trás: só falta registrar.
    this.publicar(conversa.cancelar());
    await repositorio.salvar(conversa);
  }

  /**
   * Começa uma conversa nova ("/clear"): arquiva o histórico atual e faz a
   * próxima pergunta abrir outra sessão do Claude Code. As preferências ficam.
   */
  async limpar(): Promise<{ totalDeMensagens: number }> {
    const { repositorio, publicador, gerarId } = this.dependencias;
    const conversa = repositorio.conversa();
    if (conversa.respostaEmAndamento === null && conversa.totalDeMensagens === 0 && !conversa.sessaoIniciada) {
      return { totalDeMensagens: 0 };
    }

    // Sem espera entre limpar e arquivar: nenhum evento pode cair no meio.
    const evento = conversa.limpar(gerarId());
    const { registrado, gravacao } = repositorio.arquivarConversa(conversa, evento);
    publicador.publicar(registrado);
    await gravacao;
    // Outra sessão: o processo pronto da escuta é da conversa que acabou.
    await this.liberarRespostaDaEscuta();
    return { totalDeMensagens: conversa.totalDeMensagens };
  }

  /** Vale a partir da próxima pergunta e vira o padrão das seguintes. */
  async alterarPreferencias(alteracoes: AlteracoesDasPreferenciasDoChat): Promise<DadosDasPreferenciasDoChat> {
    const { repositorio } = this.dependencias;
    const anteriores = repositorio.preferencias().paraDados();
    const preferencias = repositorio.preferencias().com(alteracoes);
    await repositorio.salvarPreferencias(preferencias);
    this.publicar({ tipo: "preferencias_alteradas", preferencias: preferencias.paraDados() });
    // Motor, modelo, esforço ou artefatos online mudaram: o processo pronto (do motor anterior, se trocou) não vale mais.
    if (JSON.stringify(anteriores) !== JSON.stringify(preferencias.paraDados())) {
      await this.liberarRespostaDaEscuta();
    }
    return preferencias.paraDados();
  }

  /**
   * Escuta ligada: pede ao motor do chat que deixe um processo pronto para as
   * perguntas ouvidas (`origem: "escuta"`), com a sessão, o modelo e o esforço
   * da resposta da escuta. Repetir é seguro: o motor reaproveita o processo que
   * ainda vale. Motor sem a operação: não faz nada. Falha do motor: `ErroDoChat`
   * `motor_indisponivel` (as perguntas seguem pelo caminho normal).
   */
  async prepararRespostaDaEscuta(): Promise<void> {
    const { motor, repositorio, pastaDaSessao, pastaDosProjetos, pastaDeArtefatos } = this.dependencias;
    if (motor.preparar === undefined) {
      return;
    }
    const preparar = motor.preparar.bind(motor);
    const conversa = repositorio.conversa();
    const preferencias = repositorio.preferencias();
    await this.emFila(async () => {
      try {
        const { motor: motorDaResposta, modelo: modeloDasPreferencias } = await this.motorDaPergunta(preferencias);
        const { modelo, esforco } = modeloDaRespostaDaEscuta(preferencias, motorDaResposta, modeloDasPreferencias, "escuta");
        await preparar({
          motor: motorDaResposta,
          sessaoId: conversa.sessaoId,
          sessaoIniciada: conversa.sessaoIniciada,
          sessaoDoMotor: conversa.sessaoDoMotor(motorDaResposta),
          historico: conversa.historicoPara(motorDaResposta),
          instrucoes: instrucoesDoChat(motorDaResposta),
          pastaDaSessao,
          pastaDosProjetos,
          pastaDeArtefatos,
          modelo,
          esforco,
          permitirArtefatosOnline: preferencias.permitirArtefatosOnline && motorDaResposta === MOTOR_PADRAO,
          alteracoesAutorizadas: conversa.alteracoesAutorizadas,
        });
      } catch (erro) {
        throw new ErroDoChat("motor_indisponivel", `Não foi possível deixar o motor pronto para a escuta: ${descreverErro(erro)}`);
      }
    });
  }

  /**
   * Escuta desligada (ou algo que invalida o processo pronto: troca de
   * preferências, conversa nova, fechar o app): encerra o processo pronto.
   * Idempotente; uma falha ao encerrar só é registrada.
   */
  async liberarRespostaDaEscuta(): Promise<void> {
    const { motor } = this.dependencias;
    if (motor.liberar === undefined) {
      return;
    }
    const liberar = motor.liberar.bind(motor);
    await this.emFila(async () => {
      try {
        await liberar();
      } catch (erro) {
        console.warn("[chat] Não foi possível encerrar o processo pronto da escuta:", descreverErro(erro));
      }
    });
  }

  /** Prepara e libera nunca se sobrepõem: chamadas repetidas valem na ordem em que chegaram. */
  private emFila(operacao: () => Promise<void>): Promise<void> {
    const execucao = this.filaDoProcessoPronto.then(operacao, operacao);
    this.filaDoProcessoPronto = execucao.catch(() => undefined);
    return execucao;
  }

  /**
   * Autoriza (ou tira a autorização) o chat a editar arquivos e rodar
   * comandos. Vale a qualquer momento, inclusive durante uma resposta, e passa
   * a valer na próxima pergunta. Repetir o estado atual não gera evento.
   */
  async alterarAutorizacao(autorizado: boolean): Promise<{ autorizado: boolean }> {
    const { repositorio } = this.dependencias;
    const conversa = repositorio.conversa();
    const evento = autorizado ? conversa.autorizarAlteracoes() : conversa.revogarAlteracoes();
    if (evento !== null) {
      this.publicar(evento);
      await repositorio.salvar(conversa);
      // As permissões do processo pronto já não são as da conversa.
      await this.liberarRespostaDaEscuta();
    }
    return { autorizado: conversa.alteracoesAutorizadas };
  }

  /** Grava como o usuário resolveu um cartão de ação (criada/descartada), para valer depois de recarregar. */
  async resolverAcao(mensagemId: string, indice: number, resolucao: ResolucaoDaAcao): Promise<void> {
    const { repositorio } = this.dependencias;
    const conversa = repositorio.conversa();
    const evento = conversa.resolverAcao(mensagemId, indice, resolucao);
    if (evento !== null) {
      this.publicar(evento);
      await repositorio.salvar(conversa);
    }
  }

  /**
   * Ao subir o servidor, nenhuma resposta pode estar de fato rodando: o
   * processo morreu junto com o servidor anterior. Devolve se havia uma.
   */
  async interromperRespostaPendente(): Promise<boolean> {
    const { repositorio } = this.dependencias;
    const conversa = repositorio.conversa();
    const evento = conversa.interromperRespostaEmAndamento();
    if (evento === null) {
      return false;
    }
    this.publicar(evento);
    await repositorio.salvar(conversa);
    return true;
  }

  private async responder(
    conversa: ConversaDoChat,
    mensagemId: string,
    anexosDaPergunta: readonly Anexo[],
    preferencias: PreferenciasDoChat,
    alteracoesAutorizadas: boolean,
    sinal: AbortSignal,
    previasAbertas: readonly string[] = [],
    origem?: OrigemDaPergunta,
  ): Promise<void> {
    const { motor, repositorio, anexos, agora, pastaDaSessao, pastaDosProjetos, pastaDeArtefatos } = this.dependencias;
    const textoDaPergunta = conversa.perguntaEmAndamento?.texto ?? "";
    const anexosDoMotor: AnexoDaPergunta[] = anexosDaPergunta.map((anexo) => ({
      caminho: anexos.caminhoDe(ID_DO_CHAT, anexo.arquivo),
      nome: anexo.nome,
      categoria: anexo.categoria,
      tipoDeMidia: anexo.tipoDeMidia,
      rotulo: anexo.rotulo,
      tamanhoEmBytes: anexo.tamanhoEmBytes,
      caminhoDoTexto: anexos.caminhoDoTextoDe(ID_DO_CHAT, anexo.arquivo),
      legado: anexo.legado,
    }));

    let projetos: ProjetoDoChat[] = [];
    let orquestradores: OrquestradorExistente[] = [];
    let resultado: ResultadoDaResposta | null = null;
    let erro: unknown = null;

    try {
      const [{ motor: motorDaResposta, modelo: modeloDasPreferencias }, contexto] = await Promise.all([
        this.motorDaPergunta(preferencias),
        this.lerContexto(),
      ]);
      const { modelo, esforco } = modeloDaRespostaDaEscuta(preferencias, motorDaResposta, modeloDasPreferencias, origem);
      conversa.responderCom(motorDaResposta);
      projetos = contexto.projetos;
      orquestradores = contexto.orquestradores;
      // Os artefatos online (a ferramenta `Artifact`) são do Claude Code.
      const permitirArtefatosOnline = preferencias.permitirArtefatosOnline && motorDaResposta === MOTOR_PADRAO;
      resultado = await motor.responder(
        {
          motor: motorDaResposta,
          sessaoId: conversa.sessaoId,
          sessaoIniciada: conversa.sessaoIniciada,
          sessaoDoMotor: conversa.sessaoDoMotor(motorDaResposta),
          historico: conversa.historicoPara(motorDaResposta),
          mensagem: mensagemParaOChat(
            textoDaPergunta,
            {
              agora: agora(),
              pastaDosProjetos,
              projetos: contexto.projetos,
              orquestradores: contexto.orquestradores,
              subagentesProntos: contexto.subagentesProntos,
              alteracoesAutorizadas,
              pastaDeArtefatos,
              permitirArtefatosOnline,
              previasAbertas,
              motor: motorDaResposta,
            },
            anexosDoMotor,
          ),
          instrucoes: instrucoesDoChat(motorDaResposta),
          anexos: anexosDoMotor,
          pastaDosAnexos: anexosDoMotor.length > 0 ? anexos.pastaDe(ID_DO_CHAT) : null,
          pastaDaSessao,
          pastaDosProjetos,
          pastaDoProjeto: projetoDaPergunta(textoDaPergunta, contexto.projetos)?.caminho ?? null,
          pastaDeArtefatos,
          modelo,
          esforco,
          permitirArtefatosOnline,
          alteracoesAutorizadas,
          ...(origem === "escuta" ? { usarProcessoPronto: true } : {}),
        },
        (evento) => this.observar(conversa, mensagemId, motorDaResposta, evento),
        sinal,
      );
    } catch (falha) {
      erro = falha;
    }

    // O processo terminou (ou nem abriu): nada pode ficar congelado em nome do chat.
    this.dependencias.execucoes.descongelar(ID_DO_CHAT);

    try {
      if (sinal.aborted) {
        this.publicar(conversa.cancelar());
      } else if (resultado !== null && resultado.sucesso) {
        const semAcoes = separarAcoesDoApp(resultado.resposta, projetos, orquestradores);
        const semPerguntas = separarPerguntasDoApp(semAcoes.texto);
        const { texto, previasParaFechar } = separarPreviasDoApp(semPerguntas.texto);
        this.publicar(
          conversa.concluir(
            texto,
            semAcoes.acoes,
            [...resultado.avisos, ...semAcoes.avisos, ...semPerguntas.avisos],
            resultado.uso,
            resultado.autorizacaoPendente,
            semPerguntas.perguntas,
            previasParaFechar,
          ),
        );
      } else {
        const motivo = resultado !== null && !resultado.sucesso ? resultado.motivo : descreverErro(erro);
        this.publicar(conversa.falhar(motivo, resultado !== null && !resultado.sucesso ? resultado.uso : null));
      }
      await repositorio.salvar(conversa);
    } catch (falha) {
      console.error(`[chat] Não foi possível encerrar a resposta ${mensagemId}:`, falha);
    }
  }

  /** O motor e o modelo desta pergunta: o escolhido no chat ou, no Automático, o motor padrão efetivo. */
  private motorDaPergunta(preferencias: PreferenciasDoChat): Promise<MotorEModelo> {
    const { motorPadrao } = this.dependencias;
    return motorDaPergunta(preferencias, motorPadrao ?? (async () => MOTOR_PADRAO));
  }

  /** Sem a lista, o chat ainda responde — só não consegue validar ações. */
  private async lerContexto(): Promise<{
    projetos: ProjetoDoChat[];
    orquestradores: OrquestradorExistente[];
    subagentesProntos: SubagenteDoChat[];
  }> {
    const { projetos, subagentes } = this.dependencias;
    const [listaDeProjetos, orquestradores, subagentesProntos] = await Promise.all([
      projetos.listarProjetos().catch((erro: unknown) => {
        console.warn("[chat] Não foi possível listar os projetos:", descreverErro(erro));
        return [];
      }),
      projetos.listarOrquestradores().catch((erro: unknown) => {
        console.warn("[chat] Não foi possível listar os orquestradores:", descreverErro(erro));
        return [];
      }),
      subagentes.listarSubagentesProntos().catch((erro: unknown) => {
        console.warn("[chat] Não foi possível listar os subagentes prontos:", descreverErro(erro));
        return [];
      }),
    ]);
    return { projetos: listaDeProjetos, orquestradores, subagentesProntos };
  }

  private observar(conversa: ConversaDoChat, mensagemId: string, motor: Motor, evento: EventoDoMotorDeChat): void {
    const { publicador, repositorio } = this.dependencias;
    try {
      // A sessão aberta (no Claude Code, a `sessaoId`; nos outros, o id que o motor deu) e as trocas que ela já viu.
      const sessaoAberta = evento.tipo === "sessao_aberta" && conversa.registrarSessaoDoMotor(motor, evento.sessaoDoMotor ?? conversa.sessaoId);
      if (conversa.registrarSessaoIniciada() || sessaoAberta) {
        // Gravado já: se o servidor cair no meio, a próxima pergunta precisa
        // retomar a sessão, não criar outra com o mesmo id.
        repositorio
          .salvar(conversa)
          .catch((erro: unknown) => console.error("[chat] Falha ao gravar a sessão:", erro));
      }

      switch (evento.tipo) {
        case "sessao_aberta":
          return; // só marca a sessão como iniciada (acima)
        case "trecho_da_resposta":
          if (conversa.acrescentarTrecho(evento.texto)) {
            publicador.sinalizar({ tipo: "trecho", mensagemId, texto: evento.texto });
          }
          return;
        case "ferramenta_do_chat":
          publicador.sinalizar({
            tipo: "atividade",
            mensagemId,
            ferramenta: evento.ferramenta,
            detalhe: evento.detalhe,
          });
          return;
        case "uso_da_cota":
          this.publicar({ tipo: "uso_da_cota", janelas: evento.janelas });
          return;
        default:
          return;
      }
    } catch (erro) {
      console.warn(`[chat] Evento do motor ignorado:`, descreverErro(erro));
    }
  }

  /** As regras do anexo são as do núcleo compartilhado (`Anexo`): aqui só vira o erro do chat. */
  private validarAnexo(recebido: AnexoRecebidoNoChat, id: string): Anexo {
    try {
      return Anexo.de({
        id,
        nome: recebido.nome,
        tipoDeMidia: recebido.tipoDeMidia,
        tamanhoEmBytes: recebido.conteudo.byteLength,
      });
    } catch (erro) {
      if (erro instanceof ErroDeOrquestracao) {
        throw new ErroDoChat("dados_invalidos", erro.message);
      }
      throw erro;
    }
  }

  /** Publica (e grava no histórico) o uso da assinatura consultado fora de um turno. */
  registrarUsoDaCota(janelas: JanelaDaCota[]): void {
    this.publicar({ tipo: "uso_da_cota", janelas });
  }

  private publicar(evento: EventoDoChat): void {
    const registrado = this.dependencias.repositorio.anexarEvento(evento);
    this.dependencias.publicador.publicar(registrado);
  }
}
