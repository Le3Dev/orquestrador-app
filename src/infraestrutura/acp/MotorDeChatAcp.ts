import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { mensagemComHistorico } from "../../chat/HistoricoDoChat";
import type { EventoDoMotorDeChat, MotorDeChat, PerguntaAoMotorDeChat, ResultadoDaResposta, UsoDaResposta } from "../../chat/MotorDeChat";
import type { Plataforma } from "../../orquestracao/InstrucoesDoOrquestrador";
import {
  contextoDePermissaoDoChat,
  contextoDosArgumentosDoChat,
  DONO_DOS_PROCESSOS_DO_CHAT,
  MOTIVO_DO_CANCELAMENTO_DO_CHAT,
  PoliticaDoChatNosMotores,
} from "../chatNosMotores/PoliticaDoChatNosMotores";
import { ambienteSemSessaoPai } from "../claudecode/ArgumentosDoClaudeCode";
import { prepararPastaDeArtefatos } from "../claudecode/MotorClaudeCodeCli";
import { mensagemDoErro } from "../motores/ApoioDosMotores";
import { classificarFalhaDoMotor } from "../motores/ClassificadorDeFalhasDosMotores";
import { DetectorDeEnderecosLocais } from "../motores/DetectorDeEnderecosLocais";
import { objeto, texto } from "../motores/LeituraDeJson";
import { ContextoDePermissao } from "../motores/PoliticaDePermissao";
import { ErroJsonRpc, ProcessoEncerradoError } from "../motores/ProcessoJsonRpc";
import { AcompanhamentoDeProcessos } from "../sistema/RastreadorDeProcessosDeixados";
import { nomeDoExecutavel, RegistroDeProcessos } from "../sistema/RegistroDeProcessos";
import { acaoDaChamada, AdaptadorDeEventosAcp, lerChamadaDeFerramenta } from "./AdaptadorDeEventosAcp";
import { ExecucaoDaFachadaAcp, FachadaAcp, ImagemParaAcp, PedidoDePermissaoAcp, RespostaDePermissaoAcp } from "./FachadaAcp";
import { PerfilAcp } from "./PerfilAcp";

/** Quanto esperar o agente reagir ao `session/cancel` antes de derrubar o processo. */
export const ESPERA_DO_CANCELAMENTO_DO_CHAT_MS = 3_000;

/** A marca do bloco com as instruções do chat no prompt (o ACP não tem prompt de sistema). */
export const MARCA_DAS_INSTRUCOES_DO_CHAT = "instrucoes-do-chat";

/** Um pedaço de fala que é só "Info: <uma linha>": aviso que o Copilot CLI mistura com a fala (o mesmo do `AdaptadorDeEventosAcp`). */
const AVISO_DO_CLI = /^Info: [^\r\n]{1,400}$/;

export interface DependenciasDoAcpNoChat {
  perfil: PerfilAcp;
  registro?: RegistroDeProcessos | null;
  acompanhamento?: AcompanhamentoDeProcessos | null;
  plataforma?: Plataforma;
  versaoDoApp?: string;
  ambienteBase?: NodeJS.ProcessEnv;
}

/**
 * A execução do CLI do perfil (compartilhada com a chamada curta): o comando,
 * os argumentos do turno para o `contexto` e, no perfil que lê a configuração
 * de um arquivo (Gemini), o arquivo só do dono, sem servidor MCP, apagado por `limpar`.
 */
export async function montarExecucaoAcp(
  dependencias: DependenciasDoAcpNoChat,
  contexto: ContextoDePermissao,
  modelo: string,
  pasta: string,
  dono: { orquestradorId: string; sessaoId: string },
): Promise<{ execucao: ExecucaoDaFachadaAcp; limpar: () => Promise<void> }> {
  const { perfil } = dependencias;
  let pastaDaConfiguracao: string | null = null;
  let ambienteDaConfiguracao: Record<string, string> = {};
  const limpar = async (): Promise<void> => {
    if (pastaDaConfiguracao !== null) {
      await rm(pastaDaConfiguracao, { recursive: true, force: true }).catch(() => undefined);
    }
  };
  const porArquivo = perfil.configuracaoPorArquivo;
  if (porArquivo !== undefined) {
    try {
      pastaDaConfiguracao = path.join(tmpdir(), "orquestrador-agentes", randomUUID());
      await mkdir(pastaDaConfiguracao, { recursive: true, mode: 0o700 });
      const arquivo = path.join(pastaDaConfiguracao, "configuracao.json");
      await writeFile(arquivo, JSON.stringify(porArquivo.conteudo({ contexto, servidor: null })), { encoding: "utf8", mode: 0o600 });
      ambienteDaConfiguracao = porArquivo.ambiente(arquivo);
    } catch (erro) {
      await limpar();
      throw erro;
    }
  }
  const comando = perfil.comando();
  return {
    execucao: {
      executavel: comando.executavel,
      argumentos: [...comando.argumentosIniciais, ...perfil.argumentosDoTurno({ contexto, modelo })],
      pasta,
      ambiente: { ...perfil.ambiente(ambienteSemSessaoPai(dependencias.ambienteBase ?? process.env)), ...ambienteDaConfiguracao },
      dono,
      nomeDoCli: perfil.nomeDoCli,
      informacoesDoCliente: { nome: "orquestrador-de-agentes", versao: dependencias.versaoDoApp ?? "1.0.0" },
      ...(perfil.registrarExecutavel === true ? { executavelNoRegistro: nomeDoExecutavel(comando.executavel) } : {}),
    },
    limpar,
  };
}

/** O motivo legível de uma falha do agente ACP (compartilhado com a chamada curta). */
export function motivoDaFalhaAcp(perfil: PerfilAcp, erro: unknown, erroPadrao: string): string {
  const mensagem = mensagemDoErro(erro);
  if (erro instanceof ErroJsonRpc && perfil.ehFaltaDeLogin(erro.message, erro.codigo)) {
    return `O ${perfil.nomeDoCli} não está logado. Rode "${perfil.comoEntrar}" no terminal e tente de novo.`;
  }
  if (erro instanceof ProcessoEncerradoError && /ENOENT/.test(mensagem)) {
    return `O ${perfil.nomeDoCli} não foi encontrado nesta máquina. Instale-o (${perfil.comoInstalar}), rode "${perfil.comoEntrar}" e tente de novo.`;
  }
  if (classificarFalhaDoMotor([mensagem, erroPadrao]).causa === "limite_de_uso") {
    return `Limite de uso do ${perfil.nomeDoCli} atingido; tente de novo quando a cota renovar (${mensagem.slice(0, 300)}).`;
  }
  const detalhe = erroPadrao.trim() === "" ? "" : ` (${erroPadrao.trim().slice(0, 600)})`;
  return erro instanceof ProcessoEncerradoError
    ? `O ${perfil.nomeDoCli} encerrou sem devolver resposta: ${mensagem}${detalhe}`
    : `O ${perfil.nomeDoCli} devolveu um erro: ${mensagem}`;
}

/** O motivo de um prompt que parou sem terminar a resposta (`stopReason` diferente de `end_turn`). */
export function motivoDaParadaAcp(perfil: PerfilAcp, motivoDeParada: string): string {
  switch (motivoDeParada) {
    case "max_tokens":
      return `O ${perfil.nomeDoCli} parou por limite de tokens da resposta.`;
    case "max_turn_requests":
      return `O ${perfil.nomeDoCli} atingiu o limite de passos sem terminar.`;
    case "refusal":
      return `O ${perfil.nomeDoCli} recusou o pedido.`;
    default:
      return `O ${perfil.nomeDoCli} terminou de forma inesperada (${motivoDeParada}).`;
  }
}

/** O prompt de uma sessão nova: as instruções do chat num bloco antes da mensagem (o ACP não tem prompt de sistema). */
export function promptComInstrucoesDoChat(instrucoes: string, mensagem: string, instrucoesDoUsuario = ""): string {
  const doUsuario = instrucoesDoUsuario === "" ? "" : `${instrucoesDoUsuario}\n\n`;
  return `<${MARCA_DAS_INSTRUCOES_DO_CHAT}>\n${instrucoes}\n</${MARCA_DAS_INSTRUCOES_DO_CHAT}>\n\n${doUsuario}${mensagem}`;
}

/**
 * `MotorDeChat` sobre um CLI que fala o Agent Client Protocol (o GitHub
 * Copilot CLI, o Gemini CLI e os agentes cadastrados, cada um com o seu
 * `PerfilAcp`): um processo por pergunta, com o login do usuário no CLI.
 *
 * Sessão: a primeira pergunta abre uma sessão (`session/new`) e a informa em
 * `sessao_aberta`; as seguintes a retomam com `session/load` quando o agente
 * anuncia `loadSession` (o histórico que ele repete antes de responder o
 * `load` é ignorado). Sem isso, ou com a sessão perdida, abre outra e leva o
 * histórico resumido da conversa no início do prompt. O ACP não tem prompt de
 * sistema: as instruções do chat vão num bloco no começo do prompt de cada
 * sessão nova.
 *
 * Pasta: a raiz dos projetos. Permissões: cada `session/request_permission`
 * passa pela política do chat (`PoliticaDoChatNosMotores`), nunca "permitir
 * sempre"; sem autorização, a edição ou o comando negado vira o pedido de
 * autorização na tela. Por isso as negações do próprio CLI (as flags do
 * Copilot, o `tools.exclude` do Gemini) vão com o contexto de quem pode tudo
 * (`contextoDosArgumentosDoChat`): quem nega é o app. Sem servidor MCP do app.
 *
 * Os trechos da resposta são os `agent_message_chunk`, na ordem em que chegam.
 * Cancelamento: `session/cancel` e, sem reação, derruba o processo.
 */
export class MotorDeChatAcp implements MotorDeChat {
  private readonly plataforma: Plataforma;

  constructor(private readonly dependencias: DependenciasDoAcpNoChat) {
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
    const { perfil } = this.dependencias;
    const inicio = Date.now();
    let contexto: ContextoDePermissao;
    let montada: Awaited<ReturnType<typeof montarExecucaoAcp>>;
    let imagens: ImagemParaAcp[];
    try {
      await mkdir(pergunta.pastaDosProjetos, { recursive: true });
      contexto = contextoDePermissaoDoChat(pergunta, await prepararPastaDeArtefatos(pergunta.pastaDeArtefatos));
      imagens = await Promise.all(
        pergunta.anexos
          .filter((anexo) => anexo.categoria === "imagem")
          .map(async (anexo) => ({ tipoDeMidia: anexo.tipoDeMidia, base64: (await readFile(anexo.caminho)).toString("base64") })),
      );
      montada = await montarExecucaoAcp(
        this.dependencias,
        contextoDosArgumentosDoChat(contexto),
        pergunta.modelo,
        pergunta.pastaDosProjetos,
        { orquestradorId: DONO_DOS_PROCESSOS_DO_CHAT, sessaoId: pergunta.sessaoId },
      );
    } catch (erro) {
      return { sucesso: false, motivo: `Não foi possível preparar o ${perfil.nomeDoCli} para o chat: ${mensagemDoErro(erro)}`, uso: null };
    }

    const politica = new PoliticaDoChatNosMotores(contexto);
    const nomeDoTerminal = this.plataforma === "windows" ? "PowerShell" : "Bash";
    const adaptador = new AdaptadorDeEventosAcp({ detector: new DetectorDeEnderecosLocais(), nomeDoTerminal });
    let carregando = false;
    let sessaoAtual: string | null = null;
    let promptEmAndamento = false;
    let separarOProximoTrecho = false;

    const fachada = new FachadaAcp(
      montada.execucao,
      {
        aoAtualizar: (_sessaoId, atualizacao) => {
          // O histórico repetido por `session/load` não é desta pergunta.
          if (carregando) {
            return;
          }
          const tipo = texto(atualizacao, "sessionUpdate");
          if (tipo === "agent_message_chunk") {
            const pedaco = texto(objeto(atualizacao, "content"), "text");
            if (pedaco !== "" && !AVISO_DO_CLI.test(pedaco)) {
              aoObservar({ tipo: "trecho_da_resposta", texto: separarOProximoTrecho ? `\n\n${pedaco.trimStart()}` : pedaco });
              separarOProximoTrecho = false;
            }
          }
          for (const evento of adaptador.traduzir(atualizacao)) {
            if (evento.tipo === "ferramenta_do_orquestrador") {
              aoObservar({ tipo: "ferramenta_do_chat", ferramenta: evento.ferramenta, detalhe: evento.detalhe });
            } else if (evento.tipo === "texto_do_orquestrador") {
              // Uma fala fechada por uma ferramenta: a próxima começa num parágrafo novo.
              separarOProximoTrecho = true;
            }
          }
        },
        aoPedirPermissao: async (pedido) => this.decidirPermissao(pedido, politica, nomeDoTerminal),
      },
      this.dependencias.registro ?? null,
      this.dependencias.acompanhamento ?? null,
    );

    let temporizador: NodeJS.Timeout | undefined;
    const aoAbortar = (): void => {
      if (sessaoAtual === null || !promptEmAndamento) {
        fachada.derrubar();
        return;
      }
      fachada.cancelar(sessaoAtual);
      temporizador = setTimeout(() => fachada.derrubar(), ESPERA_DO_CANCELAMENTO_DO_CHAT_MS);
      temporizador.unref();
    };
    sinal.addEventListener("abort", aoAbortar, { once: true });

    let modeloUsado: string | null = null;
    const uso = (tokens: { tokensDeEntrada: number; tokensDeSaida: number } | null = null): UsoDaResposta => ({
      duracaoMs: Date.now() - inicio,
      tokensDeEntrada: tokens?.tokensDeEntrada ?? 0,
      tokensDeSaida: tokens?.tokensDeSaida ?? 0,
      modeloUsado,
    });

    try {
      const capacidades = await fachada.inicializar();
      let sessao: Awaited<ReturnType<FachadaAcp["novaSessao"]>> | undefined;
      if (pergunta.sessaoDoMotor !== null && capacidades.carregaSessao) {
        carregando = true;
        try {
          sessao = await fachada.carregarSessao(pergunta.sessaoDoMotor, pergunta.pastaDosProjetos, []);
        } catch (erro) {
          if (!(erro instanceof ErroJsonRpc) || perfil.ehFaltaDeLogin(erro.message, erro.codigo)) {
            throw erro;
          }
          // A sessão sumiu do agente: outra, com as instruções e o histórico resumido.
        } finally {
          carregando = false;
        }
      }
      const retomada = sessao !== undefined;
      sessao ??= await fachada.novaSessao(pergunta.pastaDosProjetos, []);
      sessaoAtual = sessao.sessaoId;
      modeloUsado = sessao.modeloAtual;
      aoObservar({ tipo: "sessao_aberta", sessaoDoMotor: sessao.sessaoId });

      const mensagem = mensagemComHistorico(pergunta.mensagem, pergunta.historico, retomada);
      promptEmAndamento = true;
      const resposta = await fachada.enviarPrompt(
        sessao.sessaoId,
        retomada ? mensagem : promptComInstrucoesDoChat(pergunta.instrucoes, mensagem, pergunta.instrucoesDoUsuario),
        capacidades.aceitaImagens ? imagens : [],
      );
      promptEmAndamento = false;
      fachada.resultadoChegou();
      adaptador.finalizar();

      // O Copilot responde `end_turn` (e não `cancelled`) ao cancelamento de um turno que estava numa ferramenta.
      if (sinal.aborted || resposta.motivoDeParada === "cancelled") {
        return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO_DO_CHAT, uso: uso(resposta.uso) };
      }
      if (resposta.motivoDeParada !== "end_turn") {
        return { sucesso: false, motivo: motivoDaParadaAcp(perfil, resposta.motivoDeParada), uso: uso(resposta.uso) };
      }
      return {
        sucesso: true,
        resposta: adaptador.respostaFinal,
        uso: uso(resposta.uso),
        autorizacaoPendente: politica.autorizacaoPendente,
        avisos: politica.avisos,
      };
    } catch (erro) {
      if (sinal.aborted) {
        return { sucesso: false, motivo: MOTIVO_DO_CANCELAMENTO_DO_CHAT, uso: null };
      }
      return { sucesso: false, motivo: motivoDaFalhaAcp(perfil, erro, fachada.erroPadrao), uso: sessaoAtual === null ? null : uso() };
    } finally {
      sinal.removeEventListener("abort", aoAbortar);
      if (temporizador !== undefined) {
        clearTimeout(temporizador);
      }
      await fachada.encerrarComCalma();
      await montada.limpar();
    }
  }

  /** Cada pedido passa pela política do chat; nunca "permitir sempre", que gravaria a liberação no CLI do usuário. */
  private decidirPermissao(pedido: PedidoDePermissaoAcp, politica: PoliticaDoChatNosMotores, nomeDoTerminal: string): RespostaDePermissaoAcp {
    const chamada = lerChamadaDeFerramenta(pedido.chamada);
    // O chat não leva o servidor MCP do app: nenhuma chamada é dele.
    const acao = acaoDaChamada(chamada, () => false);
    const ferramenta = chamada.tipo === "execute" ? nomeDoTerminal : chamada.titulo || chamada.tipo;
    const detalhe = acao.tipo === "comando" ? acao.comando : (chamada.caminhos[0] ?? chamada.titulo);
    const decisao = politica.julgar({ acao, ferramenta, detalhe, caminhos: chamada.caminhos });
    if (decisao.permitido) {
      const opcao = pedido.opcoes.find((item) => item.tipo === "allow_once");
      return opcao === undefined ? null : { opcaoId: opcao.id };
    }
    const recusa = pedido.opcoes.find((item) => item.tipo === "reject_once") ?? pedido.opcoes.find((item) => item.tipo === "reject_always");
    return recusa === undefined ? null : { opcaoId: recusa.id };
  }
}
