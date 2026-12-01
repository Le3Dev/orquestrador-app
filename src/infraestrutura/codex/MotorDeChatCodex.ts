import { mkdir } from "node:fs/promises";
import path from "node:path";

import { mensagemComHistorico } from "../../chat/HistoricoDoChat";
import type { EventoDoMotorDeChat, MotorDeChat, PerguntaAoMotorDeChat, ResultadoDaResposta, UsoDaResposta } from "../../chat/MotorDeChat";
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
import { modoDoSandbox, politicaDeSandboxDoTurno, POLITICA_DE_APROVACAO_DO_CODEX } from "./ArgumentosDoCodex";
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
      titulo: "Orquestrador de Agentes",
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

  constructor(private readonly dependencias: DependenciasDoCodexNoChat) {
    this.plataforma = dependencias.plataforma ?? "unix";
  }

  async responder(
    pergunta: PerguntaAoMotorDeChat,
    aoObservar: (evento: EventoDoMotorDeChat) => void,
    sinal: AbortSignal,
  ): Promise<ResultadoDaResposta> {
    if (sinal.aborted) {
      return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO_DO_CHAT, uso: null };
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
          trechos.traduzir(metodo, parametros);
          for (const evento of adaptador.traduzir(metodo, parametros)) {
            if (evento.tipo === "ferramenta_do_orquestrador") {
              aoObservar({ tipo: "ferramenta_do_chat", ferramenta: evento.ferramenta, detalhe: evento.detalhe });
            } else if (evento.tipo === "uso_da_cota") {
              aoObservar({ tipo: "uso_da_cota", janelas: evento.janelas });
            }
          }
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
