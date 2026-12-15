import { mkdir } from "node:fs/promises";
import path from "node:path";

import { mensagemComHistorico } from "../../chat/HistoricoDoChat";
import type {
  EventoDoMotorDeChat,
  MotorDeChat,
  PerguntaAoMotorDeChat,
  PreparoDoMotorDeChat,
  ResultadoDaResposta,
  UsoDaResposta,
} from "../../chat/MotorDeChat";
import type { Plataforma } from "../../orquestracao/InstrucoesDoOrquestrador";
import { MODELO_PADRAO_DO_CLI } from "../../orquestracao/ModeloDoMotor";
import {
  contextoDePermissaoDoChat,
  DONO_DOS_PROCESSOS_DO_CHAT,
  MOTIVO_DO_CANCELAMENTO_DO_CHAT,
  PoliticaDoChatNosMotores,
} from "../chatNosMotores/PoliticaDoChatNosMotores";
import { ambienteSemSessaoPai } from "../claudecode/ArgumentosDoClaudeCode";
import { prepararPastaDeArtefatos } from "../claudecode/MotorClaudeCodeCli";
import { mensagemDoErro } from "../motores/ApoioDosMotores";
import { DetectorDeEnderecosLocais } from "../motores/DetectorDeEnderecosLocais";
import { Objeto, objeto, texto, textos } from "../motores/LeituraDeJson";
import { AcaoDoAgente, ContextoDePermissao, permiteEditarOProjeto } from "../motores/PoliticaDePermissao";
import { ErroJsonRpc, ERRO_METODO_INEXISTENTE, ProcessoEncerradoError } from "../motores/ProcessoJsonRpc";
import { AcompanhamentoDeProcessos } from "../sistema/RastreadorDeProcessosDeixados";
import { RegistroDeProcessos } from "../sistema/RegistroDeProcessos";
import { AdaptadorDeEventosDoCodex, causaDoErroDoCodex, erroDeFaltaDeLoginDoCodex } from "./AdaptadorDeEventosDoCodex";
import {
  configuracaoDaThread,
  modoDoSandbox,
  nivelDeEsforcoDoCodex,
  politicaDeSandboxDoTurno,
  POLITICA_DE_APROVACAO_DO_CODEX,
} from "./ArgumentosDoCodex";
import { FachadaCodex, ParametrosDaThread, ThreadDoCodex } from "./FachadaCodex";

/** Quanto esperar o Codex reagir ao `turn/interrupt` antes de derrubar o processo. */
export const ESPERA_DA_INTERRUPCAO_DO_CHAT_MS = 3_000;

export const COMO_ENTRAR_NO_CODEX = "codex login";
export const COMO_INSTALAR_O_CODEX = "npm install -g @openai/codex";

export interface DependenciasDoCodexNoChat {
  /** O executável do Codex, ou quem o acha (resolvido a cada chamada: instalar com o app aberto não exige reiniciar). */
  executavel: string | (() => string);
  /** Os argumentos antes do subcomando; `app-server` já é acrescentado. */
  argumentosIniciais?: readonly string[];
  registro?: RegistroDeProcessos | null;
  acompanhamento?: AcompanhamentoDeProcessos | null;
  plataforma?: Plataforma;
  versaoDoApp?: string;
  ambienteBase?: NodeJS.ProcessEnv;
}

/** Resolve o executável e monta a execução do `codex app-server` (compartilhado com a chamada curta). */
export function execucaoDoCodex(
  dependencias: DependenciasDoCodexNoChat,
  pasta: string,
  dono: { orquestradorId: string; sessaoId: string },
): ConstructorParameters<typeof FachadaCodex>[0] {
  return {
    executavel: typeof dependencias.executavel === "function" ? dependencias.executavel() : dependencias.executavel,
    argumentos: [...(dependencias.argumentosIniciais ?? []), "app-server"],
    pasta,
    ambiente: ambienteSemSessaoPai(dependencias.ambienteBase ?? process.env),
    dono,
    informacoesDoCliente: {
      nome: "orquestrador-de-agentes",
      titulo: "Go subagents",
      versao: dependencias.versaoDoApp ?? "1.0.0",
    },
  };
}

/**
 * O motivo legível de uma falha do Codex (compartilhado com a chamada curta):
 * CLI ausente, sem login, limite de uso ou o erro do turno.
 */
export function motivoDaFalhaDoCodex(erro: unknown, erroPadrao: string): string {
  const mensagem = mensagemDoErro(erro);
  if (erro instanceof ProcessoEncerradoError && /ENOENT/.test(mensagem)) {
    return `O Codex não foi encontrado nesta máquina. Instale-o (${COMO_INSTALAR_O_CODEX}), rode "${COMO_ENTRAR_NO_CODEX}" e tente de novo.`;
  }
  const detalhe = erroPadrao.trim() === "" ? "" : ` (${erroPadrao.trim().slice(0, 600)})`;
  return `O Codex falhou: ${mensagem}${detalhe}`;
}

/** O motivo de um turno que terminou mal (`turn/completed` com erro, sem login, limite de uso). */
export function motivoDoTurnoQueFalhou(adaptador: AdaptadorDeEventosDoCodex, erro: Objeto | null, erroPadrao: string): string {
  if (adaptador.faltaDeLogin || erroDeFaltaDeLoginDoCodex(erro)) {
    return `O Codex não está logado. Rode "${COMO_ENTRAR_NO_CODEX}" no terminal e tente de novo.`;
  }
  if (causaDoErroDoCodex(erro, adaptador.pistaDeLimite)?.causa === "limite_de_uso") {
    return "Limite de uso do Codex atingido; tente de novo quando a cota renovar.";
  }
  const mensagem = texto(erro, "message");
  if (mensagem !== "") {
    return `O Codex terminou com erro: ${mensagem}`;
  }
  return erroPadrao.trim() === ""
    ? "O Codex encerrou sem devolver resposta."
    : `O Codex encerrou sem devolver resposta: ${erroPadrao.trim().slice(0, 600)}`;
}

function resolver<T>(): { promessa: Promise<T>; resolver: (valor: T) => void } {
  let resolverDaPromessa: (valor: T) => void = () => undefined;
  const promessa = new Promise<T>((aoResolver) => {
    resolverDaPromessa = aoResolver;
  });
  return { promessa, resolver: resolverDaPromessa };
}

/** As instruções do chat seguidas do bloco `<instrucoes-do-usuario>`, quando há. */
export function comInstrucoesDoUsuario(instrucoes: string, instrucoesDoUsuario: string | undefined): string {
  return instrucoesDoUsuario === undefined || instrucoesDoUsuario === "" ? instrucoes : `${instrucoes}\n\n${instrucoesDoUsuario}`;
}

/** Traduz uma notificação do servidor nos eventos do chat (trechos, ferramentas e cota). */
function encaminharNotificacao(
  metodo: string,
  parametros: unknown,
  adaptador: AdaptadorDeEventosDoCodex,
  trechos: TrechosDoCodex,
  aoObservar: (evento: EventoDoMotorDeChat) => void,
): void {
  trechos.traduzir(metodo, parametros);
  for (const evento of adaptador.traduzir(metodo, parametros)) {
    if (evento.tipo === "ferramenta_do_orquestrador") {
      aoObservar({ tipo: "ferramenta_do_chat", ferramenta: evento.ferramenta, detalhe: evento.detalhe });
    } else if (evento.tipo === "uso_da_cota") {
      aoObservar({ tipo: "uso_da_cota", janelas: evento.janelas });
    }
  }
}

/** O turno em andamento no processo pronto, para onde vão as notificações e os pedidos do servidor. */
interface TurnoDoProcessoPronto {
  adaptador: AdaptadorDeEventosDoCodex;
  trechos: TrechosDoCodex;
  aoObservar: (evento: EventoDoMotorDeChat) => void;
  politica: PoliticaDoChatNosMotores;
  contexto: ContextoDePermissao;
  fim: () => void;
  interromper: () => void;
}

interface LigacaoDoProcessoPronto {
  turno: TurnoDoProcessoPronto | null;
  threadId: string | null;
}

/** O processo deixado de pé por `preparar`, com a thread aberta e o preparo que o abriu. */
interface ProcessoProntoDoCodex {
  fachada: FachadaCodex;
  ligacao: LigacaoDoProcessoPronto;
  threadId: string;
  modelo: string | null;
  /** Se a thread já viu a conversa (retomada ou já usada): então o histórico não vai de novo. */
  retomada: boolean;
  /** A sessão do motor que o preparo pediu (nula: thread nova). */
  sessaoPedida: string | null;
  sessaoId: string;
  modeloPedido: PreparoDoMotorDeChat["modelo"];
  esforco: PreparoDoMotorDeChat["esforco"];
  alteracoesAutorizadas: boolean;
  permitirArtefatosOnline: boolean;
  pastaDaSessao: string;
  pastaDosProjetos: string;
  /** A pasta de artefatos pedida no preparo, para comparar. */
  pastaDeArtefatosPedida: string;
  /** A mesma, já preparada (criada), para o contexto de permissão. */
  pastaDeArtefatos: string;
  ocupado: boolean;
}

/**
 * Se o processo pronto serve a uma pergunta (ou a outro preparo): mesma
 * conversa e sessão (a pedida no preparo ou a thread que ele abriu), modelo,
 * esforço, autorização, artefatos online e pastas.
 */
function serveAoProcessoPronto(
  pronto: ProcessoProntoDoCodex,
  outro: Pick<
    PreparoDoMotorDeChat,
    | "sessaoId"
    | "sessaoDoMotor"
    | "modelo"
    | "esforco"
    | "alteracoesAutorizadas"
    | "permitirArtefatosOnline"
    | "pastaDaSessao"
    | "pastaDosProjetos"
    | "pastaDeArtefatos"
  >,
): boolean {
  return (
    outro.sessaoId === pronto.sessaoId &&
    (outro.sessaoDoMotor === pronto.sessaoPedida || outro.sessaoDoMotor === pronto.threadId) &&
    outro.modelo === pronto.modeloPedido &&
    outro.esforco === pronto.esforco &&
    outro.alteracoesAutorizadas === pronto.alteracoesAutorizadas &&
    outro.permitirArtefatosOnline === pronto.permitirArtefatosOnline &&
    outro.pastaDaSessao === pronto.pastaDaSessao &&
    outro.pastaDosProjetos === pronto.pastaDosProjetos &&
    outro.pastaDeArtefatos === pronto.pastaDeArtefatosPedida
  );
}

/**
 * `MotorDeChat` sobre o Codex pelo protocolo dele (`codex app-server`): um
 * processo por pergunta, com o login do usuário no Codex.
 *
 * Sessão: a primeira pergunta abre uma thread (`thread/start`, gravada em
 * disco pelo Codex) e a informa em `sessao_aberta`; as seguintes a retomam
 * (`thread/resume`). Se a thread não existe mais, abre outra e leva o
 * histórico resumido da conversa no início da mensagem. As instruções do chat
 * vão em `developerInstructions` da thread, a cada abertura ou retomada.
 *
 * Pasta: a raiz dos projetos (`pastaDosProjetos`), que o sandbox do Codex
 * libera para gravar só com as alterações autorizadas (`workspace-write`; sem
 * elas, `read-only`), mais a pasta de artefatos.
 *
 * Permissões: `approvalPolicy: "untrusted"`, então o Codex pergunta ao app por
 * tudo o que não é leitura conhecida, e cada pedido passa pela política do
 * chat (`PoliticaDoChatNosMotores`): sem autorização, a edição ou o comando
 * negado vira o pedido de autorização na tela.
 *
 * Os trechos da resposta chegam por `item/agentMessage/delta` (ou, sem eles,
 * pela mensagem inteira em `item/completed`). Cancelamento: `turn/interrupt`
 * e, sem reação em `ESPERA_DA_INTERRUPCAO_DO_CHAT_MS`, derruba o processo.
 */
export class MotorDeChatCodex implements MotorDeChat {
  private readonly plataforma: Plataforma;
  /** O processo deixado pronto por `preparar` (no máximo um). */
  private pronto: ProcessoProntoDoCodex | null = null;
  /** `preparar`, `liberar` e as perguntas esperam a fila: nunca dois processos prontos ao mesmo tempo. */
  private fila: Promise<unknown> = Promise.resolve();

  constructor(private readonly dependencias: DependenciasDoCodexNoChat) {
    this.plataforma = dependencias.plataforma ?? "unix";
  }

  private naFila<T>(tarefa: () => Promise<T>): Promise<T> {
    const execucao = this.fila.then(tarefa);
    this.fila = execucao.catch(() => undefined);
    return execucao;
  }

  /**
   * Sobe o `codex app-server`, faz `initialize` e abre (`thread/start`) ou
   * retoma (`thread/resume`) a thread, e o deixa de pé para as perguntas da
   * escuta. Com um processo válido para o mesmo preparo, não faz nada; com
   * outro preparo, descarta o atual e reabre.
   */
  preparar(preparo: PreparoDoMotorDeChat): Promise<void> {
    return this.naFila(async () => {
      if (this.pronto !== null) {
        if (this.pronto.ocupado) {
          return;
        }
        if (!this.pronto.fachada.terminou && serveAoProcessoPronto(this.pronto, preparo)) {
          return;
        }
        await this.descartar(false);
      }
      this.pronto = await this.abrirProcessoPronto(preparo);
    });
  }

  /** Encerra o processo pronto, se houver; idempotente e nunca rejeita. */
  async liberar(): Promise<void> {
    try {
      await this.naFila(() => this.descartar(true));
    } catch {
      // Nada a fazer: o processo, se existia, já foi derrubado.
    }
  }

  /** `calmo`: fecha a entrada e espera sair (como o fim de um turno); senão, derruba a árvore. */
  private async descartar(calmo: boolean): Promise<void> {
    const pronto = this.pronto;
    this.pronto = null;
    if (pronto === null) {
      return;
    }
    try {
      if (calmo) {
        await pronto.fachada.encerrarComCalma();
      } else {
        pronto.fachada.derrubar();
        await pronto.fachada.saida;
      }
    } catch {
      pronto.fachada.derrubar();
    }
  }

  private async abrirProcessoPronto(preparo: PreparoDoMotorDeChat): Promise<ProcessoProntoDoCodex> {
    let pastaDeArtefatos: string;
    try {
      await mkdir(preparo.pastaDosProjetos, { recursive: true });
      pastaDeArtefatos = await prepararPastaDeArtefatos(preparo.pastaDeArtefatos);
    } catch (erro) {
      throw new Error(`Não foi possível preparar as pastas do chat: ${mensagemDoErro(erro)}`);
    }
    const contexto = contextoDePermissaoDoChat({ ...preparo, pastaDosAnexos: null }, pastaDeArtefatos);
    const ligacao: LigacaoDoProcessoPronto = { turno: null, threadId: null };
    const ociosa = {
      politica: new PoliticaDoChatNosMotores(contexto),
      adaptador: new AdaptadorDeEventosDoCodex({ detector: new DetectorDeEnderecosLocais(), nomeDoTerminal: this.nomeDoTerminal }),
    };
    const fachada = new FachadaCodex(
      execucaoDoCodex(this.dependencias, preparo.pastaDosProjetos, { orquestradorId: DONO_DOS_PROCESSOS_DO_CHAT, sessaoId: preparo.sessaoId }),
      {
        aoNotificar: (metodo, parametros) => {
          const turno = ligacao.turno;
          const daThread = texto(parametros, "threadId");
          if (turno === null || (ligacao.threadId !== null && daThread !== "" && daThread !== ligacao.threadId)) {
            return;
          }
          encaminharNotificacao(metodo, parametros, turno.adaptador, turno.trechos, turno.aoObservar);
          if (metodo === "turn/completed") {
            turno.fim();
          }
          if (turno.adaptador.faltaDeLogin) {
            turno.interromper();
          }
        },
        aoPedir: (metodo, pedido) =>
          ligacao.turno === null
            ? this.responderAoServidor(metodo, pedido, contexto, ociosa.politica, ociosa.adaptador)
            : this.responderAoServidor(metodo, pedido, ligacao.turno.contexto, ligacao.turno.politica, ligacao.turno.adaptador),
      },
      this.dependencias.registro ?? null,
      this.dependencias.acompanhamento ?? null,
    );
    void fachada.saida.then(() => ligacao.turno?.fim());

    try {
      await fachada.inicializar();
      const nivel = nivelDeEsforcoDoCodex(preparo.esforco);
      const modelo = preparo.modelo === MODELO_PADRAO_DO_CLI ? {} : { model: preparo.modelo };
      const aThread: ParametrosDaThread = {
        cwd: preparo.pastaDosProjetos,
        approvalPolicy: POLITICA_DE_APROVACAO_DO_CODEX,
        sandbox: modoDoSandbox(contexto),
        developerInstructions: comInstrucoesDoUsuario(preparo.instrucoes, preparo.instrucoesDoUsuario),
        ...(nivel === null ? {} : { config: configuracaoDaThread(null, preparo.esforco) }),
        ...modelo,
      };
      let thread: ThreadDoCodex | null = null;
      if (preparo.sessaoDoMotor !== null) {
        try {
          thread = await fachada.retomarThread(preparo.sessaoDoMotor, aThread);
        } catch (erro) {
          if (!(erro instanceof ErroJsonRpc)) {
            throw erro;
          }
          // A thread sumiu: abre outra; a primeira pergunta leva o histórico resumido.
        }
      }
      const retomada = thread !== null;
      thread ??= await fachada.iniciarThread(aThread);
      ligacao.threadId = thread.threadId;
      return {
        fachada,
        ligacao,
        threadId: thread.threadId,
        modelo: thread.modelo,
        retomada,
        sessaoPedida: preparo.sessaoDoMotor,
        sessaoId: preparo.sessaoId,
        modeloPedido: preparo.modelo,
        esforco: preparo.esforco,
        alteracoesAutorizadas: preparo.alteracoesAutorizadas,
        permitirArtefatosOnline: preparo.permitirArtefatosOnline,
        pastaDaSessao: preparo.pastaDaSessao,
        pastaDosProjetos: preparo.pastaDosProjetos,
        pastaDeArtefatosPedida: preparo.pastaDeArtefatos,
        pastaDeArtefatos,
        ocupado: false,
      };
    } catch (erro) {
      const motivo = motivoDaFalhaDoCodex(erro, fachada.erroPadrao);
      fachada.derrubar();
      throw new Error(motivo);
    }
  }

  /**
   * Responde pelo processo pronto: só `turn/start` na thread já aberta. Devolve
   * `null` se o processo caiu ou o turno falhou: ele é descartado e a pergunta
   * segue pelo caminho normal.
   */
  private async responderPeloProcessoPronto(
    pronto: ProcessoProntoDoCodex,
    pergunta: PerguntaAoMotorDeChat,
    aoObservar: (evento: EventoDoMotorDeChat) => void,
    sinal: AbortSignal,
  ): Promise<ResultadoDaResposta | null> {
    const inicio = Date.now();
    const contexto = contextoDePermissaoDoChat(pergunta, pronto.pastaDeArtefatos);
    const politica = new PoliticaDoChatNosMotores(contexto);
    const adaptador = new AdaptadorDeEventosDoCodex({ detector: new DetectorDeEnderecosLocais(), nomeDoTerminal: this.nomeDoTerminal });
    const fim = resolver<void>();
    const fachada = pronto.fachada;
    let turnoId: string | null = null;
    let interrompido = false;
    let temporizador: NodeJS.Timeout | undefined;
    const interromper = (): void => {
      if (interrompido) {
        return;
      }
      interrompido = true;
      if (turnoId === null) {
        fachada.derrubar();
        return;
      }
      fachada.interromper(pronto.threadId, turnoId).catch(() => fachada.derrubar());
      temporizador = setTimeout(() => fachada.derrubar(), ESPERA_DA_INTERRUPCAO_DO_CHAT_MS);
      temporizador.unref();
    };
    const interromperPorAbort = (): void => {
      // Interrompe só o turno; sem turno em andamento ainda, a resposta de `turn/start` cuida disso.
      if (turnoId !== null) {
        interromper();
      }
    };
    pronto.ocupado = true;
    pronto.ligacao.turno = {
      adaptador,
      trechos: new TrechosDoCodex(aoObservar),
      aoObservar,
      politica,
      contexto,
      fim: () => fim.resolver(),
      interromper,
    };
    sinal.addEventListener("abort", interromperPorAbort, { once: true });
    const uso = (): UsoDaResposta => ({
      duracaoMs: Date.now() - inicio,
      tokensDeEntrada: adaptador.uso.tokensDeEntrada,
      tokensDeSaida: adaptador.uso.tokensDeSaida,
      modeloUsado: pronto.modelo,
    });

    let resultado: ResultadoDaResposta | null = null;
    let seguePronto = false;
    try {
      aoObservar({ tipo: "sessao_aberta", sessaoDoMotor: pronto.threadId });
      const modelo = pergunta.modelo === MODELO_PADRAO_DO_CLI ? {} : { model: pergunta.modelo };
      const nivel = nivelDeEsforcoDoCodex(pergunta.esforco);
      turnoId = await fachada.iniciarTurno(pronto.threadId, {
        texto: mensagemComHistorico(pergunta.mensagem, pergunta.historico, pronto.retomada),
        caminhosDeImagens: pergunta.anexos.filter((anexo) => anexo.categoria === "imagem").map((anexo) => anexo.caminho),
        cwd: pergunta.pastaDosProjetos,
        approvalPolicy: POLITICA_DE_APROVACAO_DO_CODEX,
        sandboxPolicy: politicaDeSandboxDoTurno(contexto),
        ...modelo,
        ...(nivel === null ? {} : { effort: nivel }),
      });
      // A thread já viu a conversa daqui em diante: as próximas perguntas não levam o histórico.
      pronto.retomada = true;
      if (sinal.aborted) {
        interromper();
      }
      await fim.promessa;
      fachada.resultadoChegou();

      const desfecho = adaptador.fimDoTurno;
      if (sinal.aborted) {
        resultado = { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO_DO_CHAT, uso: uso() };
        seguePronto = desfecho?.status === "interrupted" && !fachada.terminou;
      } else if (desfecho?.status === "completed" && !adaptador.faltaDeLogin) {
        resultado = {
          sucesso: true,
          resposta: adaptador.respostaFinal,
          uso: uso(),
          autorizacaoPendente: politica.autorizacaoPendente,
          avisos: politica.avisos,
        };
        seguePronto = !fachada.terminou;
      }
    } catch (erro) {
      if (sinal.aborted) {
        resultado = { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO_DO_CHAT, uso: null };
      }
    } finally {
      sinal.removeEventListener("abort", interromperPorAbort);
      if (temporizador !== undefined) {
        clearTimeout(temporizador);
      }
      pronto.ligacao.turno = null;
      pronto.ocupado = false;
    }
    if (!seguePronto) {
      await this.naFila(() => (this.pronto === pronto ? this.descartar(false) : Promise.resolve()));
    }
    return resultado;
  }

  async responder(
    pergunta: PerguntaAoMotorDeChat,
    aoObservar: (evento: EventoDoMotorDeChat) => void,
    sinal: AbortSignal,
  ): Promise<ResultadoDaResposta> {
    if (sinal.aborted) {
      return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO_DO_CHAT, uso: null };
    }
    await this.fila;
    const pronto = this.pronto;
    if (pronto !== null && !pronto.ocupado) {
      if (pergunta.usarProcessoPronto === true && !pronto.fachada.terminou && serveAoProcessoPronto(pronto, pergunta)) {
        const resultado = await this.responderPeloProcessoPronto(pronto, pergunta, aoObservar, sinal);
        if (resultado !== null) {
          return resultado;
        }
        if (sinal.aborted) {
          return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO_DO_CHAT, uso: null };
        }
      } else {
        // Pergunta digitada, ou que não bate com o preparo: o processo pronto não serve mais.
        await this.naFila(() => (this.pronto === pronto ? this.descartar(false) : Promise.resolve()));
      }
    }
    const inicio = Date.now();
    let contexto: ContextoDePermissao;
    try {
      await mkdir(pergunta.pastaDosProjetos, { recursive: true });
      contexto = contextoDePermissaoDoChat(pergunta, await prepararPastaDeArtefatos(pergunta.pastaDeArtefatos));
    } catch (erro) {
      return { sucesso: false, motivo: `Não foi possível preparar as pastas do chat: ${mensagemDoErro(erro)}`, uso: null };
    }
    const politica = new PoliticaDoChatNosMotores(contexto);
    const adaptador = new AdaptadorDeEventosDoCodex({
      detector: new DetectorDeEnderecosLocais(),
      nomeDoTerminal: this.nomeDoTerminal,
    });

    let threadId: string | null = null;
    let turnoId: string | null = null;
    let modeloUsado: string | null = null;
    const fim = resolver<void>();
    const trechos = new TrechosDoCodex(aoObservar);

    const fachada = new FachadaCodex(
      execucaoDoCodex(this.dependencias, pergunta.pastaDosProjetos, { orquestradorId: DONO_DOS_PROCESSOS_DO_CHAT, sessaoId: pergunta.sessaoId }),
      {
        aoNotificar: (metodo, parametros) => {
          // Outra thread (um subagente do próprio Codex) não é a desta pergunta.
          const daThread = texto(parametros, "threadId");
          if (threadId !== null && daThread !== "" && daThread !== threadId) {
            return;
          }
          encaminharNotificacao(metodo, parametros, adaptador, trechos, aoObservar);
          if (metodo === "turn/completed") {
            fim.resolver();
          }
          if (adaptador.faltaDeLogin && !interrompido) {
            interrompido = true;
            interromper();
          }
        },
        aoPedir: (metodo, pedido) => this.responderAoServidor(metodo, pedido, contexto, politica, adaptador),
      },
      this.dependencias.registro ?? null,
      this.dependencias.acompanhamento ?? null,
    );
    void fachada.saida.then(() => fim.resolver());

    let interrompido = false;
    let temporizador: NodeJS.Timeout | undefined;
    const interromper = (): void => {
      if (threadId === null || turnoId === null) {
        fachada.derrubar();
        return;
      }
      fachada.interromper(threadId, turnoId).catch(() => fachada.derrubar());
      temporizador = setTimeout(() => fachada.derrubar(), ESPERA_DA_INTERRUPCAO_DO_CHAT_MS);
      temporizador.unref();
    };
    sinal.addEventListener("abort", interromper, { once: true });

    const uso = (): UsoDaResposta => ({
      duracaoMs: Date.now() - inicio,
      tokensDeEntrada: adaptador.uso.tokensDeEntrada,
      tokensDeSaida: adaptador.uso.tokensDeSaida,
      modeloUsado,
    });

    try {
      await fachada.inicializar();
      const modelo = pergunta.modelo === MODELO_PADRAO_DO_CLI ? {} : { model: pergunta.modelo };
      const aThread: ParametrosDaThread = {
        cwd: pergunta.pastaDosProjetos,
        approvalPolicy: POLITICA_DE_APROVACAO_DO_CODEX,
        sandbox: modoDoSandbox(contexto),
        // O Codex recebe as instruções a cada abertura ou retomada; o bloco do usuário vai junto, para não se perder.
        developerInstructions: comInstrucoesDoUsuario(pergunta.instrucoes, pergunta.instrucoesDoUsuario),
        ...modelo,
      };
      let thread: ThreadDoCodex | null = null;
      if (pergunta.sessaoDoMotor !== null) {
        try {
          thread = await fachada.retomarThread(pergunta.sessaoDoMotor, aThread);
        } catch (erro) {
          if (!(erro instanceof ErroJsonRpc)) {
            throw erro;
          }
          // A thread sumiu (o usuário limpou as sessões do Codex): outra, com o histórico resumido.
        }
      }
      const retomada = thread !== null;
      thread ??= await fachada.iniciarThread(aThread);
      threadId = thread.threadId;
      modeloUsado = thread.modelo;
      aoObservar({ tipo: "sessao_aberta", sessaoDoMotor: thread.threadId });

      turnoId = await fachada.iniciarTurno(thread.threadId, {
        texto: mensagemComHistorico(pergunta.mensagem, pergunta.historico, retomada),
        caminhosDeImagens: pergunta.anexos.filter((anexo) => anexo.categoria === "imagem").map((anexo) => anexo.caminho),
        cwd: pergunta.pastaDosProjetos,
        approvalPolicy: POLITICA_DE_APROVACAO_DO_CODEX,
        sandboxPolicy: politicaDeSandboxDoTurno(contexto),
        ...modelo,
      });
      if (sinal.aborted) {
        interromper();
      }
      await fim.promessa;
      fachada.resultadoChegou();

      const desfecho = adaptador.fimDoTurno;
      if (sinal.aborted) {
        return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO_DO_CHAT, uso: uso() };
      }
      if (desfecho?.status === "completed" && !adaptador.faltaDeLogin) {
        return {
          sucesso: true,
          resposta: adaptador.respostaFinal,
          uso: uso(),
          autorizacaoPendente: politica.autorizacaoPendente,
          avisos: politica.avisos,
        };
      }
      if (desfecho?.status === "interrupted" && !adaptador.faltaDeLogin) {
        return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO_DO_CHAT, uso: uso() };
      }
      // Sem login, falhou ou o processo saiu sem concluir o turno.
      return {
        sucesso: false,
        motivo: motivoDoTurnoQueFalhou(adaptador, desfecho?.erro ?? adaptador.ultimoErro, fachada.erroPadrao),
        uso: uso(),
      };
    } catch (erro) {
      if (sinal.aborted) {
        return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO_DO_CHAT, uso: null };
      }
      return { sucesso: false, motivo: motivoDaFalhaDoCodex(erro, fachada.erroPadrao), uso: null };
    } finally {
      sinal.removeEventListener("abort", interromper);
      if (temporizador !== undefined) {
        clearTimeout(temporizador);
      }
      await fachada.encerrarComCalma();
    }
  }

  private get nomeDoTerminal(): string {
    return this.plataforma === "windows" ? "PowerShell" : "Bash";
  }

  /** Os pedidos do servidor: as aprovações passam pela política do chat; o resto é recusado. */
  private async responderAoServidor(
    metodo: string,
    pedido: unknown,
    contexto: ContextoDePermissao,
    politica: PoliticaDoChatNosMotores,
    adaptador: AdaptadorDeEventosDoCodex,
  ): Promise<unknown> {
    const pasta = contexto.pastaDeTrabalho;
    const julgar = (acao: AcaoDoAgente, ferramenta: string, detalhe: string) => politica.julgar({ acao, ferramenta, detalhe });
    /** Alteração sem caminho conhecido: vale a raiz dos projetos, onde o sandbox já a limita; sem edição, nada. */
    const caminhosDaAlteracao = (informados: readonly string[]): string[] => {
      const absolutos = informados.filter((caminho) => caminho !== "").map((caminho) => path.resolve(pasta, caminho));
      return absolutos.length > 0 ? absolutos : permiteEditarOProjeto(contexto) ? [pasta] : [];
    };

    switch (metodo) {
      case "item/commandExecution/requestApproval": {
        const comando = texto(pedido, "command");
        const decisao = julgar({ tipo: "comando", comando }, this.nomeDoTerminal, comando);
        return { decision: decisao.permitido ? "accept" : "decline" };
      }
      case "execCommandApproval": {
        const comando = textos(pedido, "command").join(" ");
        const decisao = julgar({ tipo: "comando", comando }, this.nomeDoTerminal, comando);
        return { decision: decisao.permitido ? "approved" : { denied: { rejection: decisao.motivo } } };
      }
      case "item/fileChange/requestApproval": {
        const raiz = texto(pedido, "grantRoot");
        const caminhos = caminhosDaAlteracao([...adaptador.caminhosDoItem(texto(pedido, "itemId")), ...(raiz === "" ? [] : [raiz])]);
        const decisao = julgar({ tipo: "escrita", caminhos }, "Edit", caminhos[0] ?? "");
        return { decision: decisao.permitido ? "accept" : "decline" };
      }
      case "applyPatchApproval": {
        const raiz = texto(pedido, "grantRoot");
        const caminhos = caminhosDaAlteracao([...Object.keys(objeto(pedido, "fileChanges")), ...(raiz === "" ? [] : [raiz])]);
        const decisao = julgar({ tipo: "escrita", caminhos }, "Edit", caminhos[0] ?? "");
        return { decision: decisao.permitido ? "approved" : { denied: { rejection: decisao.motivo } } };
      }
      case "item/permissions/requestApproval":
        // Mais permissões que as do sandbox da pergunta: o app não amplia nada.
        return { permissions: {}, scope: "turn" };
      case "mcpServer/elicitation/request":
        return { action: "decline" };
      case "item/tool/requestUserInput":
        return { answers: {} };
      case "item/tool/call":
        return { contentItems: [], success: false };
      default:
        throw new ErroJsonRpc(`Método não suportado pelo app: ${metodo}`, ERRO_METODO_INEXISTENTE, undefined);
    }
  }
}

/**
 * Os trechos da resposta, na ordem em que o Codex os gera: os `delta` de cada
 * mensagem do agente e, de uma mensagem que chegou sem eles, o texto inteiro
 * quando ela termina. Mensagens diferentes ficam separadas por uma linha em branco.
 */
class TrechosDoCodex {
  private readonly comDelta = new Set<string>();
  private ultimaMensagem: string | null = null;

  constructor(private readonly aoObservar: (evento: EventoDoMotorDeChat) => void) {}

  traduzir(metodo: string, parametros: unknown): void {
    if (metodo === "item/agentMessage/delta") {
      const itemId = texto(parametros, "itemId");
      this.comDelta.add(itemId);
      this.emitir(itemId, texto(parametros, "delta"));
      return;
    }
    if (metodo === "item/completed") {
      const item = objeto(parametros, "item");
      const itemId = texto(item, "id");
      if (texto(item, "type") === "agentMessage" && !this.comDelta.has(itemId)) {
        this.emitir(itemId, texto(item, "text").trim());
      }
    }
  }

  private emitir(itemId: string, trecho: string): void {
    if (trecho === "") {
      return;
    }
    const separador = this.ultimaMensagem !== null && this.ultimaMensagem !== itemId ? "\n\n" : "";
    this.ultimaMensagem = itemId;
    this.aoObservar({ tipo: "trecho_da_resposta", texto: `${separador}${trecho}` });
  }
}
