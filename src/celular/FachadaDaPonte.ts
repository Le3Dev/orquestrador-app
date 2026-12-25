import { ErroDoCelular, MENSAGEM_SEM_LICENCA, MENSAGEM_SEM_SERVICO, MENSAGEM_SERVIDOR_INDISPONIVEL } from "./ErroDoCelular";
import {
  cabecalhoDeAutorizacao,
  caminhoDaRota,
  CorpoDeCriarPareamento,
  CorpoDeEnviarAviso,
  PARAMETRO_DO_TICKET,
  RespostaDeConfirmarPareamento,
  RespostaDeConsultarPareamento,
  RespostaDeCriarConexao,
  RespostaDeCriarPareamento,
  RespostaDeEnviarAviso,
  RespostaDeListarDispositivos,
  RotaDaPonte,
  ROTAS_DA_PONTE,
} from "./protocolo";

export type DisponibilidadeDaPonte = "disponivel" | "sem-licenca" | "sem-servico";

/** Porta: as chamadas HTTP do computador à ponte do celular (no serviço de licenças). */
export interface PonteDoCelular {
  disponibilidade(): DisponibilidadeDaPonte;
  /** URL base da ponte (vai no QR), ou `null` sem o serviço. */
  urlDaPonte(): string | null;
  criarPareamento(corpo: CorpoDeCriarPareamento): Promise<RespostaDeCriarPareamento>;
  consultarPareamento(pareamentoId: string): Promise<RespostaDeConsultarPareamento>;
  confirmarPareamento(pareamentoId: string): Promise<RespostaDeConfirmarPareamento>;
  listarDispositivos(): Promise<RespostaDeListarDispositivos>;
  revogarDispositivo(dispositivoId: string): Promise<void>;
  criarConexao(): Promise<RespostaDeCriarConexao>;
  /** Endereço `wss://` (ou `ws://`, com a ponte em http nos testes) do WebSocket, com o ticket. */
  urlDaConexao(ticket: string): string;
  enviarAviso(corpo: CorpoDeEnviarAviso): Promise<RespostaDeEnviarAviso>;
}

type Busca = typeof fetch;

const TEMPO_LIMITE_MS = 15_000;

/** Mensagens em pt-BR para os códigos da ponte, quando ela não manda texto. */
const MENSAGENS: Readonly<Record<string, string>> = {
  "pedido-invalido": "A ponte do celular recusou o pedido como inválido.",
  "nao-autorizado": "A ponte do celular não aceitou a licença deste computador.",
  "licenca-invalida": "Licença inválida ou vencida: renove para usar o controle pelo celular.",
  "pareamento-nao-encontrado": "Este pareamento não existe mais. Gere um QR novo.",
  "pareamento-expirado": "O QR expirou. Gere um novo.",
  "dispositivo-nao-encontrado": "Este celular não está mais pareado.",
  "dispositivo-revogado": "Este celular já foi desconectado.",
  "muitas-tentativas": "Muitas tentativas seguidas. Espere um pouco e tente de novo.",
};

export interface DependenciasDaFachadaDaPonte {
  /** URL base do serviço de licenças; null/vazio = sem serviço. */
  base: string | null;
  /** Token da licença atual; null = sem licença. */
  licenca: () => string | null;
  busca?: Busca;
}

function registro(valor: unknown): Record<string, unknown> {
  return typeof valor === "object" && valor !== null ? (valor as Record<string, unknown>) : {};
}

function exigir(condicao: boolean): void {
  if (!condicao) {
    throw new ErroDoCelular(502, "resposta-invalida", "A ponte do celular respondeu num formato inesperado.");
  }
}

/**
 * Fachada (camada anticorrupção): único ponto de acesso às rotas `/v1/celular` da
 * ponte, com o token da licença. Erros viram `ErroDoCelular` com o código da ponte.
 */
export class FachadaDaPonte implements PonteDoCelular {
  private readonly busca: Busca;
  private readonly base: string | null;

  constructor(private readonly dep: DependenciasDaFachadaDaPonte) {
    this.busca = dep.busca ?? fetch;
    const base = dep.base?.trim().replace(/\/+$/, "") ?? "";
    this.base = base === "" ? null : base;
  }

  disponibilidade(): DisponibilidadeDaPonte {
    if (this.base === null) return "sem-servico";
    return this.dep.licenca() === null ? "sem-licenca" : "disponivel";
  }

  urlDaPonte(): string | null {
    return this.base;
  }

  async criarPareamento(corpo: CorpoDeCriarPareamento): Promise<RespostaDeCriarPareamento> {
    const r = registro(await this.chamar(ROTAS_DA_PONTE.criarPareamento, undefined, corpo));
    exigir(typeof r.pareamentoId === "string" && typeof r.segredo === "string" && typeof r.expiraEm === "string");
    return { pareamentoId: r.pareamentoId as string, segredo: r.segredo as string, expiraEm: r.expiraEm as string };
  }

  async consultarPareamento(pareamentoId: string): Promise<RespostaDeConsultarPareamento> {
    const r = registro(await this.chamar(ROTAS_DA_PONTE.consultarPareamento, pareamentoId));
    exigir(["aguardando", "lido", "confirmado", "expirado"].includes(r.situacao as string));
    const celular = registro(r.celular);
    const temCelular =
      typeof celular.nomeDoAparelho === "string" &&
      (celular.plataforma === "ios" || celular.plataforma === "android") &&
      typeof celular.chavePublica === "string";
    return {
      situacao: r.situacao as RespostaDeConsultarPareamento["situacao"],
      ...(temCelular
        ? {
            celular: {
              nomeDoAparelho: celular.nomeDoAparelho as string,
              plataforma: celular.plataforma as "ios" | "android",
              chavePublica: celular.chavePublica as string,
            },
          }
        : {}),
    };
  }

  async confirmarPareamento(pareamentoId: string): Promise<RespostaDeConfirmarPareamento> {
    const r = registro(await this.chamar(ROTAS_DA_PONTE.confirmarPareamento, pareamentoId));
    exigir(typeof r.dispositivoId === "string" && r.dispositivoId !== "");
    return { dispositivoId: r.dispositivoId as string };
  }

  async listarDispositivos(): Promise<RespostaDeListarDispositivos> {
    const r = registro(await this.chamar(ROTAS_DA_PONTE.listarDispositivos));
    exigir(Array.isArray(r.dispositivos));
    return { dispositivos: r.dispositivos as RespostaDeListarDispositivos["dispositivos"] };
  }

  async revogarDispositivo(dispositivoId: string): Promise<void> {
    await this.chamar(ROTAS_DA_PONTE.revogarDispositivo, dispositivoId);
  }

  async criarConexao(): Promise<RespostaDeCriarConexao> {
    const r = registro(await this.chamar(ROTAS_DA_PONTE.criarConexao));
    exigir(typeof r.ticket === "string" && r.ticket !== "");
    return { ticket: r.ticket as string, expiraEm: typeof r.expiraEm === "string" ? r.expiraEm : "" };
  }

  urlDaConexao(ticket: string): string {
    const base = this.exigirBase().replace(/^http/i, "ws");
    return `${base}${caminhoDaRota(ROTAS_DA_PONTE.abrirConexao)}?${PARAMETRO_DO_TICKET}=${encodeURIComponent(ticket)}`;
  }

  async enviarAviso(corpo: CorpoDeEnviarAviso): Promise<RespostaDeEnviarAviso> {
    const r = registro(await this.chamar(ROTAS_DA_PONTE.enviarAviso, undefined, corpo));
    return { enviados: typeof r.enviados === "number" ? r.enviados : 0 };
  }

  private exigirBase(): string {
    if (this.base === null) throw new ErroDoCelular(503, "sem-servico", MENSAGEM_SEM_SERVICO);
    return this.base;
  }

  /** Faz a chamada e devolve o corpo JSON (ou `null` sem corpo); status não-2xx vira `ErroDoCelular`. */
  private async chamar(rota: RotaDaPonte, id?: string, corpo?: unknown): Promise<unknown> {
    const base = this.exigirBase();
    const token = this.dep.licenca();
    if (token === null) throw new ErroDoCelular(401, "sem-licenca", MENSAGEM_SEM_LICENCA);
    let resposta: Response;
    try {
      resposta = await this.busca(`${base}${caminhoDaRota(rota, id)}`, {
        method: rota.metodo,
        headers: {
          Authorization: cabecalhoDeAutorizacao(token),
          Accept: "application/json",
          ...(corpo === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
        signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
      });
    } catch {
      throw new ErroDoCelular(503, "servidor-indisponivel", MENSAGEM_SERVIDOR_INDISPONIVEL);
    }
    let json: unknown = null;
    if (resposta.status !== 204) {
      try {
        json = await resposta.json();
      } catch {
        json = null;
      }
    }
    if (resposta.ok) return json;
    const bruto = registro(json);
    const codigo = typeof bruto.erro === "string" && bruto.erro !== "" ? bruto.erro : "erro-do-servidor";
    if (resposta.status >= 500 && (codigo === "erro-do-servidor" || codigo === "erro-interno")) {
      throw new ErroDoCelular(503, "servidor-indisponivel", MENSAGEM_SERVIDOR_INDISPONIVEL);
    }
    const mensagem =
      typeof bruto.mensagem === "string" && bruto.mensagem !== ""
        ? bruto.mensagem
        : (MENSAGENS[codigo] ?? `A ponte do celular respondeu com erro (HTTP ${resposta.status}).`);
    throw new ErroDoCelular(resposta.status, codigo, mensagem);
  }
}
