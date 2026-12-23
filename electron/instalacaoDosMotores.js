"use strict";

// Instala e conecta, de dentro do app, as duas IAs do Modo Simples: o Claude
// (Claude Code) e o ChatGPT (Codex). Sem pedir administrador e sem terminal:
//   - instalação pelos instaladores OFICIAIS, que gravam na pasta do usuário:
//       Claude Code: https://code.claude.com/docs/en/setup
//         Windows: irm https://claude.ai/install.ps1 | iex
//         Mac/Linux: curl -fsSL https://claude.ai/install.sh | bash
//         binário: %USERPROFILE%\.local\bin\claude.exe | ~/.local/bin/claude
//       Codex: https://developers.openai.com/codex/cli (install.ps1/install.sh em chatgpt.com/codex)
//         Windows: irm https://chatgpt.com/codex/install.ps1 | iex
//         Mac/Linux: curl -fsSL https://chatgpt.com/codex/install.sh | sh
//         binário: %LOCALAPPDATA%\Programs\OpenAI\Codex\bin\codex.exe | ~/.local/bin/codex
//       (CODEX_NON_INTERACTIVE=1 evita as perguntas do instalador do Codex)
//   - login como processo filho: `claude auth login --claudeai` e `codex login`
//     (os dois abrem o navegador sozinhos); no fim, o status confirma.
// O Git for Windows é opcional para o Claude Code nativo (sem ele, o Claude usa
// o PowerShell): o app não o exige nem o instala.
//
// Tudo o que toca o sistema (processos, disco, ambiente) é injetado, para os
// testes rodarem sem instalar nada nem entrar em conta nenhuma.

const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const MOTORES = Object.freeze({
  claude: Object.freeze({
    nome: "Claude",
    executavel: "claude",
    instaladorWindows: "https://claude.ai/install.ps1",
    instaladorUnix: "https://claude.ai/install.sh",
    interpretadorUnix: "bash",
    argumentosDeLogin: ["auth", "login", "--claudeai"],
    argumentosDeStatus: ["auth", "status", "--json"],
    ambienteDoInstalador: {},
  }),
  codex: Object.freeze({
    nome: "ChatGPT",
    executavel: "codex",
    instaladorWindows: "https://chatgpt.com/codex/install.ps1",
    instaladorUnix: "https://chatgpt.com/codex/install.sh",
    interpretadorUnix: "sh",
    argumentosDeLogin: ["login"],
    argumentosDeStatus: ["login", "status"],
    ambienteDoInstalador: { CODEX_NON_INTERACTIVE: "1" },
  }),
});

const LIMITE_DA_INSTALACAO_MS = 10 * 60_000;
const LIMITE_DO_LOGIN_MS = 10 * 60_000;
const LIMITE_DO_COMANDO_CURTO_MS = 20_000;

class ErroDoMotor extends Error {
  // codigo: "motor-desconhecido" | "nao-instalado" | "falha-ao-instalar" | "falha-no-login"
  //       | "sem-assinatura" | "cancelado" | "tempo-esgotado" | "ocupado"
  constructor(codigo, mensagem) {
    super(mensagem);
    this.name = "ErroDoMotor";
    this.codigo = codigo;
  }
}

function dadosDoMotor(motor) {
  const dados = Object.prototype.hasOwnProperty.call(MOTORES, motor) ? MOTORES[motor] : null;
  if (!dados) throw new ErroDoMotor("motor-desconhecido", `IA desconhecida: ${String(motor)}.`);
  return dados;
}

// O comando do instalador oficial para o sistema. No Windows, o PowerShell do
// sistema (o -ExecutionPolicy Bypass vale só para este processo).
function comandoDeInstalacao(motor, plataforma = process.platform, ambiente = process.env) {
  const dados = dadosDoMotor(motor);
  if (plataforma === "win32") {
    const raiz = ambiente.SystemRoot || ambiente.SYSTEMROOT || "C:\\Windows";
    return {
      comando: path.win32.join(raiz, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
      argumentos: [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        `irm ${dados.instaladorWindows} | iex`,
      ],
      ambienteExtra: { ...dados.ambienteDoInstalador },
    };
  }
  return {
    comando: "/bin/bash",
    argumentos: ["-c", `curl -fsSL ${dados.instaladorUnix} | ${dados.interpretadorUnix}`],
    ambienteExtra: { ...dados.ambienteDoInstalador },
  };
}

// Onde cada instalador oficial deixa o executável (e onde o app já procurava).
function candidatosDoMotor(motor, ambiente = process.env, plataforma = process.platform) {
  const dados = dadosDoMotor(motor);
  const pessoal = ambiente.USERPROFILE || ambiente.HOME || "";
  const candidatos = [];
  if (plataforma === "win32") {
    const junta = path.win32.join;
    if (motor === "claude") {
      if (pessoal) candidatos.push(junta(pessoal, ".local", "bin", "claude.exe"));
      if (ambiente.LOCALAPPDATA) candidatos.push(junta(ambiente.LOCALAPPDATA, "Programs", "claude", "claude.exe"));
      if (ambiente.APPDATA) {
        candidatos.push(junta(ambiente.APPDATA, "npm", "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe"));
      }
    } else {
      if (ambiente.CODEX_INSTALL_DIR) candidatos.push(junta(ambiente.CODEX_INSTALL_DIR, "codex.exe"));
      if (ambiente.LOCALAPPDATA) candidatos.push(junta(ambiente.LOCALAPPDATA, "Programs", "OpenAI", "Codex", "bin", "codex.exe"));
      if (ambiente.APPDATA) candidatos.push(junta(ambiente.APPDATA, "npm", "codex.cmd"));
    }
    return candidatos;
  }
  const junta = path.posix.join;
  if (motor === "codex" && ambiente.CODEX_INSTALL_DIR) candidatos.push(junta(ambiente.CODEX_INSTALL_DIR, "codex"));
  if (pessoal) candidatos.push(junta(pessoal, ".local", "bin", dados.executavel));
  candidatos.push(junta("/opt/homebrew/bin", dados.executavel), junta("/usr/local/bin", dados.executavel));
  return candidatos;
}

// O caminho do executável: o gravado (se ainda existe), os lugares dos
// instaladores e, por último, o PATH (procurarNoPath injetado pelo main).
function detectarMotor(motor, dependencias = {}) {
  const { ambiente = process.env, plataforma = process.platform, existe = existeArquivo, procurarNoPath, gravado } =
    dependencias;
  if (typeof gravado === "string" && gravado.trim() !== "" && existe(gravado.trim())) return gravado.trim();
  for (const candidato of candidatosDoMotor(motor, ambiente, plataforma)) {
    if (existe(candidato)) return candidato;
  }
  if (typeof procurarNoPath === "function") {
    try {
      return procurarNoPath(dadosDoMotor(motor).executavel) || null;
    } catch {
      return null;
    }
  }
  return null;
}

function existeArquivo(caminho) {
  try {
    return fs.statSync(caminho).isFile();
  } catch {
    return false;
  }
}

// Um .cmd/.bat (instalação antiga pelo npm) só roda pelo cmd.exe.
function alvoDoProcesso(comando, argumentos, plataforma = process.platform, ambiente = process.env) {
  if (plataforma === "win32" && /\.(cmd|bat)$/i.test(comando)) {
    const aspas = (parte) => `"${String(parte).replace(/"/g, '""')}"`;
    return {
      comando: ambiente.ComSpec || ambiente.COMSPEC || "cmd.exe",
      argumentos: ["/d", "/s", "/c", `"${[comando, ...argumentos].map(aspas).join(" ")}"`],
      verbatim: true,
    };
  }
  return { comando, argumentos: [...argumentos], verbatim: false };
}

function iniciarProcessoPadrao(comando, argumentos, opcoes) {
  return spawn(comando, argumentos, {
    env: opcoes.ambiente,
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
    windowsVerbatimArguments: opcoes.verbatim === true,
  });
}

function encerrarArvorePadrao(filho, plataforma = process.platform) {
  if (!filho) return;
  try {
    if (plataforma === "win32" && filho.pid) {
      spawn("taskkill", ["/PID", String(filho.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on(
        "error",
        () => {},
      );
    } else {
      filho.kill("SIGTERM");
    }
  } catch {
    /* já terminou */
  }
}

// Roda um processo até o fim. Nunca rejeita: devolve o que aconteceu.
// `controle.cancelar()` (preenchido aqui) encerra o processo e marca cancelado.
function executar(comando, argumentos, opcoes = {}) {
  const {
    ambiente = process.env,
    plataforma = process.platform,
    limiteMs = LIMITE_DO_COMANDO_CURTO_MS,
    aoLinha,
    controle,
    iniciarProcesso = iniciarProcessoPadrao,
    encerrarArvore = encerrarArvorePadrao,
  } = opcoes;
  return new Promise((resolver) => {
    const alvo = alvoDoProcesso(comando, argumentos, plataforma, ambiente);
    let saida = "";
    let erro = "";
    let terminou = false;
    let cancelado = false;
    let tempoEsgotado = false;
    let filho;
    const concluir = (resultado) => {
      if (terminou) return;
      terminou = true;
      clearTimeout(timer);
      if (controle) controle.cancelar = () => {};
      resolver({ saida, erro, cancelado, tempoEsgotado, falhaAoIniciar: null, codigo: null, ...resultado });
    };
    const timer = setTimeout(() => {
      tempoEsgotado = true;
      encerrarArvore(filho, plataforma);
      concluir({});
    }, limiteMs);
    try {
      filho = iniciarProcesso(alvo.comando, alvo.argumentos, { ambiente, verbatim: alvo.verbatim });
    } catch (falha) {
      concluir({ falhaAoIniciar: (falha && falha.message) || String(falha) });
      return;
    }
    if (controle) {
      controle.cancelar = () => {
        cancelado = true;
        encerrarArvore(filho, plataforma);
        concluir({});
      };
    }
    let resto = "";
    const lerLinhas = (pedaco, destino) => {
      const texto = String(pedaco);
      if (destino === "saida") saida += texto;
      else erro += texto;
      if (typeof aoLinha !== "function") return;
      resto += texto;
      const linhas = resto.split(/\r?\n|\r/);
      resto = linhas.pop() || "";
      for (const linha of linhas) if (linha.trim() !== "") aoLinha(linha.trim());
    };
    if (filho.stdout) filho.stdout.on("data", (pedaco) => lerLinhas(pedaco, "saida"));
    if (filho.stderr) filho.stderr.on("data", (pedaco) => lerLinhas(pedaco, "erro"));
    filho.once("error", (falha) => concluir({ falhaAoIniciar: (falha && falha.message) || String(falha) }));
    filho.once("close", (codigo) => {
      if (typeof aoLinha === "function" && resto.trim() !== "") aoLinha(resto.trim());
      concluir({ codigo: typeof codigo === "number" ? codigo : null });
    });
  });
}

function ultimasLinhas(texto, quantidade = 3) {
  return String(texto || "")
    .split(/\r?\n/)
    .map((linha) => linha.trim())
    .filter(Boolean)
    .slice(-quantidade)
    .join(" ");
}

// Traduz uma linha do instalador numa etapa para a tela (sem jargão).
function etapaDaLinha(linha) {
  const porcento = /(\d{1,3}(?:[.,]\d+)?)\s?%/.exec(linha);
  const porcentagem = porcento ? Math.max(0, Math.min(100, Math.round(Number(porcento[1].replace(",", "."))))) : undefined;
  let etapa = null;
  if (/download|baixando/i.test(linha)) etapa = "Baixando…";
  else if (/success|installed|conclu|complete/i.test(linha)) etapa = "Finalizando…";
  else if (/install|verif|checksum|setting up|extract/i.test(linha)) etapa = "Instalando…";
  if (etapa === null && porcentagem === undefined) return null;
  return porcentagem === undefined ? { etapa: etapa || "Instalando…" } : { etapa: etapa || "Baixando…", porcentagem };
}

function versaoDaSaida(texto) {
  const achada = /\d+\.\d+\.\d+[\w.-]*/.exec(String(texto || ""));
  return achada ? achada[0] : undefined;
}

// Uma fachada com estado mínimo (o login em andamento, para poder cancelar).
function criarMotoresDoComputador(dependencias = {}) {
  const base = {
    ambiente: dependencias.ambiente || process.env,
    plataforma: dependencias.plataforma || process.platform,
    existe: dependencias.existe || existeArquivo,
    procurarNoPath: dependencias.procurarNoPath,
    iniciarProcesso: dependencias.iniciarProcesso || iniciarProcessoPadrao,
    encerrarArvore: dependencias.encerrarArvore || encerrarArvorePadrao,
    caminhoGravado: dependencias.caminhoGravado || (() => null),
  };
  const limites = {
    instalacao: dependencias.limiteDaInstalacaoMs || LIMITE_DA_INSTALACAO_MS,
    login: dependencias.limiteDoLoginMs || LIMITE_DO_LOGIN_MS,
    curto: dependencias.limiteDoComandoCurtoMs || LIMITE_DO_COMANDO_CURTO_MS,
  };
  const instalando = new Map();
  const entrando = new Map();

  const rodar = (comando, argumentos, extras = {}) =>
    executar(comando, argumentos, {
      ambiente: base.ambiente,
      plataforma: base.plataforma,
      iniciarProcesso: base.iniciarProcesso,
      encerrarArvore: base.encerrarArvore,
      limiteMs: limites.curto,
      ...extras,
    });

  const caminhoDe = (motor) =>
    detectarMotor(motor, {
      ambiente: base.ambiente,
      plataforma: base.plataforma,
      existe: base.existe,
      procurarNoPath: base.procurarNoPath,
      gravado: base.caminhoGravado(motor),
    });

  // true/false quando dá para saber; null quando o status não respondeu.
  // Para o Claude, `semAssinatura` indica login que não é por assinatura.
  async function lerLogin(motor, caminho) {
    const dados = dadosDoMotor(motor);
    const r = await rodar(caminho, dados.argumentosDeStatus);
    if (r.falhaAoIniciar !== null || r.tempoEsgotado) return { logado: null, semAssinatura: false };
    if (motor === "claude") {
      try {
        const lido = JSON.parse(r.saida);
        if (lido && typeof lido === "object" && typeof lido.loggedIn === "boolean") {
          const metodo = typeof lido.authMethod === "string" ? lido.authMethod : null;
          const plano = typeof lido.subscriptionType === "string" ? lido.subscriptionType.toLowerCase() : null;
          const semAssinatura = lido.loggedIn && ((metodo !== null && metodo !== "claude.ai") || plano === "free");
          return { logado: lido.loggedIn, semAssinatura };
        }
      } catch {
        /* sem JSON: vale o código de saída */
      }
      return { logado: r.codigo === 0 ? true : null, semAssinatura: false };
    }
    if (r.codigo === 0) return { logado: true, semAssinatura: false };
    return { logado: /not logged in/i.test(`${r.saida}\n${r.erro}`) ? false : null, semAssinatura: false };
  }

  async function situacao(motor) {
    const caminho = caminhoDe(motor);
    if (!caminho) return { instalado: false, logado: null };
    const [versao, login] = await Promise.all([
      rodar(caminho, ["--version"]).then((r) => (r.codigo === 0 ? versaoDaSaida(r.saida) : undefined)),
      lerLogin(motor, caminho),
    ]);
    return { instalado: true, logado: login.logado, caminho, ...(versao ? { versao } : {}) };
  }

  async function instalar(motor, aoProgredir = () => {}) {
    const dados = dadosDoMotor(motor);
    if (instalando.has(motor)) return instalando.get(motor);
    const tarefa = (async () => {
      const avisar = (progresso) => {
        try {
          aoProgredir(progresso);
        } catch {
          /* a tela pode ter fechado */
        }
      };
      avisar({ etapa: "Preparando…" });
      const { comando, argumentos, ambienteExtra } = comandoDeInstalacao(motor, base.plataforma, base.ambiente);
      const r = await rodar(comando, argumentos, {
        ambiente: { ...base.ambiente, ...ambienteExtra },
        limiteMs: limites.instalacao,
        aoLinha: (linha) => {
          const etapa = etapaDaLinha(linha);
          if (etapa) avisar(etapa);
        },
      });
      if (r.falhaAoIniciar !== null) {
        throw new ErroDoMotor(
          "falha-ao-instalar",
          `Não deu para começar a instalação do ${dados.nome}: ${r.falhaAoIniciar}. Verifique se o computador está conectado à internet e tente de novo.`,
        );
      }
      if (r.tempoEsgotado) {
        throw new ErroDoMotor(
          "tempo-esgotado",
          `A instalação do ${dados.nome} demorou demais. Verifique a internet e tente de novo.`,
        );
      }
      if (r.codigo !== 0) {
        const detalhe = ultimasLinhas(r.erro) || ultimasLinhas(r.saida);
        throw new ErroDoMotor(
          "falha-ao-instalar",
          `Não deu para instalar o ${dados.nome}${detalhe ? ` (${detalhe})` : ""}. Verifique a internet e tente de novo.`,
        );
      }
      const caminho = caminhoDe(motor);
      if (!caminho) {
        throw new ErroDoMotor(
          "falha-ao-instalar",
          `A instalação do ${dados.nome} terminou, mas não o encontrei neste computador. Feche e abra o app e tente de novo.`,
        );
      }
      avisar({ etapa: "Pronto", porcentagem: 100 });
      return { caminho };
    })();
    instalando.set(motor, tarefa);
    try {
      return await tarefa;
    } finally {
      instalando.delete(motor);
    }
  }

  // Abre o navegador (o próprio programa o abre) e espera o login terminar.
  async function entrar(motor, aoEndereco = () => {}) {
    const dados = dadosDoMotor(motor);
    if (entrando.has(motor)) throw new ErroDoMotor("ocupado", `A entrada no ${dados.nome} já está aberta no navegador.`);
    const caminho = caminhoDe(motor);
    if (!caminho) {
      throw new ErroDoMotor("nao-instalado", `O ${dados.nome} ainda não está instalado. Instale antes de entrar.`);
    }
    const controle = { cancelar: () => {} };
    entrando.set(motor, controle);
    let avisouEndereco = false;
    try {
      const r = await rodar(caminho, dados.argumentosDeLogin, {
        limiteMs: limites.login,
        controle,
        aoLinha: (linha) => {
          const endereco = /https:\/\/\S+/.exec(linha);
          if (endereco && !avisouEndereco) {
            avisouEndereco = true;
            try {
              aoEndereco(endereco[0]);
            } catch {
              /* só um extra */
            }
          }
        },
      });
      const texto = `${r.saida}\n${r.erro}`;
      if (r.cancelado || (r.codigo !== 0 && /cancel/i.test(texto))) {
        throw new ErroDoMotor("cancelado", "Entrada cancelada. Clique em Entrar para tentar de novo.");
      }
      if (r.falhaAoIniciar !== null) {
        throw new ErroDoMotor("falha-no-login", `Não deu para abrir a entrada do ${dados.nome}: ${r.falhaAoIniciar}.`);
      }
      if (r.tempoEsgotado) {
        throw new ErroDoMotor(
          "tempo-esgotado",
          `A entrada no ${dados.nome} demorou demais e foi encerrada. Clique em Entrar para tentar de novo.`,
        );
      }
      if (r.codigo !== 0 && /subscription|assinatura|not (eligible|available)|plan/i.test(texto)) {
        throw new ErroDoMotor("sem-assinatura", mensagemSemAssinatura(motor));
      }
      if (r.codigo !== 0) {
        const detalhe = ultimasLinhas(r.erro) || ultimasLinhas(r.saida);
        throw new ErroDoMotor(
          "falha-no-login",
          `Não deu para entrar no ${dados.nome}${detalhe ? ` (${detalhe})` : ""}. Tente de novo.`,
        );
      }
      const login = await lerLogin(motor, caminho);
      if (login.semAssinatura) throw new ErroDoMotor("sem-assinatura", mensagemSemAssinatura(motor));
      if (login.logado === false) {
        throw new ErroDoMotor("falha-no-login", `A entrada no ${dados.nome} não foi concluída. Tente de novo.`);
      }
    } finally {
      entrando.delete(motor);
    }
  }

  function cancelarEntrada(motor) {
    const controle = entrando.get(motor);
    if (!controle) return false;
    controle.cancelar();
    return true;
  }

  return { situacao, instalar, entrar, cancelarEntrada, caminho: caminhoDe };
}

function mensagemSemAssinatura(motor) {
  return motor === "claude"
    ? "Essa conta do Claude não tem uma assinatura que sirva (Pro ou superior). Assine no site do Claude ou escolha o ChatGPT."
    : "Essa conta do ChatGPT não tem uma assinatura que sirva (Plus ou superior). Assine no site do ChatGPT ou escolha o Claude.";
}

module.exports = {
  MOTORES,
  ErroDoMotor,
  alvoDoProcesso,
  candidatosDoMotor,
  comandoDeInstalacao,
  criarMotoresDoComputador,
  detectarMotor,
  etapaDaLinha,
  executar,
};
