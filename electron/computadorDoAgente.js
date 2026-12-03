"use strict";

// Computador do agente: o agente de IA controla o PC (captura a tela, lista e
// foca janelas, move o mouse, clica, rola, digita, aperta teclas) por
// ferramentas MCP (src/infraestrutura/mcp/FerramentasDoComputador.ts). O
// servidor manda os pedidos pelo utilityProcess (`{ tipo: "computador:comando", id,
// orquestradorId, comando: { acao, ... } }`) e este módulo responde `{ tipo: "computador:resposta", id,
// ok, resultado | erro }`.
//
// Segurança:
// - Ações sensíveis (digitar, tecla e clicar fora dos apps liberados) pedem
//   aprovação numa janelinha própria, sempre por cima, que não rouba o foco.
//   Sem resposta em 60 s, vale "negar".
// - Enquanto o agente controla, uma faixa vermelha avisa na tela.
// - Ctrl+Alt+Esc cancela a ação em curso e as aprovações pendentes e bloqueia
//   novas ações por 30 s.
//
// O nut.js (módulo nativo) é carregado só no primeiro uso e de forma tolerante:
// se falhar, as ações respondem `indisponivel` sem derrubar o app.
//
// Coordenadas: as ações recebem pixels DA IMAGEM da última captura; aqui viram
// pixels reais do monitor (x escala, mais a origem do monitor, com o DPI do
// Windows). A última captura guarda o monitor e a escala usados.

const LARGURA_MAXIMA_DA_IMAGEM = 1280;
const QUALIDADE_JPEG = 70;
const ATALHO_DE_EMERGENCIA = "Control+Alt+Escape";

const TEMPOS_PADRAO = {
  aprovacaoMs: 60_000,
  bloqueioAposEmergenciaMs: 30_000,
  indicadorMs: 4_000,
  pausaAposAcaoMs: 150,
};

const CODIGOS = ["desligado", "negado_pelo_usuario", "interrompido", "indisponivel", "falha"];

/** Erro de uma ação; `codigo` segue o contrato com o servidor. */
class ErroDoComputadorDoAgente extends Error {
  constructor(codigo, mensagem) {
    super(mensagem);
    this.name = "ErroDoComputadorDoAgente";
    this.codigo = CODIGOS.includes(codigo) ? codigo : "falha";
  }
}

const MENSAGEM_INTERROMPIDO = "O usuário interrompeu o agente (Ctrl+Alt+Esc). Novas ações ficam bloqueadas por 30 segundos.";

// ──────────────────────────────────────────────────────────────────────────
// Funções puras
// ──────────────────────────────────────────────────────────────────────────

const ACOES = new Set(["capturar_tela", "listar_janelas", "focar_janela", "mover_mouse", "clicar", "rolar", "digitar", "tecla"]);
const BOTOES = { esquerdo: "LEFT", direito: "RIGHT", meio: "MIDDLE" };

function inteiroEntre(valor, minimo, maximo) {
  return typeof valor === "number" && Number.isFinite(valor) && valor >= minimo && valor <= maximo;
}

const argumentoInvalido = (nome) => new ErroDoComputadorDoAgente("falha", `Parâmetro "${nome}" inválido.`);

/** Confere o comando que veio do servidor (segunda barreira) e devolve uma cópia só com os campos conhecidos. */
function validarComando(bruto) {
  if (bruto === null || typeof bruto !== "object" || !ACOES.has(bruto.acao)) {
    throw new ErroDoComputadorDoAgente("falha", "Ação do computador desconhecida.");
  }
  const ponto = () => {
    if (!inteiroEntre(bruto.x, 0, 100_000)) throw argumentoInvalido("x");
    if (!inteiroEntre(bruto.y, 0, 100_000)) throw argumentoInvalido("y");
    return { x: bruto.x, y: bruto.y };
  };
  switch (bruto.acao) {
    case "focar_janela":
      if (typeof bruto.titulo !== "string" || bruto.titulo.trim() === "" || bruto.titulo.length > 300) throw argumentoInvalido("titulo");
      return { acao: "focar_janela", titulo: bruto.titulo.trim() };
    case "mover_mouse":
      return { acao: "mover_mouse", ...ponto() };
    case "clicar": {
      const botao = bruto.botao ?? "esquerdo";
      if (!Object.hasOwn(BOTOES, botao)) throw argumentoInvalido("botao");
      return { acao: "clicar", ...ponto(), botao, duplo: bruto.duplo === true };
    }
    case "rolar": {
      if (!["cima", "baixo", "esquerda", "direita"].includes(bruto.direcao)) throw argumentoInvalido("direcao");
      const quantidade = bruto.quantidade ?? 3;
      if (!inteiroEntre(quantidade, 1, 50)) throw argumentoInvalido("quantidade");
      const comando = { acao: "rolar", direcao: bruto.direcao, quantidade: Math.round(quantidade) };
      if (bruto.x !== undefined || bruto.y !== undefined) Object.assign(comando, ponto());
      return comando;
    }
    case "digitar":
      if (typeof bruto.texto !== "string" || bruto.texto.length === 0 || bruto.texto.length > 5_000) throw argumentoInvalido("texto");
      return { acao: "digitar", texto: bruto.texto };
    case "tecla":
      if (!Array.isArray(bruto.teclas) || bruto.teclas.length === 0 || bruto.teclas.length > 6 || bruto.teclas.some((t) => typeof t !== "string")) {
        throw argumentoInvalido("teclas");
      }
      return { acao: "tecla", teclas: bruto.teclas };
    default:
      return { acao: bruto.acao };
  }
}

const ALIAS_DE_TECLAS = {
  control: "LeftControl",
  ctrl: "LeftControl",
  alt: "LeftAlt",
  shift: "LeftShift",
  meta: "LeftSuper",
  win: "LeftSuper",
  windows: "LeftSuper",
  super: "LeftSuper",
  cmd: "LeftSuper",
  command: "LeftSuper",
  enter: "Enter",
  return: "Enter",
  esc: "Escape",
  escape: "Escape",
  tab: "Tab",
  space: "Space",
  backspace: "Backspace",
  delete: "Delete",
  del: "Delete",
  up: "Up",
  arrowup: "Up",
  down: "Down",
  arrowdown: "Down",
  left: "Left",
  arrowleft: "Left",
  right: "Right",
  arrowright: "Right",
  home: "Home",
  end: "End",
  pageup: "PageUp",
  pagedown: "PageDown",
  insert: "Insert",
};

/** "control" -> Key.LeftControl do nut.js. Lança `falha` para nome desconhecido. */
function resolverTecla(nome, Key) {
  const baixo = String(nome).trim().toLowerCase();
  let chave = ALIAS_DE_TECLAS[baixo];
  if (!chave && /^[a-z]$/.test(baixo)) chave = baixo.toUpperCase();
  else if (!chave && /^[0-9]$/.test(baixo)) chave = `Num${baixo}`;
  else if (!chave && /^f([1-9]|1[0-2])$/.test(baixo)) chave = baixo.toUpperCase();
  if (!chave || Key[chave] === undefined) throw new ErroDoComputadorDoAgente("falha", `Tecla desconhecida: "${nome}".`);
  return Key[chave];
}

/** O "app" de uma janela: o último trecho do título depois de " - " ou " — " (ex.: "Doc - Word" -> "Word"). */
function appDoTitulo(titulo) {
  const texto = String(titulo ?? "").trim();
  if (texto === "") return "";
  const partes = texto.split(/\s[-–—]\s/);
  return partes[partes.length - 1].trim();
}

function cortar(texto, maximo) {
  return texto.length > maximo ? `${texto.slice(0, maximo - 1)}…` : texto;
}

function tamanhoReduzido(largura, altura) {
  const l = Math.max(1, Math.round(largura));
  const a = Math.max(1, Math.round(altura));
  if (l <= LARGURA_MAXIMA_DA_IMAGEM) return { width: l, height: a };
  return { width: LARGURA_MAXIMA_DA_IMAGEM, height: Math.max(1, Math.round((a * LARGURA_MAXIMA_DA_IMAGEM) / l)) };
}

/**
 * Geometria de uma captura: pixels reais do monitor / pixels da imagem. No Windows e no Linux o nut.js usa pixels
 * físicos (DIP x scaleFactor); no macOS usa pontos (DIP). `origem` é o canto do monitor no espaço do nut.js.
 */
function geometriaDaCaptura({ display, plataforma, imagem }) {
  const fator = plataforma === "darwin" ? 1 : display.scaleFactor || 1;
  const larguraReal = display.bounds.width * fator;
  const alturaReal = display.bounds.height * fator;
  const origem = { x: Math.round(display.bounds.x * fator), y: Math.round(display.bounds.y * fator) };
  const escala = larguraReal / imagem.largura;
  return { origem, escala, larguraReal, alturaReal, imagem };
}

/** Pixels da imagem -> pixels reais (ficam dentro do monitor). */
function paraPixelsReais(geometria, x, y) {
  const limite = (valor, maximo) => Math.min(Math.max(Math.round(valor), 0), Math.max(0, Math.round(maximo) - 1));
  return {
    x: geometria.origem.x + limite(x * geometria.escala, geometria.larguraReal),
    y: geometria.origem.y + limite(y * geometria.escala, geometria.alturaReal),
  };
}

// ──────────────────────────────────────────────────────────────────────────
// Serviço
// ──────────────────────────────────────────────────────────────────────────

/**
 * @param {object} deps
 * @param {() => Promise<object>} [deps.carregarNut] devolve o módulo do nut.js (padrão: require do fork)
 * @param {object} deps.desktopCapturer
 * @param {object} deps.screen
 * @param {object} deps.globalShortcut
 * @param {Function} deps.BrowserWindow
 * @param {string} [deps.plataforma]
 * @param {string} [deps.caminhoDaAprovacao] HTML da janela de aprovação
 * @param {string} [deps.caminhoDoPreload]
 * @param {(texto: string) => void} [deps.registrar]
 * @param {() => number} [deps.agora]
 * @param {{ ler: () => string[], gravar: (apps: string[]) => void }} [deps.persistencia] guarda a lista de apps liberados (Sempre neste app) entre as aberturas
 * @param {Partial<typeof TEMPOS_PADRAO>} [deps.tempos]
 */
function criarComputadorDoAgente({
  carregarNut = async () => require("@nut-tree-fork/nut-js"),
  desktopCapturer,
  screen,
  globalShortcut,
  BrowserWindow,
  plataforma = process.platform,
  caminhoDaAprovacao,
  caminhoDoPreload,
  registrar = () => undefined,
  agora = () => Date.now(),
  tempos = {},
  persistencia = null,
}) {
  const t = { ...TEMPOS_PADRAO, ...tempos };

  // ───────────────────────── configuração ─────────────────────────
  const normalizarApps = (lista) =>
    new Set((Array.isArray(lista) ? lista : []).map((app) => String(app).trim().toLowerCase()).filter(Boolean));

  /** Apps (em minúsculas) em que digitar, teclas e cliques dispensam aprovação; carregados do disco ao iniciar. */
  let appsLiberados = new Set();
  if (persistencia) {
    try {
      appsLiberados = normalizarApps(persistencia.ler());
    } catch (erro) {
      registrar(`Não foi possível ler os apps liberados: ${erro && erro.message ? erro.message : erro}`);
    }
  }
  /** Grava a lista; uma falha de disco não derruba a ação (a liberação vale só até fechar o app). */
  function salvarAppsLiberados() {
    if (!persistencia) return;
    try {
      persistencia.gravar([...appsLiberados]);
    } catch (erro) {
      registrar(`Não foi possível gravar os apps liberados: ${erro && erro.message ? erro.message : erro}`);
    }
  }
  /** orquestradorId -> boolean; sem entrada, vale o padrão. */
  const ativosPorOrquestrador = new Map();

  /**
   * Ponto único que diz se o agente do Orquestrador pode controlar o PC.
   * A trava da opção Permitir controle do computador é o SERVIDOR: só os turnos com a opção ligada recebem as
   * ferramentas computador_* (FerramentasDoAppNoTurno) e só eles geram comandos para cá, por um canal privado
   * entre o servidor e este processo. Por isso o padrão aqui continua ativo; o Electron não lê a configuração do
   * Orquestrador (que vive no servidor). definirAtivoParaOrquestrador(id, false) segue valendo como veto local.
   */
  function estaAtivo(orquestradorId) {
    if (orquestradorId === undefined || orquestradorId === null) return true;
    return ativosPorOrquestrador.get(String(orquestradorId)) ?? true;
  }

  function definirAtivoParaOrquestrador(orquestradorId, ativo) {
    ativosPorOrquestrador.set(String(orquestradorId), ativo === true);
  }

  const obterAppsLiberados = () => [...appsLiberados];
  function definirAppsLiberados(lista) {
    appsLiberados = normalizarApps(lista);
    salvarAppsLiberados();
  }
  /** Tira um app da lista (a tela de configuração); devolve a lista atual. */
  function removerAppLiberado(app) {
    if (appsLiberados.delete(String(app).trim().toLowerCase())) salvarAppsLiberados();
    return obterAppsLiberados();
  }

  // ───────────────────────── estado ─────────────────────────
  let nut = null;
  let erroDoNut = null;
  let bloqueadoAte = 0;
  let atalhoRegistrado = false;
  /** Última captura: define como as coordenadas da imagem viram pixels reais. */
  let ultimaGeometria = null;
  const emAndamento = new Set(); // AbortController
  const aprovacoesPendentes = new Set(); // { fechar(motivo) }
  let indicador = null;
  let temporizadorDoIndicador = null;

  async function obterNut() {
    if (nut) return nut;
    if (erroDoNut) throw erroDoNut;
    try {
      const modulo = await carregarNut();
      modulo.mouse.config.autoDelayMs = 0;
      modulo.keyboard.config.autoDelayMs = 15;
      nut = modulo;
      return nut;
    } catch (erro) {
      registrar(`Não foi possível carregar o nut.js: ${erro?.message ?? erro}`);
      erroDoNut = new ErroDoComputadorDoAgente(
        "indisponivel",
        "O controle do computador não está disponível neste sistema (o módulo nativo não carregou). No macOS, libere Acessibilidade e Gravação de Tela para o app.",
      );
      throw erroDoNut;
    }
  }

  const interrompido = () => new ErroDoComputadorDoAgente("interrompido", MENSAGEM_INTERROMPIDO);
  function exigirNaoAbortado(sinal) {
    if (sinal.aborted) throw interrompido();
  }

  // ───────────────────────── indicador ─────────────────────────

  function criarIndicador() {
    const display = screen.getPrimaryDisplay();
    const { x, y, width } = display.bounds;
    const janela = new BrowserWindow({
      x,
      y,
      width,
      height: 26,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      focusable: false,
      skipTaskbar: true,
      hasShadow: false,
      show: false,
      alwaysOnTop: true,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    janela.setAlwaysOnTop(true, "screen-saver");
    janela.setIgnoreMouseEvents(true);
    if (typeof janela.setContentProtection === "function") janela.setContentProtection(true);
    const html = `<!doctype html><meta charset="utf-8"><style>
      :root{--brand:#E2241C;--surface:#FFFFFF}
      html,body{margin:0;height:100%;overflow:hidden;font:bold 13px Arial,Helvetica,sans-serif}
      body{background:var(--brand);color:var(--surface);display:flex;align-items:center;justify-content:center;border-bottom:2px solid var(--surface)}
    </style><body>Agente controlando o PC — Ctrl+Alt+Esc para parar</body>`;
    Promise.resolve(janela.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)).catch(() => undefined);
    janela.on("closed", () => {
      if (indicador === janela) indicador = null;
    });
    return janela;
  }

  function mostrarIndicador() {
    try {
      if (!indicador || indicador.isDestroyed()) indicador = criarIndicador();
      indicador.showInactive();
    } catch (erro) {
      registrar(`Falha ao mostrar o indicador: ${erro?.message ?? erro}`);
    }
    clearTimeout(temporizadorDoIndicador);
    temporizadorDoIndicador = setTimeout(esconderIndicador, t.indicadorMs);
    temporizadorDoIndicador.unref?.();
  }

  function esconderIndicador() {
    clearTimeout(temporizadorDoIndicador);
    temporizadorDoIndicador = null;
    if (indicador && !indicador.isDestroyed()) indicador.hide();
  }

  // ───────────────────────── aprovação ─────────────────────────

  /** Abre a janelinha e resolve com "permitir" | "negar" | "sempre". Ao fechar por tempo ou emergência: "negar". */
  function pedirAprovacao({ texto, app, sinal }) {
    return new Promise((resolver) => {
      let janela = null;
      let temporizador = null;
      let encerrada = false;
      const pendencia = { fechar: (resposta) => encerrar(resposta) };
      function encerrar(resposta) {
        if (encerrada) return;
        encerrada = true;
        clearTimeout(temporizador);
        aprovacoesPendentes.delete(pendencia);
        sinal.removeEventListener("abort", aoAbortar);
        try {
          if (janela && !janela.isDestroyed()) janela.close();
        } catch {
          /* já fechada */
        }
        resolver(resposta);
      }
      const aoAbortar = () => encerrar("negar");
      aprovacoesPendentes.add(pendencia);
      sinal.addEventListener("abort", aoAbortar, { once: true });
      if (sinal.aborted) return aoAbortar();
      temporizador = setTimeout(() => encerrar("negar"), t.aprovacaoMs);
      temporizador.unref?.();
      try {
        const area = screen.getPrimaryDisplay().workArea;
        janela = new BrowserWindow({
          width: 440,
          height: 190,
          x: Math.round(area.x + (area.width - 440) / 2),
          y: Math.round(area.y + 40),
          frame: false,
          resizable: false,
          minimizable: false,
          maximizable: false,
          skipTaskbar: true,
          focusable: false,
          show: false,
          alwaysOnTop: true,
          webPreferences: { preload: caminhoDoPreload, sandbox: true, contextIsolation: true, nodeIntegration: false },
        });
        janela.setAlwaysOnTop(true, "screen-saver");
        if (typeof janela.setContentProtection === "function") janela.setContentProtection(true);
        janela.webContents.on("ipc-message", (_evento, canal, valor) => {
          if (canal !== "aprovacao:resposta") return;
          encerrar(["permitir", "negar", "sempre"].includes(valor) ? valor : "negar");
        });
        janela.webContents.on("did-finish-load", () => {
          if (janela.isDestroyed()) return;
          janela.webContents.send("aprovacao:dados", { texto, app });
          janela.showInactive();
        });
        janela.on("closed", () => encerrar("negar"));
        Promise.resolve(janela.loadFile(caminhoDaAprovacao)).catch((erro) => {
          registrar(`Falha ao abrir a janela de aprovação: ${erro?.message ?? erro}`);
          encerrar("negar");
        });
      } catch (erro) {
        registrar(`Falha ao criar a janela de aprovação: ${erro?.message ?? erro}`);
        encerrar("negar");
      }
    });
  }

  /** Aprova ou lança. `app` já em minúsculas na lista; "sempre" libera o app. */
  async function exigirAprovacao({ texto, app, sinal }) {
    const resposta = await pedirAprovacao({ texto, app: app || "aplicativo desconhecido", sinal });
    exigirNaoAbortado(sinal);
    if (resposta === "negar") {
      throw new ErroDoComputadorDoAgente("negado_pelo_usuario", "O usuário negou a ação (ou não respondeu em 60 segundos).");
    }
    if (resposta === "sempre" && app) {
      appsLiberados.add(app.toLowerCase());
      salvarAppsLiberados();
    }
  }

  // ───────────────────────── janelas ─────────────────────────

  async function tituloDaJanelaEmFoco(n) {
    try {
      const janela = await n.getActiveWindow();
      return String(await janela.title);
    } catch {
      return "";
    }
  }

  const appLiberado = (app) => app !== "" && appsLiberados.has(app.toLowerCase());

  // ───────────────────────── ações ─────────────────────────

  async function capturarTela(sinal) {
    const ponto = screen.getCursorScreenPoint();
    const display = screen.getDisplayNearestPoint(ponto) ?? screen.getPrimaryDisplay();
    const fator = plataforma === "darwin" ? 1 : display.scaleFactor || 1;
    const tamanho = tamanhoReduzido(display.bounds.width * fator, display.bounds.height * fator);
    const fontes = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: tamanho });
    exigirNaoAbortado(sinal);
    const alvo = String(display.id);
    const fonte = (fontes || []).find((f) => String(f.display_id) === alvo) ?? (fontes || [])[0];
    if (!fonte || !fonte.thumbnail || fonte.thumbnail.isEmpty?.()) {
      throw new ErroDoComputadorDoAgente("falha", "Não foi possível capturar a tela (a captura veio vazia). No macOS, libere a Gravação de Tela.");
    }
    const { width, height } = fonte.thumbnail.getSize();
    const geometria = geometriaDaCaptura({ display, plataforma, imagem: { largura: width, altura: height } });
    ultimaGeometria = geometria;
    const buffer = fonte.thumbnail.toJPEG(QUALIDADE_JPEG);
    return {
      imagemBase64: buffer.toString("base64"),
      mimeType: "image/jpeg",
      largura: width,
      altura: height,
      escala: geometria.escala,
    };
  }

  /** Sem captura anterior, captura para saber a geometria (o agente deveria ter chamado capturar_tela antes). */
  async function geometriaAtual(sinal) {
    if (!ultimaGeometria) await capturarTela(sinal);
    return ultimaGeometria;
  }

  async function listarJanelas(n) {
    const janelas = await n.getWindows();
    const lista = [];
    for (const janela of janelas) {
      try {
        const titulo = String(await janela.title).trim();
        if (titulo !== "") lista.push({ titulo, app: appDoTitulo(titulo) });
      } catch {
        /* janela que sumiu no meio da leitura */
      }
    }
    return { janelas: lista };
  }

  async function focarJanela(n, titulo) {
    const alvo = titulo.toLowerCase();
    for (const janela of await n.getWindows()) {
      let nome = "";
      try {
        nome = String(await janela.title);
      } catch {
        continue;
      }
      if (nome.toLowerCase().includes(alvo)) {
        const ok = await janela.focus();
        if (ok === false) throw new ErroDoComputadorDoAgente("falha", `Não consegui focar a janela "${nome}". Janelas de administrador não são controláveis.`);
        return { janela: nome };
      }
    }
    throw new ErroDoComputadorDoAgente("falha", `Não achei nenhuma janela com o título "${titulo}". Use computador_listar_janelas.`);
  }

  async function executarAcao(n, comando, sinal, orquestradorId) {
    switch (comando.acao) {
      case "capturar_tela":
        return capturarTela(sinal);
      case "listar_janelas":
        return listarJanelas(n);
      case "focar_janela":
        return focarJanela(n, comando.titulo);
      case "mover_mouse": {
        const g = await geometriaAtual(sinal);
        const p = paraPixelsReais(g, comando.x, comando.y);
        await n.mouse.setPosition(new n.Point(p.x, p.y));
        return { ok: true };
      }
      case "clicar": {
        const g = await geometriaAtual(sinal);
        const p = paraPixelsReais(g, comando.x, comando.y);
        const titulo = await tituloDaJanelaEmFoco(n);
        const app = appDoTitulo(titulo);
        if (!appLiberado(app)) {
          await exigirAprovacao({ texto: `O agente quer clicar em (${comando.x}, ${comando.y}) em`, app, sinal });
        }
        exigirNaoAbortado(sinal);
        await n.mouse.setPosition(new n.Point(p.x, p.y));
        const botao = n.Button[BOTOES[comando.botao]];
        if (comando.duplo) await n.mouse.doubleClick(botao);
        else await n.mouse.click(botao);
        return { ok: true };
      }
      case "rolar": {
        if (comando.x !== undefined) {
          const g = await geometriaAtual(sinal);
          const p = paraPixelsReais(g, comando.x, comando.y);
          await n.mouse.setPosition(new n.Point(p.x, p.y));
        }
        const funcoes = { cima: "scrollUp", baixo: "scrollDown", esquerda: "scrollLeft", direita: "scrollRight" };
        await n.mouse[funcoes[comando.direcao]](comando.quantidade * 3);
        return { ok: true };
      }
      case "digitar": {
        const titulo = await tituloDaJanelaEmFoco(n);
        const app = appDoTitulo(titulo);
        if (!appLiberado(app)) {
          await exigirAprovacao({ texto: `O agente quer digitar "${cortar(comando.texto, 80)}" em`, app, sinal });
        }
        // Em pedaços, para a emergência interromper um texto longo.
        for (let i = 0; i < comando.texto.length; i += 20) {
          exigirNaoAbortado(sinal);
          await n.keyboard.type(comando.texto.slice(i, i + 20));
        }
        return { ok: true };
      }
      case "tecla": {
        const teclas = comando.teclas.map((nome) => resolverTecla(nome, n.Key));
        const titulo = await tituloDaJanelaEmFoco(n);
        const app = appDoTitulo(titulo);
        if (!appLiberado(app)) {
          await exigirAprovacao({ texto: `O agente quer apertar ${comando.teclas.join("+")} em`, app, sinal });
        }
        exigirNaoAbortado(sinal);
        await n.keyboard.pressKey(...teclas);
        await n.keyboard.releaseKey(...[...teclas].reverse());
        return { ok: true };
      }
      default:
        throw new ErroDoComputadorDoAgente("falha", "Ação do computador desconhecida.");
    }
  }

  /**
   * Executa um pedido: `{ orquestradorId, comando: { acao, ... }, sinal }`. Lança ErroDoComputadorDoAgente (com `codigo`).
   */
  async function executarComando({ orquestradorId, comando, sinal = new AbortController().signal }) {
    const validado = validarComando(comando);
    if (!estaAtivo(orquestradorId)) {
      throw new ErroDoComputadorDoAgente("desligado", "O controle do computador está desligado para este Orquestrador.");
    }
    if (agora() < bloqueadoAte) throw interrompido();
    const n = await obterNut();
    const controlador = new AbortController();
    const aoAbortarFora = () => controlador.abort();
    if (sinal.aborted) controlador.abort();
    else sinal.addEventListener("abort", aoAbortarFora, { once: true });
    emAndamento.add(controlador);
    mostrarIndicador();
    try {
      const resultado = await executarAcao(n, validado, controlador.signal, orquestradorId);
      exigirNaoAbortado(controlador.signal);
      if (validado.acao !== "capturar_tela" && validado.acao !== "listar_janelas") {
        await new Promise((r) => setTimeout(r, t.pausaAposAcaoMs));
      }
      return resultado;
    } catch (erro) {
      if (controlador.signal.aborted && !(erro instanceof ErroDoComputadorDoAgente && erro.codigo === "interrompido")) throw interrompido();
      if (erro instanceof ErroDoComputadorDoAgente) throw erro;
      registrar(`Falha na ação ${validado.acao}: ${erro?.message ?? erro}`);
      throw new ErroDoComputadorDoAgente("falha", `A ação ${validado.acao} falhou: ${erro?.message ?? "erro desconhecido"}.`);
    } finally {
      emAndamento.delete(controlador);
      sinal.removeEventListener("abort", aoAbortarFora);
      if (!controlador.signal.aborted) mostrarIndicador(); // renova o prazo de "sumir alguns segundos depois da última ação"
    }
  }

  // ───────────────────────── emergência ─────────────────────────

  /** Ctrl+Alt+Esc: cancela o que roda, nega as aprovações pendentes e bloqueia novas ações por 30 s. */
  function emergencia() {
    bloqueadoAte = agora() + t.bloqueioAposEmergenciaMs;
    for (const controlador of [...emAndamento]) controlador.abort();
    for (const pendencia of [...aprovacoesPendentes]) pendencia.fechar("negar");
    esconderIndicador();
    registrar("Emergência (Ctrl+Alt+Esc): ações do agente interrompidas e bloqueadas por 30 s.");
  }

  /** Registra o atalho de emergência (chamar com o app pronto). Devolve se conseguiu. */
  function registrarAtalho() {
    if (atalhoRegistrado) return true;
    try {
      atalhoRegistrado = Boolean(globalShortcut.register(ATALHO_DE_EMERGENCIA, emergencia));
      if (!atalhoRegistrado) registrar(`Não consegui registrar o atalho ${ATALHO_DE_EMERGENCIA} (outro programa o usa).`);
    } catch (erro) {
      registrar(`Falha ao registrar o atalho de emergência: ${erro?.message ?? erro}`);
    }
    return atalhoRegistrado;
  }

  function encerrar() {
    for (const controlador of [...emAndamento]) controlador.abort();
    for (const pendencia of [...aprovacoesPendentes]) pendencia.fechar("negar");
    clearTimeout(temporizadorDoIndicador);
    if (indicador && !indicador.isDestroyed()) indicador.destroy();
    indicador = null;
    if (atalhoRegistrado) {
      try {
        globalShortcut.unregister(ATALHO_DE_EMERGENCIA);
      } catch {
        /* o app está saindo */
      }
      atalhoRegistrado = false;
    }
  }

  // ───────────────────────── ponte com o servidor ─────────────────────────

  /**
   * Atende o servidor (utilityProcess `filho`): `{ tipo: "computador:comando", id, orquestradorId, comando }` vira `executarComando` e a
   * resposta volta como `{ tipo: "computador:resposta", id, ok: true, resultado }` ou `{ ..., ok: false, erro: { codigo, mensagem } }`.
   * `{ tipo: "computador:cancelar", id }` aborta o pedido. Chamar a cada servidor novo.
   */
  function ligarAoServidor(filho) {
    registrarAtalho();
    const pedidos = new Map();
    const responder = (id, corpo) => {
      pedidos.delete(id);
      try {
        filho.postMessage({ tipo: "computador:resposta", id, ...corpo });
      } catch {
        /* o servidor já saiu */
      }
    };
    filho.on("message", (mensagem) => {
      if (mensagem === null || typeof mensagem !== "object" || typeof mensagem.id !== "string") return;
      const { id } = mensagem;
      if (mensagem.tipo === "computador:cancelar") {
        pedidos.get(id)?.abort();
        return;
      }
      if (mensagem.tipo !== "computador:comando") return;
      const controlador = new AbortController();
      pedidos.set(id, controlador);
      const comando = mensagem.comando;
      const orquestradorId = mensagem.orquestradorId ?? comando?.orquestradorId;
      executarComando({ orquestradorId, comando, sinal: controlador.signal }).then(
        (resultado) => responder(id, { ok: true, resultado }),
        (erro) => {
          const conhecido = erro instanceof ErroDoComputadorDoAgente;
          if (!conhecido) registrar(`Falha inesperada no computador do agente: ${erro?.message ?? erro}`);
          responder(id, {
            ok: false,
            erro: { codigo: conhecido ? erro.codigo : "falha", mensagem: conhecido ? erro.message : "O controle do computador falhou." },
          });
        },
      );
    });
    filho.once("exit", () => {
      for (const controlador of pedidos.values()) controlador.abort();
      pedidos.clear();
    });
  }

  return {
    executarComando,
    ligarAoServidor,
    registrarAtalho,
    emergencia,
    encerrar,
    estaAtivo,
    definirAtivoParaOrquestrador,
    obterAppsLiberados,
    definirAppsLiberados,
    removerAppLiberado,
  };
}

module.exports = {
  criarComputadorDoAgente,
  ErroDoComputadorDoAgente,
  validarComando,
  resolverTecla,
  appDoTitulo,
  tamanhoReduzido,
  geometriaDaCaptura,
  paraPixelsReais,
  ATALHO_DE_EMERGENCIA,
};
