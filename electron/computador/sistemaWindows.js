"use strict";

const { ErroDoComputador } = require("./erroDoComputador");

// Implementação Windows do SistemaDoComputador (ver sistemaDoComputador.js):
// janelas por PowerShell (user32). Leitura por acessibilidade (UI Automation)
// ainda não: lerJanela/acionar lançam `nao_suportado`.

const TEMPO_DO_POWERSHELL_MS = 15_000;
const TEMPO_PARA_ABRIR_APP_MS = 10_000;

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

/**
 * @param {{ executarPowerShell: (script: string, env?: object) => Promise<string>, registrar?: (t: string) => void, esperar?: (ms: number) => Promise<void>, nomesDoApp?: string[] }} d
 * @returns {import("./sistemaDoComputador").SistemaDoComputador}
 */
function criarSistemaWindows(d) {
  const { executarPowerShell, registrar = () => {}, esperar = (ms) => new Promise((r) => setTimeout(r, ms)), nomesDoApp = [] } = d;

  async function consultar(script, env) {
    let saida;
    try {
      saida = await executarPowerShell(script, env);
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
    return Array.isArray(r) ? r : [];
  };

  return {
    disponivel: true,
    nome: "windows",
    atalhoDeParada: "Control+Alt+Escape",
    textoDoAtalho: "Ctrl+Alt+Esc",
    appEmPrimeiroPlano: async () => (await consultar(SCRIPTS_PS.frente)) ?? {},
    listarJanelas,
    appNoPonto: async (fx, fy) => (await consultar(SCRIPTS_PS.ponto(Math.round(fx), Math.round(fy)))) ?? {},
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
    async lerJanela() {
      throw new ErroDoComputador("nao_suportado", "A leitura da janela por acessibilidade ainda não está disponível no Windows.");
    },
    async acionar() {
      throw new ErroDoComputador("nao_suportado", "Acionar elementos por acessibilidade ainda não está disponível no Windows.");
    },
    verificarPermissoes: async () => ({ ok: true, faltando: [] }),
  };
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

module.exports = { criarSistemaWindows, criarExecutorDePowerShell, SCRIPTS_PS };
