"use strict";

// Configuração local do app desktop, gravada em <userData>/config.json:
//   { pastaRaizDosProjetos, caminhoDoClaudeCode, caminhoDoCodex, caminhoDoCopilot,
//     caminhoDoAntigravity, historicoImportadoDe, porta, modoDoApp, motorPadrao }

// (pelo menos um dos quatro caminhos de motor de IA deve estar preenchido)
//
// O processo principal repassa estes valores ao servidor (PASTA_RAIZ_PROJETOS,
// CLAUDE_CODE_BIN, CODEX_BIN, COPILOT_BIN, ANTIGRAVITY_BIN e PORTA). As funções recebem o `fs`, o ambiente e o teste de
// existência por parâmetro, para serem testadas sem tocar no disco real.

const { t } = require("./textos");
const fs = require("node:fs");
const path = require("node:path");

const NOME_DO_ARQUIVO = "config.json";

function caminhoDaConfiguracao(pastaDoUsuario) {
  return path.join(pastaDoUsuario, NOME_DO_ARQUIVO);
}

function textoOuVazio(valor) {
  return typeof valor === "string" ? valor : "";
}

function portaValida(valor) {
  return Number.isInteger(valor) && valor > 0 && valor <= 65_535;
}

// Garante o formato esperado, mesmo com um arquivo editado à mão.
function normalizar(dados) {
  const origem = dados && typeof dados === "object" ? dados : {};
  return {
    pastaRaizDosProjetos: textoOuVazio(origem.pastaRaizDosProjetos).trim(),
    caminhoDoClaudeCode: textoOuVazio(origem.caminhoDoClaudeCode).trim(),
    caminhoDoCodex: textoOuVazio(origem.caminhoDoCodex).trim(),
    caminhoDoCopilot: textoOuVazio(origem.caminhoDoCopilot).trim(),
    // Um `caminhoDoGemini` antigo é de outro executável: é descartado, e a detecção procura o `agy` no PATH.
    caminhoDoAntigravity: textoOuVazio(origem.caminhoDoAntigravity).trim(),
    historicoImportadoDe:
      typeof origem.historicoImportadoDe === "string" && origem.historicoImportadoDe !== ""
        ? origem.historicoImportadoDe
        : null,
    porta: portaValida(origem.porta) ? origem.porta : null,
    // null: config.json de antes da escolha (o app segue como sempre foi, no Avançado).
    modoDoApp: MODOS_DO_APP.includes(origem.modoDoApp) ? origem.modoDoApp : null,
    // O motor escolhido na primeira abertura (o servidor o recebe como ORQUESTRADOR_MOTOR_PADRAO_INICIAL).
    // O `gemini` antigo (Gemini CLI, desligado) vira `antigravity`, como no servidor.
    motorPadrao: motorPadraoAceito(origem.motorPadrao === "gemini" ? "antigravity" : origem.motorPadrao),
  };
}

const MODOS_DO_APP = ["simples", "avancado"];
const MOTORES_PADRAO_ACEITOS = ["claude-code", "codex", "copilot", "antigravity"];

function motorPadraoAceito(valor) {
  return MOTORES_PADRAO_ACEITOS.includes(valor) ? valor : null;
}

// Devolve a configuração ou null quando ainda não existe (primeira abertura).
// Um arquivo ilegível gera um erro com o caminho, para o main decidir o que
// fazer (hoje: reabre a tela de primeira abertura).
function lerConfiguracaoLocal(pastaDoUsuario, sistemaDeArquivos = fs) {
  const arquivo = caminhoDaConfiguracao(pastaDoUsuario);
  let conteudo;
  try {
    conteudo = sistemaDeArquivos.readFileSync(arquivo, "utf8");
  } catch (erro) {
    if (erro && erro.code === "ENOENT") return null;
    throw new Error(t("config.ler", { arquivo, erro: erro.message || erro }));
  }
  try {
    return normalizar(JSON.parse(conteudo));
  } catch (erro) {
    throw new Error(t("config.corrompida", { arquivo, erro: erro.message || erro }));
  }
}

// Gravação atômica: escreve num arquivo temporário e renomeia por cima, para
// uma queda no meio não deixar um config.json pela metade.
function gravarConfiguracaoLocal(pastaDoUsuario, dados, sistemaDeArquivos = fs) {
  const arquivo = caminhoDaConfiguracao(pastaDoUsuario);
  const temporario = `${arquivo}.${process.pid}.tmp`;
  const normalizada = normalizar(dados);
  try {
    sistemaDeArquivos.mkdirSync(pastaDoUsuario, { recursive: true });
    sistemaDeArquivos.writeFileSync(temporario, JSON.stringify(normalizada, null, 2), "utf8");
    sistemaDeArquivos.renameSync(temporario, arquivo);
  } catch (erro) {
    try {
      sistemaDeArquivos.rmSync(temporario, { force: true });
    } catch {
      /* nada a limpar */
    }
    throw new Error(t("config.gravar", { arquivo, erro: erro.message || erro }));
  }
  return normalizada;
}

function pastaDoUsuarioDoSistema(ambiente) {
  return ambiente.USERPROFILE || ambiente.HOME || null;
}

// Onde o Claude Code costuma estar no Windows, em ordem de preferência.
// O `claude.cmd` do npm não serve: o servidor inicia o processo sem shell.
function candidatosDoClaudeCode(ambiente) {
  const candidatos = [];
  if (ambiente.CLAUDE_CODE_BIN) candidatos.push(ambiente.CLAUDE_CODE_BIN);
  if (ambiente.APPDATA) {
    candidatos.push(
      path.join(ambiente.APPDATA, "npm", "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe"),
    );
  }
  const pastaPessoal = pastaDoUsuarioDoSistema(ambiente);
  if (pastaPessoal) candidatos.push(path.join(pastaPessoal, ".local", "bin", "claude.exe"));
  if (ambiente.LOCALAPPDATA) {
    candidatos.push(path.join(ambiente.LOCALAPPDATA, "Programs", "claude", "claude.exe"));
  }
  return candidatos;
}

// Devolve o primeiro caminho que existe, ou null.
function detectarClaudeCode(ambiente, existe) {
  for (const candidato of candidatosDoClaudeCode(ambiente)) {
    if (existe(candidato)) return candidato;
  }
  return null;
}

// Motores de IA além do Claude Code: nome do campo, nome do executável e rótulo.
const MOTORES_OPCIONAIS = [
  { campo: "caminhoDoCodex", executavel: "codex", rotulo: "Codex" },
  { campo: "caminhoDoCopilot", executavel: "copilot", rotulo: "GitHub Copilot CLI" },
  { campo: "caminhoDoAntigravity", executavel: "agy", rotulo: "Antigravity CLI" },
];

// No Windows, acha `<nome>.exe|.cmd|.bat` nas pastas do PATH e em %APPDATA%\npm
// (onde o npm põe os atalhos .cmd). O servidor executa .cmd pelo cmd.exe, então
// o atalho serve. Fora do Windows devolve null (o main usa a busca do mac.js).
function detectarCliDoWindows(nome, ambiente, existe, plataforma = process.platform) {
  if (plataforma !== "win32") return null;
  const pastas = String(ambiente.PATH || ambiente.Path || "")
    .split(";")
    .map((pasta) => pasta.trim().replace(/^"|"$/g, ""))
    .filter(Boolean);
  if (ambiente.APPDATA) pastas.push(path.win32.join(ambiente.APPDATA, "npm"));
  for (const pasta of pastas) {
    for (const extensao of [".exe", ".cmd", ".bat"]) {
      const candidato = path.win32.join(pasta, nome + extensao);
      if (existe(candidato)) return candidato;
    }
  }
  return null;
}

// O caminho de um motor opcional na tela de configuração: o gravado; vazio (um config.json
// de antes do motor, ou o campo deixado em branco), o achado por `detectar`. É o que o
// servidor faz: sem CODEX_BIN/COPILOT_BIN/ANTIGRAVITY_BIN, ele procura o CLI no PATH.
function caminhoDoMotorNaTela(atual, campo, detectar) {
  const gravado = atual && typeof atual[campo] === "string" ? atual[campo].trim() : "";
  if (gravado) return gravado;
  try {
    return detectar() || "";
  } catch {
    return "";
  }
}

// %USERPROFILE%\projetos quando existe; senão, a própria pasta do usuário.
function sugerirPastaDosProjetos(ambiente, existe) {
  const pastaPessoal = pastaDoUsuarioDoSistema(ambiente);
  if (!pastaPessoal) return null;
  const projetos = path.join(pastaPessoal, "projetos");
  return existe(projetos) ? projetos : pastaPessoal;
}

// Lista de mensagens de erro (vazia quando está tudo certo).
function validarConfiguracao(dados, { ehPasta, ehArquivo }) {
  const erros = [];
  const configuracao = normalizar(dados);
  const { pastaRaizDosProjetos } = configuracao;
  if (!pastaRaizDosProjetos) {
    erros.push(t("config.pasta"));
  } else if (!path.isAbsolute(pastaRaizDosProjetos) || !ehPasta(pastaRaizDosProjetos)) {
    erros.push(t("config.inexistente", { pastaRaizDosProjetos }));
  }
  const motores = [
    { campo: "caminhoDoClaudeCode", rotulo: "O Claude Code" },
    ...MOTORES_OPCIONAIS.map(({ campo, rotulo }) => ({ campo, rotulo: `O ${rotulo}` })),
  ];
  if (!motores.some(({ campo }) => configuracao[campo])) {
    erros.push(t("config.motor"));
  }
  for (const { campo, rotulo } of motores) {
    const caminho = configuracao[campo];
    if (caminho && (!path.isAbsolute(caminho) || !ehArquivo(caminho))) {
      erros.push(t("config.motorAusente", { rotulo, caminho }));
    }
  }
  return erros;
}

// Porta do servidor, fixa por instalação: a tela guarda layout e zoom no
// localStorage, que é separado por origem (inclui a porta) — uma porta nova a
// cada abertura perderia tudo. Ordem:
//   1. PORTA no ambiente (validada), sem gravar;
//   2. a porta do config.json, se estiver livre;
//   3. uma porta livre sorteada ("nova" sem porta gravada; "trocada" quando a
//      gravada estava ocupada) — o main grava essa no config.json.
// `estaLivre(porta)` e `sortearPortaLivre()` são injetados (testes sem rede).
async function escolherPortaDaInstalacao({ portaDoAmbiente, portaGravada, estaLivre, sortearPortaLivre }) {
  if (portaDoAmbiente !== undefined && portaDoAmbiente !== null && portaDoAmbiente !== "") {
    const porta = Number(portaDoAmbiente);
    if (!portaValida(porta)) {
      throw new Error(t("config.porta", { portaDoAmbiente }));
    }
    return { porta, origem: "ambiente" };
  }
  if (portaValida(portaGravada)) {
    if (await estaLivre(portaGravada)) return { porta: portaGravada, origem: "gravada" };
    return { porta: await sortearPortaLivre(), origem: "trocada", anterior: portaGravada };
  }
  return { porta: await sortearPortaLivre(), origem: "nova" };
}

// Na primeira abertura com a pasta de dados nova, traz da pasta antiga o
// config.json e a pasta dados/ (orquestradores, conversas, notas). Só copia:
// a pasta antiga nunca é apagada nem alterada, e nada além desses dois itens
// (caches do Chromium, logs, localStorage) vem junto. O config.json é copiado
// por último: se a cópia falhar no meio, a próxima abertura tenta de novo, e
// o que já foi copiado de dados/ é mantido (não sobrescreve).
// Devolve null quando não há o que copiar, ou o resumo da cópia.
function copiarDaPastaAntiga({ pastaNova, pastaAntiga, sistemaDeArquivos = fs }) {
  if (path.resolve(pastaNova).toLowerCase() === path.resolve(pastaAntiga).toLowerCase()) return null;
  if (sistemaDeArquivos.existsSync(caminhoDaConfiguracao(pastaNova))) return null;
  const configuracaoAntiga = caminhoDaConfiguracao(pastaAntiga);
  if (!sistemaDeArquivos.existsSync(configuracaoAntiga)) return null;

  sistemaDeArquivos.mkdirSync(pastaNova, { recursive: true });
  const dadosAntigos = path.join(pastaAntiga, "dados");
  const copiouDados = sistemaDeArquivos.existsSync(dadosAntigos);
  if (copiouDados) {
    sistemaDeArquivos.cpSync(dadosAntigos, path.join(pastaNova, "dados"), {
      recursive: true,
      force: false,
      errorOnExist: false,
    });
  }
  sistemaDeArquivos.copyFileSync(configuracaoAntiga, caminhoDaConfiguracao(pastaNova));
  return { de: pastaAntiga, para: pastaNova, copiouDados };
}

module.exports = {
  caminhoDaConfiguracao,
  caminhoDoMotorNaTela,
  copiarDaPastaAntiga,
  escolherPortaDaInstalacao,
  portaValida,
  lerConfiguracaoLocal,
  gravarConfiguracaoLocal,
  detectarClaudeCode,
  detectarCliDoWindows,
  MOTORES_OPCIONAIS,
  sugerirPastaDosProjetos,
  validarConfiguracao,
};
