import { readFileSync } from "node:fs";

import { TokenLido } from "./catalogo";
import { ErroDeIntegracao, Provedor } from "./tipos";

type Busca = typeof fetch;

export const MENSAGEM_LICENCA_INVALIDA = "Licença inválida ou vencida: renove para usar as integrações";

/** Por quanto tempo a configuração do servidor vale em memória. */
const VALIDADE_DA_CONFIGURACAO_MS = 60 * 60_000;
const TEMPO_LIMITE_MS = 15_000;

export interface ConfiguracaoDoServidor {
  provedores: Partial<Record<Provedor, { clientId: string }>>;
  redirectPopup: string | null;
}

export interface PedidoDeToken {
  provedor: Provedor;
  tipo: "codigo" | "renovacao";
  code?: string;
  code_verifier?: string;
  redirect_uri?: string;
  refresh_token?: string;
}

export interface DependenciasDoClienteDoServidor {
  /** URL base do serviço de licenças; null/vazio = modo desenvolvimento. */
  base: string | null;
  /** Token de licença atual (muda em tempo de execução); null = sem licença. */
  licenca: () => string | null;
  busca?: Busca;
  agora?: () => number;
}

/** Lê o token de licença do licenca.json do app (o Electron o regrava quando renova). */
export function licencaDoArquivo(caminho: string | undefined): () => string | null {
  return () => {
    if (caminho === undefined || caminho.trim() === "") return null;
    try {
      const dados = JSON.parse(readFileSync(caminho, "utf8")) as { token?: unknown };
      return typeof dados.token === "string" && dados.token !== "" ? dados.token : null;
    } catch {
      return null;
    }
  };
}

function lerConfiguracao(json: unknown): ConfiguracaoDoServidor {
  const bruto = typeof json === "object" && json !== null ? (json as Record<string, unknown>) : {};
  const provedores: ConfiguracaoDoServidor["provedores"] = {};
  const lista = typeof bruto.provedores === "object" && bruto.provedores !== null ? (bruto.provedores as Record<string, unknown>) : {};
  for (const nome of ["github", "google", "slack", "notion", "microsoft", "atlassian", "netlify"] as const) {
    const item = lista[nome];
    const clientId = typeof item === "object" && item !== null ? (item as { clientId?: unknown }).clientId : undefined;
    if (typeof clientId === "string" && clientId.trim() !== "") provedores[nome] = { clientId: clientId.trim() };
  }
  const redirect = typeof bruto.redirectPopup === "string" && bruto.redirectPopup.trim() !== "" ? bruto.redirectPopup.trim() : null;
  return { provedores, redirectPopup: redirect };
}

export class ClienteDoServidorDeLicencas {
  private readonly busca: Busca;
  private readonly agora: () => number;
  private readonly base: string | null;
  private cache: { configuracao: ConfiguracaoDoServidor; em: number } | null = null;
  private emCurso: Promise<ConfiguracaoDoServidor | null> | null = null;

  constructor(private readonly dep: DependenciasDoClienteDoServidor) {
    this.busca = dep.busca ?? fetch;
    this.agora = dep.agora ?? Date.now;
    const base = dep.base?.trim().replace(/\/+$/, "") ?? "";
    this.base = base === "" ? null : base;
  }

  /** Há servidor configurado E licença: só então o modo de produção vale. */
  disponivel(): boolean {
    return this.base !== null && this.dep.licenca() !== null;
  }

  /** Última configuração conhecida (pode estar velha); null se nunca foi lida. */
  emCache(): ConfiguracaoDoServidor | null {
    return this.cache?.configuracao ?? null;
  }

  private velha(): boolean {
    return this.cache === null || this.agora() - this.cache.em >= VALIDADE_DA_CONFIGURACAO_MS;
  }

  /** Dispara a atualização em segundo plano, se o cache expirou. `aoMudar` roda quando chega algo novo. */
  aquecer(aoMudar?: () => void): void {
    if (!this.disponivel() || !this.velha()) return;
    void this.configuracao().then((c) => {
      if (c !== null) aoMudar?.();
    });
  }

  /** Configuração do servidor; em falha de rede devolve a última conhecida (ou null). */
  async configuracao(): Promise<ConfiguracaoDoServidor | null> {
    if (this.base === null) return null;
    if (!this.velha()) return this.cache?.configuracao ?? null;
    this.emCurso ??= this.buscarConfiguracao().finally(() => {
      this.emCurso = null;
    });
    return this.emCurso;
  }

  private async buscarConfiguracao(): Promise<ConfiguracaoDoServidor | null> {
    try {
      const resposta = await this.busca(`${this.base}/integracoes/configuracao`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
      });
      if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
      const configuracao = lerConfiguracao(await resposta.json());
      this.cache = { configuracao, em: this.agora() };
      return configuracao;
    } catch {
      return this.cache?.configuracao ?? null;
    }
  }

  /** Troca o código ou renova o token pelo servidor, que guarda os client secrets. */
  async pedirToken(pedido: PedidoDeToken): Promise<TokenLido> {
    const licenca = this.dep.licenca();
    if (this.base === null || licenca === null) {
      throw new ErroDeIntegracao("licenca_invalida", MENSAGEM_LICENCA_INVALIDA);
    }
    let resposta: Response;
    try {
      resposta = await this.busca(`${this.base}/integracoes/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ licenca, ...pedido }),
        signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
      });
    } catch {
      throw new ErroDeIntegracao("falha_oauth", "Não foi possível falar com o servidor de licenças. Tente de novo.");
    }
    let json: Record<string, unknown> = {};
    try {
      json = (await resposta.json()) as Record<string, unknown>;
    } catch {
      // Corpo não JSON: tratado abaixo.
    }
    if (resposta.status === 401) {
      throw new ErroDeIntegracao("licenca_invalida", MENSAGEM_LICENCA_INVALIDA);
    }
    if (!resposta.ok) {
      const detalhe =
        typeof json.mensagem === "string" ? json.mensagem : typeof json.erro === "string" ? json.erro : `HTTP ${resposta.status}`;
      throw new ErroDeIntegracao("falha_oauth", detalhe);
    }
    const accessToken = typeof json.access_token === "string" && json.access_token !== "" ? json.access_token : null;
    if (accessToken === null) {
      throw new ErroDeIntegracao("falha_oauth", "O servidor não devolveu o token de acesso.");
    }
    return {
      accessToken,
      refreshToken: typeof json.refresh_token === "string" && json.refresh_token !== "" ? json.refresh_token : null,
      expiraEmSegundos: typeof json.expires_in === "number" && Number.isFinite(json.expires_in) ? json.expires_in : null,
      conta: null,
    };
  }
}
