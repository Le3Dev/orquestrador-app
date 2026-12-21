import { ErroDaEquipe } from "./Equipe";

type Busca = typeof fetch;

const TEMPO_LIMITE_MS = 15_000;

export const MENSAGEM_SEM_LICENCA = "Ative a licença do app para gerenciar a equipe.";
export const MENSAGEM_SERVIDOR_INDISPONIVEL =
  "Não foi possível falar com o servidor de licenças. Verifique a conexão e tente de novo.";

/** Mensagens em pt-BR para os motivos do contrato, quando o servidor não manda texto. */
const MENSAGENS: Readonly<Record<string, string>> = {
  "token-invalido": "Licença inválida ou vencida: renove para gerenciar a equipe.",
  "nao-e-gestor": "Só o gestor da equipe pode fazer isto.",
  "assento-ocupado": "Este assento já está ocupado.",
  "email-com-assinatura-propria": "Este e-mail já tem uma assinatura própria.",
  "email-em-outra-equipe": "Este e-mail já está em outra equipe.",
  "assentos-excedentes": "A equipe tem mais assentos ocupados do que contratados.",
  "email-invalido": "E-mail inválido.",
  "assento-do-gestor": "O assento do gestor não pode ser desvinculado.",
  "minimo-de-assentos": "A quantidade está abaixo do mínimo de assentos.",
  "assentos-ocupados-demais": "Há mais assentos ocupados do que a nova quantidade. Desvincule membros antes.",
  "mes-invalido": "Mês inválido: use o formato AAAA-MM.",
  "stripe-indisponivel": "Não foi possível consultar as faturas no Stripe agora. Tente de novo em instantes.",
};

export interface DependenciasDaFachada {
  /** URL base do serviço de licenças; null/vazio = sem servidor. */
  base: string | null;
  /** Token da licença atual; null = sem licença. */
  licenca: () => string | null;
  busca?: Busca;
}

/** Único ponto de acesso às rotas `/v1/equipes` do serviço de licenças. */
export class FachadaDoServidorDeEquipes {
  private readonly busca: Busca;
  private readonly base: string | null;

  constructor(private readonly dep: DependenciasDaFachada) {
    this.busca = dep.busca ?? fetch;
    const base = dep.base?.trim().replace(/\/+$/, "") ?? "";
    this.base = base === "" ? null : base;
  }

  token(): string | null {
    return this.dep.licenca();
  }

  /** Faz a chamada e devolve o corpo JSON; status não-2xx vira `ErroDaEquipe` com o motivo do servidor. */
  async chamar(metodo: "GET" | "PUT" | "DELETE", caminho: string, corpo?: unknown): Promise<unknown> {
    const token = this.dep.licenca();
    if (token === null) throw new ErroDaEquipe(401, "sem-licenca", MENSAGEM_SEM_LICENCA);
    if (this.base === null) throw new ErroDaEquipe(503, "servidor-indisponivel", MENSAGEM_SERVIDOR_INDISPONIVEL);
    let resposta: Response;
    try {
      resposta = await this.busca(`${this.base}/v1${caminho}`, {
        method: metodo,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          ...(corpo === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
        signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
      });
    } catch {
      throw new ErroDaEquipe(503, "servidor-indisponivel", MENSAGEM_SERVIDOR_INDISPONIVEL);
    }
    let json: unknown = null;
    try {
      json = await resposta.json();
    } catch {
      json = null;
    }
    if (resposta.ok) return json;
    const bruto = typeof json === "object" && json !== null ? (json as { erro?: unknown; motivo?: unknown }) : {};
    const motivo = typeof bruto.motivo === "string" && bruto.motivo !== "" ? bruto.motivo : "erro-do-servidor";
    const mensagem =
      typeof bruto.erro === "string" && bruto.erro !== ""
        ? bruto.erro
        : (MENSAGENS[motivo] ?? `O servidor de licenças respondeu com erro (HTTP ${resposta.status}).`);
    // 5xx sem motivo é indisponibilidade; com motivo (ex.: 502 `stripe-indisponivel`) é repassado.
    if (resposta.status >= 500 && motivo === "erro-do-servidor") throw new ErroDaEquipe(503, "servidor-indisponivel", MENSAGEM_SERVIDOR_INDISPONIVEL);
    throw new ErroDaEquipe(resposta.status, motivo, mensagem);
  }
}
