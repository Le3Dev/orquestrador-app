import { requisitar } from "./cliente";

/** Quem usa o app nesta máquina: gestor de uma equipe, membro dela ou sem equipe (`equipe` nulo). */
export interface SituacaoNaEquipe {
  ehGestor: boolean;
  equipe: { id: string; nome: string } | null;
}

export type PlanoDaEquipe = "mensal" | "anual";

export interface Equipe {
  id: string;
  razaoSocial: string;
  cnpj: string;
  assentosContratados: number;
  assentosOcupados: number;
  plano: PlanoDaEquipe;
  situacao: string;
  /** Epoch em ms. */
  pagaAte: number;
  /** Há mais pessoas vinculadas que assentos contratados: é preciso desvincular alguém antes de vincular. */
  assentosExcedentes: number;
}

export interface ConsumoDoMes {
  pedidos: number;
  subagentes: number;
  tokens: number;
}

export interface Assento {
  id: string;
  email: string | null;
  gestor: boolean;
  codigoDeAtivacao: string | null;
  vinculadoEm: number | null;
  ultimoUsoEm: number | null;
  consumoDoMes: ConsumoDoMes | null;
}

export interface DadosDaEquipe {
  equipe: Equipe;
  assentos: Assento[];
}

export interface ConsumoDoDia {
  /** AAAA-MM-DD. */
  dia: string;
  pedidos: number;
  subagentes: number;
  tokensDeEntrada: number;
  tokensDeSaida: number;
}

export interface ConsumoDaPessoa {
  email: string;
  /** Nulo quando a pessoa já foi desvinculada do assento. */
  assentoId: string | null;
  dias: ConsumoDoDia[];
}

export interface ConsumoDaEquipe {
  /** AAAA-MM. */
  mes: string;
  pessoas: ConsumoDaPessoa[];
}

export type SituacaoDaFatura = "paga" | "aberta" | "falhou" | "cancelada" | "rascunho";

export interface Fatura {
  id: string;
  numero: string | null;
  /** Epoch em ms. */
  criadaEm: number;
  pagaEm: number | null;
  /** Em centavos. */
  valor: number;
  /** Código ISO em minúsculas, ex.: "brl". */
  moeda: string;
  situacao: SituacaoDaFatura;
  urlDoPdf: string | null;
  urlDaFatura: string | null;
}

const caminhoDoAssento =(id: string, acao: "vincular" | "desvincular") =>
  `/equipe/assentos/${encodeURIComponent(id)}/${acao}`;

/** Erros vêm como `ErroDaApi` com o campo `erro` (mensagem pt-BR do servidor). */
export const apiDaEquipe = {
  /** Local, sem rede: decide se o botão "Minha equipe" (gestor) ou o aviso do membro aparecem. */
  lerSituacao: () => requisitar<SituacaoNaEquipe>("/equipe/situacao"),
  ler: () => requisitar<DadosDaEquipe>("/equipe"),
  vincular: async (id: string, email: string) =>
    (await requisitar<{ assento: Assento }>(caminhoDoAssento(id, "vincular"), {
      method: "POST",
      body: JSON.stringify({ email }),
    })).assento,
  desvincular: async (id: string) =>
    (await requisitar<{ assento: Assento }>(caminhoDoAssento(id, "desvincular"), { method: "POST" })).assento,
  alterarAssentosContratados: async (quantidade: number) =>
    (await requisitar<{ equipe: Equipe }>("/equipe/assentos-contratados", {
      method: "PUT",
      body: JSON.stringify({ quantidade }),
    })).equipe,
  /** Resumo de uso por pessoa e por dia no mês (AAAA-MM); 400 `mes-invalido`. */
  lerConsumo: (mes: string) => requisitar<ConsumoDaEquipe>(`/equipe/consumo?mes=${encodeURIComponent(mes)}`),
  /** Faturas do Stripe; 502 `stripe-indisponivel`. */
  lerFaturas: async () => (await requisitar<{ faturas: Fatura[] }>("/equipe/faturas")).faturas,
};
