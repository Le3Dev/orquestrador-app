import path from "node:path";

import type { AcaoQuePedeAutorizacao, AutorizacaoPendente } from "../../chat/MensagemDoChat";
import type { PerguntaAoMotorDeChat } from "../../chat/MotorDeChat";
import { AcaoDoAgente, ContextoDePermissao, DecisaoDePermissao, decidirPermissao } from "../motores/PoliticaDePermissao";

/** Dono dos processos do chat no registro de processos (não é um Orquestrador): o mesmo do Claude Code. */
export { DONO_DOS_PROCESSOS_DO_CHAT } from "../claudecode/MotorDeChatClaudeCodeCli";

/** Motivo de uma resposta cancelada, o mesmo do chat no Claude Code. */
export const MOTIVO_DO_CANCELAMENTO_DO_CHAT = "Cancelada.";

/** O detalhe de uma ação na lista de atividades e nos avisos. */
const TAMANHO_DO_DETALHE = 160;

/** Um comando pode ser um script inteiro; a tela precisa só de o reconhecer (o mesmo do Claude Code). */
const TAMANHO_DO_DETALHE_DA_PENDENCIA = 500;

/**
 * As permissões de uma pergunta do chat na política única dos motores
 * (`decidirPermissao`), com as mesmas regras do chat no Claude Code:
 * - sem autorização, só leitura e pesquisa (nível `leitura`), mais gravar na
 *   pasta de artefatos, que a política libera em qualquer nível;
 * - com autorização, editar e rodar comandos dentro da raiz dos projetos
 *   (`edicao_e_comandos`), com commit e push liberados (o usuário os pede na
 *   mensagem, como no Claude Code) e o push forçado sempre negado.
 */
export function contextoDePermissaoDoChat(
  pergunta: Pick<PerguntaAoMotorDeChat, "alteracoesAutorizadas" | "pastaDosProjetos" | "pastaDosAnexos">,
  pastaDeArtefatos: string,
): ContextoDePermissao {
  return {
    nivel: pergunta.alteracoesAutorizadas ? "edicao_e_comandos" : "leitura",
    modo: "execucao",
    pastaDeTrabalho: pergunta.pastaDosProjetos,
    pastaDeArtefatos,
    pastaDosAnexos: pergunta.pastaDosAnexos,
    permiteCommitEPush: pergunta.alteracoesAutorizadas,
  };
}

/**
 * O contexto que vai aos argumentos e à configuração do CLI (as negações que o
 * Copilot e o Antigravity aplicam sozinhos): o de quem pode tudo. No chat, quem
 * nega é sempre o app, para a edição ou o comando negado virar o pedido de
 * autorização na tela; com a negação no CLI, o agente nem tentaria (ou o CLI
 * negaria calado) e o usuário não teria o que autorizar.
 */
export function contextoDosArgumentosDoChat(contexto: ContextoDePermissao): ContextoDePermissao {
  return { ...contexto, nivel: "edicao_e_comandos", modo: "execucao", permiteCommitEPush: true };
}

/** Arquivos de ambiente (`.env`, `.env.local`, `.env.production`…): podem guardar segredos. */
export function ehArquivoDeAmbiente(caminho: string): boolean {
  return /^\.env(?:$|[.\w-])/i.test(path.basename(caminho.trim().replace(/[\\/]+$/, "")));
}

/** O comando cita um arquivo de ambiente (`cat .env`, `type C:\app\.env.local`). */
export function comandoCitaArquivoDeAmbiente(comando: string): boolean {
  return /(?:^|[\s"'`=/\\:(])\.env(?:$|[\s"'`;|&)]|[.\w-])/i.test(comando);
}

const MOTIVO_DO_AMBIENTE = "Arquivos .env* são bloqueados no chat: podem guardar segredos.";

/** O que o agente quer fazer, como a política do chat o julga. */
export interface PedidoDoAgenteNoChat {
  acao: AcaoDoAgente;
  /** O nome da ferramenta na tela (`PowerShell`, `Edit`, `Read`...). */
  ferramenta: string;
  /** O caminho do arquivo ou o comando. */
  detalhe: string;
  /** Os arquivos que a ação toca (para a leitura dos `.env*`). */
  caminhos?: readonly string[];
}

/**
 * A política de permissões do chat nos motores que perguntam ao app (Codex e
 * ACP), com o que cada negação vira para a tela: o mesmo resultado do chat no
 * Claude Code (`AdaptadorDeEventosDoChat`). Uma instância por pergunta.
 *
 * - Sem autorização, a primeira edição ou o primeiro comando negado vira a
 *   `autorizacaoPendente` (as negações seguintes são cobertas pela mesma
 *   autorização);
 * - o resto (leitura de `.env*`, push forçado, a linha Co-authored-by, mudar o
 *   modo do agente, qualquer negação com as alterações já autorizadas) vira
 *   aviso, como uma regra fixa do app.
 */
export class PoliticaDoChatNosMotores {
  private pendente: AutorizacaoPendente | null = null;
  private readonly avisosRegistrados = new Set<string>();

  constructor(private readonly contexto: ContextoDePermissao) {}

  get autorizacaoPendente(): AutorizacaoPendente | null {
    return this.pendente;
  }

  get avisos(): string[] {
    return [...this.avisosRegistrados];
  }

  julgar(pedido: PedidoDoAgenteNoChat): DecisaoDePermissao {
    const { acao, ferramenta, detalhe } = pedido;
    // Como no Claude Code (`Read(.env*)` negado): autorizar não libera, então vira aviso.
    const leAmbiente =
      (acao.tipo === "leitura" && (pedido.caminhos ?? []).some(ehArquivoDeAmbiente)) ||
      (acao.tipo === "comando" && comandoCitaArquivoDeAmbiente(acao.comando));
    if (leAmbiente) {
      this.avisar(ferramenta, detalhe);
      return { permitido: false, motivo: MOTIVO_DO_AMBIENTE };
    }
    const decisao = decidirPermissao(acao, this.contexto);
    if (decisao.permitido) {
      return decisao;
    }
    const pede = acaoQuePedeAutorizacao(acao);
    if (pede !== null && this.contexto.nivel === "leitura") {
      this.pendente ??= { acao: pede, detalhe: detalhe.slice(0, TAMANHO_DO_DETALHE_DA_PENDENCIA) };
      return decisao;
    }
    this.avisar(ferramenta, detalhe);
    return decisao;
  }

  private avisar(ferramenta: string, detalhe: string): void {
    this.avisosRegistrados.add(`Bloqueado pelas permissões do chat: ${ferramenta} · ${detalhe.slice(0, TAMANHO_DO_DETALHE)}`);
  }
}

/** Editar ou rodar comando: o que a autorização do usuário libera. */
function acaoQuePedeAutorizacao(acao: AcaoDoAgente): AcaoQuePedeAutorizacao | null {
  switch (acao.tipo) {
    case "escrita":
      return "editar";
    case "comando":
      return "rodar_comando";
    default:
      return null;
  }
}
