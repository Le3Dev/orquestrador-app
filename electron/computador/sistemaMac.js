"use strict";

const { ErroDoComputador } = require("./erroDoComputador");

// Implementação macOS do SistemaDoComputador (ver sistemaDoComputador.js):
// janelas e acessibilidade por JXA (`osascript -l JavaScript`) com o System
// Events e o CoreGraphics pela ponte ObjC. O script é sempre o mesmo texto
// fixo; os dados vão como UM argumento JSON (argv[0]), nunca interpolados no
// código, então nome de app ou texto digitado não injetam nada.
// O macOS trabalha em pontos; a interface fala em pixels físicos: multiplica
// (ou divide) pelo scaleFactor da tela principal, como o controle faz.

const TEMPO_DO_OSASCRIPT_MS = 15_000;
const TEMPO_DA_LEITURA_MS = 25_000;
const TEMPO_PARA_ABRIR_APP_MS = 10_000;
const PROFUNDIDADE_MAXIMA = 12;
const LIMITE_DE_ELEMENTOS = 300;
const LIMITE_DE_VISITAS = 3000;

const PAINEIS = {
  Acessibilidade: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
  "Gravação da Tela": "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
  Automação: "x-apple.systempreferences:com.apple.preference.security?Privacy_Automation",
};

/** Papel de acessibilidade do macOS (AXRole/AXSubrole) -> papel mostrado ao agente. */
const PAPEIS_AX = {
  AXButton: "botao",
  AXTextField: "campo",
  AXTextArea: "campo",
  AXComboBox: "caixa_de_combinacao",
  AXCheckBox: "caixa_de_selecao",
  AXRadioButton: "opcao",
  AXPopUpButton: "lista_suspensa",
  AXMenuButton: "botao_de_menu",
  AXMenuBarItem: "menu",
  AXMenuItem: "item_de_menu",
  AXLink: "link",
  AXRow: "linha",
  AXSlider: "controle_deslizante",
  AXIncrementor: "incrementador",
  AXDisclosureTriangle: "expansor",
};

const papelDe = (role, subrole) => (subrole === "AXTabButton" ? "aba" : (PAPEIS_AX[role] ?? "elemento"));

// Texto fixo do script JXA. Entrada: argv[0] = JSON { op, ... }. Saída: JSON.
const SCRIPT_JXA = `
ObjC.import('Cocoa');
ObjC.import('CoreGraphics');
var PAPEIS = ${JSON.stringify(Object.keys(PAPEIS_AX))};
function semApp(n) { return String(n || '').toLowerCase().replace(/\\.app$/, ''); }
function texto(v) { return v === null || v === undefined ? '' : String(v); }
function nomeDe(pp) { return texto(pp.name || pp.title || pp.description || pp.help).slice(0, 200); }
function visiveis(se) {
  var esp = se.applicationProcesses.whose({ backgroundOnly: false });
  var nomes = esp.name(), pids = esp.unixId(), refs = esp();
  return refs.map(function (r, i) { return { ref: r, app: semApp(nomes[i]), pid: pids[i] }; });
}
function porApp(se, app) {
  var l = visiveis(se);
  for (var i = 0; i < l.length; i++) if (l[i].app === app) return l[i];
  return null;
}
function porPid(se, pid) {
  var l = se.applicationProcesses.whose({ unixId: pid })();
  return l.length ? { ref: l[0], app: semApp(l[0].name()), pid: pid } : null;
}
function daFrente(se) {
  var l = se.applicationProcesses.whose({ frontmost: true })();
  return l.length ? { ref: l[0], app: semApp(l[0].name()), pid: l[0].unixId() } : null;
}
function tituloDaFrente(p) {
  try { var ws = p.ref.windows(); return ws.length ? texto(ws[0].name()) : ''; } catch (e) { return ''; }
}
function janelasCg() {
  var ref = $.CGWindowListCopyWindowInfo(17, 0);
  var obj;
  try { obj = ObjC.castRefToObject(ref); } catch (e) { ObjC.bindFunction('CFMakeCollectable', ['id', ['void *']]); obj = $.CFMakeCollectable(ref); }
  return ObjC.deepUnwrap(obj) || [];
}
function janelaDe(p, titulo) {
  var ws = p.ref.windows();
  for (var i = 0; i < ws.length; i++) if (texto(ws[i].name()) === titulo) return ws[i];
  return ws.length ? ws[0] : null;
}
function ler(se, a) {
  var p = a.app ? porApp(se, a.app) : daFrente(se);
  if (!p) return { erro: 'nao_encontrado' };
  var ws = p.ref.windows();
  if (!ws.length) return { erro: 'sem_janela', app: p.app };
  var w = ws[0];
  var janela = { pid: p.pid, app: p.app, titulo: texto(w.name()) };
  var elementos = [], visitas = 0;
  function visitar(el, caminho, prof) {
    if (prof > a.profundidade || elementos.length >= a.limite || visitas >= a.visitas) return;
    var filhos;
    try { filhos = el.uiElements(); } catch (e) { return; }
    for (var i = 0; i < filhos.length; i++) {
      if (elementos.length >= a.limite || visitas >= a.visitas) return;
      visitas++;
      var pp, c = caminho.concat([i]);
      try { pp = filhos[i].properties(); } catch (e) { continue; }
      if (PAPEIS.indexOf(pp.role) >= 0 && pp.position && pp.size) {
        var v = pp.value, valor;
        if (pp.subrole !== 'AXSecureTextField' && (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')) valor = String(v).slice(0, 500);
        elementos.push({ caminho: c, role: texto(pp.role), subrole: texto(pp.subrole), nome: nomeDe(pp), valor: valor, habilitado: pp.enabled !== false, x: pp.position[0], y: pp.position[1], largura: pp.size[0], altura: pp.size[1] });
      }
      visitar(filhos[i], c, prof + 1);
    }
  }
  visitar(w, [], 1);
  return { janela: janela, elementos: elementos };
}
function acionar(se, a) {
  var p = porPid(se, a.pid);
  if (!p) return { erro: 'obsoleto' };
  var el = janelaDe(p, a.titulo);
  if (!el) return { erro: 'obsoleto' };
  for (var i = 0; i < a.caminho.length; i++) {
    var filhos = el.uiElements();
    if (a.caminho[i] >= filhos.length) return { erro: 'obsoleto' };
    el = filhos[a.caminho[i]];
  }
  var pp = el.properties();
  if (texto(pp.role) !== a.role || nomeDe(pp) !== a.nome) return { erro: 'obsoleto' };
  function agir(nome) { el.actions.byName(nome).perform(); }
  if (a.acao === 'clicar' || a.acao === 'alternar') {
    try { agir('AXPress'); } catch (e) { el.click(); }
  } else if (a.acao === 'preencher') {
    try { el.focused = true; } catch (e) {}
    el.value = a.texto;
  } else if (a.acao === 'focar') {
    try { agir('AXRaise'); } catch (e) {}
    el.focused = true;
  } else if (a.acao === 'expandir') {
    try { el.attributes.byName('AXExpanded').value = true; }
    catch (e) { try { agir('AXShowMenu'); } catch (e2) { agir('AXPress'); } }
  }
  return { ok: true };
}
function executar(a) {
  var se = Application('System Events');
  if (a.op === 'frente') {
    var f = daFrente(se);
    return f ? { pid: f.pid, app: f.app, titulo: tituloDaFrente(f) } : {};
  }
  if (a.op === 'lista') {
    var r = [];
    visiveis(se).forEach(function (p) {
      try { p.ref.windows.name().forEach(function (t) { if (t) r.push({ pid: p.pid, app: p.app, titulo: String(t) }); }); } catch (e) {}
    });
    return r;
  }
  if (a.op === 'ponto') {
    var cg = janelasCg();
    for (var i = 0; i < cg.length; i++) {
      var j = cg[i], b = j.kCGWindowBounds;
      if (j.kCGWindowLayer !== 0 || j.kCGWindowAlpha === 0 || !b || j.kCGWindowOwnerPID === a.ignorarPid) continue;
      if (a.x < b.X || a.x >= b.X + b.Width || a.y < b.Y || a.y >= b.Y + b.Height) continue;
      var dono = porPid(se, j.kCGWindowOwnerPID);
      return { pid: j.kCGWindowOwnerPID, app: dono ? dono.app : semApp(j.kCGWindowOwnerName), titulo: texto(j.kCGWindowName) || (dono ? tituloDaFrente(dono) : '') };
    }
    return {};
  }
  if (a.op === 'focar') {
    var p = porApp(se, a.app);
    if (!p) return { achou: false };
    var ws = p.ref.windows();
    if (!ws.length) return { achou: false };
    try { if (ws[0].attributes.byName('AXMinimized').value()) ws[0].attributes.byName('AXMinimized').value = false; } catch (e) {}
    var app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(p.pid);
    try { app.activateWithOptions(2); } catch (e) {}
    try { p.ref.frontmost = true; } catch (e) {}
    try { ws[0].actions.byName('AXRaise').perform(); } catch (e) {}
    delay(0.15);
    var ok = false;
    try { ok = p.ref.frontmost(); } catch (e) {}
    return { achou: true, ok: ok, pid: p.pid };
  }
  if (a.op === 'ler') return ler(se, a);
  if (a.op === 'acionar') return acionar(se, a);
  return { erro: 'falhou', mensagem: 'operação desconhecida' };
}
function run(argv) {
  try { return JSON.stringify(executar(JSON.parse(argv[0] || '{}'))); }
  catch (e) { return JSON.stringify({ erro: 'falhou', mensagem: String((e && e.message) || e), numero: e && e.errorNumber }); }
}
`;

const DESCRICAO_DA_ACAO = { clicar: "Cliquei em", preencher: "Preenchi", alternar: "Alternei", focar: "Foquei", expandir: "Expandi" };

/** Executor real do JXA: script fixo, dados num argumento JSON separado. */
function criarExecutorDeJxa(execFile) {
  return (dados, tempo = TEMPO_DO_OSASCRIPT_MS) =>
    new Promise((resolver, rejeitar) => {
      execFile(
        "/usr/bin/osascript",
        ["-l", "JavaScript", "-e", SCRIPT_JXA, JSON.stringify(dados)],
        { timeout: tempo, maxBuffer: 8 * 1024 * 1024, encoding: "utf8" },
        (erro, saida, saidaDeErro) => (erro ? rejeitar(Object.assign(erro, { saidaDeErro: String(saidaDeErro ?? "") })) : resolver(saida)),
      );
    });
}

const eletron = () => require("electron");

/**
 * @param {{
 *   execFile?: Function,
 *   systemPreferences?: { isTrustedAccessibilityClient: (pedir: boolean) => boolean, getMediaAccessStatus: (tipo: string) => string },
 *   shell?: { openExternal: (url: string) => Promise<void> },
 *   screen?: { getPrimaryDisplay: () => { scaleFactor?: number } },
 *   pidDoApp?: number,
 *   registrar?: (t: string) => void,
 *   esperar?: (ms: number) => Promise<void>,
 *   nomesDoApp?: string[],
 * }} d
 * @returns {import("./sistemaDoComputador").SistemaDoComputador}
 */
function criarSistemaMac(d = {}) {
  const {
    execFile = require("node:child_process").execFile,
    registrar = () => {},
    esperar = (ms) => new Promise((r) => setTimeout(r, ms)),
    nomesDoApp = [],
    pidDoApp = process.pid,
  } = d;
  const preferencias = () => d.systemPreferences ?? eletron().systemPreferences;
  const shell = () => d.shell ?? eletron().shell;
  const escala = () => (d.screen ?? eletron().screen).getPrimaryDisplay()?.scaleFactor || 1;
  const executarJxa = criarExecutorDeJxa(execFile);
  const paineisAbertos = new Set();
  let pediuAcessibilidade = false;
  /** Elementos da última lerJanela: ref -> como achá-lo de novo. */
  let refs = new Map();

  function abrirPainel(permissao) {
    if (paineisAbertos.has(permissao)) return false;
    paineisAbertos.add(permissao);
    Promise.resolve()
      .then(() => shell().openExternal(PAINEIS[permissao]))
      .catch((erro) => registrar(`Não abri o painel de ${permissao}: ${erro?.message ?? erro}`));
    return true;
  }

  /** Erro do osascript -> ErroDoComputador (permissão negada vira sem_permissao e abre o painel). */
  function traduzirErro(texto) {
    if (/-1743|not authori[sz]ed to send apple events/i.test(texto)) {
      abrirPainel("Automação");
      return new ErroDoComputador(
        "sem_permissao",
        'O macOS bloqueou o controle dos apps. Em Ajustes do Sistema > Privacidade e Segurança > Automação, libere o "System Events" para este app e abra-o de novo.',
      );
    }
    if (/-25211|-1719|assistive access|acesso assistivo/i.test(texto)) {
      abrirPainel("Acessibilidade");
      return new ErroDoComputador(
        "sem_permissao",
        "O macOS bloqueou a acessibilidade. Em Ajustes do Sistema > Privacidade e Segurança > Acessibilidade, libere este app e abra-o de novo.",
      );
    }
    return null;
  }

  async function consultar(dados, tempo) {
    let saida;
    try {
      saida = await executarJxa(dados, tempo);
    } catch (erro) {
      const texto = `${erro?.message ?? erro} ${erro?.saidaDeErro ?? ""}`;
      registrar(`osascript falhou (${dados.op}): ${texto}`);
      const traduzido = traduzirErro(texto);
      if (traduzido) throw traduzido;
      if (erro?.killed) throw new ErroDoComputador("falhou", "O macOS demorou demais para responder.");
      throw new ErroDoComputador("falhou", "Não consegui consultar as janelas do macOS.");
    }
    let r;
    try {
      r = JSON.parse(String(saida).trim() || "{}");
    } catch {
      throw new ErroDoComputador("falhou", "Resposta inesperada ao consultar as janelas.");
    }
    if (r && !Array.isArray(r) && r.erro === "falhou") {
      const texto = `${r.mensagem ?? ""} ${r.numero ?? ""}`;
      registrar(`JXA falhou (${dados.op}): ${texto}`);
      throw traduzirErro(texto) ?? new ErroDoComputador("falhou", `O macOS recusou a operação: ${r.mensagem ?? "erro desconhecido"}.`);
    }
    return r ?? {};
  }

  const semApp = (app) => String(app ?? "").trim().toLowerCase().replace(/\.app$/, "");

  const listarJanelas = async () => {
    const r = await consultar({ op: "lista" });
    return Array.isArray(r) ? r : [];
  };

  return {
    disponivel: true,
    nome: "mac",
    // Option é o Alt; Cmd+Option+Esc é o Forçar Encerrar do macOS, por isso Control.
    atalhoDeParada: "Control+Alt+Escape",
    textoDoAtalho: "Ctrl+Option+Esc",
    appEmPrimeiroPlano: async () => (await consultar({ op: "frente" })) ?? {},
    listarJanelas,
    async appNoPonto(fx, fy) {
      const s = escala();
      return (await consultar({ op: "ponto", x: fx / s, y: fy / s, ignorarPid: pidDoApp })) ?? {};
    },
    async focarApp(app) {
      const alvo = semApp(app);
      const r = await consultar({ op: "focar", app: alvo });
      if (!r.achou) throw new ErroDoComputador("nao_encontrado", `Não achei nenhuma janela aberta do app "${alvo}".`);
      return { pid: r.pid, ok: Boolean(r.ok) };
    },
    async abrirApp(app) {
      const alvo = semApp(app);
      const ehDoApp = (nome) => nomesDoApp.some((n) => String(n).toLowerCase() === nome);
      const chave = (j) => `${j.pid}|${j.titulo}`;
      const antes = new Set((await listarJanelas()).map(chave));
      try {
        // -g: abre sem trazer para a frente (o controle foca depois). Sem shell: o nome vai como argumento.
        await new Promise((resolver, rejeitar) =>
          execFile("/usr/bin/open", ["-g", "-a", alvo], { timeout: TEMPO_DO_OSASCRIPT_MS }, (erro) => (erro ? rejeitar(erro) : resolver())),
        );
      } catch (erro) {
        registrar(`open -a falhou: ${erro?.message ?? erro}`);
        throw new ErroDoComputador("nao_encontrado", `Não consegui abrir o app "${alvo}".`);
      }
      const prazo = Date.now() + TEMPO_PARA_ABRIR_APP_MS;
      let janela = null;
      for (;;) {
        const atuais = await listarJanelas();
        janela =
          atuais.find((j) => !antes.has(chave(j)) && j.app === alvo) ??
          atuais.find((j) => !antes.has(chave(j)) && !ehDoApp(j.app)) ??
          atuais.find((j) => j.app === alvo) ??
          null;
        if (janela || Date.now() >= prazo) break;
        await esperar(400);
      }
      if (!janela) throw new ErroDoComputador("nao_encontrado", `O app "${alvo}" não abriu nenhuma janela.`);
      return janela;
    },
    async lerJanela({ app } = {}) {
      const alvo = app === undefined ? undefined : semApp(app);
      const r = await consultar(
        { op: "ler", ...(alvo === undefined ? {} : { app: alvo }), profundidade: PROFUNDIDADE_MAXIMA, limite: LIMITE_DE_ELEMENTOS, visitas: LIMITE_DE_VISITAS },
        TEMPO_DA_LEITURA_MS,
      );
      if (r.erro === "nao_encontrado") throw new ErroDoComputador("nao_encontrado", alvo ? `Não achei o app "${alvo}" aberto.` : "Não há app em primeiro plano.");
      if (r.erro === "sem_janela") throw new ErroDoComputador("nao_encontrado", `O app "${r.app ?? alvo}" não tem janela aberta.`);
      const s = escala();
      const janela = r.janela ?? {};
      const novas = new Map();
      const elementos = [];
      for (const e of Array.isArray(r.elementos) ? r.elementos : []) {
        if (!(e.largura > 0 && e.altura > 0)) continue;
        const ref = elementos.length;
        const papel = papelDe(e.role, e.subrole);
        novas.set(ref, { pid: janela.pid, titulo: janela.titulo ?? "", caminho: e.caminho, role: e.role, nome: e.nome ?? "", papel });
        elementos.push({
          ref,
          papel,
          nome: String(e.nome ?? ""),
          ...(e.valor === undefined || e.valor === null ? {} : { valor: String(e.valor) }),
          habilitado: e.habilitado !== false,
          retangulo: { x: Math.round(e.x * s), y: Math.round(e.y * s), largura: Math.round(e.largura * s), altura: Math.round(e.altura * s) },
        });
      }
      refs = novas;
      return { janela: { pid: janela.pid, app: String(janela.app ?? ""), titulo: String(janela.titulo ?? "") }, elementos };
    },
    async acionar({ ref, acao, texto }) {
      if (!(acao in DESCRICAO_DA_ACAO)) throw new ErroDoComputador("comando_invalido", `Ação "${acao}" desconhecida.`);
      if (acao === "preencher" && typeof texto !== "string") throw new ErroDoComputador("comando_invalido", '"preencher" precisa de "texto".');
      const alvo = refs.get(ref);
      if (!alvo) throw new ErroDoComputador("nao_encontrado", `Elemento ${ref} desconhecido: leia a janela de novo (lerJanela).`);
      const { papel, ...onde } = alvo;
      const r = await consultar({ op: "acionar", ...onde, acao, ...(acao === "preencher" ? { texto } : {}) });
      if (r.erro === "obsoleto") throw new ErroDoComputador("nao_encontrado", `O elemento ${ref} mudou ou sumiu da janela: leia a janela de novo (lerJanela).`);
      return { ok: true, descricao: `${DESCRICAO_DA_ACAO[acao]} ${papel.replace(/_/g, " ")}${alvo.nome ? ` "${alvo.nome}"` : ""}.` };
    },
    async verificarPermissoes() {
      const sp = preferencias();
      const faltando = [];
      if (!sp.isTrustedAccessibilityClient(false)) faltando.push("Acessibilidade");
      if (sp.getMediaAccessStatus("screen") !== "granted") faltando.push("Gravação da Tela");
      if (faltando.length === 0) return { ok: true, faltando };
      if (faltando.includes("Acessibilidade") && !pediuAcessibilidade) {
        pediuAcessibilidade = true;
        sp.isTrustedAccessibilityClient(true); // o macOS mostra o pedido uma vez
      }
      // Um painel por vez (abrir dois seguidos só mostra o último); o próximo na próxima tentativa.
      faltando.some((p) => abrirPainel(p));
      const mensagem = `Libere este app em Ajustes do Sistema > Privacidade e Segurança > ${faltando.join(" e ")} e abra o app de novo.`;
      registrar(mensagem);
      return { ok: false, faltando, mensagem };
    },
  };
}

module.exports = { criarSistemaMac, criarExecutorDeJxa, SCRIPT_JXA, PAPEIS_AX };
