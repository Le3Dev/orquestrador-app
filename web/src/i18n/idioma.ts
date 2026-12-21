export type Idioma = "pt-BR" | "en";
export const IDIOMAS: readonly Idioma[] = ["pt-BR", "en"];
export const IDIOMA_PADRAO: Idioma = "pt-BR";

const CHAVE_DO_IDIOMA = "orquestrador.idioma";

/** Idioma do sistema → idioma do app: qualquer "pt*" vale pt-BR; o resto vale en. */
export function idiomaDoSistema(lingua: string | null | undefined): Idioma {
  if (lingua === null || lingua === undefined || lingua.trim() === "") return IDIOMA_PADRAO;
  return /^pt([-_]|$)/i.test(lingua.trim()) ? "pt-BR" : "en";
}

export function ehIdioma(valor: unknown): valor is Idioma {
  return valor === "pt-BR" || valor === "en";
}

function lerEscolhido(): Idioma | null {
  try {
    const guardado = localStorage.getItem(CHAVE_DO_IDIOMA);
    return ehIdioma(guardado) ? guardado : null;
  } catch {
    return null;
  }
}

/** O idioma do sistema: a ponte do Electron (síncrona) e, sem ela, o do navegador. */
function lerDoSistema(): Idioma {
  const ponte = (globalThis as { electron?: { idiomaDoSistema?: () => string } }).electron;
  let lingua: string | undefined;
  try {
    lingua = ponte?.idiomaDoSistema?.();
  } catch {
    lingua = undefined;
  }
  return idiomaDoSistema(lingua ?? (typeof navigator === "undefined" ? undefined : navigator.language));
}

let atual: Idioma | null = null;

/** O idioma da interface: o salvo pelo usuário; senão, o do sistema. Fixo até recarregar. */
export function obterIdioma(): Idioma {
  atual ??= lerEscolhido() ?? lerDoSistema();
  return atual;
}

/** A escolha salva (null = automático, segue o sistema). */
export function obterEscolhaDoIdioma(): Idioma | null {
  return lerEscolhido();
}

/**
 * Salva a escolha (null volta ao automático), avisa o backend e recarrega a
 * interface: assim nenhum componente precisa reagir à troca.
 */
export async function definirIdioma(escolha: Idioma | null): Promise<void> {
  try {
    if (escolha === null) localStorage.removeItem(CHAVE_DO_IDIOMA);
    else localStorage.setItem(CHAVE_DO_IDIOMA, escolha);
  } catch {
    // Sem localStorage a escolha vale só até recarregar.
  }
  atual = escolha ?? lerDoSistema();
  await informarIdiomaAoBackend(atual);
  window.location.reload();
}

/** Diz ao backend em que idioma responder; falha em silêncio (o padrão dele é pt-BR). */
export async function informarIdiomaAoBackend(idioma: Idioma = obterIdioma()): Promise<void> {
  try {
    await fetch("/api/idioma", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idioma }),
    });
  } catch {
    // Backend fora do ar: informa de novo no próximo início.
  }
}

/** Só para testes: fixa o idioma sem salvar nem recarregar (null volta a resolver sozinho). */
export function fixarIdiomaParaTestes(idioma: Idioma | null): void {
  atual = idioma;
}

/** O locale do Intl para o idioma atual. */
export function localeAtual(): string {
  return obterIdioma();
}
