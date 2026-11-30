/** Uma pasta de projeto dentro da pasta raiz. */
export interface ProjetoDoChat {
  /** Nome da pasta, como o usuário e o Claude se referem a ela. */
  nome: string;
  caminho: string;
}

/**
 * O projeto de que a pergunta fala: o único cujo nome (inteiro, sem diferenciar
 * maiúsculas) aparece no texto; sem nenhum, ou com mais de um, nulo (vale só a
 * raiz dos projetos).
 */
export function projetoDaPergunta(texto: string, projetos: readonly ProjetoDoChat[]): ProjetoDoChat | null {
  const minusculo = texto.toLocaleLowerCase("pt-BR");
  const citados = projetos.filter((projeto) => {
    const nome = projeto.nome.toLocaleLowerCase("pt-BR");
    if (nome === "") {
      return false;
    }
    for (let inicio = minusculo.indexOf(nome); inicio !== -1; inicio = minusculo.indexOf(nome, inicio + 1)) {
      const antes = minusculo[inicio - 1] ?? " ";
      const depois = minusculo[inicio + nome.length] ?? " ";
      if (!/[\p{L}\p{N}_-]/u.test(antes) && !/[\p{L}\p{N}_-]/u.test(depois)) {
        return true;
      }
    }
    return false;
  });
  return citados.length === 1 ? (citados[0] ?? null) : null;
}

/**
 * Um Orquestrador que já existe no app, como o chat o enxerga: o bastante
 * para o Claude saber quem está livre antes de sugerir para onde vai um pedido.
 */
export interface OrquestradorExistente {
  /** O que identifica o orquestrador: nome e pasta podem se repetir. */
  id: string;
  nome: string;
  pasta: string;
  situacao: "ocioso" | "trabalhando" | "pausado";
  /**
   * Como ele volta da pausa, quando pausado: "congelado" segue de onde parou,
   * "retomada" continua pela conversa. Nulo ou ausente fora da pausa.
   */
  modoDaPausa?: "congelado" | "retomada" | null;
  /** O texto do pedido em andamento (o bloco de contexto corta em 100 caracteres); nulo quando ocioso. */
  pedidoAtual: string | null;
  /** Quando o pedido em andamento começou; nulo quando ocioso. */
  turnoIniciadoEm: Date | null;
  /** Quantos pedidos esperam na fila. */
  tamanhoDaFila: number;
  /** O último pedido terminou com um Plano à espera da aprovação do usuário. */
  planoPendente: boolean;
  /** A branch do worktree isolado, ou nulo quando não há worktree. */
  branch: string | null;
  /**
   * Se o worktree tem alterações sem commit. Aproximado, sem rodar git: o fim
   * de cada turno remove o worktree limpo, então um worktree que ficou com o
   * orquestrador parado tem trabalho. Durante um turno é desconhecido (nulo).
   */
  alteracoesSemCommit: boolean | null;
}

/**
 * O que o chat precisa saber do resto do app para contextualizar o Claude e
 * validar as ações que ele propõe.
 *
 * Porta: o contexto `chat` não conhece o agregado `Orquestrador` nem o
 * sistema de arquivos — quem traduz é o adaptador montado em `root.ts`.
 */
export interface ProjetosDoChat {
  listarProjetos(): Promise<ProjetoDoChat[]>;
  listarOrquestradores(): Promise<OrquestradorExistente[]>;
}
