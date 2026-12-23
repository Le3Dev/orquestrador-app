"use strict";

// Presença para o controle pelo celular (ver ADR-72): o servidor só avisa no
// celular quando a pessoa está longe (app sem foco ou computador parado). O main
// informa o foco da janela principal e o tempo ocioso do sistema
// (`powerMonitor.getSystemIdleTime`) em `PUT /api/celular/presenca` quando o
// foco muda e a cada 30 s. Sem notícia há 2 min, o servidor conta como longe.
//
// Sem dependência direta do Electron: tudo entra por `criarInformanteDePresenca`,
// para testar sem ele.

/** De quanto em quanto tempo a presença vai ao servidor mesmo sem mudança de foco. */
const INTERVALO_DA_PRESENCA_MS = 30_000;

/**
 * @param {{
 *   emFoco: () => boolean,
 *   ociosoHaSegundos: () => number,
 *   enviar: (corpo: { emFoco: boolean, ociosoHaSegundos: number }) => Promise<unknown>,
 *   registrar?: (texto: string) => void,
 *   intervaloMs?: number,
 *   agendarIntervalo?: typeof setInterval,
 *   cancelarIntervalo?: typeof clearInterval,
 * }} dependencias
 */
function criarInformanteDePresenca({
  emFoco,
  ociosoHaSegundos,
  enviar,
  registrar = () => undefined,
  intervaloMs = INTERVALO_DA_PRESENCA_MS,
  agendarIntervalo = setInterval,
  cancelarIntervalo = clearInterval,
}) {
  let intervalo = null;
  let ultimoFoco = null;
  let falhouAntes = false;

  function corpoAtual() {
    const ocioso = Number(ociosoHaSegundos());
    return {
      emFoco: Boolean(emFoco()),
      ociosoHaSegundos: Number.isFinite(ocioso) && ocioso > 0 ? Math.floor(ocioso) : 0,
    };
  }

  /** Manda a presença agora. Nunca rejeita: o servidor pode estar subindo ou reiniciando. */
  async function informar() {
    let corpo;
    try {
      corpo = corpoAtual();
    } catch (erro) {
      registrar(`Não foi possível ler a presença: ${erro?.message || erro}`);
      return;
    }
    ultimoFoco = corpo.emFoco;
    try {
      await enviar(corpo);
      falhouAntes = false;
    } catch (erro) {
      // Uma linha no log por sequência de falhas, não uma a cada 30 s.
      if (!falhouAntes) registrar(`Não foi possível informar a presença ao servidor: ${erro?.message || erro}`);
      falhouAntes = true;
    }
  }

  return {
    iniciar() {
      if (intervalo !== null) return Promise.resolve();
      intervalo = agendarIntervalo(() => void informar(), intervaloMs);
      intervalo?.unref?.();
      return informar();
    },
    /** A janela ganhou ou perdeu o foco: informa só se o foco mudou desde o último informe. */
    aoMudarFoco() {
      let foco;
      try {
        foco = Boolean(emFoco());
      } catch {
        return Promise.resolve();
      }
      return foco === ultimoFoco ? Promise.resolve() : informar();
    },
    parar() {
      if (intervalo !== null) cancelarIntervalo(intervalo);
      intervalo = null;
    },
    informar,
  };
}

module.exports = { criarInformanteDePresenca, INTERVALO_DA_PRESENCA_MS };
