"use strict";

// Preload da janela de aprovação do computador do agente: só recebe o texto e devolve a resposta.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("aprovacao", {
  aoReceber: (funcao) => ipcRenderer.on("aprovacao:dados", (_evento, dados) => funcao(dados)),
  responder: (resposta) => ipcRenderer.send("aprovacao:resposta", resposta),
});
