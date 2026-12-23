import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

// Fontes empacotadas (sem CDN): funcionam também fora da internet.
import "@fontsource/poppins/400.css";
import "@fontsource/poppins/500.css";
import "@fontsource/poppins/600.css";
import "@fontsource/lora/400.css";
import "@fontsource/lora/600.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";

import "@xyflow/react/dist/style.css";

import { CanvasDeOrquestradores } from "./paginas/CanvasDeOrquestradores";
import { carregarCatalogoDosMotores } from "./shared/catalogoDosMotores";
import { informarIdiomaAoBackend } from "./i18n";
import { iniciarTema } from "./shared/tema";
// Depois do CSS do React Flow, para o tema sobrescrever as cores dele.
import "./theme/index.css";
import "./theme/tema-claro.css";

const raiz = document.getElementById("root");

if (raiz === null) {
  throw new Error("Elemento #root não encontrado no index.html.");
}

// O tema vale antes do primeiro render, para a tela não piscar na cor errada.
iniciarTema();
// Os nomes dos motores (inclusive dos agentes ACP cadastrados) chegam logo, antes do histórico dos terminais.
void carregarCatalogoDosMotores();
// O backend precisa saber o idioma para montar as instruções dos agentes.
void informarIdiomaAoBackend();

// Janela oculta ou sem foco: o CSS pausa as animações (data-janela-inativa).
const atualizarJanelaInativa = (): void => {
  const inativa = document.hidden || !document.hasFocus();
  document.documentElement.toggleAttribute("data-janela-inativa", inativa);
};
document.addEventListener("visibilitychange", atualizarJanelaInativa);
window.addEventListener("focus", atualizarJanelaInativa);
window.addEventListener("blur", atualizarJanelaInativa);
atualizarJanelaInativa();

createRoot(raiz).render(
  <StrictMode>
    <CanvasDeOrquestradores />
  </StrictMode>,
);
