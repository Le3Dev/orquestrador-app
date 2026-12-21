import { randomUUID } from "node:crypto";
import { access, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { chaveDoBloco, EstadoDoBloco } from "../../orquestracao/BlocoDeConfiguracaoIncremental";
import { ComandosDoInit } from "../../orquestracao/ComandosDoMotor";
import { EventoDoMotor } from "../../orquestracao/EventoDeOrquestracao";
import {
  instrucoesDoOrquestrador,
  mensagemParaOOrquestrador,
  Plataforma,
} from "../../orquestracao/InstrucoesDoOrquestrador";
import { ABORTO_POR_SILENCIO, MotorDeAgentes, PedidoDeTurno, ResultadoDoTurno } from "../../orquestracao/MotorDeAgentes";
import { integracoesParaPedir } from "../../integracoes";
import { integracoesDoTurno } from "../mcp/integracoes/registro";
import { configuracaoMcpParaClaudeCode, RegistroDoTurnoMcp } from "../mcp/ServidorMcpDoApp";
import {
  abrirTurnoNoServidorMcp,
  FERRAMENTAS_DO_APP_NO_TURNO,
  FerramentasDoAppNoTurno,
  mensagemDoErro,
  PonteParaOServidorMcp,
} from "../motores/ApoioDosMotores";
import { AdaptadorDeEventosDoClaudeCode, falhaComCausa } from "./AdaptadorDeEventosDoClaudeCode";
import {
  configuracoesDaSessao,
  definicaoDosAgentes,
  delegaPeloApp,
  linhaDeEntrada,
  montarAmbiente,
  montarArgumentos,
} from "./ArgumentosDoClaudeCode";
import { FachadaClaudeCodeCli, SaidaDoClaudeCode } from "./FachadaClaudeCodeCli";
import { SondaDeEndereco, sondarEnderecoLocal } from "./SondaDeEnderecoLocal";
import { pastaDoClaude, slugDaPasta } from "./TranscricoesDoClaudeCode";

/**
 * Cria a pasta de artefatos (vai em `--add-dir`, precisa existir antes de o
 * processo iniciar) e devolve o caminho real dela. O Claude Code compara as
 * regras de permissão com o caminho real do arquivo: uma pasta com nome curto
 * do Windows (`C:\Users\LEANDR~1.CAN\…`) geraria uma regra que nunca casa, e a
 * gravação do artefato seria negada.
 */
export async function prepararPastaDeArtefatos(pasta: string): Promise<string> {
  await mkdir(pasta, { recursive: true });
  return realpath(pasta);
}

/** O que o `system/init` do Claude Code anuncia dos comandos de barra; nulo em outra mensagem. */
export function comandosDoInit(mensagem: unknown): ComandosDoInit | null {
  if (typeof mensagem !== "object" || mensagem === null) {
    return null;
  }
  const { type, subtype, slash_commands, skills, terminal_slash_commands } = mensagem as Record<string, unknown>;
  if (type !== "system" || subtype !== "init" || !Array.isArray(slash_commands)) {
    return null;
  }
  const nomes = (valor: unknown): string[] =>
    Array.isArray(valor) ? valor.filter((item): item is string => typeof item === "string" && item !== "") : [];
  return { slashCommands: nomes(slash_commands), skills: nomes(skills), terminal: nomes(terminal_slash_commands) };
}

/** A resposta de um `/compact` (o Claude Code não devolve texto nenhum). */
export const RESPOSTA_DA_COMPACTACAO = "Histórico da conversa compactado.";

/** O evento do stream-json que marca a compactação do histórico pelo Claude Code. */
export function ehFronteiraDeCompactacao(mensagem: unknown): boolean {
  if (typeof mensagem !== "object" || mensagem === null) {
    return false;
  }
  const { type, subtype } = mensagem as { type?: unknown; subtype?: unknown };
  return type === "system" && subtype === "compact_boundary";
}

export interface UsoDoCli {
  entrada: number;
  criacaoDeCache: number;
  leituraDeCache: number;
  saida: number;
}

/** Soma em `acumulado` o `usage` de um evento `result` do CLI (um processo pode emitir mais de um). */
export function somarUsoDoCli(acumulado: UsoDoCli, mensagem: unknown): void {
  if (typeof mensagem !== "object" || mensagem === null || (mensagem as { type?: unknown }).type !== "result") {
    return;
  }
  const uso = (mensagem as { usage?: unknown }).usage;
  if (typeof uso !== "object" || uso === null) {
    return;
  }
  const numero = (chave: string): number => {
    const valor = (uso as Record<string, unknown>)[chave];
    return typeof valor === "number" && Number.isFinite(valor) ? valor : 0;
  };
  acumulado.entrada += numero("input_tokens");
  acumulado.criacaoDeCache += numero("cache_creation_input_tokens");
  acumulado.leituraDeCache += numero("cache_read_input_tokens");
  acumulado.saida += numero("output_tokens");
}

/**
 * Se a sessão do turno já tem transcrição gravada na pasta da conta
 * (`<config>/projects/<slug da pasta>/<sessao>.jsonl`), embora o app não a
 * tenha visto nascer: acontece quando o turno caiu (limite de uso, parada)
 * depois de o Claude Code gravar a sessão e antes do `init`. Criá-la de novo
 * com `--session-id` falharia com "Session ID … is already in use"; com ela
 * gravada, o turno a retoma (`--resume`).
 */
export async function sessaoJaGravada(
  pedido: {
    sessaoId: string;
    pastaDeTrabalho: { caminho: string };
    pastaDeConfiguracaoDoClaude?: string | null;
  },
  ambiente: NodeJS.ProcessEnv = process.env,
): Promise<boolean> {
  if (pedido.sessaoId === "") {
    return false;
  }
  const pastaDaConta = pedido.pastaDeConfiguracaoDoClaude;
  const configuracao =
    pastaDaConta !== undefined && pastaDaConta !== null && pastaDaConta !== "" ? pastaDaConta : pastaDoClaude(ambiente);
  const transcricao = path.join(
    configuracao,
    "projects",
    slugDaPasta(pedido.pastaDeTrabalho.caminho),
    `${pedido.sessaoId}.jsonl`,
  );
  try {
    await access(transcricao);
    return true;
  } catch {
    return false;
  }
}

/** Intervalo mínimo entre dois avisos de `aoReceberLinha`. */
export const INTERVALO_DOS_AVISOS_DE_LINHA_MS = 1_000;

/** O motivo da falha de um turno que a vigia encerrou, com o nome do motor ("sem notícias do Codex."). */
export function motivoDoSilencio(nomeDoMotor: string): string {
  return `Encerrado pela autorrecuperação: sem notícias do ${nomeDoMotor}.`;
}

export const MOTIVO_DO_SILENCIO = motivoDoSilencio("Claude");

/** Chama `aviso` na primeira vez e depois no máximo uma vez a cada `intervaloMs`. */
export function limitarAvisos(aviso: () => void, intervaloMs: number, agora: () => number = Date.now): () => void {
  let ultimo: number | null = null;
  return () => {
    const instante = agora();
    if (ultimo !== null && instante - ultimo < intervaloMs) {
      return;
    }
    ultimo = instante;
    aviso();
  };
}

function descreverSaidaSemResultado(saida: SaidaDoClaudeCode): string {
  const detalhe = saida.erroPadrao.slice(0, 600);
  const codigo = saida.codigoDeSaida === null ? "" : ` (código ${saida.codigoDeSaida})`;
  return detalhe === ""
    ? `O Claude Code encerrou sem devolver resposta${codigo}.`
    : `O Claude Code encerrou sem devolver resposta${codigo}: ${detalhe}`;
}

/**
 * `MotorDeAgentes` sobre o Claude Code em modo headless: um processo
 * `claude -p` por turno, com o login da assinatura do usuário.
 *
 * Cada turno grava as instruções e a definição dos Subagentes em uma pasta
 * temporária própria, apagada ao final — dois Orquestradores rodando ao mesmo
 * tempo nunca compartilham arquivos. A pasta de artefatos do Orquestrador, ao
 * contrário, é permanente: o motor só a cria, se faltar.
 *
 * A `plataforma` do computador decide a sintaxe dos comandos ensinados aos
 * agentes (regra dos servidores).
 *
 * Com o `servidorMcp` do app, o turno que liga ferramentas dele (o navegador
 * do agente e a delegação de subtarefas; `ferramentasDoTurno` decide quais) é
 * registrado no servidor, ganha um `--mcp-config` num arquivo temporário e tem
 * o registro encerrado (token revogado) ao fim, inclusive em falha e
 * cancelamento. Com a delegação pelo app (os subagentes são do Codex ou do
 * Copilot), o Orquestrador não lança subagentes do Claude Code: sem `--agents`
 * e sem a ferramenta `Agent`, e as instruções mandam delegar pela ferramenta
 * `delegar_subtarefas`.
 *
 * Este motor só executa o Claude Code: o Codex e o Copilot têm o próprio motor
 * (`montarMotores`), e o `RoteadorDeMotores` — o único ponto de entrada do
 * `ServicoDeOrquestracao` — manda cada turno ao certo.
 */
export class MotorClaudeCodeCli implements MotorDeAgentes {
  constructor(
    private readonly fachada: FachadaClaudeCodeCli,
    private readonly sondar: SondaDeEndereco = sondarEnderecoLocal,
    private readonly plataforma: Plataforma = "unix",
    private readonly servidorMcp: PonteParaOServidorMcp | null = null,
    private readonly ferramentasDoTurno: FerramentasDoAppNoTurno = FERRAMENTAS_DO_APP_NO_TURNO,
    /** Recebe os comandos de barra que o `init` de cada turno anunciou (o catálogo do `/` na tela). */
    private readonly aoConhecerComandos: ((orquestradorId: string, comandos: ComandosDoInit) => void) | null = null,
  ) {}

  async executarTurno(
    pedidoRecebido: PedidoDeTurno,
    aoObservar: (evento: EventoDoMotor) => void,
    sinal: AbortSignal,
    aoReceberLinha?: () => void,
  ): Promise<ResultadoDoTurno> {
    const pastaTemporaria = path.join(tmpdir(), "orquestrador-agentes", randomUUID());
    const arquivos = {
      agentes: path.join(pastaTemporaria, "agentes.json"),
      instrucoes: path.join(pastaTemporaria, "instrucoes.txt"),
      configuracoes: path.join(pastaTemporaria, "configuracoes.json"),
      mcp: path.join(pastaTemporaria, "mcp.json"),
    };

    let registroMcp: RegistroDoTurnoMcp | null = null;
    try {
      // Só o dono lê a pasta: o `mcp.json` leva o token do turno.
      await mkdir(pastaTemporaria, { recursive: true, mode: 0o700 });
      const pedido = {
        ...pedidoRecebido,
        pastaDeArtefatos: await prepararPastaDeArtefatos(pedidoRecebido.pastaDeArtefatos),
        sessaoIniciada: pedidoRecebido.sessaoIniciada || (await sessaoJaGravada(pedidoRecebido)),
      };
      const ligadasPeloApp = this.ferramentasDoTurno(pedido);
      try {
        registroMcp = abrirTurnoNoServidorMcp(this.servidorMcp, ligadasPeloApp, pedido.orquestradorId);
      } catch (erro) {
        return {
          sucesso: false,
          motivo: `Não foi possível ligar as ferramentas do app a este turno: ${mensagemDoErro(erro)}`,
          uso: null,
        };
      }
      // Sem registro (sem servidor ou nenhum grupo ligado): o turno segue sem MCP.
      const ferramentasDoApp = registroMcp === null ? {} : ligadasPeloApp;
      if (registroMcp !== null) {
        await writeFile(arquivos.mcp, JSON.stringify(configuracaoMcpParaClaudeCode(registroMcp)), {
          encoding: "utf8",
          mode: 0o600,
        });
      }
      // Os subagentes são do Codex ou do Copilot: o Orquestrador delega pela ferramenta do app e não lança
      // subagentes do Claude Code (sem `--agents`, sem a ferramenta `Agent`).
      const delegacao = delegaPeloApp(ferramentasDoApp);
      if (!delegacao) {
        await writeFile(
          arquivos.agentes,
          JSON.stringify(definicaoDosAgentes(pedido, this.plataforma, ferramentasDoApp)),
          "utf8",
        );
      }
      await writeFile(arquivos.instrucoes, instrucoesDoOrquestrador(pedido.pastaDeTrabalho, delegacao), "utf8");
      const configuracoes = configuracoesDaSessao(pedido);
      if (configuracoes !== null) {
        await writeFile(arquivos.configuracoes, JSON.stringify(configuracoes), "utf8");
      }

      // Só as imagens vão inline; os documentos o agente abre pelo caminho, citado na mensagem.
      const imagens = await Promise.all(
        pedido.anexos
          .filter((anexo) => anexo.categoria === "imagem")
          .map(async (imagem) => ({
            tipoDeMidia: imagem.tipoDeMidia,
            base64: (await readFile(imagem.caminho)).toString("base64"),
          })),
      );
      const bloco: { estado: EstadoDoBloco | null } = { estado: null };
      // O Claude Code compactou o histórico: o bloco completo antigo pode ter saído dele.
      let historicoCompactado = false;
      const usoDoCli = { entrada: 0, criacaoDeCache: 0, leituraDeCache: 0, saida: 0 };
      // Comando de barra: o texto vai cru (o Claude Code só o reconhece no começo da mensagem), sem o bloco de
      // configuração; o estado do bloco fica como estava, para o próximo pedido normal receber o mesmo.
      const comando = pedido.comando ?? null;
      const texto = comando !== null ? pedido.texto : mensagemParaOOrquestrador(
        pedido.texto,
        pedido.configuracao,
        pedido.anexos,
        pedido.modo,
        pedido.pastaDeArtefatos,
        pedido.instrucoes,
        pedido.revogarInstrucoesAnteriores,
        pedido.subagentesProntos,
        this.plataforma,
        pedido.itensLigados ?? [],
        pedido.previasAbertas ?? [],
        pedido.contextoDaTroca,
        delegacao,
        pedido.vinculados ?? [],
        pedido.origemDaMensagem ?? null,
        integracoesDoTurno(ferramentasDoApp),
        integracoesParaPedir(pedido.orquestradorId),
        {
          // Sessão nova (sem histórico para retomar): o bloco vai completo.
          anterior: pedido.sessaoIniciada ? pedido.blocoDaSessao : null,
          chave: chaveDoBloco([
            pedido.sessaoId,
            pedido.motor,
            String(pedido.configuracao.modeloDoOrquestrador),
            pedido.pastaDeConfiguracaoDoClaude,
          ]),
          registrar: (estado) => {
            bloco.estado = estado;
          },
        },
      );

      const adaptador = new AdaptadorDeEventosDoClaudeCode();
      // Endereços citados num comando ou na fala de um agente: só viram prévia
      // se responderem. O turno espera estas conferências (no máximo poucos
      // segundos) para o anúncio não chegar depois do fim do turno.
      // Um endereço citado de novo enquanto ainda é conferido não é sondado duas vezes.
      const conferencias: Promise<void>[] = [];
      const emConferencia = new Set<string>();
      const conferirCitados = (): void => {
        for (const url of adaptador.retirarCandidatos()) {
          if (emConferencia.has(url)) {
            continue;
          }
          emConferencia.add(url);
          conferencias.push(
            this.sondar(url)
              .then(
                (noAr) => {
                  if (noAr && !sinal.aborted) {
                    for (const evento of adaptador.confirmarEndereco(url)) {
                      aoObservar(evento);
                    }
                  }
                },
                () => undefined,
              )
              .finally(() => emConferencia.delete(url)),
          );
        }
      };
      const inicio = Date.now();
      const saida = await this.fachada.executar(
        {
          argumentos: montarArgumentos(pedido, arquivos, ferramentasDoApp),
          pasta: pedido.pastaDeTrabalho.caminho,
          ambiente: montarAmbiente(process.env, pedido),
          entrada: linhaDeEntrada(texto, imagens),
          dono: { orquestradorId: pedido.orquestradorId, sessaoId: pedido.sessaoId },
        },
        (mensagem) => {
          historicoCompactado ||= ehFronteiraDeCompactacao(mensagem);
          const doInit = this.aoConhecerComandos === null ? null : comandosDoInit(mensagem);
          if (doInit !== null) {
            this.aoConhecerComandos?.(pedido.orquestradorId, doInit);
          }
          somarUsoDoCli(usoDoCli, mensagem);
          for (const evento of adaptador.traduzir(mensagem)) {
            aoObservar(evento);
          }
          conferirCitados();
        },
        sinal,
        aoReceberLinha === undefined ? undefined : limitarAvisos(aoReceberLinha, INTERVALO_DOS_AVISOS_DE_LINHA_MS),
      );
      await Promise.all(conferencias);

      const lido = adaptador.resultado;
      const resultado =
        comando !== null && historicoCompactado && lido?.sucesso === true && lido.resposta.trim() === ""
          ? { ...lido, resposta: RESPOSTA_DA_COMPACTACAO }
          : lido;
      if (historicoCompactado) {
        pedido.aoEnviarBloco?.(null);
      } else if (bloco.estado !== null && resultado?.sucesso === true) {
        pedido.aoEnviarBloco?.(bloco.estado);
      }
      console.info(
        `[claude-code] Turno do orquestrador ${pedido.orquestradorId}: tokens do CLI input=${usoDoCli.entrada} cache_creation=${usoDoCli.criacaoDeCache} cache_read=${usoDoCli.leituraDeCache} output=${usoDoCli.saida}; ${comando !== null ? `comando /${comando.nome}` : `bloco de configuração ${bloco.estado === null || bloco.estado.pedidos === 1 ? "completo" : "incremental"}`}${historicoCompactado ? "; histórico compactado" : ""}`,
      );
      // A autorrecuperação derrubou o processo: o que ele disse por último não importa.
      if (sinal.aborted && sinal.reason === ABORTO_POR_SILENCIO) {
        return { sucesso: false, causa: "silencio", motivo: MOTIVO_DO_SILENCIO, uso: resultado?.uso ?? null };
      }
      if (resultado === null) {
        return falhaComCausa(descreverSaidaSemResultado(saida), [saida.erroPadrao], adaptador.pistasDaFalha, null);
      }
      // O `result` não disse a causa: o stderr às vezes diz (um ECONNRESET, um 529).
      if (!resultado.sucesso && (resultado.causa ?? "outro") === "outro" && saida.erroPadrao !== "") {
        const pelaSaida = falhaComCausa(
          resultado.motivo,
          [resultado.motivo, saida.erroPadrao],
          adaptador.pistasDaFalha,
          resultado.uso,
        );
        if (pelaSaida.causa !== "outro") {
          return pelaSaida;
        }
      }
      // O `duration_ms` do Claude Code não conta a espera por Subagentes em
      // segundo plano; o tempo que interessa é o de relógio, do início ao fim.
      return resultado.uso === null
        ? resultado
        : { ...resultado, uso: { ...resultado.uso, duracaoMs: Date.now() - inicio } };
    } finally {
      // O token do turno deixa de valer, e o arquivo que o guardava é apagado.
      registroMcp?.encerrar();
      await rm(pastaTemporaria, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
