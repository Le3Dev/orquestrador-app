"use strict";

// Escuta no modo invisível: resposta ao getDisplayMedia da tela principal.
//
// Com o modo invisível ligado, a tela pede getDisplayMedia({ audio: true,
// video: true }), descarta a trilha de vídeo e transcreve o áudio do sistema
// (Whisper local; nada é gravado em disco). Para isso o processo principal
// responde ao pedido (session.setDisplayMediaRequestHandler) com a fonte
// "screen" do monitor da janela e audio: "loopback", que captura o som do
// sistema sem silenciá-lo ("loopbackWithMute" deixaria o usuário sem som).
//
// Lógica pura: desktopCapturer, screen e o estado do app são injetados para
// permitir teste sem Electron.
//
// Recusa: responder(null), que encerra o pedido com erro na tela; já `{}` sem
// vídeo (o getDisplayMedia sempre pede vídeo) lança "Video was requested, but
// no video stream was provided".
//
// macOS 14.2+: desde o Electron 39 o "loopback" usa o Core Audio Tap (permissão
// "Gravação de Áudio do Sistema", texto em NSAudioCaptureUsageDescription no
// Info.plist). A resposta é a mesma do Windows: o vídeo segue obrigatório e o
// getSources depende da permissão de "Gravação de Tela". Sem a permissão de
// áudio a trilha nasce "ended" e não chega erro ao JS: a tela trata isso como
// captura encerrada. Antes do 14.2 não há API sem extensão de kernel.

const { monitorDaJanela, fonteDoMonitor } = require("./capturaDeTela");

// Plataformas com loopback do áudio do sistema; no Mac, só a partir do 14.2.
const PLATAFORMA_DA_ESCUTA = "win32";
const PLATAFORMA_DO_MAC = "darwin";
const VERSAO_MINIMA_DO_MAC = [14, 2];

// Argumento da janela principal que avisa o preload (com sandbox) que a escuta existe.
const ARGUMENTO_DA_ESCUTA = "--escuta-disponivel";

/**
 * A escuta do áudio do sistema existe nesta plataforma/versão do SO?
 * @param {string} plataforma  process.platform
 * @param {string} [versaoDoSistema]  process.getSystemVersion() (ex.: "14.2.1")
 * @returns {boolean}
 */
function escutaSuportada(plataforma, versaoDoSistema) {
  if (plataforma === PLATAFORMA_DA_ESCUTA) return true;
  if (plataforma !== PLATAFORMA_DO_MAC || typeof versaoDoSistema !== "string") return false;
  const partes = versaoDoSistema.split(".").map((parte) => Number.parseInt(parte, 10));
  if (partes.length === 0 || partes.some((parte) => Number.isNaN(parte))) return false;
  const [maior, menor = 0] = partes;
  const [maiorMinima, menorMinima] = VERSAO_MINIMA_DO_MAC;
  return maior > maiorMinima || (maior === maiorMinima && menor >= menorMinima);
}

// Sem miniaturas: a trilha de vídeo é descartada pela tela.
const SEM_MINIATURA = { width: 0, height: 0 };

// O pedido vem do frame principal da janela principal? Instâncias distintas de
// WebFrameMain podem representar o mesmo frame, então a comparação é pelo par
// processId + routingId (único por frame), e não pela referência do objeto.
function vemDaJanelaPrincipal(frame, janela) {
  if (!frame || !janela || janela.isDestroyed()) return false;
  const conteudo = janela.webContents;
  if (!conteudo || conteudo.isDestroyed()) return false;
  const principal = conteudo.mainFrame;
  if (!principal) return false;
  return frame.processId === principal.processId && frame.routingId === principal.routingId;
}

/**
 * Monta o handler de session.setDisplayMediaRequestHandler.
 *
 * Só atende quando, ao mesmo tempo: o modo invisível (ou a escuta manual) está
 * ativo, a plataforma é Windows ou macOS 14.2+, o pedido vem do frame principal
 * da janela principal e pede áudio. No Mac também recusa se a permissão de
 * Gravação de Tela já foi negada (o getSources não teria tela a oferecer).
 * Nesse caso responde { video: <fonte screen do monitor da janela>, audio:
 * "loopback" }; em qualquer outro caso (ou erro), recusa com responder(null) e
 * registra o motivo.
 *
 * @param {object} p
 * @param {{getSources: Function}} p.desktopCapturer
 * @param {{getDisplayMatching: Function}} p.screen
 * @param {() => (object|null)} p.obterJanelaPrincipal  BrowserWindow principal ou null
 * @param {() => boolean} p.modoInvisivelAtivo
 * @param {() => boolean} [p.escutaManualLigada]  escuta ligada pelo botão, fora do modo invisível
 * @param {string} p.plataforma  process.platform
 * @param {string} [p.versaoDoSistema]  process.getSystemVersion() (exigida no Mac)
 * @param {() => string} [p.estadoDaPermissaoDeTela]  systemPreferences.getMediaAccessStatus("screen") (só Mac)
 * @param {(texto: string) => void} [p.registrar]
 * @returns {(pedido: object, responder: Function) => Promise<void>} a Promise
 *   só interessa aos testes; o Electron ignora o retorno.
 */
function criarRespostaAoPedidoDeMidia({
  desktopCapturer,
  screen,
  obterJanelaPrincipal,
  modoInvisivelAtivo,
  escutaManualLigada,
  plataforma,
  versaoDoSistema,
  estadoDaPermissaoDeTela,
  registrar,
}) {
  const log = (texto) => {
    if (registrar) registrar(texto);
  };

  function recusar(responder, motivo) {
    log(`Pedido de captura de mídia recusado: ${motivo}`);
    try {
      responder(null);
    } catch (erro) {
      log(`Falha ao recusar o pedido de captura de mídia: ${erro?.message || erro}`);
    }
  }

  // Devolve o motivo da recusa, ou null quando o pedido pode ser atendido.
  function motivoDaRecusa(pedido, janela) {
    const manual = typeof escutaManualLigada === "function" && escutaManualLigada();
    if (!modoInvisivelAtivo() && !manual) return "nem o modo invisível nem a escuta manual estão ativos.";
    if (!escutaSuportada(plataforma, versaoDoSistema)) {
      return `a escuta do áudio do sistema só existe no Windows e no macOS 14.2 ou mais novo (plataforma: ${plataforma}, versão: ${versaoDoSistema || "desconhecida"}).`;
    }
    if (!vemDaJanelaPrincipal(pedido?.frame, janela)) return "o pedido não veio da janela principal.";
    if (!pedido.audioRequested) return "o pedido não inclui áudio.";
    if (plataforma === PLATAFORMA_DO_MAC && typeof estadoDaPermissaoDeTela === "function") {
      const estado = estadoDaPermissaoDeTela();
      if (estado === "denied" || estado === "restricted") {
        return `a permissão de Gravação de Tela do macOS está negada (${estado}); libere o app em Ajustes do Sistema > Privacidade e Segurança.`;
      }
    }
    return null;
  }

  return async function responderAoPedidoDeMidia(pedido, responderDoElectron) {
    // O callback do Electron só pode ser chamado uma vez.
    let respondido = false;
    const responder = (resposta) => {
      respondido = true;
      responderDoElectron(resposta);
    };
    try {
      const janela = obterJanelaPrincipal();
      const motivo = motivoDaRecusa(pedido, janela);
      if (motivo) {
        recusar(responder, motivo);
        return;
      }

      const monitor = monitorDaJanela(screen, janela);
      const fontes = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: SEM_MINIATURA });

      // O usuário pode ter saído do modo (ou fechado a janela) durante a busca.
      const motivoAposBusca = motivoDaRecusa(pedido, obterJanelaPrincipal());
      if (motivoAposBusca) {
        recusar(responder, motivoAposBusca);
        return;
      }

      // O vídeo é descartado pela tela: sem a fonte do monitor, qualquer tela serve.
      const fonte = fonteDoMonitor(fontes, monitor) || (fontes || [])[0] || null;
      if (!fonte) {
        recusar(responder, "nenhuma fonte de tela disponível.");
        return;
      }

      responder({ video: { id: fonte.id, name: fonte.name }, audio: "loopback" });
      log(`Escuta do áudio do sistema liberada (monitor ${monitor.id}, fonte ${fonte.id}).`);
    } catch (erro) {
      if (respondido) {
        log(`Falha ao liberar a escuta do áudio do sistema: ${erro?.message || erro}`);
        return;
      }
      recusar(responder, `erro ao preparar a captura: ${erro?.message || erro}`);
    }
  };
}

module.exports = {
  criarRespostaAoPedidoDeMidia,
  vemDaJanelaPrincipal,
  escutaSuportada,
  ARGUMENTO_DA_ESCUTA,
  PLATAFORMA_DA_ESCUTA,
};
