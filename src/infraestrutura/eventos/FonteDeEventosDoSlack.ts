import { EventoExterno } from "../../rotinas/EventoExterno";
import { ConsultaDeEventos, FonteDeEventos, ResultadoDaConsultaDeEventos } from "../../rotinas/FonteDeEventos";
import { MAXIMO_DE_CANAIS_VIGIADOS } from "../../rotinas/Gatilho";
import { BuscaHttp } from "./FonteDeEventosDoGitHub";

export interface DependenciasDaFonteDoSlack {
  /** O token do usuário (vem das Integrações; o app nunca o guarda aqui). */
  obterToken: () => Promise<string>;
  /** Padrão: `fetch`. */
  busca?: BuscaHttp | undefined;
  /** Padrão: o relógio do sistema. */
  agora?: (() => Date) | undefined;
}

const API = "https://slack.com/api";
/** O máximo que um app fora do Marketplace recebe por chamada em `conversations.history`. */
const MENSAGENS_POR_CONSULTA = 15;
/** Tipos de mensagem que contam: o resto (entrou no canal, mudou o tópico...) é ruído. */
const SUBTIPOS_ACEITOS = new Set([undefined, "bot_message", "thread_broadcast"]);

type Registro = Record<string, unknown>;

function registro(valor: unknown): Registro {
  return typeof valor === "object" && valor !== null ? (valor as Registro) : {};
}

function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor !== "" ? valor : null;
}

/** `ts` do Slack é "segundos.microssegundos" em texto; aqui vira milissegundos. */
function milissegundosDe(ts: string): number {
  return Math.floor(Number(ts) * 1000);
}

function mensagemDeErro(codigo: string, canal: string | null): string {
  switch (codigo) {
    case "not_in_channel":
    case "channel_not_found":
      return `canal "${canal ?? ""}" não encontrado ou sem acesso`;
    case "ratelimited":
      return "limite de uso do Slack atingido; tentará de novo no próximo ciclo";
    case "invalid_auth":
    case "token_expired":
    case "token_revoked":
    case "not_authed":
      return "o Slack recusou o acesso: conecte o Slack de novo";
    case "missing_scope":
      return "faltam permissões do Slack: conecte o Slack de novo";
    default:
      return codigo;
  }
}

/**
 * Traduz o Slack para eventos externos: as mensagens novas dos canais vigiados
 * (`conversations.history`). Quem sou eu e o endereço do espaço de trabalho vêm
 * de `auth.test` (uma vez; fica em memória). Por padrão as mensagens do próprio
 * usuário não contam.
 */
export class FonteDeEventosDoSlack implements FonteDeEventos {
  private readonly busca: BuscaHttp;
  private readonly agora: () => Date;
  private identidade: { usuario: string | null; endereco: string | null } | null = null;

  constructor(private readonly dependencias: DependenciasDaFonteDoSlack) {
    this.busca = dependencias.busca ?? fetch;
    this.agora = dependencias.agora ?? (() => new Date());
  }

  async buscar(consulta: ConsultaDeEventos, sinal?: AbortSignal): Promise<ResultadoDaConsultaDeEventos> {
    if (consulta.desde === null) {
      return { eventos: [], marcador: this.agora().toISOString() };
    }
    const canais = [...new Set(consulta.filtro.canais ?? [])].slice(0, MAXIMO_DE_CANAIS_VIGIADOS);
    const desdeMs = Date.parse(consulta.desde);
    const token = await this.dependencias.obterToken();
    const ignorarMinhas = consulta.filtro.ignorarMinhasMensagens ?? true;
    const identidade = await this.identidadeDe(token, sinal);

    const eventos: EventoExterno[] = [];
    for (const canal of canais) {
      for (const mensagem of await this.historico(canal, desdeMs, token, sinal)) {
        if (ignorarMinhas && identidade.usuario !== null && mensagem.user === identidade.usuario) {
          continue;
        }
        const evento = this.traduzir(canal, mensagem, identidade.endereco);
        if (evento !== null && evento.ocorridoEm.getTime() > desdeMs) {
          eventos.push(evento);
        }
      }
    }
    eventos.sort((a, b) => a.ocorridoEm.getTime() - b.ocorridoEm.getTime());
    const ultimo = eventos.at(-1);
    return { eventos, marcador: ultimo === undefined ? consulta.desde : ultimo.ocorridoEm.toISOString() };
  }

  private async chamar(metodo: string, corpo: Record<string, string>, token: string, sinal?: AbortSignal): Promise<Registro> {
    const init: RequestInit = {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(corpo).toString(),
    };
    if (sinal !== undefined) {
      init.signal = sinal;
    }
    const resposta = await this.busca(`${API}/${metodo}`, init);
    if (resposta.status === 429) {
      throw new Error(`Slack: ${mensagemDeErro("ratelimited", null)}.`);
    }
    if (!resposta.ok) {
      throw new Error(`Slack: o Slack respondeu HTTP ${resposta.status}.`);
    }
    const json = registro(await resposta.json());
    if (json.ok !== true) {
      throw new Error(`Slack: ${mensagemDeErro(texto(json.error) ?? "erro desconhecido", corpo.channel ?? null)}.`);
    }
    return json;
  }

  private async identidadeDe(token: string, sinal?: AbortSignal): Promise<{ usuario: string | null; endereco: string | null }> {
    if (this.identidade === null) {
      const json = await this.chamar("auth.test", {}, token, sinal);
      this.identidade = { usuario: texto(json.user_id), endereco: texto(json.url) };
    }
    return this.identidade;
  }

  private async historico(canal: string, desdeMs: number, token: string, sinal?: AbortSignal): Promise<Registro[]> {
    const json = await this.chamar(
      "conversations.history",
      { channel: canal, oldest: (desdeMs / 1000).toFixed(6), limit: String(MENSAGENS_POR_CONSULTA) },
      token,
      sinal,
    );
    return Array.isArray(json.messages) ? (json.messages as unknown[]).map(registro) : [];
  }

  private traduzir(canal: string, mensagem: Registro, endereco: string | null): EventoExterno | null {
    const ts = texto(mensagem.ts);
    const subtipo = texto(mensagem.subtype) ?? undefined;
    if (ts === null || mensagem.type !== "message" || !SUBTIPOS_ACEITOS.has(subtipo)) {
      return null;
    }
    try {
      return EventoExterno.criar({
        fonte: "slack",
        tipo: "mensagem",
        id: `${canal}/${ts}`,
        titulo: null,
        texto: texto(mensagem.text) ?? "",
        autor: texto(mensagem.user) ?? texto(mensagem.username) ?? texto(mensagem.bot_id),
        url: endereco === null ? null : `${endereco.replace(/\/+$/, "")}/archives/${canal}/p${ts.replace(".", "")}`,
        ocorridoEm: new Date(milissegundosDe(ts)).toISOString(),
        repositorio: null,
        canal,
      });
    } catch {
      return null;
    }
  }
}
