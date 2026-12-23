import { ehId, ehRegistro, ehTexto, ehUmDe, opcional, semLancar } from "./validacao";

/** Por que o computador avisou o celular (push). */
export type TipoDeAviso = "plano-para-aprovar" | "pergunta" | "pedido-concluido" | "pedido-falhou";

export const TIPOS_DE_AVISO: readonly TipoDeAviso[] = [
  "plano-para-aprovar",
  "pergunta",
  "pedido-concluido",
  "pedido-falhou",
];

/**
 * Dados do aviso (vão em claro pelo serviço de push). Por isso só levam ids e o nome
 * do Orquestrador, nunca conteúdo de pedido, plano ou pergunta.
 */
export interface AvisoDoCelular {
  tipo: TipoDeAviso;
  orquestradorId: string;
  nomeDoOrquestrador: string;
  /** Turno do plano ou da pergunta; a ação "Aprovar" o manda de volta em `aprovar-plano`. */
  turnoId?: string;
}

/**
 * Categoria do aviso de plano, que mostra o botão "Aprovar" na notificação.
 * Sem `-` nem `:`: o expo-notifications pede para não usá-los no identificador da categoria.
 */
export const CATEGORIA_PLANO_PARA_APROVAR = "planoParaAprovar";

/** Identificador da ação "Aprovar" na categoria {@link CATEGORIA_PLANO_PARA_APROVAR}. */
export const ACAO_APROVAR = "aprovar";

export type IdiomaDoAviso = "pt" | "en";

export interface TextoDoAviso {
  titulo: string;
  corpo: string;
}

const CORPOS: { readonly [I in IdiomaDoAviso]: { readonly [T in TipoDeAviso]: string } } = {
  pt: {
    "plano-para-aprovar": "Tem um plano para você aprovar",
    pergunta: "Tem uma pergunta para você",
    "pedido-concluido": "Seu pedido foi concluído",
    "pedido-falhou": "Seu pedido falhou",
  },
  en: {
    "plano-para-aprovar": "There is a plan for you to approve",
    pergunta: "There is a question for you",
    "pedido-concluido": "Your request is done",
    "pedido-falhou": "Your request failed",
  },
};

const TITULO_SEM_NOME: { readonly [I in IdiomaDoAviso]: string } = { pt: "Orquestrador", en: "Orchestrator" };

/** Título e corpo da notificação. Só usa o nome do Orquestrador e o tipo, nunca conteúdo. */
export function textoDoAviso(aviso: AvisoDoCelular, idioma: IdiomaDoAviso): TextoDoAviso {
  const nome = aviso.nomeDoOrquestrador.trim();
  return {
    titulo: nome === "" ? TITULO_SEM_NOME[idioma] : `${TITULO_SEM_NOME[idioma]} ${nome}`,
    corpo: CORPOS[idioma][aviso.tipo],
  };
}

/** Diz se os dados recebidos num push são um {@link AvisoDoCelular}. Nunca lança. */
export function avisoValido(x: unknown): x is AvisoDoCelular {
  return semLancar(
    () =>
      ehRegistro(x) &&
      ehUmDe(x.tipo, TIPOS_DE_AVISO) &&
      ehId(x.orquestradorId) &&
      ehTexto(x.nomeDoOrquestrador) &&
      opcional(x.turnoId, ehId),
  );
}
