export type AbaDasConfiguracoes =
  | "padroes"
  | "agentes"
  | "integracoes"
  | "sistema"
  | "conta"
  | "atualizacao"
  | "aparencia"
  | "notificacoes";

export interface SecaoDasConfiguracoes {
  aba: AbaDasConfiguracoes;
  rotulo: string;
  /** A descrição curta do cabeçalho da coluna de conteúdo. */
  descricao: string;
  /** Os títulos das linhas da seção e sinônimos, para a busca. */
  termos: readonly string[];
}

export interface GrupoDasConfiguracoes {
  rotulo: string;
  secoes: readonly SecaoDasConfiguracoes[];
}

/** O menu lateral: três grupos, na ordem em que aparecem. */
export const GRUPOS: readonly GrupoDasConfiguracoes[] = [
  {
    rotulo: "Orquestradores",
    secoes: [
      {
        aba: "padroes",
        rotulo: "Padrões",
        descricao: "O que vale para todo Orquestrador novo: motor, instruções e perfis.",
        termos: ["instruções gerais", "motor padrão", "perfil", "modelo", "prompt", "autorrecuperação", "subagentes prontos"],
      },
      {
        aba: "agentes",
        rotulo: "Agentes de IA",
        descricao: "Os motores instalados e o cadastro de agentes ACP.",
        termos: ["motor", "claude code", "codex", "gemini", "acp", "agente", "cadastro", "versão do motor"],
      },
      {
        aba: "integracoes",
        rotulo: "Integrações",
        descricao: "Contas externas que os orquestradores podem usar.",
        termos: ["google", "slack", "conectar", "conta externa", "oauth", "calendário", "email", "drive"],
      },
    ],
  },
  {
    rotulo: "App",
    secoes: [
      {
        aba: "aparencia",
        rotulo: "Aparência",
        descricao: "Como o canvas e as janelas se mostram.",
        termos: [
          "posição do chat",
          "visualizador de código",
          "manter bixinhos até limpar à mão",
          "controles das janelas",
          "tema",
          "estilo mac",
          "estilo windows",
          "arquivos",
          "terminal",
        ],
      },
      {
        aba: "notificacoes",
        rotulo: "Notificações e sons",
        descricao: "Avisos sonoros e do sistema quando um pedido precisa de você.",
        termos: [
          "som ao receber uma pergunta",
          "som ao terminar um pedido",
          "som quando um pedido falha",
          "notificação no computador",
          "áudio",
          "alerta",
          "aviso",
          "silenciar",
        ],
      },
      {
        aba: "sistema",
        rotulo: "Sistema",
        descricao: "Memória, uso por orquestrador e pastas do app.",
        termos: ["memória", "ram", "uso por orquestrador", "pasta de dados", "pasta de logs", "desempenho", "consumo"],
      },
    ],
  },
  {
    rotulo: "Conta",
    secoes: [
      {
        aba: "conta",
        rotulo: "Conta",
        descricao: "Plano, cota do Claude e licença.",
        termos: ["cota", "limite", "plano", "licença", "código de licença", "assinatura", "uso do claude"],
      },
      {
        aba: "atualizacao",
        rotulo: "Atualização",
        descricao: "Versão instalada e novas versões do app.",
        termos: ["versão", "procurar agora", "reiniciar", "atualizações automáticas", "update", "baixar"],
      },
    ],
  },
];

export const SECOES: readonly SecaoDasConfiguracoes[] = GRUPOS.flatMap((grupo) => grupo.secoes);

/** Minúsculas e sem acento: "Notificação" casa com "notificacao". */
export function normalizarParaBusca(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

/** Quantos termos da seção casam com a busca (o rótulo também conta). */
export function contarResultados(secao: SecaoDasConfiguracoes, busca: string): number {
  const consulta = normalizarParaBusca(busca);
  if (consulta === "") {
    return 0;
  }
  const rotuloCasa = normalizarParaBusca(secao.rotulo).includes(consulta);
  const termos = secao.termos.filter((termo) => normalizarParaBusca(termo).includes(consulta)).length;
  return termos + (rotuloCasa ? 1 : 0);
}
