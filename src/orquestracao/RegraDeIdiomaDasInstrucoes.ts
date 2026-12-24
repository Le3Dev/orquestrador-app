import { textoDoApp } from "../idioma/IdiomaDoApp";

export function regraDeIdioma(): string {
  return textoDoApp(
    "Responda em português, salvo se o usuário pedir explicitamente outro idioma. Aplique essa preferência também aos textos gerados e às mensagens de commit. Preserve comandos, identificadores e formatos das ferramentas.",
    "Reply in English unless the user explicitly requests another language. Apply this preference to generated text and commit messages too. Preserve commands, identifiers and tool formats.",
  );
}
