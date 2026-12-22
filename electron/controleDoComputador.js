"use strict";

const { tamanhoReduzido } = require("./capturaDeTela");

// Controle do computador (só Windows nesta versão): o servidor (utilityProcess)
// manda `computador:comando` e o processo principal executa. Mesmo envelope do
// navegador do agente:
//   servidor -> app: { tipo: "computador:comando", id, orquestradorId, comando }
//                    { tipo: "computador:cancelar", id }
//   app -> servidor: { tipo: "computador:resposta", id, ok: true, resultado }
//                    { tipo: "computador:resposta", id, ok: false, erro: { motivo, mensagem } }
//   app -> servidor (Ctrl+Alt+Esc): { tipo: "computador:parar", orquestradorId }
// Coordenadas dos comandos: espaço da imagem capturada (tela principal, até
// 1280 px de largura). Tudo com dependências injetadas, para testar sem Electron.
// O que depende do sistema operacional (janelas, apps, acessibilidade,
// permissões, atalho de parada) vem do SistemaDoComputador (computador/).

const { ErroDoComputador, MENSAGEM_FORA_DO_WINDOWS } = require("./computador/erroDoComputador");
const { criarSistemaDoComputador } = require("./computador/sistemaDoComputador");
const { criarExecutorDePowerShell } = require("./computador/sistemaWindows");

/** Atalho de parada no Windows (cada sistema informa o seu em `atalhoDeParada`). */
const ATALHO_DE_PARADA = "Control+Alt+Escape";
const TEMPO_DA_FAIXA_MS = 15_000;
const ATRASO_DA_PROTECAO_MS = 120;
const INTERVALO_DA_GRAVACAO_MS = 2_000;
const textosDaFaixa = (atalho) => ({
  pt: { entrada: `Agente controlando o computador · ${atalho} para parar`, gravacao: `Gravando a tela · ${atalho} para parar` },
  en: { entrada: `Agent controlling your computer · ${atalho} to stop`, gravacao: `Recording the screen · ${atalho} to stop` },
});
const TEXTOS_DA_FAIXA = textosDaFaixa("Ctrl+Alt+Esc");
const TEXTO_DA_FAIXA = TEXTOS_DA_FAIXA.pt.entrada;
const TEXTO_DA_GRAVACAO = TEXTOS_DA_FAIXA.pt.gravacao;
const NOME_DE_APP_VALIDO = /^[a-z0-9._ -]{1,60}$/;
const MENSAGEM_PROPRIO_APP = "Não posso controlar o próprio Go subagents.";
const MENSAGEM_TELA_BLOQUEADA = "A tela do Windows está bloqueada: desbloqueie para o agente continuar.";
const MAXIMO_DE_PASSOS = 20;
const ACOES_NOS_ELEMENTOS = ["clicar", "preencher", "alternar", "focar", "expandir"];
/** Comandos aceitos dentro de `sequencia` (entrada e foco; nada de captura, gravação ou sequência aninhada). */
const ACOES_DA_SEQUENCIA = new Set(["mover", "clicar", "arrastar", "rolar", "digitar", "tecla", "focarApp", "abrirApp", "acionar"]);

const invalido = (mensagem) => new ErroDoComputador("comando_invalido", mensagem);

// ── Teclas ────────────────────────────────────────────────────────────────
const MODIFICADORES = { ctrl: "LeftControl", control: "LeftControl", alt: "LeftAlt", shift: "LeftShift", win: "LeftSuper", windows: "LeftSuper", meta: "LeftSuper", super: "LeftSuper", cmd: "LeftSuper" };
const NOMES = {
  enter: "Enter", return: "Enter", esc: "Escape", escape: "Escape", tab: "Tab", space: "Space", espaco: "Space",
  backspace: "Backspace", delete: "Delete", del: "Delete", insert: "Insert", home: "Home", end: "End",
  pageup: "PageUp", pagedown: "PageDown", up: "Up", down: "Down", left: "Left", right: "Right",
  "-": "Minus", "=": "Equal", ",": "Comma", ".": "Period", "/": "Slash", ";": "Semicolon", "'": "Quote",
  "[": "LeftBracket", "]": "RightBracket", "\\": "Backslash", "`": "Grave", capslock: "CapsLock", menu: "Menu",
  printscreen: "Print", pause: "Pause",
};

/** "ctrl+shift+s" -> ["LeftControl", "LeftShift", "S"] (nomes de `Key` do nut-js). */
function resolverCombinacao(combinacao) {
  if (typeof combinacao !== "string" || combinacao.trim() === "") throw invalido("Informe a combinação de teclas.");
  const bruto = combinacao.trim().toLowerCase();
  const partes = bruto === "+" ? ["+"] : bruto.split("+").map((p) => p.trim());
  if (partes.length > 5 || partes.some((p) => p === "")) throw invalido(`Combinação inválida: "${combinacao}".`);
  return partes.map((parte) => {
    if (parte === "+") throw invalido(`Combinação inválida: "${combinacao}".`);
    if (MODIFICADORES[parte]) return MODIFICADORES[parte];
    if (NOMES[parte]) return NOMES[parte];
    if (/^[a-z]$/.test(parte)) return parte.toUpperCase();
    if (/^[0-9]$/.test(parte)) return `Num${parte}`;
    if (/^f([1-9]|1[0-9]|2[0-4])$/.test(parte)) return parte.toUpperCase();
    throw invalido(`Tecla desconhecida: "${parte}".`);
  });
}

// ── Faixa de aviso ────────────────────────────────────────────────────────
function htmlDaFaixa(texto) {
  const seguro = String(texto).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><style>
html,body{margin:0;height:100%;background:transparent;overflow:hidden;font-family:"Segoe UI",system-ui,sans-serif}
.f{box-sizing:border-box;height:100%;display:flex;align-items:center;justify-content:center;gap:10px;background:#16181d;color:#f4f4f5;border:2px solid #f67c22;border-radius:12px;font-size:13px;font-weight:600;white-space:nowrap}
.p{width:9px;height:9px;border-radius:50%;background:#f67c22}
@media (prefers-reduced-motion:no-preference){.p{animation:b 1.4s ease-in-out infinite}@keyframes b{50%{opacity:.35}}}
</style><body><div class="f"><span class="p"></span><span>${seguro}</span></div></body></html>`;
}

const URL_DE_HTML = (html) => `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;

// ── Gravação (MediaRecorder numa janela oculta) ───────────────────────────
const JS_INICIAR_GRAVACAO = `(async () => {
  const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false });
  const tipo = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8'].find((t) => MediaRecorder.isTypeSupported(t)) || 'video/webm';
  window.__f = [];
  const r = new MediaRecorder(s, { mimeType: tipo, videoBitsPerSecond: 4000000 });
  r.ondataavailable = (e) => { if (e.data && e.data.size) window.__f.push(e.data); };
  r.start(1000);
  window.__r = r; window.__s = s;
  return tipo;
})()`;
const JS_DRENAR = `(async () => {
  const b = (window.__f || []).splice(0);
  if (!b.length) return '';
  const u = new Uint8Array(await new Blob(b).arrayBuffer());
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
})()`;
const JS_PARAR_GRAVACAO = `new Promise((res) => {
  const r = window.__r;
  if (!r || r.state === 'inactive') return res(true);
  r.onstop = () => res(true);
  r.stop();
  window.__s.getTracks().forEach((t) => t.stop());
})`;

function carimboDoArquivo(d) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/**
 * @param {object} d  dependências (todas injetadas; ver main.js)
 */
function criarControleDoComputador(d) {
  const {
    plataforma = process.platform,
    screen,
    desktopCapturer,
    globalShortcut,
    BrowserWindow,
    carregarNut,
    executarPowerShell,
    fs,
    path,
    pastaDeVideos,
    pastaTemporaria = () => require("node:os").tmpdir(),
    janelasDoApp = () => [],
    deveFicarProtegida = () => false,
    pidDoApp = process.pid,
    nomesDoApp = [],
    agora = () => new Date(),
    idioma = () => "pt",
    esperar = (ms) => new Promise((r) => setTimeout(r, ms)),
    registrar = () => {},
    sistema = criarSistemaDoComputador({ plataforma, executarPowerShell, registrar, esperar, nomesDoApp }),
  } = d;

  const atalhoDeParada = sistema.atalhoDeParada;
  let permissoesOk = false;
  let ultimaLeitura = null; // { proprio: boolean, elementos: Map<ref, elemento físico> }
  let nutCarregado = null;
  const nut = () => {
    if (!nutCarregado) {
      try {
        nutCarregado = carregarNut();
        nutCarregado.mouse.config.autoDelayMs = 30;
        nutCarregado.mouse.config.mouseSpeed = 5000;
        nutCarregado.keyboard.config.autoDelayMs = 15;
      } catch (erro) {
        nutCarregado = null;
        registrar(`Falha ao carregar o nut-js: ${erro?.message ?? erro}`);
        throw new ErroDoComputador("falhou", "Não consegui carregar o controle de mouse e teclado.");
      }
    }
    return nutCarregado;
  };

  // Estado de segurança
  let filho = null;
  let ultimoOrquestrador = null;
  let atalhoRegistrado = false;
  let temporizadorDaFaixa = null;
  let entradaRecente = false;
  let gravacao = null;
  let janelaDaFaixa = null;
  let textoDaFaixa = null;
  const pendentes = new Set(); // AbortControllers
  const botoesPressionados = new Set();
  const teclasPressionadas = new Set();
  let fila = Promise.resolve();

  // ── Geometria ──
  function geometria() {
    const display = screen.getPrimaryDisplay();
    const escala = display.scaleFactor || 1;
    const fisica = { width: Math.round(display.size.width * escala), height: Math.round(display.size.height * escala) };
    const imagem = tamanhoReduzido(fisica);
    return {
      display,
      escala,
      imagem,
      fisica,
      fator: fisica.width / imagem.width,
      origem: { x: Math.round((display.bounds?.x ?? 0) * escala), y: Math.round((display.bounds?.y ?? 0) * escala) },
    };
  }

  /** Ponto da imagem -> pixel físico da tela. */
  function paraFisico(x, y, g = geometria()) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw invalido("Coordenadas inválidas.");
    if (x < 0 || y < 0 || x > g.imagem.width || y > g.imagem.height) throw invalido("Coordenada fora da imagem da tela.");
    return {
      x: Math.min(g.fisica.width - 1, Math.round(x * g.fator)) + g.origem.x,
      y: Math.min(g.fisica.height - 1, Math.round(y * g.fator)) + g.origem.y,
    };
  }

  /**
   * Pixel físico -> coordenada que o nut-js espera no mouse. No Windows o
   * nut-js já usa pixels físicos (sem mudança). No macOS ele usa pontos (DIP):
   * o físico foi montado como DIP x escala da tela principal, então dividir
   * pela escala dá o DIP aproximado; com ele, getDisplayNearestPoint (que
   * recebe DIP) acha a tela do ponto e o seu scaleFactor faz a conversão.
   * As proteções (próprio app, appNoPonto) seguem comparando em físico.
   */
  function paraCoordenadaDoMouse(f, g = geometria()) {
    if (sistema.nome !== "mac") return f;
    const aproximado = { x: Math.round(f.x / g.escala), y: Math.round(f.y / g.escala) };
    const tela = typeof screen.getDisplayNearestPoint === "function" ? screen.getDisplayNearestPoint(aproximado) : null;
    const escala = tela?.scaleFactor || g.escala || 1;
    return { x: Math.round(f.x / escala), y: Math.round(f.y / escala) };
  }

  /** Retângulo físico -> espaço da imagem (inverso de paraFisico). */
  function paraImagem(r, g = geometria()) {
    const x = Math.round((r.x - g.origem.x) / g.fator);
    const y = Math.round((r.y - g.origem.y) / g.fator);
    const largura = Math.round(r.largura / g.fator);
    const altura = Math.round(r.altura / g.fator);
    return { retangulo: { x, y, largura, altura }, centro: { x: Math.round(x + largura / 2), y: Math.round(y + altura / 2) } };
  }

  // ── Sistema operacional ──
  const emApp = (j) => ({ app: String(j?.app ?? ""), titulo: String(j?.titulo ?? "") });
  const emPrimeiroPlano = async () => (await sistema.appEmPrimeiroPlano()) ?? {};
  const noPonto = async (fx, fy) => (await sistema.appNoPonto(fx, fy)) ?? {};
  const ehNomeDoApp = (nome) => nomesDoApp.some((n) => String(n).toLowerCase() === String(nome ?? "").toLowerCase());

  async function garantirPermissoes() {
    if (permissoesOk) return;
    const r = await sistema.verificarPermissoes();
    if (!r?.ok) {
      const faltando = Array.isArray(r?.faltando) ? r.faltando : [];
      const mensagem = typeof r?.mensagem === "string" && r.mensagem.trim() ? r.mensagem : `Faltam permissões do sistema para controlar o computador: ${faltando.join(", ") || "desconhecidas"}.`;
      throw new ErroDoComputador("sem_permissao", mensagem);
    }
    permissoesOk = true;
  }

  // ── Janelas do próprio app ──
  const proprias = () => janelasDoApp().filter((j) => j && j !== janelaDaFaixa && !(gravacao && j === gravacao.janela) && !j.isDestroyed?.());

  function algumaPropriaEmFoco() {
    return proprias().some((j) => j.isVisible?.() && j.isFocused?.());
  }

  function pontoEmJanelaPropria(fx, fy, g) {
    return proprias().some((j) => {
      if (!j.isVisible?.() || j.isMinimized?.()) return false;
      const b = typeof screen.dipToScreenRect === "function" ? screen.dipToScreenRect(j, j.getBounds()) : scaleRect(j.getBounds(), g.escala);
      return fx >= b.x && fx < b.x + b.width && fy >= b.y && fy < b.y + b.height;
    });
  }
  const scaleRect = (b, e) => ({ x: b.x * e, y: b.y * e, width: b.width * e, height: b.height * e });

  async function recusarSePontoForProprio(fx, fy, g) {
    if (!pontoEmJanelaPropria(fx, fy, g)) return;
    const alvo = await noPonto(fx, fy); // a janela própria pode estar atrás de outra: confirma
    if (alvo.pid === pidDoApp) throw new ErroDoComputador("proprio_app", MENSAGEM_PROPRIO_APP);
  }
  function recusarSeTecladoForProprio() {
    if (algumaPropriaEmFoco()) throw new ErroDoComputador("proprio_app", MENSAGEM_PROPRIO_APP);
  }

  // ── Faixa ──
  function posicaoDaFaixa() {
    const b = screen.getPrimaryDisplay().bounds;
    const largura = 440;
    return { x: Math.round(b.x + (b.width - largura) / 2), y: b.y + 10, width: largura, height: 40 };
  }

  function criarJanelaDaFaixa() {
    const j = new BrowserWindow({
      ...posicaoDaFaixa(),
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      hasShadow: false,
      skipTaskbar: true,
      focusable: false,
      show: false,
      alwaysOnTop: true,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    j.setAlwaysOnTop(true, "screen-saver");
    j.setIgnoreMouseEvents(true);
    j.setContentProtection(true);
    return j;
  }

  function atualizarFaixa() {
    const textos = textosDaFaixa(sistema.textoDoAtalho);
    const tf = textos[idioma()] ?? textos.pt;
    const texto = gravacao ? tf.gravacao : entradaRecente ? tf.entrada : null;
    if (texto === null) {
      if (janelaDaFaixa && !janelaDaFaixa.isDestroyed()) janelaDaFaixa.hide();
      return;
    }
    if (!janelaDaFaixa || janelaDaFaixa.isDestroyed()) {
      janelaDaFaixa = criarJanelaDaFaixa();
      textoDaFaixa = null;
    }
    janelaDaFaixa.setBounds(posicaoDaFaixa());
    if (textoDaFaixa !== texto) {
      textoDaFaixa = texto;
      Promise.resolve(janelaDaFaixa.loadURL(URL_DE_HTML(htmlDaFaixa(texto)))).catch(() => {});
    }
    janelaDaFaixa.showInactive();
  }

  function sincronizarAtalho() {
    const ativo = entradaRecente || gravacao !== null;
    if (ativo && !atalhoRegistrado) {
      const ok = globalShortcut.register(atalhoDeParada, aoPararPeloAtalho);
      if (!ok) throw new ErroDoComputador("falhou", `Não consegui registrar o atalho de parada (${sistema.textoDoAtalho}). Outro programa pode estar usando.`);
      atalhoRegistrado = true;
    } else if (!ativo && atalhoRegistrado) {
      globalShortcut.unregister(atalhoDeParada);
      atalhoRegistrado = false;
    }
  }

  function marcarEntrada() {
    entradaRecente = true;
    try {
      sincronizarAtalho();
    } catch (erro) {
      entradaRecente = false;
      throw erro;
    }
    atualizarFaixa();
    if (temporizadorDaFaixa) clearTimeout(temporizadorDaFaixa);
    temporizadorDaFaixa = setTimeout(() => {
      temporizadorDaFaixa = null;
      entradaRecente = false;
      atualizarFaixa();
      try {
        sincronizarAtalho();
      } catch {
        /* só desregistra aqui */
      }
    }, TEMPO_DA_FAIXA_MS);
    temporizadorDaFaixa.unref?.();
  }

  // ── Parada de emergência ──
  async function soltarTudo() {
    let n;
    try {
      n = nutCarregado;
      if (!n) return;
      for (const b of [...botoesPressionados]) {
        try {
          await n.mouse.releaseButton(b);
        } catch {
          /* segue */
        }
      }
      for (const t of [...teclasPressionadas]) {
        try {
          await n.keyboard.releaseKey(t);
        } catch {
          /* segue */
        }
      }
    } finally {
      botoesPressionados.clear();
      teclasPressionadas.clear();
    }
  }

  function aoPararPeloAtalho() {
    registrar(`Parada de emergência (${sistema.textoDoAtalho}).`);
    for (const c of pendentes) c.abort();
    pendentes.clear();
    fila = Promise.resolve();
    entradaRecente = false;
    if (temporizadorDaFaixa) {
      clearTimeout(temporizadorDaFaixa);
      temporizadorDaFaixa = null;
    }
    const orquestradorId = ultimoOrquestrador;
    const parar = gravacao ? encerrarGravacao().catch(() => {}) : Promise.resolve();
    void soltarTudo();
    void parar.then(() => {
      atualizarFaixa();
      try {
        sincronizarAtalho();
      } catch {
        /* nada a fazer */
      }
    });
    try {
      filho?.postMessage({ tipo: "computador:parar", orquestradorId });
    } catch {
      /* o servidor já saiu */
    }
  }

  // ── Captura ──
  async function capturar() {
    const g = geometria();
    const janelas = proprias();
    for (const j of janelas) j.setContentProtection(true);
    let fontes;
    try {
      if (janelas.length > 0) await esperar(ATRASO_DA_PROTECAO_MS);
      fontes = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: g.imagem });
    } finally {
      for (const j of janelas) {
        if (!j.isDestroyed?.()) j.setContentProtection(Boolean(deveFicarProtegida(j)));
      }
    }
    const alvo = String(g.display.id);
    const fonte = (fontes || []).find((f) => String(f.display_id) === alvo) ?? (fontes || [])[0];
    if (!fonte || !fonte.thumbnail || fonte.thumbnail.isEmpty?.()) throw new ErroDoComputador("falhou", "A captura da tela veio vazia.");
    const tamanho = fonte.thumbnail.getSize?.() ?? g.imagem;
    let janela = {};
    try {
      janela = await emPrimeiroPlano();
    } catch {
      /* a imagem vale sem o nome da janela */
    }
    return {
      imagemPngBase64: fonte.thumbnail.toPNG().toString("base64"),
      largura: tamanho.width,
      altura: tamanho.height,
      ...emApp(janela),
    };
  }

  // ── Gravação ──
  function pastaDasGravacoes() {
    return pastaDeVideos();
  }

  async function iniciarGravacao() {
    if (gravacao) throw new ErroDoComputador("falhou", "Já existe uma gravação em andamento.");
    const pasta = pastaDasGravacoes();
    fs.mkdirSync(pasta, { recursive: true });
    const caminho = path.join(pasta, `gravacao-${carimboDoArquivo(agora())}.webm`);
    const janela = new BrowserWindow({ show: false, width: 320, height: 240, skipTaskbar: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    const estado = { janela, caminho, descritor: null, temporizador: null, escrevendo: Promise.resolve() };
    try {
      janela.webContents.session.setDisplayMediaRequestHandler((_pedido, responder) => {
        desktopCapturer
          .getSources({ types: ["screen"] })
          .then((fontes) => {
            const id = String(screen.getPrimaryDisplay().id);
            responder({ video: fontes.find((f) => String(f.display_id) === id) ?? fontes[0] });
          })
          .catch(() => responder({}));
      });
      // getDisplayMedia só existe em contexto seguro (data: não é): serve de um arquivo local.
      const pagina = path.join(pastaTemporaria(), "go-subagents-gravacao.html");
      fs.writeFileSync(pagina, "<!doctype html><meta charset=utf-8><title>gravacao</title>");
      await janela.loadFile(pagina);
      estado.descritor = fs.openSync(caminho, "w");
      await janela.webContents.executeJavaScript(JS_INICIAR_GRAVACAO, true);
    } catch (erro) {
      registrar(`Falha ao iniciar a gravação: ${erro?.message ?? erro}`);
      if (estado.descritor !== null) fs.closeSync(estado.descritor);
      if (!janela.isDestroyed()) janela.destroy();
      throw new ErroDoComputador("falhou", "Não consegui iniciar a gravação da tela.");
    }
    gravacao = estado;
    estado.temporizador = setInterval(() => void gravarPedaco(estado).catch(() => {}), INTERVALO_DA_GRAVACAO_MS);
    estado.temporizador.unref?.();
    try {
      sincronizarAtalho();
    } catch (erro) {
      await encerrarGravacao().catch(() => {});
      throw erro;
    }
    atualizarFaixa();
  }

  async function gravarPedaco(estado) {
    const base64 = await estado.janela.webContents.executeJavaScript(JS_DRENAR, true);
    if (base64) fs.writeSync(estado.descritor, Buffer.from(base64, "base64"));
  }

  async function encerrarGravacao() {
    const estado = gravacao;
    if (!estado) throw new ErroDoComputador("sem_gravacao", "Não há gravação em andamento.");
    gravacao = null;
    clearInterval(estado.temporizador);
    try {
      await estado.janela.webContents.executeJavaScript(JS_PARAR_GRAVACAO, true);
      await gravarPedaco(estado);
    } finally {
      try {
        fs.closeSync(estado.descritor);
      } catch {
        /* já fechado */
      }
      if (!estado.janela.isDestroyed()) estado.janela.destroy();
      atualizarFaixa();
      try {
        sincronizarAtalho();
      } catch {
        /* só desregistra */
      }
    }
    return { caminho: estado.caminho };
  }

  // ── Validação ──
  const inteiro = (v) => typeof v === "number" && Number.isFinite(v);
  const ponto = (p) => p && inteiro(p.x) && inteiro(p.y);
  const BOTOES = { esquerdo: "LEFT", direito: "RIGHT", meio: "MIDDLE" };

  function validar(c) {
    if (c === null || typeof c !== "object" || typeof c.acao !== "string") throw invalido("Comando do computador desconhecido.");
    switch (c.acao) {
      case "capturar":
      case "appEmPrimeiroPlano":
      case "listarJanelas":
        return;
      case "appNoPonto":
      case "mover":
        if (!ponto(c)) throw invalido("Informe x e y.");
        return;
      case "clicar":
        if (!ponto(c)) throw invalido("Informe x e y.");
        if (c.botao !== undefined && !BOTOES[c.botao]) throw invalido('"botao" inválido.');
        if (c.cliques !== undefined && c.cliques !== 1 && c.cliques !== 2) throw invalido('"cliques" deve ser 1 ou 2.');
        return;
      case "arrastar":
        if (!ponto(c.de) || !ponto(c.para)) throw invalido('Informe "de" e "para" com x e y.');
        return;
      case "rolar":
        if (!ponto(c)) throw invalido("Informe x e y.");
        if (!["cima", "baixo", "esquerda", "direita"].includes(c.direcao)) throw invalido('"direcao" inválida.');
        if (!inteiro(c.quantidade) || c.quantidade < 1 || c.quantidade > 100) throw invalido('"quantidade" deve ir de 1 a 100.');
        return;
      case "digitar":
        if (typeof c.texto !== "string" || c.texto.length === 0 || c.texto.length > 10_000) throw invalido('"texto" inválido.');
        return;
      case "tecla":
        resolverCombinacao(c.combinacao);
        return;
      case "focarApp":
        if (typeof c.app !== "string" || c.app.trim() === "") throw invalido("Informe o nome do app.");
        return;
      case "abrirApp":
        if (typeof c.app !== "string" || !NOME_DE_APP_VALIDO.test(c.app.trim().toLowerCase())) throw invalido("Nome de app inválido.");
        return;
      case "gravar":
        if (c.operacao !== "iniciar" && c.operacao !== "parar") throw invalido('"operacao" deve ser "iniciar" ou "parar".');
        return;
      case "lerJanela":
        if (c.app !== undefined && (typeof c.app !== "string" || c.app.trim() === "")) throw invalido("Nome de app inválido.");
        return;
      case "acionar":
        if (!Number.isInteger(c.ref) || c.ref < 0) throw invalido('"ref" deve ser um número de elemento de lerJanela.');
        if (!ACOES_NOS_ELEMENTOS.includes(c.operacao)) throw invalido(`"operacao" deve ser ${ACOES_NOS_ELEMENTOS.join(", ")}.`);
        if (c.operacao === "preencher" && (typeof c.texto !== "string" || c.texto.length > 10_000)) throw invalido('"texto" inválido.');
        if (c.texto !== undefined && typeof c.texto !== "string") throw invalido('"texto" inválido.');
        return;
      case "sequencia":
        if (!Array.isArray(c.passos) || c.passos.length < 1 || c.passos.length > MAXIMO_DE_PASSOS) throw invalido(`"passos" deve ter de 1 a ${MAXIMO_DE_PASSOS} comandos.`);
        c.passos.forEach((passo, i) => {
          if (!passo || typeof passo !== "object" || !ACOES_DA_SEQUENCIA.has(passo.acao)) {
            throw invalido(`Passo ${i + 1}: só ${[...ACOES_DA_SEQUENCIA].join(", ")} entram numa sequência.`);
          }
          try {
            validar(passo);
          } catch (erro) {
            throw invalido(`Passo ${i + 1}: ${erro.message}`);
          }
        });
        return;
      default:
        throw invalido("Comando do computador desconhecido.");
    }
  }

  const ENTRADA = new Set(["clicar", "mover", "arrastar", "rolar", "digitar", "tecla", "focarApp", "abrirApp", "acionar", "sequencia"]);

  // ── Execução das ações de entrada ──
  async function executarEntrada(c, sinal) {
    const verificar = () => {
      if (sinal?.aborted) throw new ErroDoComputador("cancelado", "Comando cancelado.");
    };
    verificar();
    const { mouse, keyboard, Key, Button, Point } = nut();
    const g = geometria();
    const mirar = async (x, y) => {
      const f = paraFisico(x, y, g);
      await recusarSePontoForProprio(f.x, f.y, g);
      return f;
    };
    const posicionar = (f) => {
      const m = paraCoordenadaDoMouse(f, g);
      return mouse.setPosition(new Point(m.x, m.y));
    };

    switch (c.acao) {
      case "mover": {
        const f = await mirar(c.x, c.y);
        verificar();
        await posicionar(f);
        return {};
      }
      case "clicar": {
        const f = await mirar(c.x, c.y);
        verificar();
        const botao = Button[BOTOES[c.botao ?? "esquerdo"]];
        await posicionar(f);
        for (let i = 0; i < (c.cliques ?? 1); i++) {
          verificar();
          await mouse.click(botao);
        }
        return {};
      }
      case "arrastar": {
        const de = await mirar(c.de.x, c.de.y);
        const para = paraFisico(c.para.x, c.para.y, g);
        await recusarSePontoForProprio(para.x, para.y, g);
        verificar();
        await posicionar(de);
        botoesPressionados.add(Button.LEFT);
        try {
          await mouse.pressButton(Button.LEFT);
          verificar();
          await posicionar(para);
        } finally {
          await mouse.releaseButton(Button.LEFT);
          botoesPressionados.delete(Button.LEFT);
        }
        return {};
      }
      case "rolar": {
        const f = await mirar(c.x, c.y);
        verificar();
        await posicionar(f);
        const rolar = { cima: mouse.scrollUp, baixo: mouse.scrollDown, esquerda: mouse.scrollLeft, direita: mouse.scrollRight }[c.direcao];
        await rolar.call(mouse, c.quantidade);
        return {};
      }
      case "digitar": {
        recusarSeTecladoForProprio();
        await keyboard.type(c.texto);
        return {};
      }
      case "tecla": {
        recusarSeTecladoForProprio();
        const teclas = resolverCombinacao(c.combinacao).map((nome) => Key[nome]);
        if (teclas.some((t) => t === undefined)) throw invalido(`Combinação inválida: "${c.combinacao}".`);
        for (const t of teclas) teclasPressionadas.add(t);
        try {
          await keyboard.pressKey(...teclas);
          verificar();
        } finally {
          await keyboard.releaseKey(...[...teclas].reverse());
          for (const t of teclas) teclasPressionadas.delete(t);
        }
        return {};
      }
      default:
        throw invalido("Comando do computador desconhecido.");
    }
  }

  const normalizarApp = (app) => app.trim().toLowerCase().replace(/\.exe$/, "");

  async function focarApp(app) {
    const alvo = normalizarApp(app);
    if (ehNomeDoApp(alvo)) throw new ErroDoComputador("proprio_app", MENSAGEM_PROPRIO_APP);
    const r = await sistema.focarApp(alvo);
    if (r.pid === pidDoApp) throw new ErroDoComputador("proprio_app", MENSAGEM_PROPRIO_APP);
    if (!r.ok) throw new ErroDoComputador("falhou", `Não consegui trazer o app "${alvo}" para a frente.`);
    return {};
  }

  async function abrirApp(app) {
    const alvo = normalizarApp(app);
    if (ehNomeDoApp(alvo)) throw new ErroDoComputador("proprio_app", MENSAGEM_PROPRIO_APP);
    const janela = await sistema.abrirApp(alvo);
    await focarApp(janela.app);
    return emApp(janela);
  }

  /** Tela bloqueada (ou área de trabalho segura): entrada e leitura iriam para o lugar errado. */
  async function recusarSeTelaBloqueada() {
    if (typeof sistema.telaBloqueada !== "function") return;
    let bloqueada = false;
    try {
      bloqueada = await sistema.telaBloqueada();
    } catch (erro) {
      registrar(`Checagem de tela bloqueada falhou: ${erro?.message ?? erro}`);
    }
    if (bloqueada) throw new ErroDoComputador("tela_bloqueada", MENSAGEM_TELA_BLOQUEADA);
  }

  // ── Acessibilidade ──
  async function lerJanela(c) {
    // Leitura nova (mesmo que falhe) invalida as refs da anterior.
    ultimaLeitura = null;
    await recusarSeTelaBloqueada();
    const app = c.app === undefined ? undefined : normalizarApp(c.app);
    if (app !== undefined && ehNomeDoApp(app)) throw new ErroDoComputador("proprio_app", MENSAGEM_PROPRIO_APP);
    const r = await sistema.lerJanela(app === undefined ? {} : { app });
    const janela = r?.janela ?? {};
    if (janela.pid === pidDoApp || ehNomeDoApp(janela.app)) {
      ultimaLeitura = null;
      throw new ErroDoComputador("proprio_app", MENSAGEM_PROPRIO_APP);
    }
    const g = geometria();
    const fisicos = new Map();
    const elementos = (Array.isArray(r?.elementos) ? r.elementos : []).map((e) => {
      fisicos.set(e.ref, e);
      const { retangulo, centro } = paraImagem(e.retangulo, g);
      return {
        ref: e.ref,
        papel: String(e.papel ?? ""),
        nome: String(e.nome ?? ""),
        ...(e.valor === undefined ? {} : { valor: String(e.valor) }),
        habilitado: Boolean(e.habilitado),
        retangulo,
        centro,
      };
    });
    ultimaLeitura = { elementos: fisicos };
    return { janela: emApp(janela), elementos };
  }

  async function acionar(c, sinal) {
    if (sinal?.aborted) throw new ErroDoComputador("cancelado", "Comando cancelado.");
    const elemento = ultimaLeitura?.elementos.get(c.ref);
    if (!elemento) throw invalido(`Elemento ${c.ref} desconhecido: leia a janela de novo (lerJanela).`);
    const r = elemento.retangulo;
    await recusarSePontoForProprio(r.x + r.largura / 2, r.y + r.altura / 2, geometria());
    if (sinal?.aborted) throw new ErroDoComputador("cancelado", "Comando cancelado.");
    let resultado;
    try {
      resultado = await sistema.acionar({ ref: c.ref, acao: c.operacao, ...(c.texto === undefined ? {} : { texto: c.texto }) });
    } catch (erro) {
      // Sem padrão de acessibilidade: clicar no centro (ou focar e digitar), com as proteções de sempre.
      if (!(erro instanceof ErroDoComputador) || erro.motivo !== "sem_padrao") throw erro;
      if (c.operacao !== "clicar" && c.operacao !== "preencher") throw erro;
      const { centro } = paraImagem(r, geometria());
      if (c.operacao === "clicar") {
        await executarEntrada({ acao: "clicar", x: centro.x, y: centro.y }, sinal);
        return { ok: true, descricao: `Cliquei no centro do elemento ${c.ref} (sem ação por acessibilidade).` };
      }
      await executarEntrada({ acao: "clicar", x: centro.x, y: centro.y }, sinal);
      await executarEntrada({ acao: "tecla", combinacao: sistema.nome === "mac" ? "cmd+a" : "ctrl+a" }, sinal);
      if (c.texto) await executarEntrada({ acao: "digitar", texto: c.texto }, sinal);
      return { ok: true, descricao: `Digitei no elemento ${c.ref} (sem preenchimento por acessibilidade).` };
    }
    return { ok: true, descricao: String(resultado?.descricao ?? "") };
  }

  // ── Despacho dos comandos de entrada ──
  async function executarUmaEntrada(c, sinal) {
    if (sinal?.aborted) throw new ErroDoComputador("cancelado", "Comando cancelado.");
    await recusarSeTelaBloqueada();
    if (sinal?.aborted) throw new ErroDoComputador("cancelado", "Comando cancelado.");
    if (c.acao === "abrirApp") return abrirApp(c.app);
    if (c.acao === "focarApp") return focarApp(c.app);
    if (c.acao === "acionar") return acionar(c, sinal);
    return executarEntrada(c, sinal);
  }

  /** Passos em ordem; para no primeiro erro (ou no cancelamento) e conta os executados. */
  async function executarSequencia(c, sinal) {
    const total = c.passos.length;
    for (let i = 0; i < total; i++) {
      try {
        if (sinal.aborted) throw new ErroDoComputador("cancelado", "Comando cancelado.");
        marcarEntrada();
        await executarUmaEntrada(c.passos[i], sinal);
      } catch (erro) {
        const conhecido = erro instanceof ErroDoComputador;
        if (!conhecido) registrar(`Falha inesperada na sequência: ${erro?.message ?? erro}`);
        return {
          executados: i,
          total,
          erro: { passo: i + 1, motivo: conhecido ? erro.motivo : "falhou", mensagem: conhecido ? erro.message : "O controle do computador falhou." },
        };
      }
    }
    return { executados: total, total };
  }

  /**
   * @param {{orquestradorId?: string, comando: object, sinal?: AbortSignal}} p
   */
  async function executarComando({ orquestradorId, comando, sinal }) {
    if (!sistema.disponivel) throw new ErroDoComputador("indisponivel", MENSAGEM_FORA_DO_WINDOWS);
    validar(comando);
    await garantirPermissoes();
    if (typeof orquestradorId === "string") ultimoOrquestrador = orquestradorId;

    switch (comando.acao) {
      case "capturar":
        return capturar();
      case "appEmPrimeiroPlano":
        return emApp(await emPrimeiroPlano());
      case "appNoPonto": {
        const g = geometria();
        const f = paraFisico(comando.x, comando.y, g);
        return emApp(await noPonto(f.x, f.y));
      }
      case "listarJanelas": {
        const r = await sistema.listarJanelas();
        return { janelas: (Array.isArray(r) ? r : []).map(emApp) };
      }
      case "lerJanela":
        return lerJanela(comando);
      case "gravar":
        if (comando.operacao === "iniciar") {
          await iniciarGravacao();
          return {};
        }
        return encerrarGravacao();
      default:
        break;
    }

    // Comandos de entrada: um de cada vez, com faixa e atalho de parada.
    if (!ENTRADA.has(comando.acao)) throw invalido("Comando do computador desconhecido.");
    marcarEntrada();
    const controlador = new AbortController();
    pendentes.add(controlador);
    sinal?.addEventListener("abort", () => controlador.abort(), { once: true });
    const minha = fila.then(() => {
      if (controlador.signal.aborted) throw new ErroDoComputador("cancelado", "Comando cancelado.");
      if (comando.acao === "sequencia") return executarSequencia(comando, controlador.signal);
      return executarUmaEntrada(comando, controlador.signal);
    });
    fila = minha.catch(() => {});
    try {
      return await minha;
    } finally {
      pendentes.delete(controlador);
    }
  }

  /** Liga ao utilityProcess (mesmo protocolo do navegador do agente). */
  function ligarAoServidor(proc) {
    filho = proc;
    const emAndamento = new Map();
    const responder = (id, corpo) => {
      emAndamento.delete(id);
      try {
        proc.postMessage({ tipo: "computador:resposta", id, ...corpo });
      } catch {
        /* o servidor já saiu */
      }
    };
    proc.on("message", (mensagem) => {
      if (mensagem === null || typeof mensagem !== "object" || typeof mensagem.id !== "string") return;
      const { id } = mensagem;
      if (mensagem.tipo === "computador:cancelar") {
        emAndamento.get(id)?.abort();
        return;
      }
      if (mensagem.tipo !== "computador:comando") return;
      const controlador = new AbortController();
      emAndamento.set(id, controlador);
      executarComando({ orquestradorId: mensagem.orquestradorId, comando: mensagem.comando, sinal: controlador.signal }).then(
        (resultado) => responder(id, { ok: true, resultado }),
        (erro) => {
          const conhecido = erro instanceof ErroDoComputador;
          if (!conhecido) registrar(`Falha inesperada no controle do computador: ${erro?.message ?? erro}`);
          responder(id, {
            ok: false,
            erro: { motivo: conhecido ? erro.motivo : "falhou", mensagem: conhecido ? erro.message : "O controle do computador falhou." },
          });
        },
      );
    });
    proc.once("exit", () => {
      for (const c of emAndamento.values()) c.abort();
      emAndamento.clear();
      if (filho === proc) filho = null;
    });
  }

  /** Ao fechar o app: solta tudo, encerra gravação e faixa. */
  function encerrar() {
    for (const c of pendentes) c.abort();
    pendentes.clear();
    if (temporizadorDaFaixa) clearTimeout(temporizadorDaFaixa);
    temporizadorDaFaixa = null;
    entradaRecente = false;
    void soltarTudo();
    if (gravacao) void encerrarGravacao().catch(() => {});
    try {
      sistema.encerrar?.();
    } catch {
      /* nada a liberar */
    }
    if (janelaDaFaixa && !janelaDaFaixa.isDestroyed()) janelaDaFaixa.destroy();
    janelaDaFaixa = null;
    if (atalhoRegistrado) {
      globalShortcut.unregister(atalhoDeParada);
      atalhoRegistrado = false;
    }
  }

  return { executarComando, ligarAoServidor, encerrar, aoPararPeloAtalho, janelaDaFaixa: () => janelaDaFaixa };
}

module.exports = {
  ATALHO_DE_PARADA,
  TEMPO_DA_FAIXA_MS,
  TEXTOS_DA_FAIXA,
  TEXTO_DA_FAIXA,
  TEXTO_DA_GRAVACAO,
  MENSAGEM_FORA_DO_WINDOWS,
  MENSAGEM_PROPRIO_APP,
  ErroDoComputador,
  resolverCombinacao,
  htmlDaFaixa,
  criarControleDoComputador,
  criarExecutorDePowerShell,
};



