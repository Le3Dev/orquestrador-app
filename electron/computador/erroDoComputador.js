"use strict";

/** Erro com motivo conhecido, devolvido ao servidor como `{ motivo, mensagem }`. */
class ErroDoComputador extends Error {
  constructor(motivo, mensagem) {
    super(mensagem);
    this.name = "ErroDoComputador";
    this.motivo = motivo;
  }
}

const MENSAGEM_FORA_DO_WINDOWS = "Disponível só no Windows e no Mac nesta versão.";

module.exports = { ErroDoComputador, MENSAGEM_FORA_DO_WINDOWS };
