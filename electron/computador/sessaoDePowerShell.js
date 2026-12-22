"use strict";

// Um powershell.exe vivo para as consultas do controle do computador: abrir um
// PowerShell novo a cada consulta custa ~0,5-1 s; aqui o processo fica aberto e
// guarda estado entre pedidos (tipos já compilados, elementos da última leitura
// da janela). Protocolo de linhas JSON, só ASCII no stdin:
//   pedido   {"id":1,"script":"<base64 UTF-8>","env":{"GO_APP":"..."}}
//   resposta {"id":1,"ok":true,"saida":"..."} | {"id":1,"ok":false,"erro":"..."}
// Se o processo cair ou um pedido estourar o tempo, os pendentes falham e o
// próximo pedido abre outro processo. Fecha sozinho depois de um tempo ocioso.

const TEMPO_OCIOSO_MS = 5 * 60_000;
const TEMPO_DO_PEDIDO_MS = 20_000;

/** Laço do lado do PowerShell: lê um pedido por linha e responde uma linha. */
const LACO_PS = `
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding $false
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$ProgressPreference = 'SilentlyContinue'
while ($true) {
  $goLinha = [Console]::In.ReadLine()
  if ($goLinha -eq $null) { break }
  if ($goLinha.Trim() -eq '') { continue }
  $goId = $null
  try {
    $goPedido = ConvertFrom-Json $goLinha
    $goId = $goPedido.id
    if ($goPedido.env -ne $null) { foreach ($goVar in $goPedido.env.PSObject.Properties) { Set-Item -Path ('env:' + $goVar.Name) -Value ([string]$goVar.Value) } }
    $goCodigo = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($goPedido.script))
    $ErrorActionPreference = 'Stop'
    $goSaida = (. ([ScriptBlock]::Create($goCodigo)) | Out-String)
    $goResposta = @{ id = $goId; ok = $true; saida = $goSaida }
  } catch {
    $goResposta = @{ id = $goId; ok = $false; erro = [string]$_.Exception.Message }
  }
  $ErrorActionPreference = 'Continue'
  [Console]::Out.WriteLine((ConvertTo-Json -InputObject $goResposta -Compress))
  [Console]::Out.Flush()
}
`;

/** JSON só com ASCII (o resto vira \\uXXXX), para não depender da codificação do stdin. */
const jsonAscii = (valor) => JSON.stringify(valor).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

/** Erro do script (o PowerShell respondeu); os demais são do processo. */
class ErroDoScript extends Error {}

/**
 * @param {{
 *   iniciar: () => import("node:child_process").ChildProcess,
 *   registrar?: (t: string) => void,
 *   tempoOcioso?: number,
 *   tempoDoPedido?: number,
 * }} d
 */
function criarSessaoDePowerShell(d) {
  const { iniciar, registrar = () => {}, tempoOcioso = TEMPO_OCIOSO_MS, tempoDoPedido = TEMPO_DO_PEDIDO_MS } = d;
  let processo = null;
  let resto = "";
  let proximoId = 1;
  let temporizadorOcioso = null;
  const pendentes = new Map(); // id -> { resolver, rejeitar, temporizador }

  function falharPendentes(erro) {
    for (const p of pendentes.values()) {
      clearTimeout(p.temporizador);
      p.rejeitar(erro);
    }
    pendentes.clear();
  }

  function derrubar(motivo) {
    const atual = processo;
    processo = null;
    resto = "";
    if (atual) {
      try {
        atual.kill();
      } catch {
        /* já saiu */
      }
    }
    falharPendentes(new Error(motivo));
  }

  function aoReceber(pedaco) {
    resto += String(pedaco);
    let fim;
    while ((fim = resto.indexOf("\n")) >= 0) {
      const linha = resto.slice(0, fim).trim();
      resto = resto.slice(fim + 1);
      if (!linha) continue;
      let resposta;
      try {
        resposta = JSON.parse(linha);
      } catch {
        registrar(`PowerShell persistente: linha inesperada: ${linha.slice(0, 200)}`);
        continue;
      }
      const pendente = pendentes.get(resposta?.id);
      if (!pendente) continue;
      pendentes.delete(resposta.id);
      clearTimeout(pendente.temporizador);
      if (resposta.ok) pendente.resolver(String(resposta.saida ?? ""));
      else pendente.rejeitar(new ErroDoScript(String(resposta.erro ?? "Falha no script.")));
    }
    agendarOcioso();
  }

  function garantirProcesso() {
    if (processo) return processo;
    const novo = iniciar();
    processo = novo;
    novo.stdout.setEncoding?.("utf8");
    novo.stdout.on("data", (p) => processo === novo && aoReceber(p));
    novo.stderr?.on("data", (p) => {
      // "#< CLIXML" e os registros de progresso são ruído do powershell.exe com stderr redirecionado.
      const t = String(p).replace(/#< CLIXML|<Objs[\s\S]*?<\/Objs>/g, "").trim();
      if (t) registrar(`PowerShell persistente (stderr): ${t.slice(0, 300)}`);
    });
    novo.on("error", (erro) => {
      if (processo !== novo) return;
      registrar(`PowerShell persistente falhou: ${erro?.message ?? erro}`);
      derrubar("O PowerShell persistente falhou.");
    });
    novo.on("exit", () => {
      if (processo !== novo) return;
      processo = null;
      resto = "";
      falharPendentes(new Error("O PowerShell persistente fechou."));
    });
    novo.stdin.on?.("error", () => {});
    return novo;
  }

  function agendarOcioso() {
    if (temporizadorOcioso) clearTimeout(temporizadorOcioso);
    temporizadorOcioso = null;
    if (pendentes.size > 0 || !processo) return;
    temporizadorOcioso = setTimeout(() => {
      temporizadorOcioso = null;
      if (pendentes.size === 0 && processo) derrubar("ocioso");
    }, tempoOcioso);
    temporizadorOcioso.unref?.();
  }

  /**
   * Roda o script no processo vivo e devolve a saída (texto).
   * Rejeita com ErroDoScript se o script falhar; com Error comum se o processo falhar.
   */
  function executar(script, env = {}) {
    return new Promise((resolver, rejeitar) => {
      let proc;
      try {
        proc = garantirProcesso();
      } catch (erro) {
        rejeitar(new Error(`Não consegui abrir o PowerShell persistente: ${erro?.message ?? erro}`));
        return;
      }
      if (temporizadorOcioso) clearTimeout(temporizadorOcioso);
      temporizadorOcioso = null;
      const id = proximoId++;
      const temporizador = setTimeout(() => {
        if (!pendentes.has(id)) return;
        registrar("PowerShell persistente: pedido sem resposta; reiniciando.");
        derrubar("O PowerShell persistente não respondeu a tempo.");
      }, tempoDoPedido);
      pendentes.set(id, { resolver, rejeitar, temporizador });
      const linha = jsonAscii({ id, script: Buffer.from(script, "utf8").toString("base64"), env }) + "\n";
      try {
        proc.stdin.write(linha);
      } catch (erro) {
        derrubar(`Não consegui falar com o PowerShell persistente: ${erro?.message ?? erro}`);
      }
    });
  }

  function encerrar() {
    if (temporizadorOcioso) clearTimeout(temporizadorOcioso);
    temporizadorOcioso = null;
    if (processo) {
      try {
        processo.stdin.end?.();
      } catch {
        /* já saiu */
      }
    }
    derrubar("A sessão do PowerShell foi encerrada.");
  }

  return { executar, encerrar, ativa: () => processo !== null };
}

/** Abre o powershell.exe com o laço do protocolo (Windows). */
function iniciarPowerShellPersistente(spawn) {
  return spawn(
    "powershell.exe",
    ["-NoProfile", "-NoLogo", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", Buffer.from(LACO_PS, "utf16le").toString("base64")],
    { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] },
  );
}

module.exports = { criarSessaoDePowerShell, iniciarPowerShellPersistente, ErroDoScript, LACO_PS, jsonAscii, TEMPO_OCIOSO_MS };
