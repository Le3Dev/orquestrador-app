"use strict";

const { ErroDoComputador, MENSAGEM_FORA_DO_WINDOWS } = require("./erroDoComputador");

// Implementação macOS do SistemaDoComputador (ver sistemaDoComputador.js).
// Stub por enquanto: indisponível, todo método lança `indisponivel`.

/**
 * @param {object} _d  mesmas dependências de criarSistemaDoComputador
 * @returns {import("./sistemaDoComputador").SistemaDoComputador}
 */
function criarSistemaMac(_d = {}) {
  const indisponivel = async () => {
    throw new ErroDoComputador("indisponivel", MENSAGEM_FORA_DO_WINDOWS);
  };
  return {
    disponivel: false,
    nome: "mac",
    atalhoDeParada: "Control+Option+Escape",
    textoDoAtalho: "Ctrl+Option+Esc",
    appEmPrimeiroPlano: indisponivel,
    listarJanelas: indisponivel,
    appNoPonto: indisponivel,
    focarApp: indisponivel,
    abrirApp: indisponivel,
    lerJanela: indisponivel,
    acionar: indisponivel,
    verificarPermissoes: indisponivel,
  };
}

module.exports = { criarSistemaMac };
