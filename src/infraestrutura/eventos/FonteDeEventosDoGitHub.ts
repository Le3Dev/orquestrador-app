import { EventoExterno, TipoDeEvento } from "../../rotinas/EventoExterno";
import { ConsultaDeEventos, FonteDeEventos, ResultadoDaConsultaDeEventos } from "../../rotinas/FonteDeEventos";

export type BuscaHttp = (url: string, opcoes?: RequestInit) => Promise<Response>;

export interface DependenciasDaFonteDoGitHub {
  /** O token de acesso vigente (vem das Integrações; o app nunca o guarda aqui). */
  obterToken: () => Promise<string>;
  /** Padrão: `fetch`. */
  busca?: BuscaHttp | undefined;
  /** Padrão: o relógio do sistema. */
  agora?: (() => Date) | undefined;
}

const API = "https://api.github.com";
const POR_PAGINA = 30;

type Registro = Record<string, unknown>;

function registro(valor: unknown): Registro {
  return typeof valor === "object" && valor !== null ? (valor as Registro) : {};
}

function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor !== "" ? valor : null;
}

function detalheDoErro(status: number, repositorio: string): string {
  switch (status) {
    case 401:
      return "o GitHub recusou o acesso: conecte o GitHub de novo";
    case 403:
      return "o GitHub negou o acesso ou o limite de uso foi atingido";
    case 404:
      return `repositório "${repositorio}" não encontrado ou sem acesso`;
    default:
      return `o GitHub respondeu HTTP ${status}`;
  }
}

/**
 * Traduz a API REST do GitHub para eventos externos: PRs abertos
 * (`GET /repos/{r}/pulls`), issues novas (`GET /repos/{r}/issues`, sem os PRs
 * que a API mistura) e CI quebrado (`GET /repos/{r}/actions/runs?status=failure`).
 * Nada daqui vaza para o domínio das Rotinas: só `EventoExterno`.
 */
export class FonteDeEventosDoGitHub implements FonteDeEventos {
  private readonly busca: BuscaHttp;
  private readonly agora: () => Date;

  constructor(private readonly dependencias: DependenciasDaFonteDoGitHub) {
    this.busca = dependencias.busca ?? fetch;
    this.agora = dependencias.agora ?? (() => new Date());
  }

  async buscar(consulta: ConsultaDeEventos, sinal?: AbortSignal): Promise<ResultadoDaConsultaDeEventos> {
    if (consulta.desde === null) {
      return { eventos: [], marcador: this.agora().toISOString() };
    }
    const desdeMs = Date.parse(consulta.desde);
    const token = await this.dependencias.obterToken();
    const eventos: EventoExterno[] = [];
    for (const repositorio of consulta.filtro.repositorios ?? []) {
      const itens = await this.listar(consulta.evento, repositorio, desdeMs, token, sinal);
      for (const item of itens) {
        const evento = this.traduzir(consulta.evento, repositorio, item);
        if (evento !== null && evento.ocorridoEm.getTime() > desdeMs) {
          eventos.push(evento);
        }
      }
    }
    eventos.sort((a, b) => a.ocorridoEm.getTime() - b.ocorridoEm.getTime());
    const ultimo = eventos.at(-1);
    return { eventos, marcador: ultimo === undefined ? consulta.desde : ultimo.ocorridoEm.toISOString() };
  }

  private caminho(evento: TipoDeEvento, repositorio: string, desde: number): string {
    const [dono = "", nome = ""] = repositorio.split("/");
    const base = `${API}/repos/${encodeURIComponent(dono)}/${encodeURIComponent(nome)}`;
    switch (evento) {
      case "pr_aberto":
        return `${base}/pulls?state=open&sort=created&direction=desc&per_page=${POR_PAGINA}`;
      case "issue_nova":
        // `since` filtra pela última atualização; a data de criação é conferida depois.
        return `${base}/issues?state=open&sort=created&direction=desc&per_page=${POR_PAGINA}&since=${encodeURIComponent(new Date(desde).toISOString())}`;
      default:
        return `${base}/actions/runs?status=failure&per_page=${POR_PAGINA}`;
    }
  }

  private async listar(
    evento: TipoDeEvento,
    repositorio: string,
    desde: number,
    token: string,
    sinal: AbortSignal | undefined,
  ): Promise<Registro[]> {
    const init: RequestInit = {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "orquestrador-de-agentes",
      },
    };
    if (sinal !== undefined) {
      init.signal = sinal;
    }
    const resposta = await this.busca(this.caminho(evento, repositorio, desde), init);
    if (!resposta.ok) {
      throw new Error(`GitHub (${repositorio}): ${detalheDoErro(resposta.status, repositorio)}.`);
    }
    const corpo: unknown = await resposta.json();
    const lista = evento === "ci_quebrado" ? registro(corpo).workflow_runs : corpo;
    return Array.isArray(lista) ? (lista as unknown[]).map(registro) : [];
  }

  private traduzir(tipo: TipoDeEvento, repositorio: string, item: Registro): EventoExterno | null {
    try {
      if (tipo === "ci_quebrado") {
        if (item.conclusion !== "failure") {
          return null;
        }
        const execucao = `${String(item.id)}/${String(item.run_attempt ?? 1)}`;
        const mensagem = texto(registro(item.head_commit).message);
        const ramo = texto(item.head_branch);
        return EventoExterno.criar({
          fonte: "github",
          tipo,
          id: `${repositorio}/runs/${execucao}`,
          titulo: `${texto(item.name) ?? "CI"}: ${texto(item.display_title) ?? "falhou"}`,
          texto: [ramo === null ? null : `Branch: ${ramo}`, mensagem === null ? null : `Commit: ${mensagem}`]
            .filter((parte) => parte !== null)
            .join("\n"),
          autor: texto(registro(item.actor).login),
          url: texto(item.html_url),
          ocorridoEm: String(item.updated_at),
          repositorio,
          canal: null,
        });
      }
      if (tipo === "issue_nova" && item.pull_request !== undefined) {
        return null;
      }
      return EventoExterno.criar({
        fonte: "github",
        tipo,
        id: `${repositorio}#${String(item.number)}`,
        titulo: texto(item.title),
        texto: texto(item.body) ?? "",
        autor: texto(registro(item.user).login),
        url: texto(item.html_url),
        ocorridoEm: String(item.created_at),
        repositorio,
        canal: null,
      });
    } catch {
      // Um item que a API devolveu fora do formato esperado não derruba os demais.
      return null;
    }
  }
}
