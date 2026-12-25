import { t } from "../../i18n";
import { ErroDaApi } from "./cliente";

/**
 * Celular: os aparelhos conectados a este computador, o pareamento por QR code
 * e as preferências dos avisos. A tela não importa do servidor: estes tipos
 * espelham o que as rotas `/api/celular` devolvem.
 */

export type PlataformaDoCelular = "ios" | "android";

/** Por que o celular não está disponível: sem licença ativa ou sem o serviço que liga o celular ao computador. */
export type MotivoDaIndisponibilidade = "sem-licenca" | "sem-servico";

export interface CelularConectado {
  id: string;
  nomeDoAparelho: string;
  plataforma: PlataformaDoCelular;
  /** ISO 8601. */
  criadoEm: string;
  /** ISO 8601; nulo se o celular nunca voltou depois do pareamento. */
  ultimoAcessoEm: string | null;
  conectadoAgora: boolean;
}

export interface PreferenciasDoCelular {
  /** Aprovar pelo próprio aviso; o celular pede desbloqueio antes. */
  acoesRapidas: boolean;
  /** Minutos sem usar o computador para os avisos irem ao celular. */
  longeAposMinutos: number;
  /** Avisa no celular mesmo com a pessoa no computador. */
  avisarSempre: boolean;
}

export interface SituacaoDoCelular {
  disponivel: boolean;
  motivoIndisponivel?: MotivoDaIndisponibilidade;
  conectado: boolean;
  dispositivos: CelularConectado[];
  preferencias: PreferenciasDoCelular;
}

export interface PareamentoIniciado {
  pareamentoId: string;
  /** O QR code em SVG (marcação, não data URI). */
  qrSvg: string;
  /** ISO 8601. */
  expiraEm: string;
}

export type SituacaoDoPareamento = "aguardando" | "lido" | "confirmado" | "expirado";

export interface EstadoDoPareamento {
  situacao: SituacaoDoPareamento;
  /** O celular que leu o QR code (a partir de "lido"). */
  celular?: { nomeDoAparelho: string; plataforma: PlataformaDoCelular };
  /** O código que aparece nos dois aparelhos (a partir de "lido"). */
  codigoDeConferencia?: string;
}

const FALHA_DE_CONEXAO = t("chatETelas.erro.semServidor");

function mensagemDoCorpo(corpo: unknown): string | null {
  if (typeof corpo === "object" && corpo !== null && "erro" in corpo && typeof corpo.erro === "string") {
    return corpo.erro;
  }
  return null;
}

async function requisitar<Resposta>(caminho: string, opcoes: RequestInit = {}): Promise<Resposta> {
  let resposta: Response;
  try {
    resposta = await fetch(`/api${caminho}`, {
      ...opcoes,
      headers: { "Content-Type": "application/json", ...opcoes.headers },
    });
  } catch {
    throw new Error(FALHA_DE_CONEXAO);
  }
  const corpo: unknown = resposta.status === 204 ? null : await resposta.json().catch(() => null);
  if (!resposta.ok) {
    throw new ErroDaApi(mensagemDoCorpo(corpo) ?? `O servidor respondeu com erro ${resposta.status}.`, resposta.status);
  }
  return corpo as Resposta;
}

const caminhoDoPareamento = (id: string) => `/celular/pareamentos/${encodeURIComponent(id)}`;

export const apiDoCelular = {
  ler: () => requisitar<SituacaoDoCelular>("/celular"),

  /** Gera um QR code novo; o anterior deixa de valer. */
  iniciarPareamento: () => requisitar<PareamentoIniciado>("/celular/pareamentos", { method: "POST" }),

  lerPareamento: (id: string) => requisitar<EstadoDoPareamento>(caminhoDoPareamento(id)),

  /** A pessoa conferiu que os códigos são iguais nos dois aparelhos. */
  confirmarPareamento: (id: string) =>
    requisitar<{ dispositivoId: string }>(`${caminhoDoPareamento(id)}/confirmacao`, { method: "POST" }),

  /** Apaga na hora as chaves do celular; para voltar, ele pareia de novo. */
  desconectar: async (id: string): Promise<void> => {
    await requisitar<null>(`/celular/dispositivos/${encodeURIComponent(id)}`, { method: "DELETE" });
  },

  /** Só o que vier muda; devolve as preferências completas. */
  alterarPreferencias: (alteracoes: Partial<PreferenciasDoCelular>) =>
    requisitar<PreferenciasDoCelular>("/celular/preferencias", {
      method: "PUT",
      body: JSON.stringify(alteracoes),
    }),
};
