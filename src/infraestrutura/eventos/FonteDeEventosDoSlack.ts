import { ErroDeIntegracao } from "../../integracoes";
import { criarEventoExterno, EventoExterno } from "../../rotinas/EventoExterno";
import { FonteDeEventos } from "../../rotinas/FonteDeEventos";
import { DadosDoGatilhoDeEventoDa } from "../../rotinas/Gatilho";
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

const BASE = "https://slack.com/api/";
const NOME = "o Slack";
const NAO_CONECTADO = "Slack não conectado: conecte em Configurações > Integrações.";
/** Quantos nomes de autor, no máximo, uma consulta procura (os demais ficam com o id e são procurados depois). */
const MAXIMO_DE_NOMES_POR_CONSULTA = 10;
const MAXIMO_DE_NOMES_LEMBRADOS = 500;
/** Mensagens de gente e de robôs (alertas); as de sistema (entrou no canal, mudou o tópico...) ficam de fora. */
const SUBTIPOS_ACEITOS: readonly string[] = ["bot_message", "thread_broadcast"];

const MENSAGENS_DE_ERRO: Readonly<Record<string, string>> = {
  not_authed: NAO_CONECTADO,
  invalid_auth: NAO_CONECTADO,
  token_revoked: NAO_CONECTADO,
  token_expired: NAO_CONECTADO,
  account_inactive: NAO_CONECTADO,
  missing_scope: "O Slack não concedeu a permissão necessária para ler o canal: reconecte em Configurações > Integrações.",
  channel_not_found: "Canal não encontrado no Slack (ou a conta conectada não tem acesso a ele).",
  not_in_channel: "A conta conectada do Slack não participa desse canal.",
  ratelimited: "Limite de uso do Slack atingido.",
};

type Json = Record<string, unknown>;

/** Quem é o dono do token: as mensagens dele não disparam Rotinas (inclusive as que os agentes postam por ele). */
interface ContaDoSlack {
  token: string;
  usuarioId: string | null;
  /** Endereço do workspace (termina em "/"), para montar o link da mensagem. */
  url: string | null;
}

/**
 * Camada anticorrupção: traduz as mensagens de um canal do Slack
 * (`conversations.history`) em `EventoExterno`. Usa o login feito em
 * Configurações > Integrações (token de usuário; basta estar conectado).
 *
 * Uma chamada de histórico por consulta, sem paginar. O `ts` do Slack tem
 * precisão de microssegundo e o evento, de milissegundo: a mensagem do mesmo
 * instante de `desde` é devolvida, e a Rotina a barra pela identidade se já a tratou.
 */
export class FonteDeEventosDoSlack implements FonteDeEventos<"slack"> {
  readonly fonte = "slack" as const;
  private readonly fetch: typeof fetch;
  private readonly prazoEmMs: number;
  private conta: ContaDoSlack | null = null;
  private readonly nomes = new Map<string, string>();

  constructor(private readonly dependencias: DependenciasDaFonteDeEventos) {
    this.fetch = dependencias.fetch ?? fetch;
    this.prazoEmMs = dependencias.prazoEmMs ?? PRAZO_DA_CHAMADA_EM_MS;
  }

  async buscarDesde(gatilho: DadosDoGatilhoDeEventoDa<"slack">, desde: Date): Promise<EventoExterno[]> {
    const canal = gatilho.canal;
    const conta = await this.contaConectada();
    const resposta = await this.chamar("conversations.history", {
      channel: canal,
      oldest: (desde.getTime() / 1000).toFixed(6),
      inclusive: "true",
      limit: String(LIMITE_DE_EVENTOS_POR_CONSULTA),
    });
    const mensagens = (Array.isArray(resposta.messages) ? resposta.messages : [])
      .map(registroDe)
      .filter((mensagem) => this.dispara(mensagem, conta));

    const eventos: EventoExterno[] = [];
    let nomesProcurados = 0;
    for (const mensagem of mensagens) {
      const ts = String(mensagem.ts);
      const ocorridoEmMs = instanteDoTs(ts);
      if (ocorridoEmMs === null || ocorridoEmMs < desde.getTime()) {
        continue;
      }
      let autor = textoOuNulo(mensagem.username) ?? textoOuNulo(registroDe(mensagem.bot_profile).name) ?? textoOuNulo(mensagem.bot_id);
      const usuarioId = textoOuNulo(mensagem.user);
      if (usuarioId !== null) {
        const procurar = !this.nomes.has(usuarioId) && nomesProcurados < MAXIMO_DE_NOMES_POR_CONSULTA;
        nomesProcurados += procurar ? 1 : 0;
        autor = this.nomes.get(usuarioId) ?? (procurar ? await this.nomeDoUsuario(usuarioId) : usuarioId);
      }
      const texto = textoDaMensagem(mensagem);
      try {
        eventos.push(
          criarEventoExterno({
            id: `slack:${canal}:${ts}`,
            fonte: "slack",
            evento: "mensagem",
            ocorridoEm: new Date(ocorridoEmMs),
            titulo: texto?.split("\n").find((linha) => linha.trim() !== "") ?? "",
            autor,
            link: conta.url === null ? null : `${conta.url}archives/${canal}/p${ts.replace(".", "")}`,
            texto,
          }),
        );
      } catch {
        // Mensagem sem o mínimo para ser um evento: fica de fora.
      }
    }
    return eventos.sort((a, b) => a.ocorridoEm.getTime() - b.ocorridoEm.getTime());
  }

  private dispara(mensagem: Json, conta: ContaDoSlack): boolean {
    if (mensagem.type !== undefined && mensagem.type !== "message") {
      return false;
    }
    if (typeof mensagem.subtype === "string" && !SUBTIPOS_ACEITOS.includes(mensagem.subtype)) {
      return false;
    }
    return conta.usuarioId === null || mensagem.user !== conta.usuarioId;
  }

  /** `auth.test` uma vez por token: o id do dono (para ignorar as mensagens dele) e o endereço do workspace. */
  private async contaConectada(): Promise<ContaDoSlack> {
    const token = await comPrazo("O Slack", this.prazoEmMs, () => this.dependencias.tokenValido("slack"));
    if (this.conta !== null && this.conta.token === token) {
      return this.conta;
    }
    const resposta = await this.chamar("auth.test", {});
    const url = textoOuNulo(resposta.url);
    this.conta = {
      token,
      usuarioId: textoOuNulo(resposta.user_id),
      url: url !== null && /^https:\/\/[\w.-]+\/$/.test(url) ? url : null,
    };
    return this.conta;
  }

  /** O nome de exibição do autor; sem ele (falha, sem permissão), o próprio id. */
  private async nomeDoUsuario(id: string): Promise<string> {
    try {
      const usuario = registroDe((await this.chamar("users.info", { user: id })).user);
      const nome =
        textoOuNulo(registroDe(usuario.profile).display_name) ?? textoOuNulo(usuario.real_name) ?? textoOuNulo(usuario.name);
      if (nome === null) {
        return id;
      }
      if (this.nomes.size >= MAXIMO_DE_NOMES_LEMBRADOS) {
        this.nomes.clear();
      }
      this.nomes.set(id, nome);
      return nome;
    } catch {
      return id;
    }
  }

  private chamar(metodo: string, parametros: Readonly<Record<string, string>>): Promise<Json> {
    return comPrazo("O Slack", this.prazoEmMs, async (sinal) => {
      const token = await this.dependencias.tokenValido("slack");
      try {
        const consulta = new URLSearchParams(parametros).toString();
        const resposta = await this.fetch(`${BASE}${metodo}${consulta === "" ? "" : `?${consulta}`}`, {
          method: "GET",
          headers: { Authorization: `Bearer ${token}` },
          signal: sinal,
        });
        if (resposta.status === 429) {
          throw new ErroDaFonteDeEventos(
            `${MENSAGENS_DE_ERRO.ratelimited ?? ""}${esperaInformada(segundosDoRetryAfter(resposta))}`,
          );
        }
        if (!resposta.ok) {
          throw new ErroDaFonteDeEventos(`O Slack respondeu com erro ${resposta.status}.`);
        }
        const dados = registroDe(await resposta.json());
        if (dados.ok !== true) {
          const codigo = String(dados.error ?? "desconhecido").replace(/[^a-z0-9_]/gi, "").slice(0, 60);
          throw new ErroDaFonteDeEventos(MENSAGENS_DE_ERRO[codigo] ?? `O Slack recusou a consulta (${codigo}).`);
        }
        return dados;
      } catch (erro) {
        if (erro instanceof ErroDaFonteDeEventos || erro instanceof ErroDeIntegracao) {
          throw erro;
        }
        throw falhaDeRede(NOME, erro, token);
      }
    });
  }
}

/** "1700000000.123456" em milissegundos, sem passar por ponto flutuante; `null` se não for um `ts`. */
function instanteDoTs(ts: string): number | null {
  const partes = /^(\d{1,12})(?:\.(\d{1,6}))?$/.exec(ts);
  if (partes === null) {
    return null;
  }
  return Number(partes[1]) * 1000 + Number((partes[2] ?? "").padEnd(3, "0").slice(0, 3));
}

/** O texto da mensagem; a de robô costuma vir só com anexos. */
function textoDaMensagem(mensagem: Json): string | null {
  const texto = textoOuNulo(mensagem.text);
  if (texto !== null) {
    return texto;
  }
  const anexo = registroDe(Array.isArray(mensagem.attachments) ? mensagem.attachments[0] : null);
  return textoOuNulo(anexo.fallback) ?? textoOuNulo(anexo.text) ?? textoOuNulo(anexo.title);
}
