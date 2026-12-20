"use strict";

// Cores da barra de título e do fundo das janelas por tema (web/src/theme/index.css).
// Escuro: --barra-de-titulo #141413, símbolos claros. Claro: #f0eee6, símbolos escuros.
const CORES_DO_TEMA = {
  escuro: { barra: "#141413", simbolos: "#faf9f5" },
  claro: { barra: "#f0eee6", simbolos: "#141413" },
};

/** "claro" ou "escuro"; qualquer outro valor vale null (o chamador ignora). */
function interpretarTema(valor) {
  return valor === "claro" || valor === "escuro" ? valor : null;
}

/** As cores do tema; tema desconhecido vale o escuro (o padrão do app). */
function coresDoTema(tema) {
  return CORES_DO_TEMA[interpretarTema(tema) ?? "escuro"];
}

module.exports = { CORES_DO_TEMA, interpretarTema, coresDoTema };
