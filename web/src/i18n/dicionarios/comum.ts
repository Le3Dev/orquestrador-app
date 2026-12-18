/** Textos da área "comum". Chaves com o prefixo "comum." (ex.: "comum.terminal.parar"). */
export const pt = {
  "comum.tentarDeNovo": "tentar de novo",
  "comum.criar": "criar",
  "comum.cancelar": "Cancelar",
  "comum.salvar": "Salvar",
  "comum.fechar": "Fechar",
  // @@PT
} satisfies Record<string, string>;

/** O TypeScript exige aqui as mesmas chaves de `pt`: chave faltando quebra o typecheck. */
export const en: Record<keyof typeof pt, string> = {
  "comum.tentarDeNovo": "try again",
  "comum.criar": "create",
  "comum.cancelar": "Cancel",
  "comum.salvar": "Save",
  "comum.fechar": "Close",
  // @@EN
};
