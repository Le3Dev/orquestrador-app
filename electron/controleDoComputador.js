"use strict";

const { tamanhoReduzido } = require("./capturaDeTela");

// Controle do computador (Windows e macOS): o servidor (utilityProcess)
// manda `computador:comando` e o processo principal executa. Mesmo envelope do
// navegador do agente:
//   servidor -> app: { tipo: "computador:comando", id, orquestradorId, comando }
//                    { tipo: "computador:cancelar", id }
//   app -> servidor: { tipo: "computador:resposta", id, ok: true, resultado }
//                    { tipo: "computador:resposta", id, ok: false, erro: { motivo, mensagem, permissao? } }
//                    (`permissao` só no "sem_permissao": "acessibilidade" ou "gravacaoDeTela")
//   app -> servidor (Ctrl+Alt+Esc; no Mac Ctrl+Option+Esc): { tipo: "computador:parar", orquestradorId }
// Coordenadas dos comandos: espaço da imagem capturada (tela principal, até
// 1280 px de largura). No Windows o nut-js usa pixels físicos; no Mac, pontos
// lógicos (a imagem e os cliques saem do tamanho em pontos, sem a escala Retina).
// Janelas: PowerShell (user32) no Windows; JXA (osascript) no Mac.
// Tudo com dependências injetadas, para testar sem Electron.

const ATALHO_DE_PARADA = "Control+Alt+Escape";
const TEMPO_DA_FAIXA_MS = 15_000;
const TEMPO_DO_POWERSHELL_MS = 15_000;
const ATRASO_DA_PROTECAO_MS = 120;
const INTERVALO_DA_GRAVACAO_MS = 2_000;
const TEXTOS_DA_FAIXA = {
  pt: { entrada: "Agente controlando o computador · Ctrl+Alt+Esc para parar", gravacao: "Gravando a tela · Ctrl+Alt+Esc para parar" },
  en: { entrada: "Agent controlling your computer · Ctrl+Alt+Esc to stop", gravacao: "Recording the screen · Ctrl+Alt+Esc to stop" },
};
// No Mac o mesmo acelerador ("Control+Alt+Escape") é Ctrl+Option+Esc (Cmd+Option+Esc é o Forçar Encerrar).
const TEXTOS_DA_FAIXA_MAC = {
  pt: { entrada: "Agente controlando o computador · Ctrl+Option+Esc para parar", gravacao: "Gravando a tela · Ctrl+Option+Esc para parar" },
  en: { entrada: "Agent controlling your computer · Ctrl+Option+Esc to stop", gravacao: "Recording the screen · Ctrl+Option+Esc to stop" },
};
const TEXTO_DA_FAIXA = TEXTOS_DA_FAIXA.pt.entrada;
const TEXTO_DA_GRAVACAO = TEXTOS_DA_FAIXA.pt.gravacao;
const NOME_DE_APP_VALIDO = /^[a-z0-9._ -]{1,60}$/;
const TEMPO_PARA_ABRIR_APP_MS = 10_000;
// O libnut do Mac rola em pixels (kCGScrollEventUnitPixel), e o do Windows em
// unidades da roda: no Mac, cada passo vira 40 px (cerca de um dente da roda).
const PIXELS_POR_PASSO_NO_MAC = 40;
const MENSAGEM_FORA_DO_WINDOWS = "Disponível só no Windows e no macOS nesta versão.";
const MENSAGEM_SEM_ACESSIBILIDADE =
  "Sem permissão de Acessibilidade. Ligue o Go subagents em Ajustes do Sistema > Privacidade e Segurança > Acessibilidade.";
const MENSAGEM_SEM_GRAVACAO_DE_TELA =
  "Sem permissão de Gravação de Tela. Ligue o Go subagents em Ajustes do Sistema > Privacidade e Segurança > Gravação de Tela.";
const AJUSTES_DA_PERMISSAO = {
  acessibilidade: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
  gravacaoDeTela: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
};
const MENSAGEM_PROPRIO_APP = "Não posso controlar o próprio Go subagents.";

class ErroDoComputador extends Error {
  /** `permissao` ("acessibilidade" | "gravacaoDeTela"): só no "sem_permissao", diz qual permissão do macOS falta. */
  constructor(motivo, mensagem, permissao) {
    super(mensagem);
    this.name = "ErroDoComputador";
    this.motivo = motivo;
    if (permissao !== undefined) this.permissao = permissao;
  }
}
const invalido = (mensagem) => new ErroDoComputador("comando_invalido", mensagem);

// ── Teclas ────────────────────────────────────────────────────────────────
const MODIFICADORES = { ctrl: "LeftControl", control: "LeftControl", alt: "LeftAlt", option: "LeftAlt", shift: "LeftShift", win: "LeftSuper", windows: "LeftSuper", meta: "LeftSuper", super: "LeftSuper", cmd: "LeftSuper", command: "LeftSuper" };
// No Mac, cmd/command/meta (e win/super) são a tecla Command (`Key.LeftCmd` do nut-js).
const MODIFICADORES_MAC = { ...MODIFICADORES, win: "LeftCmd", windows: "LeftCmd", meta: "LeftCmd", super: "LeftCmd", cmd: "LeftCmd", command: "LeftCmd" };
const NOMES = {
  enter: "Enter", return: "Enter", esc: "Escape", escape: "Escape", tab: "Tab", space: "Space", espaco: "Space",
  backspace: "Backspace", delete: "Delete", del: "Delete", insert: "Insert", home: "Home", end: "End",
  pageup: "PageUp", pagedown: "PageDown", up: "Up", down: "Down", left: "Left", right: "Right",
  "-": "Minus", "=": "Equal", ",": "Comma", ".": "Period", "/": "Slash", ";": "Semicolon", "'": "Quote",
  "[": "LeftBracket", "]": "RightBracket", "\\": "Backslash", "`": "Grave", capslock: "CapsLock", menu: "Menu",
  printscreen: "Print", pause: "Pause",
};

/** "ctrl+shift+s" -> ["LeftControl", "LeftShift", "S"] (nomes de `Key` do nut-js). */
function resolverCombinacao(combinacao, plataforma = "win32") {
  const modificadores = plataforma === "darwin" ? MODIFICADORES_MAC : MODIFICADORES;
  if (typeof combinacao !== "string" || combinacao.trim() === "") throw invalido("Informe a combinação de teclas.");
  const bruto = combinacao.trim().toLowerCase();
  const partes = bruto === "+" ? ["+"] : bruto.split("+").map((p) => p.trim());
  if (partes.length > 5 || partes.some((p) => p === "")) throw invalido(`Combinação inválida: "${combinacao}".`);
  return partes.map((parte) => {
    if (parte === "+") throw invalido(`Combinação inválida: "${combinacao}".`);
    if (modificadores[parte]) return modificadores[parte];
    if (NOMES[parte]) return NOMES[parte];
    if (/^[a-z]$/.test(parte)) return parte.toUpperCase();
    if (/^[0-9]$/.test(parte)) return `Num${parte}`;
    if (/^f([1-9]|1[0-9]|2[0-4])$/.test(parte)) return parte.toUpperCase();
    throw invalido(`Tecla desconhecida: "${parte}".`);
  });
}

// ── Windows: janelas por PowerShell (user32) ──────────────────────────────
const CABECALHO_PS = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class GoW {
  public delegate bool P(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Rt, B; }
  [DllImport("user32.dll")] static extern bool EnumWindows(P p, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h, P p, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
  static string Titulo(IntPtr h) { var sb = new StringBuilder(512); GetWindowText(h, sb, 512); return sb.ToString(); }
  static bool Util(IntPtr h) {
    if (!IsWindowVisible(h)) return false;
    int ex = GetWindowLong(h, -20);
    if ((ex & 0x20) != 0) return false;
    int c; if (DwmGetWindowAttribute(h, 14, out c, 4) == 0 && c != 0) return false;
    return true;
  }
  // Apps empacotados (UWP/Notepad novo) aparecem numa janela de host (ApplicationFrameHost): o processo real e o da janela filha de outro processo.
  static uint Real(IntPtr h, uint pid) {
    uint achado = pid;
    try { if (!System.Diagnostics.Process.GetProcessById((int)pid).ProcessName.Equals("ApplicationFrameHost", StringComparison.OrdinalIgnoreCase)) return pid; } catch { return pid; }
    EnumChildWindows(h, (c, l) => { uint p2; GetWindowThreadProcessId(c, out p2); if (p2 != pid && p2 != 0) { achado = p2; return false; } return true; }, IntPtr.Zero);
    return achado;
  }
  public static List<object[]> Todas(bool paraLista, int x, int y, bool usarPonto) {
    var r = new List<object[]>();
    EnumWindows((h, l) => {
      if (!Util(h)) return true;
      string t = Titulo(h);
      int ex = GetWindowLong(h, -20);
      if (paraLista && (t.Length == 0 || (ex & 0x80) != 0)) return true;
      if (usarPonto) {
        if (IsIconic(h) || (t.Length == 0 && (ex & 0x80) != 0)) return true;
        R rc; GetWindowRect(h, out rc);
        if (x < rc.L || x >= rc.Rt || y < rc.T || y >= rc.B) return true;
      }
      uint pid; GetWindowThreadProcessId(h, out pid);
      pid = Real(h, pid);
      r.Add(new object[] { (long)h, (int)pid, t });
      return !usarPonto;
    }, IntPtr.Zero);
    return r;
  }
  public static object[] Frente() {
    IntPtr h = GetForegroundWindow(); if (h == IntPtr.Zero) return null;
    uint pid; GetWindowThreadProcessId(h, out pid);
    pid = Real(h, pid);
    return new object[] { (long)h, (int)pid, Titulo(h) };
  }
  public static bool Focar(long hv) {
    IntPtr h = new IntPtr(hv);
    if (IsIconic(h)) ShowWindow(h, 9);
    keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero);
    return SetForegroundWindow(h);
  }
}
"@
function Nome($pid_) { try { (Get-Process -Id $pid_ -ErrorAction Stop).ProcessName.ToLower() } catch { '' } }
function Linha($o) { if ($o -eq $null) { return $null }; [pscustomobject]@{ hwnd = [long]$o[0]; pid = [int]$o[1]; app = (Nome $o[1]); titulo = [string]$o[2] } }
`;

const SCRIPTS_PS = {
  frente: `${CABECALHO_PS}\n$r = Linha ([GoW]::Frente())\nif ($r -eq $null) { '{}' } else { ConvertTo-Json -InputObject $r -Compress }`,
  ponto: (x, y) => `${CABECALHO_PS}\n$l = [GoW]::Todas($false, ${x}, ${y}, $true)\nif ($l.Count -eq 0) { '{}' } else { ConvertTo-Json -InputObject (Linha $l[0]) -Compress }`,
  lista: `${CABECALHO_PS}\n$l = @([GoW]::Todas($true, 0, 0, $false) | ForEach-Object { Linha $_ })\nConvertTo-Json -InputObject @($l) -Compress`,
  abrir: `${CABECALHO_PS}\nStart-Process -FilePath $env:GO_APP\n'{}'`,
  focar: `${CABECALHO_PS}\n$alvo = $env:GO_APP\n$l = @([GoW]::Todas($true, 0, 0, $false) | ForEach-Object { Linha $_ } | Where-Object { $_.app -eq $alvo })\nif ($l.Count -eq 0) { '{"achou":false}' } else { $ok = [GoW]::Focar($l[0].hwnd); ConvertTo-Json -InputObject ([pscustomobject]@{ achou = $true; ok = $ok; pid = $l[0].pid }) -Compress }`,
};

// ── Mac: janelas por JXA (osascript -l JavaScript) ────────────────────────
// Mesmo formato do Windows: { hwnd (aqui o kCGWindowNumber), pid, app (nome
// do app em minúsculas), titulo }. Lista em ordem da frente para trás, só a
// camada 0 (janelas normais). O nome do app chega por GO_APP no ambiente.
const CABECALHO_JXA = `
ObjC.import("AppKit"); ObjC.import("CoreGraphics");
function env(n) { const v = $.NSProcessInfo.processInfo.environment.objectForKey(n); return v.isNil() ? "" : v.js; }
function janelas() {
  // 17 = kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements; 0 = kCGNullWindowID
  const l = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(17, 0))) || [];
  return l.filter((w) => w.kCGWindowLayer === 0 && (w.kCGWindowAlpha ?? 1) > 0 && w.kCGWindowBounds && w.kCGWindowBounds.Width > 1 && w.kCGWindowBounds.Height > 1)
    .map((w) => ({ hwnd: w.kCGWindowNumber, pid: w.kCGWindowOwnerPID, app: limpar(w.kCGWindowOwnerName), titulo: String(w.kCGWindowName || ""), b: w.kCGWindowBounds }));
}
// Tira marcas invisíveis de direção (o WhatsApp vem como "\\u200eWhatsApp").
function limpar(t) { return String(t || "").replace(/[\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]/g, "").trim().toLowerCase(); }
function linha(j) { return j ? { hwnd: j.hwnd, pid: j.pid, app: j.app, titulo: j.titulo } : {}; }
function nomes(a) {
  const n = [];
  if (!a.localizedName.isNil()) n.push(a.localizedName.js);
  if (!a.executableURL.isNil()) n.push(a.executableURL.lastPathComponent.js);
  if (!a.bundleURL.isNil()) n.push(a.bundleURL.lastPathComponent.js.replace(/\\.app$/i, ""));
  return n.map(limpar);
}
function abrirComOpen(alvo) {
  const t = $.NSTask.alloc.init;
  t.setLaunchPath("/usr/bin/open");
  t.setArguments($(["-a", alvo]));
  t.launch; t.waitUntilExit;
  return Number(t.terminationStatus) === 0;
}
`;

const SCRIPTS_JXA = {
  frente: `${CABECALHO_JXA}
(() => {
  const a = $.NSWorkspace.sharedWorkspace.frontmostApplication;
  if (a.isNil()) return "{}";
  const pid = Number(a.processIdentifier);
  const j = janelas().find((w) => w.pid === pid);
  return JSON.stringify({ hwnd: j ? j.hwnd : 0, pid, app: a.localizedName.isNil() ? (j ? j.app : "") : limpar(a.localizedName.js), titulo: j ? j.titulo : "" });
})()`,
  ponto: (x, y) => `${CABECALHO_JXA}
(() => {
  const x = ${x}, y = ${y};
  const j = janelas().find((w) => x >= w.b.X && x < w.b.X + w.b.Width && y >= w.b.Y && y < w.b.Y + w.b.Height);
  return JSON.stringify(linha(j));
})()`,
  lista: `${CABECALHO_JXA}
JSON.stringify(janelas().map(linha))`,
  abrir: `${CABECALHO_JXA}
(() => {
  if (!abrirComOpen(env("GO_APP"))) throw new Error("open -a falhou");
  return "{}";
})()`,
  focar: `${CABECALHO_JXA}
(() => {
  const alvo = env("GO_APP");
  const a = $.NSWorkspace.sharedWorkspace.runningApplications.js.find((r) => Number(r.activationPolicy) === 0 && nomes(r).includes(alvo));
  if (!a) return JSON.stringify({ achou: false });
  a.unhide;
  // 3 = NSApplicationActivateAllWindows | NSApplicationActivateIgnoringOtherApps
  let ok = [true, 1, "1", "true"].includes(a.activateWithOptions(3));
  if (!ok && !a.bundleURL.isNil()) ok = abrirComOpen(a.bundleURL.path.js);
  return JSON.stringify({ achou: true, ok: Boolean(ok), pid: Number(a.processIdentifier) });
})()`,
};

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
    executarJxa,
    systemPreferences,
    abrirUrl = async () => {},
    fs,
    path,
    pastaDeVideos,
    pastaTemporaria = () => require("node:os").tmpdir(),
    janelasDoApp = () => [],
    janelaPrincipal = () => null,
    deveFicarProtegida = () => false,
    pidDoApp = process.pid,
    nomesDoApp = [],
    ativarOApp = () => {},
    agora = () => new Date(),
    idioma = () => "pt",
    esperar = (ms) => new Promise((r) => setTimeout(r, ms)),
    registrar = () => {},
  } = d;

  const noWindows = plataforma === "win32";
  const noMac = plataforma === "darwin";
  const SCRIPTS = noMac ? SCRIPTS_JXA : SCRIPTS_PS;
  const textosDaFaixa = noMac ? TEXTOS_DA_FAIXA_MAC : TEXTOS_DA_FAIXA;
  const nomeDoAtalho = noMac ? "Ctrl+Option+Esc" : "Ctrl+Alt+Esc";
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
    // No Mac o nut-js e o CGWindowList trabalham em pontos: escala 1.
    const escala = noMac ? 1 : display.scaleFactor || 1;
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

  /** Ponto da imagem -> pixel físico da tela (no Mac, ponto lógico). */
  function paraFisico(x, y, g = geometria()) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw invalido("Coordenadas inválidas.");
    if (x < 0 || y < 0 || x > g.imagem.width || y > g.imagem.height) throw invalido("Coordenada fora da imagem da tela.");
    return {
      x: Math.min(g.fisica.width - 1, Math.round(x * g.fator)) + g.origem.x,
      y: Math.min(g.fisica.height - 1, Math.round(y * g.fator)) + g.origem.y,
    };
  }

  // ── PowerShell (Windows) ou JXA (Mac) ──
  async function consultar(script, env) {
    let saida;
    try {
      saida = await (noMac ? executarJxa : executarPowerShell)(script, env);
    } catch (erro) {
      registrar(`${noMac ? "osascript" : "PowerShell"} falhou: ${erro?.message ?? erro}`);
      throw new ErroDoComputador("falhou", noMac ? "Não consegui consultar as janelas do macOS." : "Não consegui consultar as janelas do Windows.");
    }
    try {
      return JSON.parse(String(saida).trim() || "{}");
    } catch {
      throw new ErroDoComputador("falhou", "Resposta inesperada ao consultar as janelas.");
    }
  }
  const emApp = (j) => ({ app: String(j?.app ?? ""), titulo: String(j?.titulo ?? "") });
  const emPrimeiroPlano = async () => (await consultar(SCRIPTS.frente)) ?? {};
  const noPonto = async (fx, fy) => (await consultar(SCRIPTS.ponto(Math.round(fx), Math.round(fy)))) ?? {};

  // ── Janelas do próprio app ──
  const proprias = () => janelasDoApp().filter((j) => j && j !== janelaDaFaixa && !(gravacao && j === gravacao.janela) && !j.isDestroyed?.());

  function algumaPropriaEmFoco() {
    return proprias().some((j) => j.isVisible?.() && j.isFocused?.());
  }

  function pontoEmJanelaPropria(fx, fy, g) {
    return proprias().some((j) => {
      if (!j.isVisible?.() || j.isMinimized?.()) return false;
      const b = noMac ? j.getBounds() : typeof screen.dipToScreenRect === "function" ? screen.dipToScreenRect(j, j.getBounds()) : scaleRect(j.getBounds(), g.escala);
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
    const tf = textosDaFaixa[idioma()] ?? textosDaFaixa.pt;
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
      const ok = globalShortcut.register(ATALHO_DE_PARADA, aoPararPeloAtalho);
      if (!ok) throw new ErroDoComputador("falhou", `Não consegui registrar o atalho de parada (${nomeDoAtalho}). Outro programa pode estar usando.`);
      atalhoRegistrado = true;
    } else if (!ativo && atalhoRegistrado) {
      globalShortcut.unregister(ATALHO_DE_PARADA);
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
    registrar(`Parada de emergência (${nomeDoAtalho}).`);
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
        resolverCombinacao(c.combinacao, plataforma);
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
      default:
        throw invalido("Comando do computador desconhecido.");
    }
  }

  const ENTRADA = new Set(["clicar", "mover", "arrastar", "rolar", "digitar", "tecla", "focarApp", "abrirApp"]);
  // Mexem no mouse ou no teclado: no Mac exigem a permissão de Acessibilidade.
  const MOUSE_E_TECLADO = new Set(["clicar", "mover", "arrastar", "rolar", "digitar", "tecla"]);

  // ── Permissões do macOS ──
  const temAcessibilidade = () => !noMac || Boolean(systemPreferences?.isTrustedAccessibilityClient?.(false));
  const temGravacaoDeTela = () => !noMac || systemPreferences?.getMediaAccessStatus?.("screen") === "granted";
  function exigirAcessibilidade() {
    if (!temAcessibilidade()) throw new ErroDoComputador("sem_permissao", MENSAGEM_SEM_ACESSIBILIDADE, "acessibilidade");
  }
  function exigirGravacaoDeTela() {
    if (!temGravacaoDeTela()) throw new ErroDoComputador("sem_permissao", MENSAGEM_SEM_GRAVACAO_DE_TELA, "gravacaoDeTela");
  }

  /** Para a tela: { plataforma, acessibilidade, gravacaoDeTela } (no Windows tudo liberado). */
  function permissoes() {
    if (noMac) return { plataforma: "mac", acessibilidade: temAcessibilidade(), gravacaoDeTela: temGravacaoDeTela() };
    return { plataforma: noWindows ? "windows" : "outra", acessibilidade: noWindows, gravacaoDeTela: noWindows };
  }

  /** Abre o painel do macOS da permissão. Devolve false fora do Mac ou com tipo desconhecido. */
  async function abrirAjustesDaPermissao(tipo) {
    if (!noMac || !Object.hasOwn(AJUSTES_DA_PERMISSAO, tipo)) return false;
    // Com true, o macOS põe o app na lista de Acessibilidade (desligado) para o usuário ligar.
    if (tipo === "acessibilidade") systemPreferences?.isTrustedAccessibilityClient?.(true);
    await abrirUrl(AJUSTES_DA_PERMISSAO[tipo]);
    return true;
  }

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

    switch (c.acao) {
      case "mover": {
        const f = await mirar(c.x, c.y);
        verificar();
        await mouse.setPosition(new Point(f.x, f.y));
        return {};
      }
      case "clicar": {
        const f = await mirar(c.x, c.y);
        verificar();
        const botao = Button[BOTOES[c.botao ?? "esquerdo"]];
        await mouse.setPosition(new Point(f.x, f.y));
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
        await mouse.setPosition(new Point(de.x, de.y));
        botoesPressionados.add(Button.LEFT);
        try {
          await mouse.pressButton(Button.LEFT);
          verificar();
          await mouse.setPosition(new Point(para.x, para.y));
        } finally {
          await mouse.releaseButton(Button.LEFT);
          botoesPressionados.delete(Button.LEFT);
        }
        return {};
      }
      case "rolar": {
        const f = await mirar(c.x, c.y);
        verificar();
        await mouse.setPosition(new Point(f.x, f.y));
        const rolar = { cima: mouse.scrollUp, baixo: mouse.scrollDown, esquerda: mouse.scrollLeft, direita: mouse.scrollRight }[c.direcao];
        await rolar.call(mouse, noMac ? c.quantidade * PIXELS_POR_PASSO_NO_MAC : c.quantidade);
        return {};
      }
      case "digitar": {
        recusarSeTecladoForProprio();
        await keyboard.type(c.texto);
        return {};
      }
      case "tecla": {
        recusarSeTecladoForProprio();
        const teclas = resolverCombinacao(c.combinacao, plataforma).map((nome) => Key[nome]);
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

  const normalizarApp = (app) => app.trim().toLowerCase().replace(noMac ? /\.app$/ : /\.exe$/, "");

  const ehOProprioApp = (alvo) => nomesDoApp.some((n) => normalizarApp(String(n)) === alvo);

  // Focar ou abrir o Go subagents só o traz para a frente (sem liberação); clicar
  // e digitar nas janelas dele continuam recusados.
  // A janela certa é a principal (a do canvas), mesmo escondida na bandeja; sem
  // ela, a maior janela aberta. Pegar a primeira da lista podia focar uma janela
  // auxiliar e deixar a principal atrás do outro app.
  function janelaParaFocar() {
    const candidatas = proprias().filter((j) => !deveFicarProtegida(j));
    const principal = janelaPrincipal();
    if (principal && candidatas.includes(principal)) return principal;
    const area = (j) => {
      const b = j.getBounds?.() ?? {};
      return (b.width ?? 0) * (b.height ?? 0);
    };
    return candidatas.filter((j) => j.isVisible?.() || j.isMinimized?.()).sort((a, b) => area(b) - area(a))[0] ?? null;
  }

  function focarOProprioApp() {
    const janela = janelaParaFocar();
    if (!janela) throw new ErroDoComputador("nao_encontrado", "Não achei nenhuma janela aberta do Go subagents.");
    // No Mac o app é ativado antes, e a janela sobe para o topo depois: ativar
    // sozinho só troca a barra de menus.
    if (noMac) ativarOApp();
    if (janela.isMinimized?.()) janela.restore();
    janela.show();
    if (noMac) janela.moveTop?.();
    janela.focus();
    if (!noMac) ativarOApp();
    return {};
  }

  async function focarApp(app) {
    const alvo = normalizarApp(app);
    if (ehOProprioApp(alvo)) return focarOProprioApp();
    const r = await consultar(SCRIPTS.focar, { GO_APP: alvo });
    if (!r.achou) throw new ErroDoComputador("nao_encontrado", `Não achei nenhuma janela aberta do app "${alvo}".`);
    if (r.pid === pidDoApp) return focarOProprioApp();
    if (!r.ok) throw new ErroDoComputador("falhou", `Não consegui trazer o app "${alvo}" para a frente.`);
    return {};
  }

  async function abrirApp(app) {
    const alvo = normalizarApp(app);
    if (ehOProprioApp(alvo)) return focarOProprioApp();
    const lista = async () => {
      const r = await consultar(SCRIPTS.lista);
      return Array.isArray(r) ? r : [];
    };
    const antes = new Set((await lista()).map((j) => j.hwnd));
    try {
      await consultar(SCRIPTS.abrir, { GO_APP: alvo });
    } catch {
      throw new ErroDoComputador("nao_encontrado", `Não consegui abrir o app "${alvo}".`);
    }
    const prazo = Date.now() + TEMPO_PARA_ABRIR_APP_MS;
    let janela = null;
    for (;;) {
      const atuais = await lista();
      janela = atuais.find((j) => !antes.has(j.hwnd) && j.app === alvo) ?? atuais.find((j) => !antes.has(j.hwnd) && !ehOProprioApp(j.app)) ?? atuais.find((j) => j.app === alvo) ?? null;
      if (janela || Date.now() >= prazo) break;
      await esperar(400);
    }
    if (!janela) throw new ErroDoComputador("nao_encontrado", `O app "${alvo}" não abriu nenhuma janela.`);
    await focarApp(janela.app);
    return emApp(janela);
  }

  /**
   * @param {{orquestradorId?: string, comando: object, sinal?: AbortSignal}} p
   */
  async function executarComando({ orquestradorId, comando, sinal }) {
    if (!noWindows && !noMac) throw new ErroDoComputador("indisponivel", MENSAGEM_FORA_DO_WINDOWS);
    validar(comando);
    if (typeof orquestradorId === "string") ultimoOrquestrador = orquestradorId;

    switch (comando.acao) {
      case "capturar":
        exigirGravacaoDeTela();
        return capturar();
      case "appEmPrimeiroPlano":
        return emApp(await emPrimeiroPlano());
      case "appNoPonto": {
        const g = geometria();
        const f = paraFisico(comando.x, comando.y, g);
        return emApp(await noPonto(f.x, f.y));
      }
      case "listarJanelas": {
        const r = await consultar(SCRIPTS.lista);
        return { janelas: (Array.isArray(r) ? r : []).map(emApp) };
      }
      case "gravar":
        if (comando.operacao === "iniciar") {
          exigirGravacaoDeTela();
          await iniciarGravacao();
          return {};
        }
        return encerrarGravacao();
      default:
        break;
    }

    // Comandos de entrada: um de cada vez, com faixa e atalho de parada.
    if (!ENTRADA.has(comando.acao)) throw invalido("Comando do computador desconhecido.");
    if (MOUSE_E_TECLADO.has(comando.acao)) exigirAcessibilidade();
    marcarEntrada();
    const controlador = new AbortController();
    pendentes.add(controlador);
    sinal?.addEventListener("abort", () => controlador.abort(), { once: true });
    const minha = fila.then(() => {
      if (controlador.signal.aborted) throw new ErroDoComputador("cancelado", "Comando cancelado.");
      if (comando.acao === "abrirApp") return abrirApp(comando.app);
      return comando.acao === "focarApp" ? focarApp(comando.app) : executarEntrada(comando, controlador.signal);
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
            erro: {
              motivo: conhecido ? erro.motivo : "falhou",
              mensagem: conhecido ? erro.message : "O controle do computador falhou.",
              ...(conhecido && erro.permissao !== undefined ? { permissao: erro.permissao } : {}),
            },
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
    if (janelaDaFaixa && !janelaDaFaixa.isDestroyed()) janelaDaFaixa.destroy();
    janelaDaFaixa = null;
    if (atalhoRegistrado) {
      globalShortcut.unregister(ATALHO_DE_PARADA);
      atalhoRegistrado = false;
    }
  }

  return { executarComando, ligarAoServidor, encerrar, aoPararPeloAtalho, permissoes, abrirAjustesDaPermissao, janelaDaFaixa: () => janelaDaFaixa };
}

/** Executor real de PowerShell (Windows), com tempo limite. */
function criarExecutorDePowerShell(execFile) {
  return (script, env = {}) =>
    new Promise((resolver, rejeitar) => {
      execFile(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
        { timeout: TEMPO_DO_POWERSHELL_MS, windowsHide: true, maxBuffer: 4 * 1024 * 1024, encoding: "utf8", env: { ...process.env, ...env } },
        (erro, saida) => (erro ? rejeitar(erro) : resolver(saida)),
      );
    });
}

/** Executor real de JXA (Mac): osascript -l JavaScript, com tempo limite. */
function criarExecutorDeJxa(execFile) {
  return (script, env = {}) =>
    new Promise((resolver, rejeitar) => {
      execFile(
        "/usr/bin/osascript",
        ["-l", "JavaScript", "-e", script],
        { timeout: TEMPO_DO_POWERSHELL_MS, maxBuffer: 4 * 1024 * 1024, encoding: "utf8", env: { ...process.env, ...env } },
        (erro, saida) => (erro ? rejeitar(erro) : resolver(saida)),
      );
    });
}

module.exports = {
  ATALHO_DE_PARADA,
  TEMPO_DA_FAIXA_MS,
  TEXTOS_DA_FAIXA,
  TEXTOS_DA_FAIXA_MAC,
  TEXTO_DA_FAIXA,
  TEXTO_DA_GRAVACAO,
  MENSAGEM_FORA_DO_WINDOWS,
  MENSAGEM_PROPRIO_APP,
  MENSAGEM_SEM_ACESSIBILIDADE,
  MENSAGEM_SEM_GRAVACAO_DE_TELA,
  AJUSTES_DA_PERMISSAO,
  SCRIPTS_JXA,
  ErroDoComputador,
  resolverCombinacao,
  htmlDaFaixa,
  criarControleDoComputador,
  criarExecutorDePowerShell,
  criarExecutorDeJxa,
};



