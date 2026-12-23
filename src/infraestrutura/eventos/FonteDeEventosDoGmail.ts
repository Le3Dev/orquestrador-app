import { EventoExterno } from "../../rotinas/EventoExterno";
import { ConsultaDeEventos, FonteDeEventos, ResultadoDaConsultaDeEventos } from "../../rotinas/FonteDeEventos";
import { BuscaHttp } from "./FonteDeEventosDoGitHub";

export interface DependenciasDaFonteDoGmail {
  /** O token do usuário (vem das Integrações; o app nunca o guarda aqui). */
  obterToken: () => Promise<string>;
  /** Padrão: `fetch`. */
  busca?: BuscaHttp | undefined;
  /** Padrão: o relógio do sistema. */
  agora?: (() => Date) | undefined;
}

const API = "https://gmail.googleapis.com/gmail/v1/users/me";
/** E-mails por consulta (a cada 2 minutos): o bastante para uma caixa comum sem gastar a cota. */
const EMAILS_POR_CONSULTA = 20;
/** O `after:` do Gmail é em segundos: uma folga pega o que chegou no mesmo segundo do marcador. */
const FOLGA_DO_AFTER_EM_S = 60;
const ANEXOS_MAXIMOS_NO_TEXTO = 10;

type Registro = Record<string, unknown>;

function registro(valor: unknown): Registro {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor) ? (valor as Registro) : {};
}

function lista(valor: unknown): Registro[] {
  return Array.isArray(valor) ? (valor as unknown[]).map(registro) : [];
}

function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() !== "" ? valor.trim() : null;
}

function cabecalho(carga: Registro, nome: string): string | null {
  const achado = lista(carga.headers).find((item) => typeof item.name === "string" && item.name.toLowerCase() === nome.toLowerCase());
  return achado === undefined ? null : texto(achado.value);
}

/** Os nomes dos anexos, procurando nas partes do e-mail (que podem ter partes dentro). */
function anexosDe(carga: Registro, achados: string[] = []): string[] {
  const nome = texto(carga.filename);
  if (nome !== null) {
    achados.push(nome);
  }
  for (const parte of lista(carga.parts)) {
    anexosDe(parte, achados);
  }
  return achados;
}

function mensagemDeErro(status: number): string {
  switch (status) {
    case 401:
      return "o Gmail recusou o acesso: conecte o Gmail de novo nas Integrações";
    case 403:
      return "faltam permissões do Gmail: conecte o Gmail de novo nas Integrações";
    case 429:
      return "limite de uso do Gmail atingido; tentará de novo no próximo ciclo";
    default:
      return `o Gmail respondeu HTTP ${status}`;
  }
}

/**
 * Monta a busca do Gmail: o que chegou desde o marcador, que não foi enviado
 * pela própria pessoa. `comAnexoPdf` entra na busca (o Gmail sabe o nome dos
 * anexos); remetente e assunto são conferidos depois, pelo gatilho, como
 * "contém" (a busca do Gmail é por palavras inteiras e perderia trechos).
 */
export function buscaDoGmail(desdeMs: number, comAnexoPdf: boolean): string {
  const depois = Math.max(0, Math.floor(desdeMs / 1000) - FOLGA_DO_AFTER_EM_S);
  return [`after:${depois}`, "-from:me", "-in:sent", "-in:drafts", ...(comAnexoPdf ? ["has:attachment", "filename:pdf"] : [])].join(" ");
}

/**
 * Traduz o Gmail para eventos externos: os e-mails que chegaram desde o
 * marcador (um instante). O marcador avança para o e-mail mais novo visto,
 * e só conta o que chegou estritamente depois dele: cada e-mail dispara no
 * máximo uma vez. A primeira consulta (`desde` nulo) só marca "agora": os
 * e-mails antigos não disparam.
 */
export class FonteDeEventosDoGmail implements FonteDeEventos {
  private readonly busca: BuscaHttp;
  private readonly agora: () => Date;

  constructor(private readonly dependencias: DependenciasDaFonteDoGmail) {
    this.busca = dependencias.busca ?? fetch;
    this.agora = dependencias.agora ?? (() => new Date());
  }

  async buscar(consulta: ConsultaDeEventos, sinal?: AbortSignal): Promise<ResultadoDaConsultaDeEventos> {
    if (consulta.desde === null) {
      return { eventos: [], marcador: this.agora().toISOString() };
    }
    const desdeMs = Date.parse(consulta.desde);
    let token: string;
    try {
      token = await this.dependencias.obterToken();
    } catch (erro) {
      throw new Error(`Gmail: a integração não está conectada (${erro instanceof Error ? erro.message : String(erro)}).`);
    }
    const q = buscaDoGmail(desdeMs, consulta.filtro.comAnexoPdf === true);
    const listagem = await this.chamar(`/messages?q=${encodeURIComponent(q)}&maxResults=${EMAILS_POR_CONSULTA}`, token, sinal);
    const ids = lista(listagem.messages)
      .map((item) => texto(item.id))
      .filter((id): id is string => id !== null);

    let maisNovoMs = desdeMs;
    const eventos: EventoExterno[] = [];
    for (const id of ids) {
      const email = await this.chamar(`/messages/${encodeURIComponent(id)}?format=full`, token, sinal);
      const recebidoMs = Number(email.internalDate);
      if (!Number.isFinite(recebidoMs) || recebidoMs <= desdeMs) {
        continue;
      }
      maisNovoMs = Math.max(maisNovoMs, recebidoMs);
      const evento = this.traduzir(id, email, recebidoMs);
      if (evento !== null) {
        eventos.push(evento);
      }
    }
    eventos.sort((a, b) => a.ocorridoEm.getTime() - b.ocorridoEm.getTime());
    return { eventos, marcador: maisNovoMs === desdeMs ? consulta.desde : new Date(maisNovoMs).toISOString() };
  }

  private async chamar(caminho: string, token: string, sinal?: AbortSignal): Promise<Registro> {
    const init: RequestInit = { headers: { Authorization: `Bearer ${token}` } };
    if (sinal !== undefined) {
      init.signal = sinal;
    }
    let resposta: Response;
    try {
      resposta = await this.busca(`${API}${caminho}`, init);
    } catch (erro) {
      throw new Error(`Gmail: não foi possível falar com o Gmail (${erro instanceof Error ? erro.message : String(erro)}).`);
    }
    if (!resposta.ok) {
      throw new Error(`Gmail: ${mensagemDeErro(resposta.status)}.`);
    }
    return registro(await resposta.json());
  }

  private traduzir(id: string, email: Registro, recebidoMs: number): EventoExterno | null {
    const carga = registro(email.payload);
    const remetente = cabecalho(carga, "From");
    const assunto = cabecalho(carga, "Subject");
    const trecho = texto(email.snippet);
    const anexos = anexosDe(carga).slice(0, ANEXOS_MAXIMOS_NO_TEXTO);
    const linhas = [
      `De: ${remetente ?? "-"}`,
      `Assunto: ${assunto ?? "(sem assunto)"}`,
      `Trecho: ${trecho ?? "-"}`,
      `Anexos: ${anexos.length === 0 ? "nenhum" : anexos.join(", ")}`,
      `Id do e-mail no Gmail: ${id}`,
    ];
    try {
      return EventoExterno.criar({
        fonte: "gmail",
        tipo: "email-recebido",
        id,
        titulo: assunto,
        texto: linhas.join("\n"),
        autor: remetente,
        url: `https://mail.google.com/mail/u/0/#all/${encodeURIComponent(id)}`,
        ocorridoEm: new Date(recebidoMs).toISOString(),
        repositorio: null,
        canal: null,
      });
    } catch {
      return null;
    }
  }
}
