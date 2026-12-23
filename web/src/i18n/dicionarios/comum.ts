/** Textos da área "comum". Chaves com o prefixo "comum." (ex.: "comum.terminal.parar"). */
export const pt = {
  "comum.tentarDeNovo": "tentar de novo",
  "comum.criar": "criar",
  "comum.cancelar": "Cancelar",
  "comum.salvar": "Salvar",
  "comum.fechar": "Fechar",
  "comum.modoDoApp.naoCarregou": "Não deu para saber o modo do app ({motivo}). Usando o último escolhido.",
  "comum.modoDoApp.naoTrocou": "Não deu para trocar o modo do app: {motivo}",
  // @@PT
} satisfies Record<string, string>;

/** O TypeScript exige aqui as mesmas chaves de `pt`: chave faltando quebra o typecheck. */
export const en: Record<keyof typeof pt, string> = {
  "comum.tentarDeNovo": "try again",
  "comum.criar": "create",
  "comum.cancelar": "Cancel",
  "comum.salvar": "Save",
  "comum.fechar": "Close",
  "comum.modoDoApp.naoCarregou": "Couldn't read the app mode ({motivo}). Using the last one chosen.",
  "comum.modoDoApp.naoTrocou": "Couldn't change the app mode: {motivo}",
  // @@EN
};
