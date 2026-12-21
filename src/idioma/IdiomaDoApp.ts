/**
 * Idioma em que o app fala (a interface e as respostas dos agentes). Ponto
 * único: o web informa na inicialização e a cada troca (PUT /api/idioma); o
 * backend lê de forma síncrona ao montar instruções. Não persiste: o web
 * informa de novo a cada início. Padrão: pt-BR.
 */
export type IdiomaDoApp = "pt-BR" | "en";

export const IDIOMA_PADRAO_DO_APP: IdiomaDoApp = "pt-BR";

let atual: IdiomaDoApp = IDIOMA_PADRAO_DO_APP;

export function ehIdiomaDoApp(valor: unknown): valor is IdiomaDoApp {
  return valor === "pt-BR" || valor === "en";
}

export function obterIdiomaDoApp(): IdiomaDoApp {
  return atual;
}

export function definirIdiomaDoApp(idioma: IdiomaDoApp): void {
  atual = idioma;
}

export function textoDoApp(ptBR: string, en: string): string {
  return obterIdiomaDoApp() === "en" ? en : ptBR;
}
