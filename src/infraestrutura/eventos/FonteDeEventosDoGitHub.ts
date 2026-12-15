import { ErroDeIntegracao } from "../../integracoes";
import { criarEventoExterno, EventoExterno, NovoEventoExterno } from "../../rotinas/EventoExterno";
import { FonteDeEventos } from "../../rotinas/FonteDeEventos";
import { DadosDoGatilhoDeEventoDa, EventoDoGitHub } from "../../rotinas/Gatilho";
import {
  comPrazo,
  DependenciasDaFonteDeEventos,
  ErroDaFonteDeEventos,
  esperaInformada,
  falhaDeRede,
  LIMITE_DE_EVENTOS_POR_CONSULTA,
  PRAZO_DA_CHAMADA_EM_MS,
  registroDe,
  segundosDoRetryAfter,
  textoOuNulo,
} from "./ApoioDasFontesDeEventos";

const BASE = "https://api.github.com";
const NOME = "o GitHub";
/** A API de issues devolve também os pull requests: pede-se mais para sobrar issue depois de tirá-los. */
const ITENS_POR_PAGINA_DE_ISSUES = 100;

type Item = Record<string, unknown>;

/**
 * Camada anticorrupção: traduz pull requests, issues e execuções de workflow
 * da API REST do GitHub em `EventoExterno`. Usa o login feito em
 * Configurações > Integrações (basta estar conectado).
 *
 * Uma chamada por consulta, sem paginar: vêm os itens mais recentes e, se
 * houver mais novidades que o limite, devolve as mais antigas delas (as demais
 * chegam na consulta seguinte, quando o marcador da Rotina andar).
 *
 * Os instantes do GitHub têm precisão de segundo: o evento do mesmo instante de
 * `desde` é devolvido, e a Rotina o barra pela identidade se já o tratou.
 */
export class FonteDeEventosDoGitHub implements FonteDeEventos<"github"> {
  readonly fonte = "github" as const;
  private readonly fetch: typeof fetch;
  private readonly prazoEmMs: number;

  constructor(private readonly dependencias: DependenciasDaFonteDeEventos) {
    this.fetch = dependencias.fetch ?? fetch;
    this.prazoEmMs = dependencias.prazoEmMs ?? PRAZO_DA_CHAMADA_EM_MS;
  }

  async buscarDesde(gatilho: DadosDoGatilhoDeEventoDa<"github">, desde: Date): Promise<EventoExterno[]> {
    const repositorio = gatilho.repositorio;
    const novos = await this.novosEventos(gatilho.evento, repositorio, desde);
    const eventos: EventoExterno[] = [];
    for (const novo of novos) {
      try {
        const evento = criarEventoExterno(novo);
        if (evento.ocorridoEm.getTime() >= desde.getTime()) {
          eventos.push(evento);
        }
      } catch {
        // Item sem identidade ou sem data: não é um evento que se possa tratar.
      }
    }
    return eventos
      .sort((a, b) => a.ocorridoEm.getTime() - b.ocorridoEm.getTime())
      .slice(0, LIMITE_DE_EVENTOS_POR_CONSULTA);
  }

  private async novosEventos(evento: EventoDoGitHub, repositorio: string, desde: Date): Promise<NovoEventoExterno[]> {
    const caminho = `/repos/${repositorio.split("/").map(encodeURIComponent).join("/")}`;
    switch (evento) {
      case "pr_aberto": {
        const consulta = new URLSearchParams({
          state: "all",
          sort: "created",
          direction: "desc",
          per_page: String(LIMITE_DE_EVENTOS_POR_CONSULTA),
        });
        const itens = listaDe(await this.chamar(`${caminho}/pulls?${consulta.toString()}`, repositorio));
        return itens.map((pr) => ({
          id: `github:pr:${repositorio}#${String(pr.number)}`,
          fonte: "github",
          evento: "pr_aberto",
          ocorridoEm: String(pr.created_at),
          titulo: String(pr.title ?? ""),
          autor: textoOuNulo(registroDe(pr.user).login),
          link: textoOuNulo(pr.html_url),
          texto: textoOuNulo(pr.body),
        }));
      }
      case "issue_nova": {
        // `since` filtra pela última atualização (e não pela criação): só reduz a lista; a criação é conferida depois.
        const consulta = new URLSearchParams({
          state: "all",
          sort: "created",
          direction: "desc",
          since: semMilissegundos(desde),
          per_page: String(ITENS_POR_PAGINA_DE_ISSUES),
        });
        const itens = listaDe(await this.chamar(`${caminho}/issues?${consulta.toString()}`, repositorio));
        return itens
          .filter((issue) => issue.pull_request === undefined || issue.pull_request === null)
          .map((issue) => ({
            id: `github:issue:${repositorio}#${String(issue.number)}`,
            fonte: "github",
            evento: "issue_nova",
            ocorridoEm: String(issue.created_at),
            titulo: String(issue.title ?? ""),
            autor: textoOuNulo(registroDe(issue.user).login),
            link: textoOuNulo(issue.html_url),
            texto: textoOuNulo(issue.body),
          }));
      }
      case "ci_quebrado": {
        // `status` aceita a conclusão: só as execuções que falharam. Vale o instante em que a execução terminou
        // (`updated_at`), e não o de criação: a que começou antes de `desde` e falhou depois também conta.
        const consulta = new URLSearchParams({ status: "failure", per_page: String(LIMITE_DE_EVENTOS_POR_CONSULTA) });
        const resposta = registroDe(await this.chamar(`${caminho}/actions/runs?${consulta.toString()}`, repositorio));
        return listaDe(resposta.workflow_runs)
          .filter((execucao) => execucao.conclusion === "failure")
          .map((execucao) => {
            const workflow = textoOuNulo(execucao.name) ?? "Workflow";
            const ramo = textoOuNulo(execucao.head_branch);
            const numero = typeof execucao.run_number === "number" ? ` (execução nº ${execucao.run_number})` : "";
            return {
              id: `github:run:${String(execucao.id)}`,
              fonte: "github",
              evento: "ci_quebrado",
              ocorridoEm: String(execucao.updated_at ?? execucao.created_at),
              titulo: `${workflow}: ${textoOuNulo(execucao.display_title) ?? "execução com falha"}`,
              autor: textoOuNulo(registroDe(execucao.actor).login),
              link: textoOuNulo(execucao.html_url),
              texto: `O workflow "${workflow}" falhou${ramo === null ? "" : ` no ramo ${ramo}`}${numero}.`,
            };
          });
      }
    }
  }

  private chamar(caminhoComConsulta: string, repositorio: string): Promise<unknown> {
    return comPrazo("O GitHub", this.prazoEmMs, async (sinal) => {
      const token = await this.dependencias.tokenValido("github");
      try {
        const resposta = await this.fetch(`${BASE}${caminhoComConsulta}`, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "orquestrador-de-agentes",
          },
          signal: sinal,
        });
        if (!resposta.ok) {
          throw erroDaResposta(resposta, repositorio);
        }
        return (await resposta.json()) as unknown;
      } catch (erro) {
        if (erro instanceof ErroDaFonteDeEventos || erro instanceof ErroDeIntegracao) {
          throw erro;
        }
        throw falhaDeRede(NOME, erro, token);
      }
    });
  }
}

function listaDe(valor: unknown): Item[] {
  return Array.isArray(valor) ? valor.filter((item): item is Item => typeof item === "object" && item !== null) : [];
}

/** O GitHub quer `YYYY-MM-DDTHH:MM:SSZ`. */
function semMilissegundos(instante: Date): string {
  return instante.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** Limite de uso: 429, ou 403 com `retry-after` ou com `x-ratelimit-remaining: 0`. */
function erroDaResposta(resposta: Response, repositorio: string): ErroDaFonteDeEventos {
  const { status, headers } = resposta;
  const semSaldo = headers.get("x-ratelimit-remaining") === "0";
  if (status === 429 || (status === 403 && (semSaldo || headers.has("retry-after")))) {
    let espera = segundosDoRetryAfter(resposta);
    const volta = Number(headers.get("x-ratelimit-reset") ?? "");
    if (espera === null && semSaldo && Number.isFinite(volta) && volta > 0) {
      espera = volta - Date.now() / 1000;
    }
    return new ErroDaFonteDeEventos(`Limite de uso do GitHub atingido.${esperaInformada(espera)}`);
  }
  if (status === 401) {
    return new ErroDaFonteDeEventos("O GitHub recusou o acesso: reconecte em Configurações > Integrações.");
  }
  if (status === 403) {
    return new ErroDaFonteDeEventos(`Sem permissão para ler o repositório ${repositorio} no GitHub.`);
  }
  if (status === 404) {
    return new ErroDaFonteDeEventos(
      `Repositório ${repositorio} não encontrado no GitHub (ou a conta conectada não tem acesso a ele).`,
    );
  }
  return new ErroDaFonteDeEventos(`O GitHub respondeu com erro ${status}.`);
}
