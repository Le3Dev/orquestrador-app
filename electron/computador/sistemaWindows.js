"use strict";

const { ErroDoComputador } = require("./erroDoComputador");
const { criarSessaoDePowerShell, iniciarPowerShellPersistente, ErroDoScript } = require("./sessaoDePowerShell");

// Implementação Windows do SistemaDoComputador (ver sistemaDoComputador.js):
// janelas por PowerShell (user32) e leitura/acionamento por acessibilidade
// (UI Automation). As consultas vão para um PowerShell persistente
// (sessaoDePowerShell.js), com o execFile de um PowerShell novo como reserva;
// lerJanela/acionar exigem a sessão (o cache dos elementos vive nela).

const TEMPO_DO_POWERSHELL_MS = 15_000;
const TEMPO_PARA_ABRIR_APP_MS = 10_000;
/** Limites da leitura da janela: profundidade da árvore, elementos devolvidos e nós visitados. */
const LIMITES_DA_LEITURA = { profundidade: 12, elementos: 300, visitas: 4000 };

const CABECALHO_PS = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
if (-not ('GoW' -as [type])) {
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
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr pai, IntPtr depois, string classe, string titulo);
  [DllImport("user32.dll")] static extern IntPtr OpenInputDesktop(uint f, bool herdar, uint acesso);
  [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr d);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern bool GetUserObjectInformation(IntPtr h, int i, StringBuilder v, int n, out int precisa);
  static string Titulo(IntPtr h) { var sb = new StringBuilder(512); GetWindowText(h, sb, 512); return sb.ToString(); }
  static bool Util(IntPtr h) {
    if (!IsWindowVisible(h)) return false;
    int ex = GetWindowLong(h, -20);
    if ((ex & 0x20) != 0) return false;
    int c; if (DwmGetWindowAttribute(h, 14, out c, 4) == 0 && c != 0) return false;
    return true;
  }
  // Apps da loja (UWP: Calculadora, Configurações...) aparecem numa janela de host (ApplicationFrameHost):
  // o processo real é o da CoreWindow filha, de outro processo. Minimizado ou suspenso, a CoreWindow sai do
  // frame e vira janela de topo com o mesmo título. Sem achar, devolve o pid do host (Linha dá um nome que não libera outros apps).
  static uint Real(IntPtr h, uint pid) {
    uint achado = pid;
    try { if (!System.Diagnostics.Process.GetProcessById((int)pid).ProcessName.Equals("ApplicationFrameHost", StringComparison.OrdinalIgnoreCase)) return pid; } catch { return pid; }
    EnumChildWindows(h, (c, l) => { uint p2; GetWindowThreadProcessId(c, out p2); if (p2 != pid && p2 != 0) { achado = p2; return false; } return true; }, IntPtr.Zero);
    if (achado != pid) return achado;
    string t = Titulo(h);
    if (t.Length == 0) return pid;
    IntPtr cw = IntPtr.Zero;
    while ((cw = FindWindowEx(IntPtr.Zero, cw, "Windows.UI.Core.CoreWindow", t)) != IntPtr.Zero) {
      uint p3; GetWindowThreadProcessId(cw, out p3);
      if (p3 != pid && p3 != 0) return p3;
    }
    return pid;
  }
  // Tela bloqueada ou área de trabalho segura (UAC): a entrada não é a área de trabalho "Default" do usuário.
  public static bool Bloqueada() {
    IntPtr d = OpenInputDesktop(0, false, 0x0100);
    if (d == IntPtr.Zero) return true;
    try {
      var sb = new StringBuilder(256); int n;
      if (GetUserObjectInformation(d, 2, sb, 512, out n) && !sb.ToString().Equals("Default", StringComparison.OrdinalIgnoreCase)) return true;
    } finally { CloseDesktop(d); }
    IntPtr h = GetForegroundWindow(); if (h == IntPtr.Zero) return false;
    uint pid; GetWindowThreadProcessId(h, out pid);
    try {
      string nome = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName;
      return nome.Equals("LockApp", StringComparison.OrdinalIgnoreCase) || nome.Equals("LogonUI", StringComparison.OrdinalIgnoreCase);
    } catch { return false; }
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
}
function Nome($pid_) { try { (Get-Process -Id $pid_ -ErrorAction Stop).ProcessName.ToLower() } catch { '' } }
function Linha($o) { if ($o -eq $null) { return $null }; $n = Nome $o[1]; if ($n -eq 'applicationframehost') { $n = 'applicationframehost:' + ([string]$o[2]).Trim().ToLower() }; [pscustomobject]@{ hwnd = [long]$o[0]; pid = [int]$o[1]; app = $n; titulo = [string]$o[2] } }
`;

// UI Automation em C# compilado uma vez por sessão: percorrer a árvore em
// PowerShell puro custa segundos; em C#, com CacheRequest, dezenas de ms.
// Sem "$" no código (vai dentro de uma here-string do PowerShell).
const CODIGO_UIA = String.raw`
using System; using System.Text; using System.Threading; using System.Collections.Generic; using System.Windows; using System.Windows.Automation;
public static class GoUia {
  public static List<AutomationElement> Elementos = new List<AutomationElement>();
  static readonly Dictionary<int, string> Papeis = new Dictionary<int, string>();
  static void P(ControlType t, string n) { Papeis[t.Id] = n; }
  static GoUia() {
    P(ControlType.Button, "botao"); P(ControlType.Edit, "campo"); P(ControlType.ComboBox, "lista_suspensa");
    P(ControlType.CheckBox, "caixa_de_selecao"); P(ControlType.RadioButton, "opcao"); P(ControlType.ListItem, "item_de_lista");
    P(ControlType.MenuItem, "item_de_menu"); P(ControlType.TabItem, "aba"); P(ControlType.Hyperlink, "link");
    P(ControlType.TreeItem, "item_de_arvore"); P(ControlType.DataItem, "item_de_dados"); P(ControlType.SplitButton, "botao_dividido");
    P(ControlType.Document, "documento"); P(ControlType.Slider, "controle_deslizante"); P(ControlType.Spinner, "seletor_numerico");
  }
  class Achado { public int Ordem; public AutomationElement El; public bool Interativo; public string Papel, Nome, Valor; public bool Habilitado; public Rect R; }

  static string Json(string s) {
    var sb = new StringBuilder("\"");
    foreach (char c in s) {
      if (c == '"') sb.Append("\\\""); else if (c == '\\') sb.Append("\\\\");
      else if (c < ' ' || c > '~') sb.Append("\\u").Append(((int)c).ToString("x4"));
      else sb.Append(c);
    }
    return sb.Append('"').ToString();
  }
  static string Curto(string s, int n) { s = (s ?? "").Replace("\r", " ").Replace("\n", " ").Trim(); return s.Length > n ? s.Substring(0, n) + "..." : s; }

  static void Avaliar(AutomationElement el, string nomeDoPai, List<Achado> a, out string nome) {
    nome = "";
    try {
      var c = el.Cached;
      nome = c.Name ?? "";
      if (c.IsOffscreen) return;
      Rect r = c.BoundingRectangle;
      if (r.IsEmpty || r.Width < 1 || r.Height < 1) return;
      string papel; bool inter = Papeis.TryGetValue(c.ControlType.Id, out papel);
      if (!inter) {
        if (c.ControlType != ControlType.Text) return;
        string t = nome.Trim();
        if (t.Length == 0 || t.Length > 120 || t == (nomeDoPai ?? "").Trim()) return;
        papel = "texto";
      }
      string valor = null;
      object v = el.GetCachedPropertyValue(ValuePattern.ValueProperty, true);
      if (v is string && v != AutomationElement.NotSupported) valor = c.IsPassword ? "***" : Curto((string)v, 200);
      object e = el.GetCachedPropertyValue(TogglePattern.ToggleStateProperty, true);
      if (e is ToggleState) valor = (ToggleState)e == ToggleState.On ? "marcado" : (ToggleState)e == ToggleState.Off ? "desmarcado" : "indeterminado";
      a.Add(new Achado { Ordem = a.Count, El = el, Interativo = inter, Papel = papel, Nome = Curto(nome, 80), Valor = valor, Habilitado = c.IsEnabled, R = r });
    } catch (ElementNotAvailableException) { }
  }

  static void Visitar(TreeWalker w, CacheRequest cr, AutomationElement el, string nomeDoPai, int prof, int maxProf, List<Achado> a, ref int visitas, int maxVisitas) {
    if (prof > maxProf) return;
    AutomationElement filho;
    try { filho = w.GetFirstChild(el, cr); } catch { return; }
    while (filho != null && visitas < maxVisitas) {
      visitas++;
      string nome;
      Avaliar(filho, nomeDoPai, a, out nome);
      Visitar(w, cr, filho, nome, prof + 1, maxProf, a, ref visitas, maxVisitas);
      try { filho = w.GetNextSibling(filho, cr); } catch { break; }
    }
  }

  public static string Ler(long hwnd, int maxProf, int maxEl, int maxVisitas) {
    Elementos = new List<AutomationElement>();
    var cr = new CacheRequest();
    cr.TreeScope = TreeScope.Element;
    cr.Add(AutomationElement.NameProperty); cr.Add(AutomationElement.ControlTypeProperty); cr.Add(AutomationElement.BoundingRectangleProperty);
    cr.Add(AutomationElement.IsEnabledProperty); cr.Add(AutomationElement.IsOffscreenProperty); cr.Add(AutomationElement.IsPasswordProperty);
    cr.Add(ValuePattern.ValueProperty); cr.Add(TogglePattern.ToggleStateProperty);
    var achados = new List<Achado>();
    int visitas = 0;
    var raiz = AutomationElement.FromHandle(new IntPtr(hwnd)).GetUpdatedCache(cr);
    Visitar(TreeWalker.ControlViewWalker, cr, raiz, raiz.Cached.Name, 1, maxProf, achados, ref visitas, maxVisitas);
    // Interativos primeiro; textos completam o limite; depois volta à ordem da tela.
    var escolhidos = achados.FindAll(x => x.Interativo);
    if (escolhidos.Count > maxEl) escolhidos = escolhidos.GetRange(0, maxEl);
    foreach (var x in achados) { if (escolhidos.Count >= maxEl) break; if (!x.Interativo) escolhidos.Add(x); }
    escolhidos.Sort((p, q) => p.Ordem.CompareTo(q.Ordem));
    var sb = new StringBuilder("[");
    for (int i = 0; i < escolhidos.Count; i++) {
      var x = escolhidos[i];
      Elementos.Add(x.El);
      if (i > 0) sb.Append(',');
      sb.Append("{\"ref\":").Append(i).Append(",\"papel\":").Append(Json(x.Papel)).Append(",\"nome\":").Append(Json(x.Nome));
      if (x.Valor != null) sb.Append(",\"valor\":").Append(Json(x.Valor));
      sb.Append(",\"habilitado\":").Append(x.Habilitado ? "true" : "false");
      sb.Append(",\"retangulo\":{\"x\":").Append((int)Math.Round(x.R.X)).Append(",\"y\":").Append((int)Math.Round(x.R.Y))
        .Append(",\"largura\":").Append((int)Math.Round(x.R.Width)).Append(",\"altura\":").Append((int)Math.Round(x.R.Height)).Append("}}");
    }
    return sb.Append(']').ToString();
  }

  static string Ok(string d) { return "{\"ok\":true,\"descricao\":" + Json(d) + "}"; }
  static string Erro(string m, string msg) { return "{\"ok\":false,\"motivo\":" + Json(m) + ",\"mensagem\":" + Json(msg) + "}"; }
  static T Padrao<T>(AutomationElement el, AutomationPattern p) where T : BasePattern { object o; return el.TryGetCurrentPattern(p, out o) ? (T)o : null; }
  static string Estado(ToggleState s) { return s == ToggleState.On ? "marcado" : s == ToggleState.Off ? "desmarcado" : "indeterminado"; }

  public static string Acionar(int r, string acao, string texto) {
    if (r < 0 || r >= Elementos.Count) return Erro("ref_obsoleta", "O elemento " + r + " não existe mais. Leia a janela de novo.");
    var el = Elementos[r];
    try {
      string alvo = "«" + Curto(el.Current.Name, 60) + "»";
      switch (acao) {
        case "clicar": {
          var inv = Padrao<InvokePattern>(el, InvokePattern.Pattern);
          if (inv != null) {
            // Invoke pode ficar preso até um diálogo modal fechar: não espera mais que 3 s.
            Exception falha = null;
            var t = new Thread(() => { try { inv.Invoke(); } catch (Exception ex) { falha = ex; } });
            t.IsBackground = true; t.Start();
            if (!t.Join(3000)) return Ok("Acionei " + alvo + "; o app ainda não respondeu (talvez tenha aberto um diálogo). Leia a janela para conferir.");
            if (falha is ElementNotAvailableException || falha is ElementNotEnabledException) throw falha;
            // Invoke recusado (ex.: "Operation is not valid due to the current state"): não houve clique; o controle clica no centro.
            if (falha != null) return Erro("sem_padrao", "O Invoke de " + alvo + " falhou (" + falha.Message + ").");
            return Ok("Cliquei em " + alvo + ".");
          }
          var sel = Padrao<SelectionItemPattern>(el, SelectionItemPattern.Pattern);
          if (sel != null) { sel.Select(); return Ok("Selecionei " + alvo + "."); }
          var tog = Padrao<TogglePattern>(el, TogglePattern.Pattern);
          if (tog != null) { tog.Toggle(); return Ok("Alternei " + alvo + ": " + Estado(tog.Current.ToggleState) + "."); }
          var exp = Padrao<ExpandCollapsePattern>(el, ExpandCollapsePattern.Pattern);
          if (exp != null) { if (exp.Current.ExpandCollapseState == ExpandCollapseState.Expanded) exp.Collapse(); else exp.Expand(); return Ok("Abri/fechei " + alvo + "."); }
          return Erro("sem_padrao", "O elemento " + alvo + " não tem ação de clique por acessibilidade.");
        }
        case "preencher": {
          var val = Padrao<ValuePattern>(el, ValuePattern.Pattern);
          if (val != null && !val.Current.IsReadOnly) { val.SetValue(texto ?? ""); return Ok("Preenchi " + alvo + "."); }
          try { el.SetFocus(); } catch { }
          return Erro("sem_padrao", "O elemento " + alvo + " não aceita texto direto; deixei o foco nele.");
        }
        case "alternar": {
          var tog = Padrao<TogglePattern>(el, TogglePattern.Pattern);
          if (tog == null) return Erro("sem_padrao", "O elemento " + alvo + " não é alternável.");
          tog.Toggle();
          return Ok("Alternei " + alvo + ": " + Estado(tog.Current.ToggleState) + ".");
        }
        case "expandir": {
          var exp = Padrao<ExpandCollapsePattern>(el, ExpandCollapsePattern.Pattern);
          if (exp == null) return Erro("sem_padrao", "O elemento " + alvo + " não expande nem recolhe.");
          bool aberto = exp.Current.ExpandCollapseState == ExpandCollapseState.Expanded;
          if (aberto) exp.Collapse(); else exp.Expand();
          return Ok((aberto ? "Recolhi " : "Expandi ") + alvo + ".");
        }
        case "focar":
          el.SetFocus();
          return Ok("Foquei " + alvo + ".");
        default:
          return Erro("comando_invalido", "Operação desconhecida: " + acao + ".");
      }
    } catch (ElementNotAvailableException) {
      return Erro("ref_obsoleta", "O elemento " + r + " não existe mais. Leia a janela de novo.");
    } catch (ElementNotEnabledException) {
      return Erro("falhou", "O elemento " + r + " está desabilitado.");
    } catch (Exception ex) {
      return Erro("falhou", "Não consegui acionar o elemento " + r + ": " + ex.Message);
    }
  }
}
`;

const CABECALHO_UIA = `
if (-not ('GoUia' -as [type])) {
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase
Add-Type -ReferencedAssemblies UIAutomationClient, UIAutomationTypes, WindowsBase -TypeDefinition @'
${CODIGO_UIA}
'@
}
`;

const SCRIPTS_PS = {
  frente: `${CABECALHO_PS}\n$r = Linha ([GoW]::Frente())\nif ($r -eq $null) { '{}' } else { ConvertTo-Json -InputObject $r -Compress }`,
  ponto: (x, y) => `${CABECALHO_PS}\n$l = [GoW]::Todas($false, ${x}, ${y}, $true)\nif ($l.Count -eq 0) { '{}' } else { ConvertTo-Json -InputObject (Linha $l[0]) -Compress }`,
  lista: `${CABECALHO_PS}\n$l = @([GoW]::Todas($true, 0, 0, $false) | ForEach-Object { Linha $_ })\nConvertTo-Json -InputObject @($l) -Compress`,
  abrir: `${CABECALHO_PS}\nStart-Process -FilePath $env:GO_APP\n'{}'`,
  focar: `${CABECALHO_PS}\n$alvo = $env:GO_APP\n$l = @([GoW]::Todas($true, 0, 0, $false) | ForEach-Object { Linha $_ } | Where-Object { $_.app -eq $alvo })\nif ($l.Count -eq 0) { '{"achou":false}' } else { $ok = [GoW]::Focar($l[0].hwnd); ConvertTo-Json -InputObject ([pscustomobject]@{ achou = $true; ok = $ok; pid = $l[0].pid }) -Compress }`,
  /** Lê a janela do app GO_APP (ou a em primeiro plano) pela UI Automation. */
  lerJanela: ({ profundidade, elementos, visitas } = LIMITES_DA_LEITURA) =>
    `${CABECALHO_PS}${CABECALHO_UIA}
$alvo = $env:GO_APP
$j = $null
if ($alvo) { $l = @([GoW]::Todas($true, 0, 0, $false) | ForEach-Object { Linha $_ } | Where-Object { $_.app -eq $alvo }); if ($l.Count -gt 0) { $j = $l[0] } } else { $j = Linha ([GoW]::Frente()) }
if ($j -eq $null) { '{"achou":false}' } else { '{"achou":true,"janela":' + (ConvertTo-Json -InputObject $j -Compress) + ',"elementos":' + [GoUia]::Ler($j.hwnd, ${profundidade}, ${elementos}, ${visitas}) + '}' }`,
  /** Age no elemento GO_REF da última leitura (cache da sessão). */
  acionar: `${CABECALHO_PS}${CABECALHO_UIA}\n[GoUia]::Acionar([int]$env:GO_REF, [string]$env:GO_ACAO, [string]$env:GO_TEXTO)`,
  /** Tela bloqueada ou área de trabalho segura (checagem barata, na sessão). */
  telaBloqueada: `${CABECALHO_PS}\nif ([GoW]::Bloqueada()) { 'true' } else { 'false' }`,
};

/** Janela de host da loja sem o app resolvido: nome que não libera os outros apps da loja. */
function nomeSeguro(janela) {
  if (!janela || typeof janela !== "object" || String(janela.app ?? "").toLowerCase() !== "applicationframehost") return janela;
  return { ...janela, app: `applicationframehost:${String(janela.titulo ?? "").trim().toLowerCase()}` };
}

/**
 * @param {{
 *   executarPowerShell: ((script: string, env?: object) => Promise<string>) & { sessao?: ReturnType<typeof criarSessaoDePowerShell> },
 *   sessaoDePowerShell?: ReturnType<typeof criarSessaoDePowerShell> | null,
 *   registrar?: (t: string) => void, esperar?: (ms: number) => Promise<void>, nomesDoApp?: string[],
 * }} d  sem sessão (nem `executarPowerShell.sessao`), lerJanela/acionar respondem `nao_suportado`.
 * @returns {import("./sistemaDoComputador").SistemaDoComputador}
 */
function criarSistemaWindows(d) {
  const { executarPowerShell, registrar = () => {}, esperar = (ms) => new Promise((r) => setTimeout(r, ms)), nomesDoApp = [] } = d;
  const sessao = d.sessaoDePowerShell !== undefined ? d.sessaoDePowerShell : (executarPowerShell?.sessao ?? null);

  /** Sessão persistente primeiro; se o processo dela falhar, um PowerShell novo. */
  async function rodar(script, env) {
    if (sessao) {
      try {
        return await sessao.executar(script, env ?? {});
      } catch (erro) {
        if (erro instanceof ErroDoScript) throw erro;
        registrar(`PowerShell persistente indisponível, usando um novo: ${erro?.message ?? erro}`);
      }
    }
    return executarPowerShell(script, env);
  }

  /** Só na sessão (o cache dos elementos fica nela); devolve o JSON da saída. */
  async function naSessao(script, env, mensagemDeFalha) {
    if (!sessao) throw new ErroDoComputador("nao_suportado", "A leitura da janela por acessibilidade não está disponível nesta instalação.");
    let saida;
    try {
      saida = await sessao.executar(script, env);
    } catch (erro) {
      registrar(`UI Automation falhou: ${erro?.message ?? erro}`);
      throw new ErroDoComputador("falhou", mensagemDeFalha);
    }
    try {
      return JSON.parse(String(saida).trim() || "{}");
    } catch {
      throw new ErroDoComputador("falhou", mensagemDeFalha);
    }
  }

  async function consultar(script, env) {
    let saida;
    try {
      saida = await rodar(script, env);
    } catch (erro) {
      registrar(`PowerShell falhou: ${erro?.message ?? erro}`);
      throw new ErroDoComputador("falhou", "Não consegui consultar as janelas do Windows.");
    }
    try {
      return JSON.parse(String(saida).trim() || "{}");
    } catch {
      throw new ErroDoComputador("falhou", "Resposta inesperada ao consultar as janelas.");
    }
  }

  const listarJanelas = async () => {
    const r = await consultar(SCRIPTS_PS.lista);
    return Array.isArray(r) ? r.map(nomeSeguro) : [];
  };

  return {
    disponivel: true,
    nome: "windows",
    atalhoDeParada: "Control+Alt+Escape",
    textoDoAtalho: "Ctrl+Alt+Esc",
    appEmPrimeiroPlano: async () => nomeSeguro((await consultar(SCRIPTS_PS.frente)) ?? {}),
    listarJanelas,
    appNoPonto: async (fx, fy) => nomeSeguro((await consultar(SCRIPTS_PS.ponto(Math.round(fx), Math.round(fy)))) ?? {}),
    /** Só pela sessão persistente (barata); sem ela ou se a checagem falhar, não bloqueia. */
    async telaBloqueada() {
      if (!sessao) return false;
      try {
        return String(await sessao.executar(SCRIPTS_PS.telaBloqueada, {})).trim() === "true";
      } catch (erro) {
        registrar(`Checagem de tela bloqueada falhou: ${erro?.message ?? erro}`);
        return false;
      }
    },
    async focarApp(app) {
      const r = await consultar(SCRIPTS_PS.focar, { GO_APP: app });
      if (!r.achou) throw new ErroDoComputador("nao_encontrado", `Não achei nenhuma janela aberta do app "${app}".`);
      return { pid: r.pid, ok: Boolean(r.ok) };
    },
    async abrirApp(app) {
      const ehDoApp = (nome) => nomesDoApp.some((n) => String(n).toLowerCase() === nome);
      const antes = new Set((await listarJanelas()).map((j) => j.hwnd));
      try {
        await consultar(SCRIPTS_PS.abrir, { GO_APP: app });
      } catch {
        throw new ErroDoComputador("nao_encontrado", `Não consegui abrir o app "${app}".`);
      }
      const prazo = Date.now() + TEMPO_PARA_ABRIR_APP_MS;
      let janela = null;
      for (;;) {
        const atuais = await listarJanelas();
        janela = atuais.find((j) => !antes.has(j.hwnd) && j.app === app) ?? atuais.find((j) => !antes.has(j.hwnd) && !ehDoApp(j.app)) ?? atuais.find((j) => j.app === app) ?? null;
        if (janela || Date.now() >= prazo) break;
        await esperar(400);
      }
      if (!janela) throw new ErroDoComputador("nao_encontrado", `O app "${app}" não abriu nenhuma janela.`);
      return janela;
    },
    async lerJanela({ app } = {}) {
      const r = await naSessao(SCRIPTS_PS.lerJanela(), { GO_APP: app ?? "" }, "Não consegui ler a janela pela acessibilidade.");
      if (!r.achou) {
        throw new ErroDoComputador("nao_encontrado", app ? `Não achei nenhuma janela aberta do app "${app}".` : "Não há janela em primeiro plano.");
      }
      return { janela: nomeSeguro(r.janela ?? {}), elementos: Array.isArray(r.elementos) ? r.elementos : [] };
    },
    async acionar({ ref, acao, texto }) {
      const r = await naSessao(SCRIPTS_PS.acionar, { GO_REF: String(ref), GO_ACAO: acao, GO_TEXTO: texto ?? "" }, "Não consegui acionar o elemento.");
      if (!r.ok) throw new ErroDoComputador(String(r.motivo ?? "falhou"), String(r.mensagem ?? "Não consegui acionar o elemento."));
      return { ok: true, descricao: String(r.descricao ?? "") };
    },
    verificarPermissoes: async () => ({ ok: true, faltando: [] }),
    encerrar: () => sessao?.encerrar(),
  };
}

/**
 * Executor real de PowerShell (Windows), com tempo limite. Leva junto
 * (`.sessao`) um PowerShell persistente, aberto só no primeiro uso.
 */
function criarExecutorDePowerShell(execFile, { spawn = require("node:child_process").spawn, registrar } = {}) {
  const executar = (script, env = {}) =>
    new Promise((resolver, rejeitar) => {
      execFile(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
        { timeout: TEMPO_DO_POWERSHELL_MS, windowsHide: true, maxBuffer: 4 * 1024 * 1024, encoding: "utf8", env: { ...process.env, ...env } },
        (erro, saida) => (erro ? rejeitar(erro) : resolver(saida)),
      );
    });
  executar.sessao = criarSessaoDePowerShell({ iniciar: () => iniciarPowerShellPersistente(spawn), registrar });
  return executar;
}

module.exports = { criarSistemaWindows, criarExecutorDePowerShell, SCRIPTS_PS, CODIGO_UIA, CABECALHO_PS, LIMITES_DA_LEITURA };
