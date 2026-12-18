/** Textos da área "comum". Chaves com o prefixo "comum." (ex.: "comum.terminal.parar"). */
export const pt = {} satisfies Record<string, string>;

/** O TypeScript exige aqui as mesmas chaves de `pt`: chave faltando quebra o typecheck. */
export const en: Record<keyof typeof pt, string> = {};
