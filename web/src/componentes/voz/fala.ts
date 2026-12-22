import { CERCAS_DO_ORQUESTRADOR, semBlocosDoApp } from "../../shared/blocosDoApp";

/** A resposta sem os blocos do app e sem a marcação do Markdown, em uma linha. */
export function textoSemMarkdown(resposta: string): string {
  return semBlocosDoApp(resposta, CERCAS_DO_ORQUESTRADOR, false)
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, "")
    .replace(/(\*\*|__|\*|_|~~)(\S[\s\S]*?\S|\S)\1/g, "$2")
    .replace(/\s+/g, " ")
    .trim();
}

/** A primeira frase da resposta, sem Markdown (até o primeiro ponto final, de exclamação ou interrogação). */
export function primeiraFrase(resposta: string): string {
  const texto = textoSemMarkdown(resposta);
  const frase = /^.*?[.!?…](?=\s|$)/.exec(texto);
  return (frase?.[0] ?? texto).trim();
}

/** Lê a primeira frase com a voz do sistema (pt-BR quando houver). Sem `speechSynthesis`, não faz nada. */
export function falarPrimeiraFrase(resposta: string): void {
  const sintese = typeof window !== "undefined" ? window.speechSynthesis : undefined;
  const frase = primeiraFrase(resposta);
  if (sintese === undefined || frase === "" || typeof SpeechSynthesisUtterance === "undefined") return;
  try {
    const fala = new SpeechSynthesisUtterance(frase);
    fala.lang = "pt-BR";
    const vozes = sintese.getVoices();
    const voz =
      vozes.find((item) => item.lang.toLowerCase().replace("_", "-") === "pt-br") ??
      vozes.find((item) => item.lang.toLowerCase().startsWith("pt"));
    if (voz !== undefined) fala.voice = voz;
    sintese.cancel();
    sintese.speak(fala);
  } catch (erro) {
    console.error("Não foi possível falar a resposta:", erro);
  }
}

/** Para a fala em andamento, se houver. */
export function calar(): void {
  try {
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
  } catch {
    // Sem síntese de voz: nada a calar.
  }
}
