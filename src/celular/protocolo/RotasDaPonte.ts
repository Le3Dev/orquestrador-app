import { AvisoDoCelular } from "./Avisos";
import { Envelope } from "./Envelope";
import { PlataformaDoCelular } from "./TiposDeApoio";

/*
 * Rotas HTTP da ponte (Cloudflare Worker do serviço de licenças). Só caminhos e tipos, sem `fetch`.
 * Autenticação: `Authorization: Bearer <token>`, com o token da licença (computador) ou o
 * `tokenDoDispositivo` (celular). Corpos e respostas em JSON.
 */

export type MetodoHttp = "GET" | "POST" | "PUT" | "DELETE";

/** Quem pode chamar a rota, e com qual token. */
export type QuemChama = "computador" | "celular" | "celular-sem-token" | "computador-ou-celular";

export interface RotaDaPonte {
  metodo: MetodoHttp;
  /** Caminho com `:id` onde vai um identificador (use {@link caminhoDaRota}). */
  caminho: string;
  quemChama: QuemChama;
}

/**
 * Todas as rotas da ponte v1. Atenção no Worker: `/dispositivos/eu` precisa casar antes de
 * `/dispositivos/:id` (nenhum dispositivo tem o id "eu").
 */
export const ROTAS_DA_PONTE = {
  /** Corpo {@link CorpoDeCriarPareamento}; resposta {@link RespostaDeCriarPareamento}. */
  criarPareamento: { metodo: "POST", caminho: "/v1/celular/pareamentos", quemChama: "computador" },
  /** Resposta {@link RespostaDeConsultarPareamento}. */
  consultarPareamento: { metodo: "GET", caminho: "/v1/celular/pareamentos/:id", quemChama: "computador" },
  /** Corpo {@link CorpoDeEntrarNoPareamento}; resposta {@link RespostaDeEntrarNoPareamento}. */
  entrarNoPareamento: {
    metodo: "POST",
    caminho: "/v1/celular/pareamentos/:id/celular",
    quemChama: "celular-sem-token",
  },
  /** Resposta {@link RespostaDaSituacaoDoPareamento}. Aceita o token ainda não confirmado. */
  situacaoDoPareamento: { metodo: "GET", caminho: "/v1/celular/pareamentos/:id/situacao", quemChama: "celular" },
  /** Sem corpo; resposta {@link RespostaDeConfirmarPareamento}. */
  confirmarPareamento: {
    metodo: "POST",
    caminho: "/v1/celular/pareamentos/:id/confirmacao",
    quemChama: "computador",
  },
  /** Resposta {@link RespostaDeListarDispositivos}. */
  listarDispositivos: { metodo: "GET", caminho: "/v1/celular/dispositivos", quemChama: "computador" },
  /** Revoga um celular pareado. Resposta 204. */
  revogarDispositivo: { metodo: "DELETE", caminho: "/v1/celular/dispositivos/:id", quemChama: "computador" },
  /** O celular desfaz o próprio pareamento. Resposta 204. */
  desparearEsteCelular: { metodo: "DELETE", caminho: "/v1/celular/dispositivos/eu", quemChama: "celular" },
  /** Corpo {@link CorpoDoAvisoDoDispositivo}. Resposta 204. */
  definirAvisoDoCelular: { metodo: "PUT", caminho: "/v1/celular/dispositivos/eu/aviso", quemChama: "celular" },
  /** Sem corpo; resposta {@link RespostaDeCriarConexao}. */
  criarConexao: { metodo: "POST", caminho: "/v1/celular/conexoes", quemChama: "computador-ou-celular" },
  /** Abre o WebSocket (`Upgrade: websocket`) com `?ticket=`; sem `Authorization`. */
  abrirConexao: { metodo: "GET", caminho: "/v1/celular/conexao", quemChama: "computador-ou-celular" },
  /**
   * Corpo {@link CorpoDeEnviarMensagem}. Resposta 202, ou 503 com `{ erro: "computador-fora-do-ar" }`.
   * Usada pela ação "Aprovar" do aviso, com o app do celular em segundo plano.
   */
  enviarMensagem: { metodo: "POST", caminho: "/v1/celular/mensagens", quemChama: "celular" },
  /** Corpo {@link CorpoDeEnviarAviso}; resposta {@link RespostaDeEnviarAviso}. */
  enviarAviso: { metodo: "POST", caminho: "/v1/celular/avisos", quemChama: "computador" },
} as const satisfies Record<string, RotaDaPonte>;

export type NomeDaRotaDaPonte = keyof typeof ROTAS_DA_PONTE;

/** Parâmetro de consulta com o ticket em {@link ROTAS_DA_PONTE.abrirConexao}. */
export const PARAMETRO_DO_TICKET = "ticket";

/** Validade do pareamento (QR e segredo): 10 minutos. */
export const VALIDADE_DO_PAREAMENTO_EM_SEGUNDOS = 600;

/** Validade do ticket de conexão: 60 segundos, uso único. */
export const VALIDADE_DO_TICKET_EM_SEGUNDOS = 60;

/** Caminho da rota com o `:id` trocado. @throws Error se a rota pede id e ele não veio. */
export function caminhoDaRota(rota: RotaDaPonte, id?: string): string {
  if (!rota.caminho.includes(":id")) return rota.caminho;
  if (id === undefined || id === "") throw new Error(`A rota ${rota.caminho} precisa de um id.`);
  return rota.caminho.replace(":id", encodeURIComponent(id));
}

/** Valor do cabeçalho `Authorization`. */
export function cabecalhoDeAutorizacao(token: string): string {
  return `Bearer ${token}`;
}

// ---------- Corpos e respostas ----------

export interface CorpoDeCriarPareamento {
  nomeDoComputador: string;
}

export interface RespostaDeCriarPareamento {
  pareamentoId: string;
  segredo: string;
  /** Data ISO 8601; vale {@link VALIDADE_DO_PAREAMENTO_EM_SEGUNDOS}. */
  expiraEm: string;
}

export type SituacaoDoPareamento = "aguardando" | "lido" | "confirmado" | "expirado";

/** O celular que leu o QR, como a ponte o mostra ao computador. */
export interface CelularDoPareamento {
  nomeDoAparelho: string;
  plataforma: PlataformaDoCelular;
  /** 32 bytes em base64: o computador calcula o código de conferência com ela. */
  chavePublica: string;
}

export interface RespostaDeConsultarPareamento {
  situacao: SituacaoDoPareamento;
  /** Presente a partir de "lido". */
  celular?: CelularDoPareamento;
}

export interface CorpoDeEntrarNoPareamento {
  segredo: string;
  chavePublicaDoCelular: string;
  nomeDoAparelho: string;
  plataforma: PlataformaDoCelular;
}

export interface RespostaDeEntrarNoPareamento {
  dispositivoId: string;
  /** Só passa a valer (além da rota de situação) depois que o computador confirmar. */
  tokenDoDispositivo: string;
}

export interface RespostaDaSituacaoDoPareamento {
  confirmado: boolean;
}

export interface RespostaDeConfirmarPareamento {
  dispositivoId: string;
}

/** Um celular pareado, como o computador o lista. */
export interface DispositivoPareado {
  id: string;
  nomeDoAparelho: string;
  plataforma: PlataformaDoCelular;
  chavePublica: string;
  criadoEm: string;
  ultimoAcessoEm: string | null;
}

export interface RespostaDeListarDispositivos {
  dispositivos: DispositivoPareado[];
}

export interface CorpoDoAvisoDoDispositivo {
  /** Token de push do celular (Expo), ou `null` para parar de receber avisos. */
  tokenDePush: string | null;
}

export interface RespostaDeCriarConexao {
  /** Uso único; vale {@link VALIDADE_DO_TICKET_EM_SEGUNDOS}. Vai na URL no lugar do token. */
  ticket: string;
  expiraEm: string;
}

export interface CorpoDeEnviarMensagem {
  envelope: Envelope;
}

export interface CorpoDeEnviarAviso {
  /** Celulares que recebem; ausente = todos os pareados da licença. */
  dispositivoIds?: string[];
  titulo: string;
  corpo: string;
  dados: AvisoDoCelular;
  /** Ex.: `CATEGORIA_PLANO_PARA_APROVAR`, para mostrar o botão "Aprovar". */
  categoria?: string;
}

export interface RespostaDeEnviarAviso {
  /** Quantos avisos o serviço de push aceitou. */
  enviados: number;
}

/** Códigos de erro conhecidos da ponte. Clientes devem tolerar códigos novos. */
export type CodigoDeErroDaPonte =
  | "pedido-invalido"
  | "nao-autorizado"
  | "licenca-invalida"
  | "pareamento-nao-encontrado"
  | "pareamento-expirado"
  | "segredo-invalido"
  | "dispositivo-nao-encontrado"
  | "dispositivo-revogado"
  | "ticket-invalido"
  | "envelope-invalido"
  | "computador-fora-do-ar"
  | "muitas-tentativas"
  | "rota-nao-encontrada"
  | "erro-interno";

/**
 * Corpo de erro da ponte, no mesmo formato do broker OAuth do serviço de licenças:
 * `erro` é o código curto (contrato do app) e `mensagem` o texto seguro para mostrar.
 */
export interface RespostaDeErroDaPonte {
  erro: CodigoDeErroDaPonte;
  mensagem?: string;
}
