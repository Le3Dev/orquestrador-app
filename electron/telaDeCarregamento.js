"use strict";

// Tela de carregamento (splash): aparece logo no início do app.whenReady, antes
// da licença, do servidor local e da página, e some quando a primeira janela
// real fica visível (ou em qualquer erro). Sem dependência direta do Electron:
// `criarJanela` entra por parâmetro, para testar sem ele.
//
//   - Aberto escondido na bandeja (login do Windows): não abre.
//   - `fechar` é idempotente e nunca lança.

/**
 * @param {{ criarJanela: () => any, iniciadoNaBandeja?: () => boolean }} dependencias
 */
function criarTelaDeCarregamento({ criarJanela, iniciadoNaBandeja = () => false }) {
  let janela = null;

  function aberta() {
    return Boolean(janela) && !janela.isDestroyed();
  }

  return {
    aberta,
    /** A janela, enquanto aberta (para o segundo lançamento trazê-la à frente). */
    janela: () => (aberta() ? janela : null),
    abrir() {
      if (aberta() || iniciadoNaBandeja()) return;
      try {
        janela = criarJanela();
        janela.on("closed", () => {
          janela = null;
        });
      } catch {
        janela = null; // sem a splash o app abre igual
      }
    },
    fechar() {
      if (!aberta()) {
        janela = null;
        return;
      }
      const atual = janela;
      janela = null;
      try {
        atual.close();
      } catch {
        /* já fechando */
      }
    },
  };
}

module.exports = { criarTelaDeCarregamento };
