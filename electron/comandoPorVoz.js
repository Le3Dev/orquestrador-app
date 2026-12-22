"use strict";

// Comando por voz (estilo "aperte e fale"): um atalho global abre um painel
// pequeno, sem moldura e sempre no topo, que ouve o microfone e manda o pedido
// ao "Assistente do computador" (a tela web `?tela=voz` faz a fala e o envio).
//
// O globalShortcut só avisa o aperto (não o soltar): o atalho ALTERNA.
// 1º aperto: mostra o painel e manda "voz:comecar"; 2º aperto: "voz:parar".
// O painel também para sozinho no silêncio (avisa por "voz:parou").
//
// Regras puras, sem Electron: globalShortcut, BrowserWindow, screen e fs são
// injetados para permitir teste (mesmo padrão de atalhosDoModoInvisivel.js).

const ATALHO_PADRAO = "CommandOrControl+Shift+Space";
const LARGURA_DO_PAINEL = 380;
const ALTURA_DO_PAINEL = 180;
/** Distância do painel até a borda de baixo da área útil da tela principal. */
const MARGEM_INFERIOR = 24;

const CANAL_COMECAR = "voz:comecar";
const CANAL_PARAR = "voz:parar";

/** Centralizado embaixo da área útil (sem a barra de tarefas) da tela principal. */
function posicaoDoPainel(areaUtil, largura = LARGURA_DO_PAINEL, altura = ALTURA_DO_PAINEL) {
  return {
    x: Math.round(areaUtil.x + (areaUtil.width - largura) / 2),
    y: Math.round(areaUtil.y + areaUtil.height - altura - MARGEM_INFERIOR),
    width: largura,
    height: altura,
  };
}

function lerAtalhoGuardado(fs, arquivo) {
  try {
    const dados = JSON.parse(fs.readFileSync(arquivo, "utf8"));
    return dados && typeof dados.atalho === "string" && dados.atalho.trim() !== "" ? dados.atalho.trim() : null;
  } catch {
    return null;
  }
}

// dependências: { globalShortcut, BrowserWindow, screen, fs, arquivoDaConfiguracao, preload,
//   urlDoPainel(): string, origemPermitida(url): boolean, registrarNoLog(origem, texto), icone? }
function criarComandoPorVoz({
  globalShortcut,
  BrowserWindow,
  screen,
  fs,
  arquivoDaConfiguracao,
  preload,
  urlDoPainel,
  origemPermitida = () => true,
  registrarNoLog = () => undefined,
  icone,
}) {
  let atalho = lerAtalhoGuardado(fs, arquivoDaConfiguracao) || ATALHO_PADRAO;
  let registrado = false;
  let suspenso = false;
  let ouvindo = false;
  let janela = null;

  const log = (texto) => registrarNoLog("voz", texto);

  function registrarAtalho(acelerador) {
    try {
      return globalShortcut.register(acelerador, alternar) === true;
    } catch (erro) {
      log(`Atalho inválido ${acelerador}: ${erro.message || erro}`);
      return false;
    }
  }

  function janelaViva() {
    return janela !== null && !janela.isDestroyed() ? janela : null;
  }

  function criarJanela() {
    const nova = new BrowserWindow({
      ...posicaoDoPainel(screen.getPrimaryDisplay().workArea),
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: "#00000000",
      hasShadow: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      title: "Comando por voz",
      ...(icone ? { icon: icone } : {}),
      webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
    });
    // Acima até de apps em tela cheia.
    nova.setAlwaysOnTop(true, "screen-saver");
    nova.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    nova.webContents.on("will-navigate", (evento, url) => {
      if (!origemPermitida(url)) evento.preventDefault();
    });
    nova.webContents.on("did-fail-load", (_evento, codigo, descricao) => {
      log(`O painel de voz não carregou (${codigo} ${descricao}).`);
    });
    nova.on("closed", () => {
      if (janela === nova) janela = null;
      ouvindo = false;
    });
    nova.loadURL(urlDoPainel()).catch((erro) => log(`Falha ao abrir o painel de voz: ${erro.message || erro}`));
    return nova;
  }

  function mostrarPainel() {
    const atual = janelaViva() || (janela = criarJanela());
    // A tela principal pode ter mudado (monitor, barra de tarefas) desde a última vez.
    atual.setBounds(posicaoDoPainel(screen.getPrimaryDisplay().workArea));
    // Sem tirar o foco do app em uso: o microfone não precisa de foco.
    if (!atual.isVisible()) atual.showInactive();
    return atual;
  }

  function comecar() {
    const atual = mostrarPainel();
    ouvindo = true;
    atual.webContents.send(CANAL_COMECAR);
  }

  function parar() {
    ouvindo = false;
    const atual = janelaViva();
    if (atual) atual.webContents.send(CANAL_PARAR);
  }

  function alternar() {
    if (ouvindo && janelaViva()) parar();
    else comecar();
  }

  function fechar() {
    ouvindo = false;
    const atual = janelaViva();
    if (atual && atual.isVisible()) atual.hide();
  }

  function iniciar() {
    registrado = registrarAtalho(atalho);
    if (!registrado) log(`Não foi possível registrar o atalho ${atalho} (em uso por outro app?).`);
    return registrado;
  }

  function definirAtalho(acelerador) {
    const novo = typeof acelerador === "string" ? acelerador.trim() : "";
    if (novo === "") return { ok: false, erro: "Informe um atalho." };
    if (novo === atalho && registrado) return { ok: true };
    let emUso = false;
    try {
      emUso = globalShortcut.isRegistered(novo);
    } catch {
      return { ok: false, erro: "Atalho inválido." };
    }
    if (emUso) return { ok: false, erro: "Esse atalho já é usado pelo app." };
    if (!registrarAtalho(novo)) return { ok: false, erro: "Atalho inválido ou já usado por outro app." };
    if (registrado) globalShortcut.unregister(atalho);
    atalho = novo;
    registrado = true;
    suspenso = false;
    try {
      fs.writeFileSync(arquivoDaConfiguracao, JSON.stringify({ atalho }, null, 2), "utf8");
    } catch (erro) {
      log(`Não foi possível guardar o atalho: ${erro.message || erro}`);
    }
    return { ok: true };
  }

  // O modo invisível usa alguns aceleradores só enquanto está ligado (o padrão daqui
  // é o "focar campo" dele): solta o daqui enquanto durar o conflito.
  function suspenderSeConflitar(aceleradores) {
    if (!registrado || !aceleradores.includes(atalho)) return false;
    globalShortcut.unregister(atalho);
    registrado = false;
    suspenso = true;
    return true;
  }

  function retomar() {
    if (!suspenso) return;
    suspenso = false;
    iniciar();
  }

  return {
    iniciar,
    alternar,
    fechar,
    definirAtalho,
    suspenderSeConflitar,
    retomar,
    lerAtalho: () => atalho,
    ouvindo: () => ouvindo,
    /** O painel parou sozinho (silêncio): o próximo aperto volta a começar. */
    informarParou: () => {
      ouvindo = false;
    },
    ehDoPainel: (webContents) => {
      const atual = janelaViva();
      return atual !== null && atual.webContents === webContents;
    },
    encerrar: () => {
      if (registrado) globalShortcut.unregister(atalho);
      registrado = false;
      const atual = janelaViva();
      if (atual) atual.destroy();
      janela = null;
    },
  };
}

module.exports = {
  criarComandoPorVoz,
  posicaoDoPainel,
  ATALHO_PADRAO,
  LARGURA_DO_PAINEL,
  ALTURA_DO_PAINEL,
  CANAL_COMECAR,
  CANAL_PARAR,
};
