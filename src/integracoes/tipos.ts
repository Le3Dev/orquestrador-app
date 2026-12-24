export const IDS_DE_INTEGRACAO = [
  "github",
  "gmail",
  "agenda",
  "slack",
  "notion",
  "drive",
  "docs",
  "planilhas",
  "outlook",
  "jira",
  "confluence",
  "netlify",
] as const;
export type IdDaIntegracao = (typeof IDS_DE_INTEGRACAO)[number];

export type Provedor = "github" | "google" | "slack" | "notion" | "microsoft" | "atlassian" | "netlify";

/** Como o login acontece: janela do próprio app (popup) ou navegador do sistema com retorno por loopback. */
export type ModoDeLogin = "popup" | "navegador";

export function ehIdDeIntegracao(valor: unknown): valor is IdDaIntegracao {
  return typeof valor === "string" && (IDS_DE_INTEGRACAO as readonly string[]).includes(valor);
}

export type MotivoDoErroDeIntegracao =
  | "dados_invalidos"
  | "nao_encontrada"
  | "nao_configurada"
  | "nao_conectada"
  | "falha_oauth"
  | "licenca_invalida";

export class ErroDeIntegracao extends Error {
  constructor(
    readonly motivo: MotivoDoErroDeIntegracao,
    mensagem: string,
  ) {
    super(mensagem);
    this.name = "ErroDeIntegracao";
  }
}

/** O que o cofre guarda por integração. Nunca sai do backend. */
export interface Credencial {
  accessToken: string;
  refreshToken: string | null;
  /** Instante (ms desde 1970) em que o accessToken expira; null = não expira. */
  expiraEm: number | null;
}

/** O que a API mostra de cada integração (sem nenhum token). */
export interface EstadoDaIntegracao {
  id: IdDaIntegracao;
  nome: string;
  descricao: string;
  provedor: Provedor;
  modoDeLogin: ModoDeLogin;
  escopos: readonly string[];
  configurada: boolean;
  conectada: boolean;
  conectando: boolean;
  conta: string | null;
  conectadaEm: string | null;
  erro: string | null;
  orquestradoresLigados: readonly string[];
}
