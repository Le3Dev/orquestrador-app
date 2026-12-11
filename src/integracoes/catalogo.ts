import { IdDaIntegracao, ModoDeLogin, Provedor } from "./tipos";

/** Resposta do endpoint de token já normalizada. */
export interface TokenLido {
  accessToken: string;
  refreshToken: string | null;
  /** Segundos de validade, quando o provedor informa. */
  expiraEmSegundos: number | null;
  conta: string | null;
}

export interface EndpointsOAuth {
  autorizar: string;
  token: string;
  /** Nome do parâmetro de escopos na URL de autorização. */
  parametroDeEscopo: "scope" | "user_scope";
  separadorDeEscopos: " " | ",";
  /** Parâmetros fixos extras na autorização. */
  extrasDaAutorizacao: Readonly<Record<string, string>>;
  /** Credenciais do cliente: no corpo (padrão) ou em Basic. */
  autenticacaoDoCliente: "corpo" | "basic";
  formatoDoCorpo: "form" | "json";
  /** Se o provedor aceita PKCE (code_challenge). */
  pkce: boolean;
  /** Extrai o token da resposta JSON; lança Error com a mensagem do provedor se falhou. */
  lerToken: (json: Record<string, unknown>) => TokenLido;
  /** Requisição que devolve o nome da conta conectada (também usada para testar a conexão). */
  conta: { url: string; cabecalhos?: Readonly<Record<string, string>>; extrair: (json: Record<string, unknown>) => string | null };
}

export interface DefinicaoDeIntegracao {
  id: IdDaIntegracao;
  nome: string;
  descricao: string;
  provedor: Provedor;
  modoDeLogin: ModoDeLogin;
  escopos: readonly string[];
  /** Prefixo das variáveis de ambiente: INTEGRACAO_<PREFIXO>_CLIENT_ID / _CLIENT_SECRET. */
  prefixoDoAmbiente: string;
  endpoints: EndpointsOAuth;
}

const texto = (valor: unknown): string | null => (typeof valor === "string" && valor !== "" ? valor : null);
const numero = (valor: unknown): number | null => (typeof valor === "number" && Number.isFinite(valor) ? valor : null);
const objeto = (valor: unknown): Record<string, unknown> =>
  typeof valor === "object" && valor !== null ? (valor as Record<string, unknown>) : {};

function lerPadrao(json: Record<string, unknown>): TokenLido {
  const erro = texto(json.error_description) ?? texto(json.error);
  const accessToken = texto(json.access_token);
  if (accessToken === null) {
    throw new Error(erro ?? "O provedor não devolveu o token de acesso.");
  }
  return {
    accessToken,
    refreshToken: texto(json.refresh_token),
    expiraEmSegundos: numero(json.expires_in),
    conta: null,
  };
}

const GOOGLE: Pick<EndpointsOAuth, "autorizar" | "token" | "parametroDeEscopo" | "separadorDeEscopos" | "autenticacaoDoCliente" | "formatoDoCorpo" | "pkce" | "lerToken" | "conta"> & {
  extrasDaAutorizacao: Readonly<Record<string, string>>;
} = {
  autorizar: "https://accounts.google.com/o/oauth2/v2/auth",
  token: "https://oauth2.googleapis.com/token",
  parametroDeEscopo: "scope",
  separadorDeEscopos: " ",
  // offline + consent: garante o refresh_token.
  extrasDaAutorizacao: { access_type: "offline", prompt: "consent" },
  autenticacaoDoCliente: "corpo",
  formatoDoCorpo: "form",
  pkce: true,
  lerToken: lerPadrao,
  conta: { url: "https://openidconnect.googleapis.com/v1/userinfo", extrair: (json) => texto(json.email) },
};

export const CATALOGO: readonly DefinicaoDeIntegracao[] = [
  {
    id: "github",
    nome: "GitHub",
    descricao: "Lê e cria issues, pull requests e acompanha repositórios.",
    provedor: "github",
    modoDeLogin: "popup",
    escopos: ["repo"],
    prefixoDoAmbiente: "GITHUB",
    endpoints: {
      autorizar: "https://github.com/login/oauth/authorize",
      token: "https://github.com/login/oauth/access_token",
      parametroDeEscopo: "scope",
      separadorDeEscopos: " ",
      extrasDaAutorizacao: {},
      autenticacaoDoCliente: "corpo",
      formatoDoCorpo: "form",
      pkce: true,
      lerToken: lerPadrao,
      conta: {
        url: "https://api.github.com/user",
        cabecalhos: { Accept: "application/vnd.github+json", "User-Agent": "orquestrador-de-agentes" },
        extrair: (json) => texto(json.login),
      },
    },
  },
  {
    id: "gmail",
    nome: "Gmail",
    descricao: "Lê e envia e-mails.",
    provedor: "google",
    modoDeLogin: "navegador",
    escopos: ["openid", "email", "https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/gmail.send"],
    prefixoDoAmbiente: "GOOGLE",
    endpoints: GOOGLE,
  },
  {
    id: "agenda",
    nome: "Google Agenda",
    descricao: "Lê, cria e altera eventos da agenda.",
    provedor: "google",
    modoDeLogin: "navegador",
    escopos: ["openid", "email", "https://www.googleapis.com/auth/calendar.events"],
    prefixoDoAmbiente: "GOOGLE",
    endpoints: GOOGLE,
  },
  {
    id: "slack",
    nome: "Slack",
    descricao: "Lê canais e posta mensagens.",
    provedor: "slack",
    modoDeLogin: "popup",
    escopos: ["channels:read", "channels:history", "groups:read", "groups:history", "users:read", "search:read", "chat:write"],
    prefixoDoAmbiente: "SLACK",
    endpoints: {
      autorizar: "https://slack.com/oauth/v2/authorize",
      token: "https://slack.com/api/oauth.v2.access",
      parametroDeEscopo: "user_scope",
      separadorDeEscopos: ",",
      extrasDaAutorizacao: {},
      autenticacaoDoCliente: "corpo",
      formatoDoCorpo: "form",
      pkce: false,
      lerToken: (json) => {
        if (json.ok === false) {
          throw new Error(texto(json.error) ?? "O Slack recusou o login.");
        }
        const usuario = objeto(json.authed_user);
        const accessToken = texto(usuario.access_token);
        if (accessToken === null) {
          throw new Error("O Slack não devolveu o token do usuário.");
        }
        return {
          accessToken,
          refreshToken: texto(usuario.refresh_token),
          expiraEmSegundos: numero(usuario.expires_in),
          conta: texto(objeto(json.team).name),
        };
      },
      conta: {
        url: "https://slack.com/api/auth.test",
        extrair: (json) => {
          if (json.ok === false) {
            throw new Error(texto(json.error) ?? "O Slack recusou o token.");
          }
          const usuario = texto(json.user);
          const equipe = texto(json.team);
          return usuario !== null && equipe !== null ? `${usuario} (${equipe})` : (usuario ?? equipe);
        },
      },
    },
  },
  {
    id: "notion",
    nome: "Notion",
    descricao: "Lê e edita páginas e bancos de dados compartilhados.",
    provedor: "notion",
    modoDeLogin: "popup",
    // O Notion não usa escopos: o acesso é o das páginas escolhidas no login.
    escopos: [],
    prefixoDoAmbiente: "NOTION",
    endpoints: {
      autorizar: "https://api.notion.com/v1/oauth/authorize",
      token: "https://api.notion.com/v1/oauth/token",
      parametroDeEscopo: "scope",
      separadorDeEscopos: " ",
      extrasDaAutorizacao: { owner: "user" },
      autenticacaoDoCliente: "basic",
      formatoDoCorpo: "json",
      pkce: false,
      lerToken: (json) => ({ ...lerPadrao(json), conta: texto(json.workspace_name) }),
      conta: {
        url: "https://api.notion.com/v1/users/me",
        cabecalhos: { "Notion-Version": "2022-06-28" },
        extrair: (json) => texto(json.name) ?? texto(objeto(json.bot).workspace_name),
      },
    },
  },
];

export function definicaoDe(id: IdDaIntegracao): DefinicaoDeIntegracao {
  const definicao = CATALOGO.find((item) => item.id === id);
  if (definicao === undefined) {
    throw new Error(`Integração desconhecida: ${id}`);
  }
  return definicao;
}
