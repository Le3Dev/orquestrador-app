"use strict";

// Notificação do sistema (Mac e Windows) quando um pedido de Orquestrador
// termina, pergunta ou falha, só com a janela do app fora de foco.
//
//   - A tela decide QUANDO (uma vez por pedido terminado ao vivo, com a
//     preferência "Notificação no computador" ligada) e manda o aviso pelo canal
//     "notificacoes:fim-do-pedido". O app decide SE mostra: a janela principal
//     em foco (visível, não minimizada e focada), o modo invisível ligado (a
//     notificação apareceria numa tela compartilhada) ou um aviso repetido do
//     mesmo pedido ficam em silêncio.
//   - O foco é conferido aqui, e não com `document.hasFocus()` na tela: com a
//     vista nativa da Prévia ou do navegador do agente focada, a página perde o
//     foco mesmo com a janela do app à frente; e só o main sabe se a janela
//     está escondida na bandeja.
//   - Clicar traz a janela para frente (restaura, mostra e foca) e pede à tela
//     que enquadre o Orquestrador ("notificacoes:abrir-orquestrador").
//
// Sem dependência direta do Electron: tudo entra por `criarNotificacaoDoPedido`,
// para testar sem ele.

const { t } = require("./textos");

/** Canal (tela → main) com o aviso do fim do pedido. */
const CANAL_FIM_DO_PEDIDO = "notificacoes:fim-do-pedido";
/** Canal (main → tela) que pede para enquadrar o Orquestrador da notificação clicada. */
const CANAL_ABRIR_ORQUESTRADOR = "notificacoes:abrir-orquestrador";

const TAMANHO_MAXIMO_DO_ID = 200;
const TAMANHO_MAXIMO_DO_NOME = 80;
const TAMANHO_MAXIMO_DO_TRECHO = 100;
/** Quantos pedidos avisados o app lembra (para não repetir); os mais antigos saem primeiro. */
const LIMITE_DE_AVISADOS = 200;

/** Os tipos aceitos (o texto de cada um vem de `t("pedido.<tipo>")`). */
const TEXTO_DO_TIPO = {
  termino: "Terminou",
  pergunta: "Tem uma pergunta para você",
  erro: "O pedido falhou",
};

/** Texto de uma linha só (sem quebras nem espaços repetidos), cortado em `limite` com reticências. */
function textoCurto(valor, limite) {
  if (typeof valor !== "string") return "";
  const linha = valor.replace(/\s+/g, " ").trim();
  return linha.length > limite ? `${linha.slice(0, limite - 1).trimEnd()}…` : linha;
}

/**
 * O aviso que a tela mandou, já conferido: `{ chave, orquestradorId, tipo, nome, trecho }`,
 * ou null se faltar a chave, o id ou o tipo for desconhecido. Nada que chega da tela é
 * presumido: strings com tamanho limitado e o texto do tipo escrito aqui.
 */
function normalizarAviso(dados) {
  if (dados === null || typeof dados !== "object") return null;
  const { chave, orquestradorId, tipo } = dados;
  if (typeof chave !== "string" || chave === "" || chave.length > TAMANHO_MAXIMO_DO_ID) return null;
  if (typeof orquestradorId !== "string" || orquestradorId === "" || orquestradorId.length > TAMANHO_MAXIMO_DO_ID) return null;
  if (typeof tipo !== "string" || !Object.prototype.hasOwnProperty.call(TEXTO_DO_TIPO, tipo)) return null;
  return {
    chave,
    orquestradorId,
    tipo,
    nome: textoCurto(dados.nome, TAMANHO_MAXIMO_DO_NOME),
    trecho: textoCurto(dados.trecho, TAMANHO_MAXIMO_DO_TRECHO),
  };
}

/**
 * O corpo da notificação: "Marca: Terminou: começo da resposta". Sem nome do Orquestrador,
 * começa pelo tipo; sem trecho, termina no tipo.
 */
function textoDaNotificacao(tipo, trecho, nome = "") {
  const texto = t(`pedido.${tipo}`);
  const rotulo = nome ? `${nome}: ${texto}` : texto;
  return trecho ? `${rotulo}: ${trecho}` : rotulo;
}

/**
 * @param {object} opcoes
 * @param {Function} opcoes.Notification `Notification` do Electron.
 * @param {string} opcoes.nomeDoApp O título de toda notificação (o nome exibido do app).
 * @param {() => object | null} opcoes.obterJanela A janela principal, ou null.
 * @param {() => void} opcoes.abrirJanela Reabre a janela principal quando ela não existe mais.
 * @param {() => boolean} [opcoes.silenciar] true enquanto nenhuma notificação deve aparecer (modo invisível).
 * @param {() => void} [opcoes.trazerAppParaFrente] No Mac, ativa o app (a janela sozinha não rouba o foco de outro app).
 * @param {(texto: string) => void} [opcoes.registrar]
 */
function criarNotificacaoDoPedido({
  Notification,
  nomeDoApp,
  obterJanela,
  abrirJanela,
  silenciar = () => false,
  trazerAppParaFrente = () => {},
  registrar = () => {},
}) {
  // A notificação precisa de uma referência viva: sem ela o coletor de lixo pode engoli-la antes do clique.
  const notificacoes = new Set();
  // Os pedidos já avisados (em ordem de chegada): o mesmo pedido nunca notifica duas vezes.
  const avisados = new Set();

  function janelaViva() {
    const janela = obterJanela();
    return janela && !janela.isDestroyed() ? janela : null;
  }

  function janelaEmFoco() {
    const janela = janelaViva();
    return Boolean(janela) && janela.isVisible() && !janela.isMinimized() && janela.isFocused();
  }

  function lembrar(chave) {
    avisados.add(chave);
    if (avisados.size > LIMITE_DE_AVISADOS) avisados.delete(avisados.values().next().value);
  }

  /** Traz a janela de volta e pede à tela que enquadre o Orquestrador; sem janela, pede que o app abra uma. */
  function abrirOrquestrador(orquestradorId) {
    const janela = janelaViva();
    if (!janela) {
      abrirJanela();
      return;
    }
    if (janela.isMinimized()) janela.restore();
    if (!janela.isVisible()) janela.show();
    trazerAppParaFrente();
    janela.focus();
    if (!janela.webContents.isDestroyed()) janela.webContents.send(CANAL_ABRIR_ORQUESTRADOR, { orquestradorId });
  }

  return {
    /**
     * O aviso do fim de um pedido, vindo da tela. Devolve true se a notificação apareceu; false se o
     * aviso é inválido ou repetido, a janela está em foco, o modo invisível está ligado ou o sistema
     * não mostra notificações.
     */
    avisar(dados) {
      const aviso = normalizarAviso(dados);
      if (aviso === null || avisados.has(aviso.chave)) return false;
      // Conta como avisado mesmo em silêncio: o mesmo pedido não volta a notificar depois.
      lembrar(aviso.chave);
      if (janelaEmFoco() || silenciar()) return false;
      try {
        if (!Notification.isSupported()) return false;
        const notificacao = new Notification({
          title: nomeDoApp,
          body: textoDaNotificacao(aviso.tipo, aviso.trecho, aviso.nome),
        });
        notificacoes.add(notificacao);
        notificacao.on("click", () => {
          notificacoes.delete(notificacao);
          abrirOrquestrador(aviso.orquestradorId);
        });
        notificacao.on("close", () => notificacoes.delete(notificacao));
        notificacao.show();
        return true;
      } catch (erro) {
        registrar(`Não foi possível mostrar a notificação do pedido: ${erro.message || erro}`);
        return false;
      }
    },
  };
}

module.exports = {
  CANAL_ABRIR_ORQUESTRADOR,
  CANAL_FIM_DO_PEDIDO,
  criarNotificacaoDoPedido,
  normalizarAviso,
  textoDaNotificacao,
};
