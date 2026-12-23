import { StrictMode, useEffect } from "react";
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
import { useModoDoApp } from "./shared/hooks/useModoDoApp";
import { rodandoNoDesktop } from "./shared/ponteDoDesktop";
import { useTranscricaoDoTelegram } from "./shared/telegram/useTranscricaoDoTelegram";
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

/** A transcrição dos áudios do Telegram só existe no app desktop: no navegador o hook nem liga. */
const transcreverAudiosDoTelegram = rodandoNoDesktop();

/**
 * A raiz da janela principal: liga uma única vez a transcrição dos áudios do Telegram e acompanha o Modo do app
 * (`useModoDoApp`), para a tela redesenhar com o vocabulário certo quando ele muda.
 */
function Raiz() {
  useTranscricaoDoTelegram(transcreverAudiosDoTelegram);
  const { modo } = useModoDoApp();
  useEffect(() => {
    document.documentElement.dataset.modoDoApp = modo;
  }, [modo]);
  return <CanvasDeOrquestradores />;
}

createRoot(raiz).render(
  <StrictMode>
    <Raiz />
  </StrictMode>,
);
