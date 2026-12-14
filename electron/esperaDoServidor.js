"use strict";

// Espera pelo servidor local na abertura do app e a recuperação em segundo plano
// quando a espera estoura. Sem dependência do Electron nem de rede: a consulta
// (`consultar`), o relógio e a pausa entram por parâmetro, para testar sem eles.

const INTERVALO_DA_ESPERA_MS = 500;
// O servidor chega a levar de 15 a 60 s para subir; só desiste cedo se o
// processo morreu de vez. Este teto vale para o caso de ele nunca responder.
const TETO_DA_ESPERA_MS = 180_000;
// Passado este tempo a tela de carregamento avisa que está demorando.
const AVISO_DE_DEMORA_APOS_MS = 20_000;
const TEXTO_DE_DEMORA = "O servidor está demorando mais que o normal…";

const pausar = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

/**
 * Consulta o servidor até ele responder. Continua enquanto o processo estiver
 * vivo (ou para ser religado) e o teto não estourar.
 *
 * @param {{
 *   consultar: () => Promise<{ ok: boolean, problema?: string }>,
 *   desistiu: () => boolean,
 *   emAndamento: () => boolean,
 *   descricaoDoServidor?: string,
 *   aoDemorar?: () => void,
 *   intervaloMs?: number,
 *   tetoMs?: number,
 *   avisarAposMs?: number,
 *   agora?: () => number,
 *   dormir?: (ms: number) => Promise<void>,
 * }} opcoes
 * @returns {Promise<void>} resolve quando o servidor responde 200; rejeita com Error nos demais casos.
 */
async function esperarServidor({
  consultar,
  desistiu,
  emAndamento,
  descricaoDoServidor = "o servidor local",
  aoDemorar = () => {},
  intervaloMs = INTERVALO_DA_ESPERA_MS,
  tetoMs = TETO_DA_ESPERA_MS,
  avisarAposMs = AVISO_DE_DEMORA_APOS_MS,
  agora = Date.now,
  dormir = pausar,
}) {
  const inicio = agora();
  let avisou = false;
  let ultimoProblema = "sem resposta";
  for (;;) {
    if (desistiu()) throw new Error("O servidor caiu várias vezes seguidas e não foi religado.");
    const resposta = await consultar();
    if (resposta.ok) return;
    ultimoProblema = resposta.problema || ultimoProblema;
    if (!emAndamento()) {
      throw new Error(`O processo do servidor foi encerrado antes de responder (último problema: ${ultimoProblema}).`);
    }
    const decorrido = agora() - inicio;
    if (decorrido >= tetoMs) {
      throw new Error(
        `O servidor não respondeu em ${descricaoDoServidor} em ${Math.round(tetoMs / 1000)} s (último problema: ${ultimoProblema}).`,
      );
    }
    if (!avisou && decorrido >= avisarAposMs) {
      avisou = true;
      aoDemorar();
    }
    await dormir(intervaloMs);
  }
}

/**
 * Recuperação em segundo plano: com a tela de erro aberta, segue consultando e
 * chama `aoResponder` (uma vez) assim que o servidor responde.
 *
 * @param {{
 *   consultar: () => Promise<{ ok: boolean }>,
 *   aoResponder: () => void | Promise<void>,
 *   intervaloMs?: number,
 *   dormir?: (ms: number) => Promise<void>,
 * }} opcoes
 */
function criarRecuperador({ consultar, aoResponder, intervaloMs = 2_000, dormir = pausar }) {
  let geracao = 0;
  let ativo = false;

  async function laco(minha) {
    while (geracao === minha) {
      let resposta = { ok: false };
      try {
        resposta = await consultar();
      } catch {
        /* tenta de novo */
      }
      if (geracao !== minha) return;
      if (resposta.ok) {
        ativo = false;
        geracao += 1;
        await aoResponder();
        return;
      }
      await dormir(intervaloMs);
    }
  }

  return {
    ativo: () => ativo,
    /** Idempotente: já ativo, não abre um segundo laço. */
    iniciar() {
      if (ativo) return;
      ativo = true;
      geracao += 1;
      laco(geracao).catch(() => {});
    },
    parar() {
      ativo = false;
      geracao += 1;
    },
  };
}

module.exports = {
  AVISO_DE_DEMORA_APOS_MS,
  INTERVALO_DA_ESPERA_MS,
  TETO_DA_ESPERA_MS,
  TEXTO_DE_DEMORA,
  criarRecuperador,
  esperarServidor,
};
