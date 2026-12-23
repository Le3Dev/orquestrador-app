"use strict";

// Processo principal do app desktop (Electron).
//
// O Orquestrador roda SÓ dentro do aplicativo: o servidor escuta em
// 127.0.0.1 numa porta fixa por instalação (gravada no config.json) e recusa
// qualquer requisição sem o cookie `orquestrador_acesso`, cuja chave só o app
// conhece.
//
// Pasta de dados única: %APPDATA%\Orquestrador de Agentes, no app instalado e
// fora dele. Na primeira abertura, se ela ainda não tem config.json e a pasta
// antiga do desenvolvimento (%APPDATA%\orquestrador-agentes-app) tem, o
// config.json e a pasta dados/ são COPIADOS (a antiga fica intacta).
//
// Fluxo:
//   1. Licença (só no app empacotado normal E com `exigirLicenca: true` no
//      electron/config.js; hoje false, fase de testes): sem uma válida (online
//      ou grace), abre a telinha de ativação (electron/ativacao.html).
//   2. Configuração local (<userData>/config.json): sem ela, abre a janela de
//      primeira abertura (electron/primeiraAbertura.html), que grava a pasta
//      raiz dos projetos, o caminho do Claude Code e, se marcado, importa o
//      histórico da versão antiga.
//   3. Sobe o servidor (dist/root.js) num utilityProcess, grava a saída em
//      <userData>/logs/servidor.log e o religa se cair (2 s, 4 s, 8 s… até
//      30 s; 5 quedas em 2 min → para e mostra o erro).
//   4. Grava o cookie de acesso, espera /api/saude responder e carrega
//      http://127.0.0.1:<PORTA> na janela.
//   5. Atualização automática (só no app empacotado normal; electron/
//      atualizacao.js): ~2 s depois que a janela principal aparece e a cada
//      4 h, procura versão nova nas Releases públicas do GitHub
//      (Le3Dev/orquestrador-app), baixa em segundo plano e avisa a tela
//      (canal "atualizacao:estado"). A tela pergunta se reinicia agora; se
//      não, a versão baixada é instalada quando o app fecha. Se ela não
//      chegou a ser instalada (app morto, PC desligado), entra na abertura
//      seguinte, antes da janela principal, com o aviso "Atualizando para a
//      versão X…" (electron/atualizacaoAoAbrir.js; só Windows). No Mac (electron/
//      atualizacaoDoMac.js) há dois modos: o build distribuído baixa o zip da
//      arquitetura da última release, confere sha512, assinatura e o requisito
//      designado (DR) do app em execução, e se troca ao reiniciar; o build de
//      desenvolvimento (com repositorioDoMac) se gera de novo a partir da pasta
//      do código (git fetch, npm ci, npm run dist:mac) e se troca do mesmo jeito.
//      Nos dois, reiniciar com orquestradores trabalhando pede confirmação ou
//      espera eles terminarem (situação "aguardando").
//   6. Ao fechar o app, derruba a árvore inteira do servidor (os claude.exe
//      dos agentes morrem junto).
//   7. Motor nativo de transcrição (electron/transcricaoNativa.js): Whisper no
//      onnxruntime-node num segundo utilityProcess, sob demanda; a tela recebe
//      uma porta ("transcricao:conectar") e o principal repassa as mensagens;
//      modelos baixados com net.fetch.
//   8. Bandeja do Windows (electron/bandeja.js): ícone com Abrir / Iniciar com o
//      Windows / Sair. Com Rotinas ativas, fechar a janela a esconde na bandeja
//      (o servidor segue rodando as rotinas); "Sair" encerra sempre. Aberto pelo
//      login ("--na-bandeja"), a janela nasce escondida. A tela informa as
//      rotinas ativas e as execuções aguardando aprovação ("rotinas:informar-
//      situacao"), que viram notificação do Windows; o clique nela pede à tela o
//      painel das rotinas ("rotinas:abrir-painel").
//   9. Notificação do fim do pedido (electron/notificacaoDoPedido.js), Mac e
//      Windows: a tela avisa ("notificacoes:fim-do-pedido") e o app mostra só
//      com a janela fora de foco; o clique pede o Orquestrador à tela
//      ("notificacoes:abrir-orquestrador").
//
// Janela principal: titleBarStyle 'hidden' SEM titleBarOverlay — no Windows a
// barra e os botões nativos somem ("otherwise no window controls will be
// shown", doc do BaseWindowOptions), mas a borda, a sombra, o redimensionamento
// e o encaixe nas bordas da tela continuam (ao contrário de frame:false). A
// tela desenha a própria barra (área de arraste) e os botões ─ ☐ ✕ (IPC
// janela:*, no fim da ilha da direita); o estado de maximizada chega por
// "janela:maximizada". Não há faixa de título: o arraste é o fundo das ilhas
// do topo (-webkit-app-region), e o canvas começa na borda da janela.
// Janelas de ativação e de configuração: pequenas e sem botão de fechar
// próprio, mantêm o titleBarOverlay (botões nativos na cor do tema).
//
// macOS (electron/mac.js, tudo atrás de process.platform === "darwin"): menu
// nativo (Cmd+C/V/Z/Q), PATH do shell de login (aberto pelo Finder ou pelo
// Dock), as 3 bolinhas nativas no lugar do overlay (na principal, flutuando no
// canto superior esquerdo, centradas com as ilhas do topo), o `claude` do PATH na primeira abertura e a
// atualização própria do Mac no lugar do electron-updater (sem assinatura da Apple ele não instala):
// pela release (build distribuído) ou pela pasta do código (build de desenvolvimento).

const {
  app,
  BrowserWindow,
  desktopCapturer,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  MessageChannelMain,
  // `net` do Node já é usado aqui (portas); o do Electron baixa os modelos.
  net: redeDoElectron,
  nativeImage,
  Notification,
  safeStorage,
  screen,
  session,
  shell,
  Tray,
  utilityProcess,
  WebContentsView,
} = require("electron");
const { capturarTela } = require("./capturaDeTela");
const { criarRespostaAoPedidoDeMidia, vemDaJanelaPrincipal } = require("./escutaDoModoInvisivel");
const { iniciarRastreioDoMouse } = require("./mouseDoModoInvisivel");
const { criarAtalhosDoModoInvisivel } = require("./atalhosDoModoInvisivel");
const { criarMaximizacao } = require("./maximizacao");
const { execFile, execFileSync, spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");

const { criarServicoDeAtualizacao, estadoInicial: estadoInicialDaAtualizacao } = require("./atualizacao");
const {
  NOME_DO_REGISTRO_DA_VERSAO_BAIXADA,
  TOKENS_DO_AVISO: TOKENS_DO_AVISO_DE_ATUALIZACAO,
  criarRegistroDaVersaoBaixada,
  tentarInstalarAoAbrir,
  urlDoAvisoDeAtualizacao,
} = require("./atualizacaoAoAbrir");
const {
  completarEstado: completarEstadoDaAtualizacao,
  contarOrquestradoresTrabalhando,
  criarEsperaDosOrquestradores,
  criarExecutorDeComandos,
  criarServicoDeAtualizacaoDoMac,
  criarServicoDeAtualizacaoDoMacPorRelease,
  ehRepositorioGit,
  iniciarTrocaDoApp,
  lerProcessosEmExecucao,
  lerPublicacaoDoMac,
  modoDaAtualizacaoDoMac,
  pastaDoAppPeloExecutavel,
  urlDasAtualizacoesDoMac,
} = require("./atualizacaoDoMac");
const config = require("./config");
const { definirIdioma, idiomaDoLocale, obterIdioma, t } = require("./textos");
const licenca = require("./licenca");
const {
  caminhoDoMotorNaTela,
  copiarDaPastaAntiga,
  detectarClaudeCode,
  detectarCliDoWindows,
  escolherPortaDaInstalacao,
  gravarConfiguracaoLocal,
  lerConfiguracaoLocal,
  sugerirPastaDosProjetos,
  validarConfiguracao,
} = require("./configuracaoLocal");
const { importarHistorico, localizarHistoricoAntigo } = require("./importacaoDoHistorico");
const { criarMotoresDoComputador } = require("./instalacaoDosMotores");
const { criarVistasDaPrevia } = require("./vistaDaPrevia");
const { criarNavegadorDoAgente } = require("./navegadorDoAgente");
const { criarControleDoComputador, criarExecutorDePowerShell } = require("./controleDoComputador");
const { criarArquivoDeEstado, criarBandeja } = require("./bandeja");
const { CANAL_FIM_DO_PEDIDO, criarNotificacaoDoPedido } = require("./notificacaoDoPedido");
const { baixarModelo, pastaDosModelos } = require("./modelosDaTranscricao");
const {
  ARGUMENTO_DA_TRANSCRICAO_NATIVA,
  binarioDoOnnxDisponivel,
  criarTranscricaoNativa,
} = require("./transcricaoNativa");
// Ajustes só do macOS; fora dele cada função devolve o comportamento de antes.
const mac = require("./mac");
const { criarTelaDeCarregamento } = require("./telaDeCarregamento");

// Cores do tema escuro (web/src/theme/index.css): fundo e texto claro.
// COR_BARRA é o token --barra-de-titulo. O overlay (só nas janelas de ativação
// e de configuração) usa essas cores e essa altura.
// O tema efetivo (claro/escuro) chega da tela ("tema:definir") e fica em tema.txt para a próxima abertura.
const { coresDoTema, interpretarTema } = require("./tema");
let temaEfetivo = "escuro";
const COR_BARRA = () => coresDoTema(temaEfetivo).barra;
const COR_SIMBOLOS = () => coresDoTema(temaEfetivo).simbolos;
const ALTURA_DA_BARRA_DE_TITULO = 36;

const NOME_DO_COOKIE = "orquestrador_acesso";

// ──────────────────────────────────────────────────────────────────────────
// Modo de execução (decidido antes do `ready`).
// ──────────────────────────────────────────────────────────────────────────
// Build de teste: gerado por `npm run dist:win:teste`, com "buildDeTeste": true
// no package.json empacotado.
function lerPacoteDoApp() {
  try {
    return require(path.join(app.getAppPath(), "package.json"));
  } catch {
    return null;
  }
}
function lerBuildDeTeste() {
  const pacote = lerPacoteDoApp();
  return Boolean(pacote) && pacote.buildDeTeste === true;
}
const BUILD_DE_TESTE = lerBuildDeTeste();

// Licença exigida só no app empacotado normal E quando o config.js manda
// (`exigirLicenca: true`). Hoje está true (ligado em 30/11/2026): o app
// instalado pede login. Mudar para false e publicar uma versão nova desliga
// a licença em todos os apps instalados (chega pela atualização automática).
// Em desenvolvimento e no build de teste ela é sempre pulada para os testes de
// ponta a ponta rodarem sem chave nem internet. RISCO: um build de teste abre
// sem licença — ele não pode ser distribuído a clientes (fica em
// dist_electron_teste, separado do normal).
const EXIGE_LICENCA = app.isPackaged && !BUILD_DE_TESTE && config.exigirLicenca === true;

// Atualização automática só no app instalado normal: em desenvolvimento não há
// app-update.yml, e o build de teste nunca deve trocar a si mesmo por uma
// versão publicada. No Mac o electron-updater fica desligado: sem assinatura
// da Apple ele não instala a versão nova.
const ATUALIZACAO_ATIVA = app.isPackaged && !BUILD_DE_TESTE && !mac.ehMac;
// No Mac, a atualização própria (electron/atualizacaoDoMac.js), só no app
// instalado normal, em um de dois modos (modoDaAtualizacaoDoMac):
//   "release": build distribuído (`npm run dist:mac:release`, sem
//     repositorioDoMac no package.json empacotado): baixa o zip da última
//     release do GitHub e confere sha512 e assinatura antes de trocar;
//   "git": build de desenvolvimento (`npm run dist:mac`, com repositorioDoMac
//     e a pasta ainda um repositório git): se gera de novo a partir dela.
// repositorioDoMac gravado com a pasta sumida: "indisponivel" como antes.
const MODO_DA_ATUALIZACAO_DO_MAC =
  app.isPackaged && !BUILD_DE_TESTE && mac.ehMac ? modoDaAtualizacaoDoMac(lerPacoteDoApp(), ehRepositorioGit) : null;
const PASTA_DO_CODIGO_DO_MAC = MODO_DA_ATUALIZACAO_DO_MAC && MODO_DA_ATUALIZACAO_DO_MAC.modo === "git" ? MODO_DA_ATUALIZACAO_DO_MAC.pastaDoCodigo : null;
const ATUALIZACAO_DO_MAC_ATIVA = Boolean(MODO_DA_ATUALIZACAO_DO_MAC);

// Pasta do usuário trocável só fora do app instalado normal (testes isolados).
// No instalado, ignorar evita que uma variável de ambiente esquecida desvie os
// dados e a licença para outra pasta.
const PODE_TROCAR_PASTA_DO_USUARIO = !app.isPackaged || BUILD_DE_TESTE;
const PASTA_DO_USUARIO_TROCADA = PODE_TROCAR_PASTA_DO_USUARIO && Boolean(process.env.ORQUESTRADOR_PASTA_DO_USUARIO);
// Antes da trava de instância única (ela é por pasta do usuário). Sem isso, o
// app instalado usaria "Orquestrador de Agentes" e o `electron .` usaria o
// nome do package.json — duas pastas, dois históricos.
const NOME_DA_PASTA_DE_DADOS = "Orquestrador de Agentes";
const NOME_DA_PASTA_ANTIGA = "orquestrador-agentes-app";
if (PASTA_DO_USUARIO_TROCADA) {
  app.setPath("userData", path.resolve(process.env.ORQUESTRADOR_PASTA_DO_USUARIO));
} else {
  app.setPath("userData", path.join(app.getPath("appData"), NOME_DA_PASTA_DE_DADOS));
}

// Desenvolvimento (`npm run desktop:dev`): a tela vem do Vite, que repassa /api
// ao servidor. Nunca aceito no app empacotado (não carregaria a tela de fora).
const URL_DA_TELA_DE_DESENVOLVIMENTO = !app.isPackaged ? process.env.ORQUESTRADOR_URL_DA_TELA || null : null;

// Cópia de teste: instância de desenvolvimento identificável. Com
// ORQUESTRADOR_COPIA_DE_TESTE=<nome> fora do app empacotado, o título das
// janelas vira "Cópia de teste: <nome>" e o preload expõe o nome
// (window.electron.copiaDeTeste). No app instalado é sempre null.
const NOME_DA_COPIA_DE_TESTE = app.isPackaged
  ? null
  : String(process.env.ORQUESTRADOR_COPIA_DE_TESTE || "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 60) || null;
const TITULO_DA_COPIA_DE_TESTE = NOME_DA_COPIA_DE_TESTE ? `Cópia de teste: ${NOME_DA_COPIA_DE_TESTE}` : null;
const ARGUMENTOS_DA_COPIA_DE_TESTE = NOME_DA_COPIA_DE_TESTE ? [`--copia-de-teste=${NOME_DA_COPIA_DE_TESTE}`] : [];

// Valores fixos desta abertura do app: a mesma porta e a mesma chave valem até
// fechar, inclusive quando o servidor é religado.
const CHAVE_DE_ACESSO = crypto.randomBytes(32).toString("hex");
let PORTA = null;
// A porta a guardar no config.json (null quando veio de PORTA no ambiente).
let portaDaInstalacao = null;

const pastaDoUsuario = () => app.getPath("userData");
const pastaDeDados = () => path.join(pastaDoUsuario(), "dados");
const arquivoDeLog = () => path.join(pastaDoUsuario(), "logs", "servidor.log");
const caminhoDoServidor = () => path.join(app.getAppPath(), "dist", "root.js");
const urlDoServidor = () => `http://127.0.0.1:${PORTA}`;
const urlDaTela = () => URL_DA_TELA_DE_DESENVOLVIMENTO || urlDoServidor();

let janelaPrincipal = null;
let escutaManualLigada = false; // escuta ligada pelo botão, fora do modo invisível
let janelaAtivacao = null;
let janelaConfiguracao = null;
let modoDaConfiguracao = "primeira"; // "primeira" | "ajustes"
let avisoDaConfiguracao = null; // mostrado na janela de configuração ao abrir
let appFechando = false;
let salvandoConfiguracao = false;
let servicoDeAtualizacao = null; // criado no `ready` (prepararAtualizacao)
let transcricaoNativa = null; // criada no `ready` (prepararTranscricaoNativa)
// O binário N-API do onnxruntime-node desta plataforma existe? Vai ao preload
// como argumento da janela (o preload com sandbox não lê o disco).
const TRANSCRICAO_NATIVA_DISPONIVEL = binarioDoOnnxDisponivel();

// ──────────────────────────────────────────────────────────────────────────
// Utilidades de arquivo.
// ──────────────────────────────────────────────────────────────────────────
function ehPasta(caminho) {
  try {
    return fs.statSync(caminho).isDirectory();
  } catch {
    return false;
  }
}

function ehArquivo(caminho) {
  try {
    return fs.statSync(caminho).isFile();
  } catch {
    return false;
  }
}

// Configuração local, ou null se ainda não existe / está ilegível.
function lerConfiguracaoSegura() {
  try {
    return lerConfiguracaoLocal(pastaDoUsuario());
  } catch (erro) {
    registrarNoLog("app", String(erro.message || erro));
    return null;
  }
}

function configuracaoCompleta(configuracao) {
  return Boolean(
    configuracao &&
      configuracao.pastaRaizDosProjetos &&
      (configuracao.caminhoDoClaudeCode ||
        configuracao.caminhoDoCodex ||
        configuracao.caminhoDoCopilot ||
        configuracao.caminhoDoAntigravity),
  );
}

// ──────────────────────────────────────────────────────────────────────────
// Log do servidor: <userData>/logs/servidor.log, anexando, com horário.
// Passando de ~5 MB, o atual vira servidor.log.1 (o .1 anterior é descartado).
// ──────────────────────────────────────────────────────────────────────────
const LIMITE_DO_LOG = 5 * 1024 * 1024;
let tamanhoDoLog = null;

function horario() {
  const d = new Date();
  const dois = (n) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())} ` +
    `${dois(d.getHours())}:${dois(d.getMinutes())}:${dois(d.getSeconds())}`
  );
}

function registrarNoLog(origem, texto) {
  const linhas = String(texto)
    .split(/\r?\n/)
    .filter((linha) => linha.length > 0);
  if (linhas.length === 0) return;
  const bloco = linhas.map((linha) => `${horario()} [${origem}] ${linha}`).join(os.EOL) + os.EOL;
  // Em desenvolvimento, espelha no terminal do `npm run desktop:dev`.
  if (!app.isPackaged) process.stdout.write(bloco);
  try {
    const arquivo = arquivoDeLog();
    fs.mkdirSync(path.dirname(arquivo), { recursive: true });
    if (tamanhoDoLog === null) {
      tamanhoDoLog = fs.existsSync(arquivo) ? fs.statSync(arquivo).size : 0;
    }
    if (tamanhoDoLog > LIMITE_DO_LOG) {
      fs.rmSync(`${arquivo}.1`, { force: true });
      fs.renameSync(arquivo, `${arquivo}.1`);
      tamanhoDoLog = 0;
    }
    fs.appendFileSync(arquivo, bloco, "utf8");
    tamanhoDoLog += Buffer.byteLength(bloco);
  } catch {
    /* sem log não há onde avisar; o app segue */
  }
}

// Junta os pedaços do stdout/stderr em linhas inteiras antes de gravar.
function leitorDeLinhas(origem) {
  let resto = "";
  return {
    escrever(pedaco) {
      resto += pedaco.toString("utf8");
      const quebra = resto.lastIndexOf("\n");
      if (quebra < 0) return;
      registrarNoLog(origem, resto.slice(0, quebra));
      resto = resto.slice(quebra + 1);
    },
    finalizar() {
      if (resto) registrarNoLog(origem, resto);
      resto = "";
    },
  };
}

// ──────────────────────────────────────────────────────────────────────────
// Porta: fixa por instalação (config.json), ou a env PORTA. A tela guarda o
// layout e o zoom no localStorage, que é separado por origem (com a porta).
// ──────────────────────────────────────────────────────────────────────────
function portaLivre() {
  return new Promise((resolver, rejeitar) => {
    const provisorio = net.createServer();
    provisorio.unref();
    provisorio.on("error", rejeitar);
    provisorio.listen(0, "127.0.0.1", () => {
      const { port } = provisorio.address();
      provisorio.close(() => resolver(port));
    });
  });
}

// true quando dá para escutar na porta em 127.0.0.1 agora.
function portaEstaLivre(porta) {
  return new Promise((resolver) => {
    const provisorio = net.createServer();
    provisorio.unref();
    provisorio.once("error", () => resolver(false));
    provisorio.listen(porta, "127.0.0.1", () => provisorio.close(() => resolver(true)));
  });
}

async function escolherPorta() {
  const atual = lerConfiguracaoSegura();
  const escolha = await escolherPortaDaInstalacao({
    portaDoAmbiente: process.env.PORTA,
    portaGravada: atual ? atual.porta : null,
    estaLivre: portaEstaLivre,
    sortearPortaLivre: portaLivre,
  });
  if (escolha.origem === "ambiente") return escolha.porta;

  portaDaInstalacao = escolha.porta;
  if (escolha.origem === "gravada") return escolha.porta;
  if (escolha.origem === "trocada") {
    registrarNoLog(
      "app",
      `A porta ${escolha.anterior} estava ocupada; o servidor passa a usar a ${escolha.porta} (o layout salvo da tela antiga não vem junto).`,
    );
  } else {
    registrarNoLog("app", `Porta do servidor escolhida para esta instalação: ${escolha.porta}.`);
  }
  // Sem config.json ainda (primeira abertura), grava só a porta; os campos
  // vazios mantêm a janela de primeira abertura.
  gravarConfiguracaoLocal(pastaDoUsuario(), { ...(atual || {}), porta: escolha.porta });
  return escolha.porta;
}

// ──────────────────────────────────────────────────────────────────────────
// Servidor dentro do app (utilityProcess) com religamento.
// ──────────────────────────────────────────────────────────────────────────
const ESPERA_INICIAL_MS = 2_000;
const ESPERA_MAXIMA_MS = 30_000;
// Quedas demais em pouco tempo indicam um problema que religar não resolve
// (porta ocupada, build quebrado): melhor parar e mostrar o erro.
const JANELA_DE_QUEDAS_MS = 2 * 60_000;
const QUEDAS_PARA_DESISTIR = 5;

const servidor = {
  filho: null,
  quedas: [],
  desistiu: false,
  timerReligar: null,
};
// Processos que o próprio app mandou encerrar: a saída deles não é queda.
const encerramentosPedidos = new WeakSet();

// Chave (32 bytes, hex) do cofre de tokens das Integrações: gerada na primeira vez e guardada
// cifrada pelo safeStorage do sistema. Sem safeStorage devolve null e o servidor cai no
// arquivo de desenvolvimento (dados/integracoes.chave).
function chaveDoCofreDasIntegracoes() {
  try {
    if (!safeStorage.isEncryptionAvailable()) return null;
    const arquivo = path.join(pastaDoUsuario(), "cofre-integracoes.bin");
    if (fs.existsSync(arquivo)) {
      const lida = safeStorage.decryptString(fs.readFileSync(arquivo));
      if (/^[0-9a-f]{64}$/i.test(lida)) return lida;
    }
    const nova = require("node:crypto").randomBytes(32).toString("hex");
    fs.mkdirSync(path.dirname(arquivo), { recursive: true });
    fs.writeFileSync(arquivo, safeStorage.encryptString(nova), { mode: 0o600 });
    return nova;
  } catch (erro) {
    registrarNoLog("integracoes", `Não foi possível preparar a chave do cofre: ${erro.message || erro}`);
    return null;
  }
}

// Credenciais OAuth das Integrações (INTEGRACAO_*): o app não carrega o .env sozinho (só `npm run dev/start`
// o fazem), então lê só estas variáveis de um `.env` na pasta de dados do usuário ou ao lado do app. O que já
// está no ambiente do processo tem prioridade.
function variaveisDasIntegracoesDoDotenv() {
  const lidas = {};
  const candidatos = [path.join(app.getAppPath(), ".env"), path.join(pastaDoUsuario(), ".env")];
  for (const arquivo of candidatos) {
    try {
      if (!fs.existsSync(arquivo)) continue;
      for (const linha of fs.readFileSync(arquivo, "utf8").split(/\r?\n/)) {
        const m = /^\s*(?:export\s+)?(INTEGRACAO_[A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(linha);
        if (!m) continue;
        const valor = m[2].replace(/^(['"])(.*)\1$/, "$2");
        if (valor) lidas[m[1]] = valor;
      }
    } catch (erro) {
      registrarNoLog("integracoes", `Não foi possível ler ${arquivo}: ${erro.message || erro}`);
    }
  }
  return lidas;
}

function ambienteDoServidor(configuracao) {
  const ambiente = { ...variaveisDasIntegracoesDoDotenv(), ...process.env };
  // O app nunca libera o acesso pelo navegador.
  delete ambiente.ORQUESTRADOR_PERMITIR_NAVEGADOR;
  Object.assign(ambiente, {
    PORTA: String(PORTA),
    PASTA_DADOS: pastaDeDados(),
    PASTA_RAIZ_PROJETOS: configuracao.pastaRaizDosProjetos,
    PASTA_DA_TELA: path.join(app.getAppPath(), "web", "dist"),
    ORQUESTRADOR_CHAVE_DE_ACESSO: CHAVE_DE_ACESSO,
  });
  const chaveDoCofre = chaveDoCofreDasIntegracoes();
  if (chaveDoCofre) ambiente.ORQUESTRADOR_CHAVE_DO_COFRE = chaveDoCofre;
  else delete ambiente.ORQUESTRADOR_CHAVE_DO_COFRE;
  // Só os motores configurados; um caminho herdado do ambiente não vale sem o campo.
  for (const [variavel, caminho] of [
    ["CLAUDE_CODE_BIN", configuracao.caminhoDoClaudeCode],
    ["CODEX_BIN", configuracao.caminhoDoCodex],
    ["COPILOT_BIN", configuracao.caminhoDoCopilot],
    ["ANTIGRAVITY_BIN", configuracao.caminhoDoAntigravity],
  ]) {
    if (caminho) ambiente[variavel] = caminho;
    else delete ambiente[variavel];
  }
  // A escolha da primeira abertura (Modo Simples/Avançado e a IA); sem escolha, nada vai.
  for (const [variavel, valor] of [
    ["ORQUESTRADOR_MODO_INICIAL", configuracao.modoDoApp],
    ["ORQUESTRADOR_MOTOR_PADRAO_INICIAL", configuracao.motorPadrao],
  ]) {
    if (valor) ambiente[variavel] = valor;
    else delete ambiente[variavel];
  }
  // A pasta Documentos do usuário: onde vão as atas das reuniões e onde nasce o "Assistente do Telegram".
  let pastaDeDocumentos = "";
  try {
    pastaDeDocumentos = app.getPath("documents");
  } catch {
    // Sem a pasta Documentos (perfil incomum): o servidor usa o padrão dele.
  }
  if (pastaDeDocumentos) ambiente.ORQUESTRADOR_PASTA_DE_DOCUMENTOS = pastaDeDocumentos;
  else delete ambiente.ORQUESTRADOR_PASTA_DE_DOCUMENTOS;
  // Integrações em produção: o backend troca/renova tokens pelo servidor de licenças. Ele lê o token
  // atual do licenca.json (que o app regrava a cada renovação) só sob demanda; nada disso vai ao front.
  // Sem URL no config.js (dev/build de teste) ou sem licença, o backend segue o modo direto do .env.
  delete ambiente.ORQUESTRADOR_URL_DO_SERVICO_DE_LICENCAS;
  delete ambiente.ORQUESTRADOR_ARQUIVO_DA_LICENCA;
  if (config.urlDoServicoDeLicencas && config.chavePublicaDaLicenca) {
    ambiente.ORQUESTRADOR_URL_DO_SERVICO_DE_LICENCAS = config.urlDoServicoDeLicencas;
    ambiente.ORQUESTRADOR_ARQUIVO_DA_LICENCA = path.join(pastaDoUsuario(), "licenca.json");
  }
  // Só a URL do config.js vale; uma herdada do ambiente não é repassada.
  if (config.urlDeDownload) ambiente.ORQUESTRADOR_URL_DE_DOWNLOAD = config.urlDeDownload;
  else delete ambiente.ORQUESTRADOR_URL_DE_DOWNLOAD;
  return ambiente;
}

function subirServidor() {
  if (servidor.filho || appFechando) return;
  clearTimeout(servidor.timerReligar);
  servidor.timerReligar = null;

  const configuracao = lerConfiguracaoSegura();
  if (!configuracaoCompleta(configuracao)) {
    throw new Error(t("config.incompleta"));
  }
  const modulo = caminhoDoServidor();
  // fs.existsSync enxerga dentro do app.asar.
  if (!fs.existsSync(modulo)) {
    throw new Error(t("config.servidor", { modulo }));
  }

  fs.mkdirSync(pastaDeDados(), { recursive: true });
  const filho = utilityProcess.fork(modulo, [], {
    env: ambienteDoServidor(configuracao),
    // Nunca dentro do app.asar (o Electron não aceita cwd lá dentro).
    cwd: pastaDoUsuario(),
    // stdin só aceita "ignore"; stdout e stderr vão para o log.
    stdio: ["ignore", "pipe", "pipe"],
    serviceName: "Servidor do Orquestrador",
  });
  servidor.filho = filho;
  // Comandos do navegador do agente (MCP): o servidor pede, o app executa e responde por este mesmo `filho`.
  navegadorDoAgente.ligarAoServidor(filho);
  // Controle do computador (mouse, teclado, tela): mesmo canal, tipo `computador:comando`.
  controleDoComputador.ligarAoServidor(filho);

  const saida = leitorDeLinhas("servidor");
  const erros = leitorDeLinhas("servidor:erro");
  if (filho.stdout) filho.stdout.on("data", (pedaco) => saida.escrever(pedaco));
  if (filho.stderr) filho.stderr.on("data", (pedaco) => erros.escrever(pedaco));

  filho.once("spawn", () => {
    registrarNoLog("app", `servidor em ${urlDoServidor()} (pid ${filho.pid})`);
  });

  filho.once("exit", (codigo) => {
    saida.finalizar();
    erros.finalizar();
    if (servidor.filho === filho) servidor.filho = null;
    if (appFechando || encerramentosPedidos.has(filho)) {
      registrarNoLog("app", `servidor encerrado (código ${codigo}).`);
      return;
    }
    aoCairOServidor(codigo);
  });
}

// Mesma regra do antigo vigia (scripts/manter-no-ar.cjs). Aqui qualquer saída
// não pedida pelo app é queda, inclusive código 0: o servidor só deve parar
// quando o app fecha.
function aoCairOServidor(codigo) {
  const agora = Date.now();
  servidor.quedas.push(agora);
  while (servidor.quedas.length > 0 && agora - servidor.quedas[0] > JANELA_DE_QUEDAS_MS) {
    servidor.quedas.shift();
  }
  if (servidor.quedas.length >= QUEDAS_PARA_DESISTIR) {
    servidor.desistiu = true;
    registrarNoLog(
      "app",
      `O servidor caiu ${servidor.quedas.length} vezes em 2 minutos (último código ${codigo}). Parei de religar.`,
    );
    mostrarErro(
      janelaPrincipal,
      t("main.servidorCaiu"),
      t("main.servidorCaiuDetalhe", { quedas: QUEDAS_PARA_DESISTIR }),
    );
    return;
  }
  const espera = Math.min(ESPERA_MAXIMA_MS, ESPERA_INICIAL_MS * 2 ** (servidor.quedas.length - 1));
  registrarNoLog("app", `O servidor caiu (código ${codigo}). Religando em ${espera / 1000}s…`);
  servidor.timerReligar = setTimeout(() => {
    try {
      subirServidor();
    } catch (erro) {
      registrarNoLog("app", `Falha ao religar o servidor: ${erro.message || erro}`);
      aoCairOServidor(codigo);
    }
  }, espera);
}

// Derruba o processo do servidor e TODOS os descendentes (os claude.exe dos
// agentes). No Windows, sem /T eles sobreviveriam ao servidor.
function encerrarArvore(filho, sincrono) {
  encerramentosPedidos.add(filho);
  const pid = filho.pid;
  try {
    if (process.platform === "win32" && pid) {
      const argumentos = ["/PID", String(pid), "/T", "/F"];
      if (sincrono) {
        // Síncrono ao fechar o app: o processo principal pode sair logo depois.
        execFileSync("taskkill", argumentos, { windowsHide: true, stdio: "ignore", timeout: 10_000 });
      } else {
        spawn("taskkill", argumentos, { windowsHide: true, stdio: "ignore" }).on("error", () => filho.kill());
      }
    } else {
      filho.kill();
    }
  } catch {
    // taskkill falha se o processo já saiu; garante pelo caminho do Electron.
    try {
      filho.kill();
    } catch {
      /* já encerrado */
    }
  }
}

// Para o servidor sem religar e espera a saída (usado ao trocar a configuração).
function pararServidor() {
  clearTimeout(servidor.timerReligar);
  servidor.timerReligar = null;
  const filho = servidor.filho;
  servidor.filho = null;
  if (!filho) return Promise.resolve();
  return new Promise((resolver) => {
    const limite = setTimeout(resolver, 10_000);
    filho.once("exit", () => {
      clearTimeout(limite);
      resolver();
    });
    encerrarArvore(filho, false);
  });
}

// Ao fechar o app, primeiro o servidor se desliga sozinho (mensagem
// "desligar"): cancela os turnos e encerra os processos que os agentes
// deixaram rodando (ADR-38). Só depois do limite, taskkill na árvore.
const ESPERA_DO_DESLIGAMENTO_MS = 8_000;
let desligamentoDoServidor = null;

function desligarServidorComCalma() {
  if (desligamentoDoServidor) return desligamentoDoServidor;
  appFechando = true;
  clearTimeout(servidor.timerReligar);
  servidor.timerReligar = null;
  const filho = servidor.filho;
  if (!filho) {
    desligamentoDoServidor = Promise.resolve();
    return desligamentoDoServidor;
  }
  desligamentoDoServidor = new Promise((resolver) => {
    const forcar = () => {
      filho.removeListener("exit", saiu);
      encerrarServidorAoFechar();
      resolver();
    };
    const limite = setTimeout(forcar, ESPERA_DO_DESLIGAMENTO_MS);
    function saiu() {
      clearTimeout(limite);
      resolver();
    }
    filho.once("exit", saiu);
    try {
      filho.postMessage({ tipo: "desligar" });
    } catch {
      clearTimeout(limite);
      forcar();
    }
  });
  return desligamentoDoServidor;
}

// Ao fechar o app: encerra de vez e não religa.
function encerrarServidorAoFechar() {
  appFechando = true;
  clearTimeout(servidor.timerReligar);
  servidor.timerReligar = null;
  const filho = servidor.filho;
  servidor.filho = null;
  if (filho) encerrarArvore(filho, true);
}

// Poll de /api/saude com o cookie (o servidor recusa requisições sem ele).
function esperarServidor(tentativas = 120, intervaloMs = 500) {
  return new Promise((resolver, rejeitar) => {
    let restam = tentativas;
    let ultimoProblema = t("main.semResposta");

    const tentar = () => {
      if (servidor.desistiu) {
        rejeitar(new Error(t("main.quedas")));
        return;
      }
      let concluida = false;
      const falhou = (problema) => {
        if (concluida) return;
        concluida = true;
        ultimoProblema = problema;
        restam -= 1;
        if (restam <= 0) {
          rejeitar(new Error(t("config.tempo", { url: urlDoServidor(), ultimoProblema })));
          return;
        }
        setTimeout(tentar, intervaloMs);
      };
      const requisicao = http.get(
        {
          host: "127.0.0.1",
          port: PORTA,
          path: "/api/saude",
          headers: { Cookie: `${NOME_DO_COOKIE}=${CHAVE_DE_ACESSO}` },
          agent: false,
        },
        (resposta) => {
          resposta.resume();
          if (resposta.statusCode === 200) {
            concluida = true;
            resolver();
          } else {
            falhou(`HTTP ${resposta.statusCode}`);
          }
        },
      );
      requisicao.on("error", (erro) => falhou(erro.code || erro.message));
      requisicao.setTimeout(2_000, () => requisicao.destroy(new Error(t("main.tempoEsgotado"))));
    };
    tentar();
  });
}

// Cookie de acesso, gravado antes de carregar a tela. Sem data de expiração:
// vale só enquanto o app está aberto.
async function gravarCookieDeAcesso() {
  const urls = [urlDoServidor()];
  if (URL_DA_TELA_DE_DESENVOLVIMENTO) urls.push(new URL(URL_DA_TELA_DE_DESENVOLVIMENTO).origin);
  for (const url of urls) {
    await session.defaultSession.cookies.set({
      url,
      name: NOME_DO_COOKIE,
      value: CHAVE_DE_ACESSO,
      httpOnly: true,
      sameSite: "strict",
    });
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Página de erro (sem servidor não há tela).
// ──────────────────────────────────────────────────────────────────────────
function escaparHtml(texto) {
  return String(texto).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

async function mostrarErro(janela, titulo, detalhe) {
  if (!janela || janela.isDestroyed()) return;
  const html =
    `<!doctype html><html lang="${obterIdioma()}"><head><meta charset="utf-8"><title>${escaparHtml(titulo)}</title>` +
    `<style>:root{--bg:${COR_BARRA()};--texto:${COR_SIMBOLOS()}}` +
    `body{background:var(--bg);color:var(--texto);font-family:system-ui,"Segoe UI",sans-serif;padding:56px 40px;line-height:1.5}` +
    `code{font-family:ui-monospace,"Cascadia Mono",monospace;user-select:all;word-break:break-all}</style></head>` +
    `<body><h2>${escaparHtml(titulo)}</h2><p>${escaparHtml(detalhe)}</p>` +
    `<p>${escaparHtml(t("main.logDoServidor"))} <code>${escaparHtml(arquivoDeLog())}</code></p></body></html>`;
  try {
    await janela.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
  } catch {
    /* janela fechada no meio */
  }
  if (!janela.isDestroyed() && !janela.isVisible()) janela.show();
  telaDeCarregamento.fechar();
}

// ──────────────────────────────────────────────────────────────────────────
// Atualização automática (electron/atualizacao.js + electron-updater; no Mac,
// electron/atualizacaoDoMac.js, no modo release ou no modo git).
// ──────────────────────────────────────────────────────────────────────────
// Releases públicas do GitHub (build.publish no package.json → app-update.yml
// dentro do app instalado). Windows: sem `publisherName` no app-update.yml, o
// electron-updater pula a verificação de assinatura. Mac distribuído: o mesmo
// app-update.yml dá owner e repo do latest-mac.yml; a versão nova só entra se
// o sha512 conferir e a assinatura satisfizer o DR do app em execução. Mac de
// desenvolvimento: a pasta do código (repositorioDoMac), via git.
function enviarEstadoDaAtualizacao(estado) {
  const janela = janelaPrincipal;
  if (!janela || janela.isDestroyed() || janela.webContents.isDestroyed()) return;
  janela.webContents.send("atualizacao:estado", estado);
}

// Serviço de dentro (o do electron-updater, ou o do Mac) e a espera pelos
// orquestradores que o envolve: `servicoDeAtualizacao` é a espera.
let servicoDeDentroDaAtualizacao = null;
const arquivoDosProcessosEmExecucao = () => path.join(pastaDeDados(), "processos-em-execucao.json");
const arquivoDoLogDaAtualizacaoDoMac = () => path.join(pastaDoUsuario(), "logs", "atualizacao-do-mac.log");

function prepararAtualizacao() {
  const espera = criarEsperaDosOrquestradores({
    contarTrabalhando: () => contarOrquestradoresTrabalhando(lerProcessosEmExecucao(arquivoDosProcessosEmExecucao())),
    instalar: instalarAtualizacaoAgora,
    registrar: (texto) => registrarNoLog("atualizacao", texto),
    aoMudar: enviarEstadoDaAtualizacao,
  });
  servicoDeDentroDaAtualizacao = ATUALIZACAO_DO_MAC_ATIVA
    ? prepararAtualizacaoDoMac(espera.aoMudarDoServico)
    : prepararAtualizacaoDoElectronUpdater(espera.aoMudarDoServico);
  espera.ligar(servicoDeDentroDaAtualizacao);
  servicoDeAtualizacao = espera;
}

// Mac: nos dois modos o app novo entra por um script desacoplado
// (trocarAppDoMac). Release: baixa e confere o zip da última release. Git: se
// gera de novo a partir da pasta do código (repositorioDoMac).
function prepararAtualizacaoDoMac(aoMudar) {
  const pacote = lerPacoteDoApp() || {};
  const registrar = (texto) => registrarNoLog("atualizacao", texto);
  if (MODO_DA_ATUALIZACAO_DO_MAC.modo === "release") {
    let publicacao = null;
    try {
      publicacao = lerPublicacaoDoMac(fs.readFileSync(path.join(process.resourcesPath, "app-update.yml"), "utf8"));
    } catch (erro) {
      registrar(`Sem app-update.yml legível (${erro.message || erro}); usando a publicação padrão.`);
    }
    const urlBase = urlDasAtualizacoesDoMac(publicacao);
    registrar(`Atualização do Mac pela release: ${urlBase}/latest-mac.yml (${process.arch}).`);
    return criarServicoDeAtualizacaoDoMacPorRelease({
      versaoDoApp: app.getVersion(),
      appAtual: pastaDoAppPeloExecutavel(process.execPath),
      urlBase,
      arquitetura: process.arch,
      nomeDoApp: config.productName,
      executar: criarExecutorDeComandos({ arquivoDeLog: arquivoDoLogDaAtualizacaoDoMac() }),
      arquivoDoLog: arquivoDoLogDaAtualizacaoDoMac(),
      instalarApp: trocarAppDoMac,
      registrar,
      aoMudar,
    });
  }
  registrarNoLog("atualizacao", `Atualização pelo botão no Mac a partir de ${PASTA_DO_CODIGO_DO_MAC}.`);
  return criarServicoDeAtualizacaoDoMac({
    pastaDoCodigo: PASTA_DO_CODIGO_DO_MAC,
    commitDoApp: typeof pacote.commitDoMac === "string" ? pacote.commitDoMac : null,
    versaoDoApp: app.getVersion(),
    nomeDoApp: config.productName,
    executar: criarExecutorDeComandos({ arquivoDeLog: arquivoDoLogDaAtualizacaoDoMac() }),
    arquivoDoLog: arquivoDoLogDaAtualizacaoDoMac(),
    instalarApp: trocarAppDoMac,
    registrar,
    aoMudar,
  });
}

// Deixa o script de troca rodando (ele espera este processo sair) e fecha o app.
// reabrir: false → o app já está fechando (before-quit): só troca, sem abrir.
function trocarAppDoMac({ appGerado, reabrir = true }) {
  const appAtual = pastaDoAppPeloExecutavel(process.execPath);
  if (!appAtual) throw new Error(`não achei o .app em ${process.execPath}`);
  const { backup, destino } = iniciarTrocaDoApp({
    pid: process.pid,
    appAtual,
    appNovo: appGerado,
    nomeDoApp: config.productName,
    arquivoDeLog: arquivoDoLogDaAtualizacaoDoMac(),
    reabrir,
  });
  registrarNoLog(
    "atualizacao",
    `Trocando ${appAtual} pela versão nova em ${appGerado}, instalada em ${destino} (backup em ${backup}); ` +
      `${reabrir ? "o app fecha agora e reabre" : "sem reabrir"}.`,
  );
  if (reabrir) setImmediate(() => app.quit());
}

// O electron-updater só é carregado no app instalado normal; fora dele o
// serviço fica inativo ("indisponivel").
// O autoUpdater do electron-updater (null fora do app instalado normal e no
// Mac) e o registro da versão baixada, usados pela instalação ao abrir.
let atualizadorDoElectronUpdater = null;
const registroDaVersaoBaixada = criarRegistroDaVersaoBaixada({
  lerArquivo: () => fs.readFileSync(path.join(pastaDoUsuario(), NOME_DO_REGISTRO_DA_VERSAO_BAIXADA), "utf8"),
  gravarArquivo: (texto) => fs.writeFileSync(path.join(pastaDoUsuario(), NOME_DO_REGISTRO_DA_VERSAO_BAIXADA), texto, "utf8"),
  apagarArquivo: () => fs.rmSync(path.join(pastaDoUsuario(), NOME_DO_REGISTRO_DA_VERSAO_BAIXADA), { force: true }),
});

// Aviso "Atualizando para a versão X…" da instalação ao abrir. Devolve a
// função que o tira da frente: a janela só é escondida (fechá-la sem outra
// janela aberta encerraria o app pelo window-all-closed) e é destruída depois
// da abertura (descartarAvisoDeAtualizacaoAoAbrir).
let janelaDoAvisoDeAtualizacao = null;
// Quanto esperar o app fechar depois de disparar a instalação ao abrir, antes
// de desistir e abrir normalmente.
const TEMPO_PARA_O_APP_FECHAR_APOS_INSTALAR_MS = 30_000;
function mostrarAvisoDeAtualizacaoAoAbrir(versao) {
  const janela = new BrowserWindow({
    width: 360,
    height: 150,
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    center: true,
    title: TITULO_DA_COPIA_DE_TESTE || config.nomeExibido,
    backgroundColor: TOKENS_DO_AVISO_DE_ATUALIZACAO.surface,
    icon: path.join(__dirname, "icones", "icone.ico"),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  janelaDoAvisoDeAtualizacao = janela;
  janela.on("closed", () => {
    if (janelaDoAvisoDeAtualizacao === janela) janelaDoAvisoDeAtualizacao = null;
  });
  janela.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  janela.webContents.on("will-navigate", (evento) => evento.preventDefault());
  janela
    .loadURL(urlDoAvisoDeAtualizacao({ versao, nomeDoApp: config.nomeExibido }))
    .catch((erro) => registrarNoLog("atualizacao", `Falha ao carregar o aviso da instalação ao abrir: ${erro.message || erro}`));
  // O aviso toma o lugar da tela de carregamento (já há outra janela aberta).
  telaDeCarregamento.fechar();
  return () => {
    telaDeCarregamento.abrir();
    if (!janela.isDestroyed()) janela.hide();
  };
}

function descartarAvisoDeAtualizacaoAoAbrir() {
  const janela = janelaDoAvisoDeAtualizacao;
  janelaDoAvisoDeAtualizacao = null;
  try {
    if (janela && !janela.isDestroyed()) janela.destroy();
  } catch {
    /* já fechada */
  }
}

// Versão baixada numa sessão anterior e ainda não instalada: instala antes de
// abrir a janela principal (electron/atualizacaoAoAbrir.js). Resolve true se a
// instalação disparou (o app fecha e reabre); false → abertura normal. Só no
// Windows instalado normal (sem o autoUpdater não faz nada).
async function instalarAtualizacaoBaixadaAoAbrir() {
  try {
    const atualizador = atualizadorDoElectronUpdater;
    const servico = servicoDeDentroDaAtualizacao;
    if (!ATUALIZACAO_ATIVA || !atualizador || !servico) return false;
    return await tentarInstalarAoAbrir({
      registro: registroDaVersaoBaixada,
      versaoAtual: app.getVersion(),
      contarTrabalhando: () => contarOrquestradoresTrabalhando(lerProcessosEmExecucao(arquivoDosProcessosEmExecucao())),
      atualizador,
      verificar: () => servico.verificar({ manual: false }),
      // O servidor ainda não subiu: não há o que encerrar antes.
      instalar: () => servico.instalarAgora(),
      mostrarAviso: mostrarAvisoDeAtualizacaoAoAbrir,
      registrar: (texto) => registrarNoLog("atualizacao", texto),
    });
  } catch (erro) {
    registrarNoLog("atualizacao", `Falha na instalação ao abrir: ${erro.message || erro}`);
    return false;
  }
}

function prepararAtualizacaoDoElectronUpdater(aoMudar) {
  let atualizador = null;
  if (ATUALIZACAO_ATIVA) {
    try {
      ({ autoUpdater: atualizador } = require("electron-updater"));
      atualizador.logger = {
        info: (texto) => registrarNoLog("atualizacao", texto),
        warn: (texto) => registrarNoLog("atualizacao", `aviso: ${texto}`),
        error: (texto) => registrarNoLog("atualizacao", `erro: ${texto}`),
      };
      atualizador.autoDownload = true; // baixa sozinho em segundo plano
      atualizador.autoInstallOnAppQuit = true; // fechar o app instala a versão baixada
      atualizador.allowPrerelease = false;
      // Instalador NSIS completo (não o web installer): sem isso o
      // electron-updater só enche o log com um aviso a cada download.
      atualizador.disableWebInstaller = true;
    } catch (erro) {
      registrarNoLog("atualizacao", `Atualização automática desligada: ${erro.message || erro}`);
      atualizador = null;
    }
  }
  atualizadorDoElectronUpdater = atualizador;
  return criarServicoDeAtualizacao({
    atualizador,
    versaoAtual: app.getVersion(),
    ativo: atualizador !== null,
    registrar: (texto) => registrarNoLog("atualizacao", texto),
    aoMudar,
    // Fica registrada até entrar: se não for instalada nesta sessão, entra na
    // próxima abertura (instalarAtualizacaoBaixadaAoAbrir).
    aoBaixar: (versao) => registroDaVersaoBaixada.registrarDownload(versao),
  });
}

function estadoDaAtualizacao() {
  return servicoDeAtualizacao
    ? servicoDeAtualizacao.obter()
    : completarEstadoDaAtualizacao(estadoInicialDaAtualizacao(app.getVersion(), false));
}

// Instala a versão pronta agora (a espera já conferiu os orquestradores):
// encerra o servidor e dispara a instalação; se ela não começar, religa o
// servidor. Devolve true se começou.
async function instalarAtualizacaoAgora() {
  if (!servicoDeDentroDaAtualizacao) return false;
  let servidorEncerrado = false;
  const disparou = servicoDeDentroDaAtualizacao.instalarAgora({
    antesDeInstalar: () => {
      servidorEncerrado = true;
      encerrarServidorAoFechar();
    },
  });
  if (!disparou && servidorEncerrado) await retomarAposFalhaNaInstalacao();
  return disparou;
}

// Se a instalação não chegou a disparar depois de o servidor ser encerrado,
// religa o servidor e recarrega a tela (o app continua aberto).
async function retomarAposFalhaNaInstalacao() {
  registrarNoLog("atualizacao", "A instalação não começou; religando o servidor.");
  appFechando = false;
  servidor.quedas = [];
  servidor.desistiu = false;
  if (janelaPrincipal && !janelaPrincipal.isDestroyed()) await carregarTela(janelaPrincipal);
}

// ──────────────────────────────────────────────────────────────────────────
// Janelas.
// ──────────────────────────────────────────────────────────────────────────
function abrirNoNavegador(url) {
  if (/^https?:\/\//i.test(url)) shell.openExternal(url);
}

// `botoesNativos`: as janelas pequenas (ativação, configuração) não desenham
// botões próprios e ficam com o overlay nativo; a principal desenha os seus.
// No Mac todas usam as bolinhas nativas (mac.ajustarOpcoesDaJanela).
function criarJanela({ botoesNativos = true, transparente = false, ...opcoes } = {}) {
  const janela = new BrowserWindow(mac.ajustarOpcoesDaJanela({
    title: TITULO_DA_COPIA_DE_TESTE || config.nomeExibido,
    // A principal é transparente desde a criação (o Windows não aceita mudar
    // depois); o fundo opaco do modo normal vem do CSS.
    ...(transparente ? { transparent: true, backgroundColor: "#00000000" } : { backgroundColor: COR_BARRA() }),
    autoHideMenuBar: true,
    titleBarStyle: "hidden",
    ...(botoesNativos
      ? {
          titleBarOverlay: {
            color: COR_BARRA(),
            symbolColor: COR_SIMBOLOS(),
            height: ALTURA_DA_BARRA_DE_TITULO,
          },
        }
      : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      sandbox: true,
      additionalArguments: [...(TRANSCRICAO_NATIVA_DISPONIVEL ? [ARGUMENTO_DA_TRANSCRICAO_NATIVA] : []), ...ARGUMENTOS_DA_COPIA_DE_TESTE],
    },
    // Mascote do app (gerado por `npm run icones`); sem ele, aparece o átomo do Electron.
    icon: path.join(__dirname, "icones", process.platform === "win32" ? "icone.ico" : "icone.png"),
    ...opcoes,
  }, !botoesNativos));
  // Cópia de teste: o <title> da página não tira o nome da cópia do título da janela.
  if (TITULO_DA_COPIA_DE_TESTE) janela.on("page-title-updated", (evento) => evento.preventDefault());
  // A primeira janela real visível (principal, ativação, configuração) encerra a tela de carregamento.
  janela.once("show", () => telaDeCarregamento.fechar());
  // Links externos abrem no navegador do sistema, não dentro do app.
  janela.webContents.setWindowOpenHandler(({ url }) => {
    abrirNoNavegador(url);
    return { action: "deny" };
  });
  return janela;
}

// Tela de carregamento (electron/telaDeCarregamento.js): da abertura do app até a primeira janela real aparecer.
const telaDeCarregamento = criarTelaDeCarregamento({
  iniciadoNaBandeja: () => bandeja.iniciadoNaBandeja(),
  criarJanela: () => {
    const janela = new BrowserWindow({
      width: 360,
      height: 240,
      frame: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      center: true,
      skipTaskbar: false,
      title: TITULO_DA_COPIA_DE_TESTE || config.nomeExibido,
      backgroundColor: COR_BARRA(),
      icon: path.join(__dirname, "icones", process.platform === "win32" ? "icone.ico" : "icone.png"),
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
    });
    janela.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    janela.webContents.on("will-navigate", (evento) => evento.preventDefault());
    janela.loadFile(path.join(__dirname, "carregando.html"), { query: { idioma: obterIdioma() } });
    return janela;
  },
});

function focar(janela) {
  if (!janela || janela.isDestroyed()) return;
  if (janela.isMinimized()) janela.restore();
  // Escondida na bandeja (ou aberta no login, ainda sem aparecer): um segundo lançamento a traz de volta.
  if (!janela.isVisible()) janela.show();
  janela.focus();
}

// Mensagem do último bloqueio, lida pela tela de ativação (licenca:bloqueio).
let mensagemDeBloqueioDaLicenca = null;

function abrirJanelaAtivacao(mensagem = null) {
  mensagemDeBloqueioDaLicenca = mensagem;
  if (janelaAtivacao) return focar(janelaAtivacao);
  janelaAtivacao = criarJanela({ width: 520, height: 640, resizable: false });
  janelaAtivacao.loadFile(path.join(__dirname, "ativacao.html"), { query: { idioma: obterIdioma() } });
  janelaAtivacao.on("closed", () => {
    janelaAtivacao = null;
  });
}

// "primeira": sem config.json; "ajustes": aberta pela tela (configuracao.abrirAjustes).
function abrirJanelaDeConfiguracao(modo, aviso = null) {
  if (janelaConfiguracao) return focar(janelaConfiguracao);
  modoDaConfiguracao = modo;
  avisoDaConfiguracao = aviso;
  const comoAjustes = modo === "ajustes" && janelaPrincipal && !janelaPrincipal.isDestroyed();
  janelaConfiguracao = criarJanela({
    width: 600,
    height: 660,
    resizable: false,
    ...(comoAjustes ? { parent: janelaPrincipal, modal: true } : {}),
  });
  janelaConfiguracao.loadFile(path.join(__dirname, "primeiraAbertura.html"), { query: { idioma: obterIdioma() } });
  janelaConfiguracao.on("closed", () => {
    janelaConfiguracao = null;
  });
}

// Sobe o servidor (se preciso), espera e carrega a tela; erro → página de erro.
async function carregarTela(janela) {
  try {
    await gravarCookieDeAcesso();
    subirServidor();
    await esperarServidor();
    if (!janela.isDestroyed()) await janela.loadURL(urlDaTela());
  } catch (erro) {
    registrarNoLog("app", `Não foi possível abrir a tela: ${erro.message || erro}`);
    await mostrarErro(janela, t("main.servidorNaoIniciou"), String(erro.message || erro));
  }
}

// A primeira janela principal desta abertura do app nasce escondida se o Windows abriu o app no login.
let janelaPrincipalJaAbriu = false;

async function abrirJanelaPrincipal() {
  if (janelaPrincipal) return focar(janelaPrincipal);
  const abrirNaBandeja = !janelaPrincipalJaAbriu && bandeja.iniciadoNaBandeja();
  janelaPrincipalJaAbriu = true;
  const janela = criarJanela({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    show: false,
    botoesNativos: false,
    transparente: true,
  });
  janelaPrincipal = janela;
  janela.on("close", (evento) => {
    sairDoModoInvisivel();
    // Com Rotinas ativas a janela só se esconde na bandeja; o app segue rodando (electron/bandeja.js).
    bandeja.aoFecharJanela(evento, janela);
  });
  // Desligar o Windows ou encerrar a sessão não passa pelo before-quit: sem isto o
  // fechamento escondido seguraria o desligamento.
  janela.on("session-end", () => bandeja.marcarSaida());
  // Página recarregou/travou: o estado React volta a "normal", então o main
  // também precisa sair do modo invisível (senão o usuário fica preso).
  janela.webContents.on("did-start-navigation", (evento, _url, mesmoDoc, ehFramePrincipal) => {
    const principal = evento?.isMainFrame ?? ehFramePrincipal;
    const mesmo = evento?.isSameDocument ?? mesmoDoc;
    if (principal && !mesmo && modoInvisivel?.janela === janela) sairDoModoInvisivel();
    // A tela recarregou: o estado React da escuta manual voltou a "desligada".
    if (principal && !mesmo) escutaManualLigada = false;
  });
  janela.webContents.on("render-process-gone", () => {
    escutaManualLigada = false;
    if (modoInvisivel?.janela === janela) sairDoModoInvisivel();
  });
  janela.on("closed", () => {
    escutaManualLigada = false;
    if (janelaPrincipal === janela) janelaPrincipal = null;
  });
  vistasDaPrevia.anexar(janela);
  navegadorDoAgente.anexar(janela);
  maximizacoes.set(
    janela,
    criarMaximizacao(janela, screen, (maximizada) => {
      if (janela.isDestroyed() || janela.webContents.isDestroyed()) return;
      janela.webContents.send("janela:maximizada", maximizada);
    }),
  );
  // Primeira verificação de atualização ~2 s depois que a janela aparece
  // (iniciar() só agenda uma vez por abertura do app).
  janela.once("show", () => {
    if (servicoDeAtualizacao) servicoDeAtualizacao.iniciar();
  });

  // A tela só navega dentro da própria origem; o resto vai para o navegador.
  const origemDaTela = new URL(urlDaTela()).origin;
  janela.webContents.on("will-navigate", (evento, url) => {
    let origem = null;
    try {
      origem = new URL(url).origin;
    } catch {
      /* URL inválida: bloqueia */
    }
    if (origem !== origemDaTela) {
      evento.preventDefault();
      abrirNoNavegador(url);
    }
  });

  await carregarTela(janela);
  // Aberto no login ("Iniciar com o Windows"): só o ícone da bandeja aparece, e a
  // janela abre pelo menu dele. A primeira verificação de atualização não espera o "show".
  if (abrirNaBandeja) {
    telaDeCarregamento.fechar();
    if (servicoDeAtualizacao) servicoDeAtualizacao.iniciar();
    return;
  }
  if (!janela.isDestroyed()) janela.show();
  avisarDoTesteGratis();
}

// Um aviso por dia local ao abrir a janela principal.
function avisarDoTesteGratis() {
  if (!EXIGE_LICENCA) return;
  try {
    const st = licenca.status();
    const dias = st.diasRestantesDoTeste;
    if (!st.conectado || !(dias > 0) || !Notification.isSupported()) return;
    const hoje = new Date().toLocaleDateString("sv-SE");
    const arquivo = path.join(pastaDoUsuario(), "aviso-do-teste.txt");
    let ultimo = "";
    try {
      ultimo = fs.readFileSync(arquivo, "utf8").trim();
    } catch {
      /* nunca avisou */
    }
    if (ultimo === hoje) return;
    const unidade = t(dias === 1 ? "main.dia" : "main.dias");
    let body = t("main.testeGratis", { dias, unidade });
    let url = config.urlParaAssinar;
    if (st.testeAte) {
      const fim = new Date(st.testeAte).toLocaleString(obterIdioma() === "en" ? "en-US" : "pt-BR", { dateStyle: "short", timeStyle: "short" });
      body = t(st.cancelamentoAgendado ? "main.testeGratisFim" : "main.testeGratisCobranca", { dias, unidade, fim });
      url = config.urlDoPortalDoCliente;
    }
    const aviso = new Notification({ title: config.nomeExibido, body });
    aviso.on("click", () => {
      if (url) abrirNoNavegador(url);
    });
    aviso.show();
    fs.writeFileSync(arquivo, hoje, "utf8");
  } catch (erro) {
    registrarNoLog("app", `Não foi possível avisar do teste grátis: ${erro.message || erro}`);
  }
}

// Depois da licença: primeira abertura, ajustes (se a pasta dos projetos ou o
// claude.exe gravados sumiram) ou direto para a tela.
async function seguirAposLicenca() {
  const configuracao = lerConfiguracaoSegura();
  if (!configuracaoCompleta(configuracao)) {
    abrirJanelaDeConfiguracao("primeira");
    return;
  }
  const erros = validarConfiguracao(configuracao, { ehPasta, ehArquivo });
  if (erros.length > 0) {
    registrarNoLog("app", `Configuração local inválida: ${erros.join(" ")}`);
    abrirJanelaDeConfiguracao("ajustes", t("config.corrija", { erros: erros.join("\n") }));
    return;
  }
  await abrirJanelaPrincipal();
}

// Com a licença exigida, revalida de tempos em tempos com o app aberto; se
// bloquear, fecha a janela principal e volta à tela de ativação.
function ligarRevalidacaoDaLicenca() {
  licenca.iniciarRevalidacaoPeriodica({
    aoVerificarPrazo: (verificando) => {
      for (const janela of [janelaPrincipal, janelaConfiguracao]) {
        if (janela && !janela.isDestroyed()) janela.setEnabled(!verificando);
      }
    },
    aoBloquear: (detalhe) => {
      registrarNoLog("app", `Licença bloqueada com o app aberto (${detalhe?.motivo || "desconhecido"}).`);
      abrirJanelaAtivacao(detalhe?.mensagem || null);
      // Fecha de verdade (não esconde na bandeja): sem licença o app não pode seguir rodando as rotinas.
      if (janelaPrincipal && !janelaPrincipal.isDestroyed()) bandeja.fecharDeVerdade(janelaPrincipal);
      if (janelaConfiguracao && !janelaConfiguracao.isDestroyed()) janelaConfiguracao.close();
    },
  });
}

async function abrirConformeEstado() {
  if (EXIGE_LICENCA) {
    let liberado = false;
    let mensagem = null;
    try {
      const resultado = await licenca.liberadoParaAbrir();
      liberado = resultado.liberado;
      mensagem = resultado.detalhe?.mensagem || null;
    } catch (erro) {
      registrarNoLog("app", `Falha ao verificar a licença: ${erro.message || erro}`);
    }
    if (!liberado) {
      // Sem licença ainda (primeira abertura) não é erro: não mostra mensagem.
      abrirJanelaAtivacao(mensagem);
      return;
    }
    ligarRevalidacaoDaLicenca();
  }
  await seguirAposLicenca();
}

// ──────────────────────────────────────────────────────────────────────────
// Bandeja do Windows (electron/bandeja.js): com Rotinas ativas, fechar a janela
// a esconde na bandeja para elas continuarem rodando; menu Abrir / Iniciar com o
// Windows / Sair; notificação do Windows quando uma execução aguarda aprovação.
// A tela conta o que o app precisa saber por "rotinas:informar-situacao".
// ──────────────────────────────────────────────────────────────────────────
const bandeja = criarBandeja({
  app,
  Tray,
  Menu,
  Notification,
  nativeImage,
  caminhoDoIcone: path.join(__dirname, "icones", "icone.ico"),
  nomeDoApp: config.nomeExibido,
  // O login item abriria o Electron puro (sem o app) fora do app instalado, e o build de teste não pode se autoiniciar.
  inicioComOWindowsDisponivel: app.isPackaged && !BUILD_DE_TESTE,
  obterJanela: () => janelaPrincipal,
  abrirJanela: () => {
    abrirConformeEstado().catch((erro) => registrarNoLog("app", `Não foi possível abrir a janela: ${erro.message || erro}`));
  },
  sair: () => app.quit(),
  lerEstado: () => criarArquivoDeEstado(path.join(pastaDoUsuario(), "bandeja.json"), fs).ler(),
  gravarEstado: (estado) => criarArquivoDeEstado(path.join(pastaDoUsuario(), "bandeja.json"), fs).gravar(estado),
  registrar: (texto) => registrarNoLog("bandeja", texto),
});

// Só a janela principal conta as rotinas: { ativas, aguardandoAprovacao, pendentes: [{ id, rotina }] }.
ipcMain.handle("rotinas:informar-situacao", (evento, situacao) => {
  exigirJanelaPrincipal(evento);
  bandeja.informarSituacao(situacao);
});

// ──────────────────────────────────────────────────────────────────────────
// Notificação do fim do pedido (electron/notificacaoDoPedido.js): a tela avisa
// quando um pedido de Orquestrador termina, pergunta ou falha; o app notifica só
// com a janela principal fora de foco e fora do modo invisível, uma vez por
// pedido. O clique traz a janela e pede à tela o Orquestrador.
// ──────────────────────────────────────────────────────────────────────────
const notificacaoDoPedido = criarNotificacaoDoPedido({
  Notification,
  nomeDoApp: config.nomeExibido,
  obterJanela: () => janelaPrincipal,
  abrirJanela: () => {
    abrirConformeEstado().catch((erro) => registrarNoLog("app", `Não foi possível abrir a janela: ${erro.message || erro}`));
  },
  // No modo invisível a notificação apareceria numa tela compartilhada.
  silenciar: () => modoInvisivel !== null,
  // No Mac, focar a janela não ativa o app que está atrás de outro.
  trazerAppParaFrente: () => {
    if (mac.ehMac) app.focus({ steal: true });
  },
  registrar: (texto) => registrarNoLog("app", texto),
});

// Só a janela principal avisa: { chave, orquestradorId, tipo, nome, trecho } (conferido em normalizarAviso).
ipcMain.handle(CANAL_FIM_DO_PEDIDO, (evento, dados) => {
  exigirJanelaPrincipal(evento);
  return notificacaoDoPedido.avisar(dados);
});

// ──────────────────────────────────────────────────────────────────────────
// IPC — controles de janela.
// ──────────────────────────────────────────────────────────────────────────
function janelaDoEvento(evento) {
  return BrowserWindow.fromWebContents(evento.sender);
}

// Login OAuth das Integrações (GitHub, Slack, Notion): janela própria, sem Node, partição só
// dela. Abre a URL de autorização, fecha sozinha ao capturar o redirect (começa com
// `prefixoDeRetorno`) e devolve a URL de retorno completa (a tela a entrega ao servidor).
ipcMain.handle("integracoes:login-popup", (evento, dados) => {
  const { url, prefixoDeRetorno } = dados || {};
  const urlOk = typeof url === "string" && url.toLowerCase().startsWith("https://");
  // Retorno local (dev) ou um endereço https fixo com caminho (INTEGRACAO_REDIRECT_POPUP / servidor de
  // licenças): a janela o intercepta antes de carregar, então a página nem precisa existir.
  const retornoOk =
    typeof prefixoDeRetorno === "string" &&
    (/^http:\/\/(127\.0\.0\.1|localhost)[:/]/i.test(prefixoDeRetorno) ||
      /^https:\/\/[a-z0-9.-]+(:\d+)?\/[^\s]+$/i.test(prefixoDeRetorno));
  if (!urlOk || !retornoOk) {
    return Promise.reject(new Error(t("erros.loginInvalido")));
  }
  return new Promise((resolver, rejeitar) => {
    const pai = janelaDoEvento(evento);
    const janela = new BrowserWindow({
      width: 520,
      height: 720,
      parent: pai || undefined,
      modal: Boolean(pai),
      autoHideMenuBar: true,
      title: t("main.conectarIntegracao"),
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        partition: "integracoes-login",
      },
    });
    let terminou = false;
    const terminar = (valor, erro) => {
      if (terminou) return;
      terminou = true;
      if (!janela.isDestroyed()) janela.close();
      if (erro) rejeitar(erro);
      else resolver(valor);
    };
    const interceptar = (e, destino) => {
      if (destino.startsWith(prefixoDeRetorno)) {
        e.preventDefault();
        terminar(destino);
      }
    };
    janela.webContents.on("will-redirect", interceptar);
    janela.webContents.on("will-navigate", interceptar);
    janela.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    janela.on("closed", () => terminar(null, new Error("Login cancelado.")));
    janela.loadURL(url).catch((erro) => terminar(null, erro));
  });
});

ipcMain.handle("janela:minimizar", (e) => janelaDoEvento(e)?.minimize());
ipcMain.handle("janela:maximizar", (e) => {
  const j = janelaDoEvento(e);
  if (!j) return;
  const m = maximizacoes.get(j);
  if (m) return m.alternar();
  if (j.isMaximized()) j.unmaximize();
  else j.maximize();
});
ipcMain.handle("janela:fechar", (e) => janelaDoEvento(e)?.close());
ipcMain.handle("janela:esta-maximizada", (e) => {
  const j = janelaDoEvento(e);
  if (!j) return false;
  return maximizacoes.get(j)?.estaMaximizada() ?? j.isMaximized();
});

// A janela principal é transparente, então maximiza "na mão" (electron/maximizacao.js),
// que também avisa a tela ("janela:maximizada") para o botão trocar o ícone.
const maximizacoes = new WeakMap();

// ──────────────────────────────────────────────────────────────────────────
// IPC — licença. Após ativar com sucesso, segue para a configuração/tela.
// ──────────────────────────────────────────────────────────────────────────
// Ativação por código inclui o teste Stripe. O teste só por e-mail é legado.
async function aoEntrarComSucesso(resultado) {
  if (resultado.ok) {
    ligarRevalidacaoDaLicenca();
    await seguirAposLicenca();
    if (janelaAtivacao) janelaAtivacao.close();
  }
  return resultado;
}
let revalidacaoDaAtivacao = null;
ipcMain.handle("licenca:revalidar", (evento) => {
  const janela = janelaAtivacao;
  const negado = { ok: false, motivo: "sem-licenca" };
  if (!janela || janela.isDestroyed() || evento.sender !== janela.webContents
      || evento.senderFrame !== janela.webContents.mainFrame) return negado;
  if (revalidacaoDaAtivacao) return revalidacaoDaAtivacao;
  if (!licenca.status().pagamentoPendente) return negado;
  revalidacaoDaAtivacao = licenca.validar().then((resultado) => {
    if (janela !== janelaAtivacao || janela.isDestroyed()) return negado;
    if (resultado.ok) {
      if (!licenca.status().conectado) return negado;
      return aoEntrarComSucesso({ ok: true });
    }
    return { ok: false, motivo: resultado.motivo, mensagem: resultado.mensagem };
  }).finally(() => {
    revalidacaoDaAtivacao = null;
  });
  return revalidacaoDaAtivacao;
});
ipcMain.handle("licenca:ativar", async (_e, dados) =>
  aoEntrarComSucesso(
    await licenca.ativar({
      email: dados?.email,
      codigo: dados?.codigo,
      substituirOutraMaquina: dados?.substituirOutraMaquina === true,
    }),
  ),
);
ipcMain.handle("licenca:iniciar-teste", async (_e, email) => aoEntrarComSucesso(await licenca.iniciarTeste(email)));
// Entrada por código enviado ao e-mail: DESLIGADA (ENTRADA_POR_EMAIL em
// licenca.js); estes canais respondem "entrada-por-email-desligada" até lá.
ipcMain.handle("licenca:pedir-codigo", (_e, email) => licenca.pedirCodigo(email));
ipcMain.handle("licenca:entrar", async (_e, dados) =>
  aoEntrarComSucesso(
    await licenca.entrar({
      email: dados?.email,
      codigo: dados?.codigo,
      substituirOutraMaquina: dados?.substituirOutraMaquina === true,
    }),
  ),
);
ipcMain.handle("licenca:sair", async () => {
  licenca.pararRevalidacao();
  return licenca.sair();
});
ipcMain.handle("licenca:status", () => licenca.status());
ipcMain.handle("licenca:bloqueio", () => mensagemDeBloqueioDaLicenca);
// Links da tela de ativação: só os endereços do config.js (nunca texto vindo da tela).
ipcMain.handle("licenca:abrir-link", (_e, qual) => {
  const url = qual === "assinar" ? config.urlParaAssinar : qual === "portal" ? config.urlDoPortalDoCliente : null;
  if (!url) return false;
  abrirNoNavegador(url);
  return true;
});
ipcMain.handle("licenca:links", () => ({
  assinar: Boolean(config.urlParaAssinar),
  portal: Boolean(config.urlDoPortalDoCliente),
  // A tela esconde a aba "Teste grátis" quando false (config.testeGratis).
  testeGratis: config.testeGratis === true,
}));

// ──────────────────────────────────────────────────────────────────────────
// Vista nativa da prévia (electron/vistaDaPrevia.js): endereços externos num
// WebContentsView com a sessão `persist:previa`. Os IPC só valem se vierem do
// quadro principal da janela principal.
// ──────────────────────────────────────────────────────────────────────────
const vistasDaPrevia = criarVistasDaPrevia({
  WebContentsView,
  session,
  shell,
  janelaPrincipal: () => janelaPrincipal,
  eDaJanelaPrincipal: (evento) =>
    Boolean(janelaPrincipal) &&
    !janelaPrincipal.isDestroyed() &&
    evento.sender === janelaPrincipal.webContents &&
    evento.senderFrame === janelaPrincipal.webContents.mainFrame,
  bloqueada: () => modoInvisivel !== null,
  nomeDoApp: app.getName(),
  registrar: (texto) => registrarNoLog("previa", texto),
});

ipcMain.handle("previa:abrir", (evento, dados) => vistasDaPrevia.aoAbrir(evento, dados));
ipcMain.on("previa:retangulo", (evento, dados) => vistasDaPrevia.aoMoverRetangulo(evento, dados));
ipcMain.handle("previa:ativar", (evento, dados) => vistasDaPrevia.aoAtivar(evento, dados));
ipcMain.handle("previa:recarregar", (evento, dados) => vistasDaPrevia.aoRecarregar(evento, dados));
ipcMain.handle("previa:voltar", (evento, dados) => vistasDaPrevia.aoVoltar(evento, dados));
ipcMain.handle("previa:avancar", (evento, dados) => vistasDaPrevia.aoAvancar(evento, dados));
ipcMain.handle("previa:fechar", (evento, dados) => vistasDaPrevia.aoFechar(evento, dados));
ipcMain.handle("previa:sair-das-contas", (evento) => vistasDaPrevia.aoSairDasContas(evento));

// ──────────────────────────────────────────────────────────────────────────
// Navegador do agente (electron/navegadorDoAgente.js): um Chromium por
// Orquestrador, controlado pelos agentes por ferramentas MCP. Os comandos
// chegam do servidor (utilityProcess) por `navegador:comando`; os IPC abaixo
// são da tela (posicionar o nó, mostrar, ocultar, pausar/assumir, voltar,
// avançar, recarregar, fechar) e só valem se vierem do quadro principal da
// janela principal.
// ──────────────────────────────────────────────────────────────────────────
const navegadorDoAgente = criarNavegadorDoAgente({
  WebContentsView,
  session,
  janelaPrincipal: () => janelaPrincipal,
  eDaJanelaPrincipal: (evento) =>
    Boolean(janelaPrincipal) &&
    !janelaPrincipal.isDestroyed() &&
    evento.sender === janelaPrincipal.webContents &&
    evento.senderFrame === janelaPrincipal.webContents.mainFrame,
  bloqueada: () => modoInvisivel !== null,
  nomeDoApp: app.getName(),
  registrar: (texto) => registrarNoLog("navegador", texto),
});

// Controle do computador (electron/controleDoComputador.js): só Windows nesta
// versão. Ctrl+Alt+Esc (registrado só enquanto há controle) para tudo.
const controleDoComputador = criarControleDoComputador({
  plataforma: process.platform,
  screen,
  desktopCapturer,
  globalShortcut,
  BrowserWindow,
  carregarNut: () => require("@nut-tree-fork/nut-js"),
  executarPowerShell: criarExecutorDePowerShell(execFile),
  fs,
  path,
  pastaDeVideos: () => path.join(app.getPath("videos"), "Go subagents"),
  janelasDoApp: () => BrowserWindow.getAllWindows(),
  deveFicarProtegida: (janela) => modoInvisivel !== null && modoInvisivel.janela === janela,
  pidDoApp: process.pid,
  nomesDoApp: [app.getName(), "go subagents", "electron"],
  idioma: () => obterIdioma(),
  registrar: (texto) => registrarNoLog("computador", texto),
});

ipcMain.on("navegador-do-agente:posicionar",(evento, dados) => navegadorDoAgente.aoPosicionar(evento, dados));
ipcMain.handle("navegador-do-agente:mostrar", (evento, dados) => navegadorDoAgente.aoMostrar(evento, dados));
ipcMain.handle("navegador-do-agente:ocultar", (evento, dados) => navegadorDoAgente.aoOcultar(evento, dados));
ipcMain.handle("navegador-do-agente:pausar", (evento, dados) => navegadorDoAgente.aoPausar(evento, dados));
ipcMain.handle("navegador-do-agente:retomar", (evento, dados) => navegadorDoAgente.aoRetomar(evento, dados));
ipcMain.handle("navegador-do-agente:voltar", (evento, dados) => navegadorDoAgente.aoVoltar(evento, dados));
ipcMain.handle("navegador-do-agente:avancar", (evento, dados) => navegadorDoAgente.aoAvancar(evento, dados));
ipcMain.handle("navegador-do-agente:recarregar", (evento, dados) => navegadorDoAgente.aoRecarregar(evento, dados));
ipcMain.handle("navegador-do-agente:fechar", (evento, dados) => navegadorDoAgente.aoFechar(evento, dados));
ipcMain.handle("navegador-do-agente:estados", (evento) => navegadorDoAgente.aoPedirEstados(evento));
ipcMain.handle("navegador-do-agente:foto", (evento, dados) => navegadorDoAgente.aoPedirFoto(evento, dados));

// ──────────────────────────────────────────────────────────────────────────
// IPC — atualização automática (tela principal). Fora do app instalado,
// obter/verificar devolvem situacao "indisponivel" com a versão atual.
// ──────────────────────────────────────────────────────────────────────────
function exigirJanelaPrincipal(evento) {
  if (!janelaPrincipal || janelaPrincipal.isDestroyed() || evento.sender !== janelaPrincipal.webContents) {
    throw new Error("Operação permitida só na janela principal.");
  }
}

ipcMain.handle("atualizacao:obter", () => estadoDaAtualizacao());
// Dispara a verificação e devolve o estado logo em seguida (não espera o download).
ipcMain.handle("atualizacao:verificar", () => {
  if (!servicoDeAtualizacao) return estadoDaAtualizacao();
  try {
    return servicoDeAtualizacao.verificar({ manual: true });
  } catch (erro) {
    registrarNoLog("atualizacao", `Falha ao verificar a atualização: ${erro.message || erro}`);
    return estadoDaAtualizacao();
  }
});
// Só na situação "pronta" (ou "aguardando"): encerra o servidor e instala,
// reabrindo o app depois. `{ forcar }`: sem ele e com orquestradores
// trabalhando, não reinicia. Devolve { iniciou, orquestradoresTrabalhando }.
ipcMain.handle("atualizacao:instalar-agora", async (evento, opcoes) => {
  exigirJanelaPrincipal(evento);
  if (!servicoDeAtualizacao) return { iniciou: false, orquestradoresTrabalhando: 0 };
  const forcar = Boolean(opcoes && typeof opcoes === "object" && opcoes.forcar === true);
  return servicoDeAtualizacao.instalarAgora({ forcar });
});
// Espera os orquestradores terminarem ("aguardando") e então instala.
ipcMain.handle("atualizacao:instalar-quando-livre", (evento) => {
  exigirJanelaPrincipal(evento);
  return servicoDeAtualizacao ? servicoDeAtualizacao.instalarQuandoLivre() : estadoDaAtualizacao();
});
// Desiste da espera: volta para "pronta".
ipcMain.handle("atualizacao:cancelar-espera", (evento) => {
  exigirJanelaPrincipal(evento);
  return servicoDeAtualizacao ? servicoDeAtualizacao.cancelarEspera() : estadoDaAtualizacao();
});

// ──────────────────────────────────────────────────────────────────────────
// Modo invisível da janela principal: fundo transparente, sempre no topo,
// fora de capturas de tela, cliques passando para os apps atrás (a tela liga
// a captura de mouse só sobre as áreas `[data-area-clicavel]` do chat; nos
// vãos transparentes o clique passa). A janela continua cobrindo o monitor.
//
// Atalhos globais (tabela em atalhosDoModoInvisivel.js), como no Perssua:
//  - Ctrl+\ (SEMPRE registrado, do ready ao will-quit): fora do modo, entra; no
//    modo, oculta/mostra o overlay SEM sair (setOpacity(0) + cliques passando +
//    rastreio do mouse pausado; não usa hide() para a escuta de áudio da tela
//    não sofrer backgroundThrottling). Ao sair do modo a opacidade volta a 1.
//  - Só no modo (e inertes enquanto oculto, menos o de sair): Ctrl+Shift+I sai,
//    Ctrl+Shift+S captura a tela, Ctrl+Shift+Enter / Space, Ctrl+Alt+setas /
//    PageUp / PageDown / + / - viram ações enviadas à tela ("modo-invisivel:atalho").
//
// Foco: no modo a janela é setFocusable(false), para não ativar nem roubar o
// teclado do app de trás (no Windows ela ainda recebe cliques do mouse). A tela
// pede o foco por "modo-invisivel:definir-focavel" (campo de texto) ou pelo
// Ctrl+Shift+Space. Atenção: setFocusable em tempo de execução tem falhas
// conhecidas no Windows (o estado pode não refletir de imediato); por isso tudo
// é defensivo (try/catch + log) e o modo continua funcionando se falhar.
//
// A janela principal já nasce `transparent: true`; o fundo opaco do modo
// normal vem do CSS (html/body/#root), e o modo invisível só o torna transparente.
// ──────────────────────────────────────────────────────────────────────────
let modoInvisivel = null; // { janela, anterior, rastreio, oculto } enquanto ativo

function enviarAcaoDoAtalho(acao) {
  const atual = modoInvisivel;
  if (atual && !atual.janela.isDestroyed()) atual.janela.webContents.send("modo-invisivel:atalho", acao);
}

function definirFocavelDoModoInvisivel(focavel) {
  const atual = modoInvisivel;
  if (!atual || atual.janela.isDestroyed()) return;
  const { janela } = atual;
  try {
    if (focavel) {
      janela.setFocusable(true);
      janela.focus();
      janela.webContents.focus();
      // No Windows, focar (SetForegroundWindow) uma janela skipTaskbar às vezes faz o
      // Explorer reinserir o ícone na barra de tarefas mesmo já tendo sido escondido
      // ao entrar no modo; reforça aqui. E tirar o WS_EX_NOACTIVATE (setFocusable(true))
      // às vezes só vale no próximo quadro: sem reforçar, o campo não ganha o teclado no
      // primeiro clique (ver ADR-42, "falhas conhecidas do setFocusable em tempo de execução").
      janela.setSkipTaskbar(true);
      setImmediate(() => {
        if (modoInvisivel === atual && !janela.isDestroyed()) {
          janela.setSkipTaskbar(true);
          // O ganho de foco também pode fazer a janela cair de nível (perder o "sempre no topo")
          // momentaneamente; reforça junto com o skipTaskbar, no mesmo quadro seguinte.
          janela.setAlwaysOnTop(true, "screen-saver");
          if (atual.janela.isFocusable() && !janela.isFocused()) {
            janela.focus();
            janela.webContents.focus();
          }
        }
      });
    } else {
      janela.setFocusable(false);
      if (janela.isFocused()) janela.blur();
    }
  } catch (erro) {
    registrarNoLog("app", `Falha ao alterar o foco do modo invisível: ${erro.message || erro}`);
  }
}

function definirOcultoDoModoInvisivel(oculto) {
  const atual = modoInvisivel;
  if (!atual || atual.janela.isDestroyed() || atual.oculto === oculto) return;
  atual.oculto = oculto;
  const { janela, rastreio } = atual;
  if (oculto) {
    definirFocavelDoModoInvisivel(false);
    janela.setOpacity(0);
    janela.setIgnoreMouseEvents(true, { forward: true });
    rastreio.pausar(true);
  } else {
    janela.setOpacity(1);
    rastreio.pausar(false);
  }
  janela.webContents.send("modo-invisivel:oculto", oculto);
}

// Ctrl+\ e o botão da tela.
function alternarModoInvisivel() {
  if (!modoInvisivel) {
    entrarNoModoInvisivel();
    return;
  }
  definirOcultoDoModoInvisivel(!modoInvisivel.oculto);
}

// Atalho global: não rouba o foco do app de trás; manda o quadro à tela.
async function capturarAgoraPorAtalho() {
  const atual = modoInvisivel;
  if (!atual) return;
  try {
    const captura = await capturarQuadroAtual();
    if (atual.janela && !atual.janela.isDestroyed()) {
      atual.janela.webContents.send("modo-invisivel:quadro-capturado", captura);
    }
  } catch (erro) {
    registrarNoLog("captura", `Falha ao capturar pelo atalho: ${erro.message || erro}`);
  }
}

function avisarModoInvisivel(janela, ativo) {
  if (janela && !janela.isDestroyed()) janela.webContents.send("modo-invisivel:estado", ativo);
}

function entrarNoModoInvisivel() {
  if (modoInvisivel || !janelaPrincipal || janelaPrincipal.isDestroyed()) return;
  const janela = janelaPrincipal;
  const anterior = {
    bounds: janela.getBounds(),
    maximizada: maximizacoes.get(janela)?.estaMaximizada() ?? janela.isMaximized(),
    alwaysOnTop: janela.isAlwaysOnTop(),
    skipTaskbar: false, // a janela principal nunca nasce com skipTaskbar (o Electron não tem getter)
  };
  modoInvisivel = { janela, anterior };
  // A vista nativa da prévia é uma camada por cima da tela: some no modo invisível.
  vistasDaPrevia.desativarTodas();
  // O navegador do agente sai da janela (que fica transparente) e segue pintando fora dela.
  navegadorDoAgente.reaplicarTodas();
  // Maximizada fica como está (cobre o monitor); os bounds só são restaurados se não estava.
  janela.setAlwaysOnTop(true, "screen-saver");
  janela.setContentProtection(true);
  // Some da barra de tarefas; no Windows o Alt+Tab acompanha o skipTaskbar na maioria dos casos
  // (não há API JS dedicada para janela-ferramenta sem módulo nativo).
  janela.setSkipTaskbar(true);
  janela.setIgnoreMouseEvents(true, { forward: true });
  // O encaminhamento de mouse do Electron não entrega mouseenter no Windows: o main
  // decide pela posição do cursor se a janela recebe o clique (ver mouseDoModoInvisivel.js).
  modoInvisivel.rastreio = iniciarRastreioDoMouse({ janela, screen });
  modoInvisivel.rastreio.definir(false);
  modoInvisivel.oculto = false;
  janela.setOpacity(1);
  // Não ativa nem rouba o teclado do app de trás (ver comentário do bloco).
  definirFocavelDoModoInvisivel(false);
  atalhosDoModoInvisivel.registrarDoModo();
  registrarNoLog("app", "Modo invisível ligado.");
  avisarModoInvisivel(janela, true);
}

function sairDoModoInvisivel() {
  if (!modoInvisivel) return;
  const { janela, anterior, rastreio, oculto } = modoInvisivel;
  modoInvisivel = null;
  if (rastreio) rastreio.parar();
  atalhosDoModoInvisivel.desregistrarDoModo();
  if (janela.isDestroyed()) return;
  // O navegador do agente volta para baixo da tela (a janela deixou de ser transparente).
  navegadorDoAgente.reaplicarTodas();
  janela.setOpacity(1);
  try {
    janela.setFocusable(true);
  } catch (erro) {
    registrarNoLog("app", `Falha ao devolver o foco à janela: ${erro.message || erro}`);
  }
  if (oculto) janela.webContents.send("modo-invisivel:oculto", false);
  janela.setIgnoreMouseEvents(false);
  janela.setContentProtection(false);
  janela.setSkipTaskbar(anterior.skipTaskbar);
  janela.setAlwaysOnTop(anterior.alwaysOnTop);
  const maximizadaAgora = maximizacoes.get(janela)?.estaMaximizada() ?? janela.isMaximized();
  if (!anterior.maximizada && !maximizadaAgora) janela.setBounds(anterior.bounds);
  registrarNoLog("app", "Modo invisível desligado.");
  avisarModoInvisivel(janela, false);
}

ipcMain.handle("modo-invisivel:entrar", (evento) => {
  exigirJanelaPrincipal(evento);
  entrarNoModoInvisivel();
});
ipcMain.handle("modo-invisivel:sair", (evento) => {
  exigirJanelaPrincipal(evento);
  sairDoModoInvisivel();
});
ipcMain.handle("modo-invisivel:alternar", (evento) => {
  exigirJanelaPrincipal(evento);
  alternarModoInvisivel();
});
// Só tem efeito no modo invisível.
ipcMain.handle("modo-invisivel:definir-focavel", (evento, focavel) => {
  exigirJanelaPrincipal(evento);
  definirFocavelDoModoInvisivel(focavel === true);
});

// Instâncias dos atalhos globais (registro permanente no ready; os do modo ao entrar/sair).
const atalhosDoModoInvisivel = criarAtalhosDoModoInvisivel({
  globalShortcut,
  registrarNoLog,
  tratadores: {
    alternar: alternarModoInvisivel,
    sair: sairDoModoInvisivel,
    capturar: capturarAgoraPorAtalho,
    focar: () => {
      definirFocavelDoModoInvisivel(true);
      enviarAcaoDoAtalho("focar-campo");
    },
    enviarAcao: enviarAcaoDoAtalho,
    estaOculto: () => Boolean(modoInvisivel?.oculto),
  },
});
// A tela consulta ao montar (o ChatRapido remonta ao alternar fixo/flutuante e
// perderia o estado, que antes só chegava pelo aviso "modo-invisivel:estado").
ipcMain.handle("modo-invisivel:consultar", (evento) => {
  exigirJanelaPrincipal(evento);
  return modoInvisivel !== null;
});
ipcMain.handle("modo-invisivel:capturar-mouse", (evento, capturar) => {
  exigirJanelaPrincipal(evento);
  if (!modoInvisivel) return;
  // O rastreio pelo cursor é quem decide; o pedido da tela só o mantém em sincronia.
  modoInvisivel.rastreio.definir(capturar);
});
function capturarQuadroAtual() {
  if (!modoInvisivel) throw new Error(t("erros.capturaSemModoInvisivel"));
  return capturarTela({
    desktopCapturer,
    screen,
    janela: modoInvisivel.janela,
    janelaProtegida: process.platform === "win32" || process.platform === "darwin",
    registrar: (texto) => registrarNoLog("captura", texto),
  });
}
ipcMain.handle("tela:capturar", (evento) => {
  exigirJanelaPrincipal(evento);
  return capturarQuadroAtual();
});
ipcMain.handle("modo-invisivel:capturar-agora", (evento) => {
  exigirJanelaPrincipal(evento);
  return capturarQuadroAtual();
});
app.on("will-quit", () => {
  // Segunda instância (sem o lock) sai antes do ready: globalShortcut e o resto ainda não podem ser usados.
  if (!app.isReady()) return;
  sairDoModoInvisivel();
  navegadorDoAgente.destruirTodas();
  controleDoComputador.encerrar();
  globalShortcut.unregisterAll();
  // Sem isto o ícone fica fantasma na bandeja até o mouse passar por cima.
  bandeja.encerrar();
});

// Escuta no modo invisível (electron/escutaDoModoInvisivel.js): responde ao
// getDisplayMedia da tela principal com a tela do monitor da janela e o áudio
// do sistema ("loopback", só no Windows). Recusa todo o resto. Sem permission
// handlers: o getUserMedia do microfone (ditado) segue o padrão do Electron.
// Escuta ligada pelo botão da tela, fora do modo invisível. Só o frame
// principal da janela principal pode ligar/desligar.
ipcMain.handle("escuta:definir-ligada", (evento, ligada) => {
  exigirJanelaPrincipal(evento);
  if (!vemDaJanelaPrincipal(evento.senderFrame, janelaPrincipal)) {
    throw new Error("Operação permitida só no frame principal da janela principal.");
  }
  escutaManualLigada = ligada === true;
});
// Motor nativo de transcrição (electron/transcricaoNativa.js): Whisper no
// onnxruntime-node dentro de um utilityProcess. A tela pede a porta; o principal
// repassa as mensagens ao utilitário (que sobe sob demanda e sai quando ocioso
// sem fechar a porta). Só o frame principal da janela principal conecta.
function prepararTranscricaoNativa() {
  transcricaoNativa = criarTranscricaoNativa({
    utilityProcess,
    MessageChannelMain,
    caminhoDoTranscritor: path.join(__dirname, "transcritorNativo.js"),
    pastaDosModelos: pastaDosModelos(pastaDoUsuario()),
    // Nunca dentro do app.asar (o Electron não aceita cwd lá dentro).
    pastaDeTrabalho: pastaDoUsuario(),
    disponivel: TRANSCRICAO_NATIVA_DISPONIVEL,
    // net.fetch usa os certificados do sistema (o fetch do Node falha atrás do proxy corporativo).
    baixarModelo: (pedido) => baixarModelo({ ...pedido, buscar: (url, opcoes) => redeDoElectron.fetch(url, opcoes) }),
    registrar: (texto) => registrarNoLog("transcricao", texto),
  });
  if (!TRANSCRICAO_NATIVA_DISPONIVEL) {
    registrarNoLog("transcricao", `Motor nativo indisponível: sem o binário do onnxruntime-node para ${process.platform}-${process.arch}.`);
  }
}
ipcMain.handle("transcricao:conectar", (evento) => {
  if (!transcricaoNativa) throw new Error(t("erros.motorNaoPreparado"));
  return transcricaoNativa.conectar(evento, janelaPrincipal);
});
app.on("quit", () => {
  if (transcricaoNativa) transcricaoNativa.encerrar();
});

function registrarEscutaDoModoInvisivel() {
  try {
    session.defaultSession.setDisplayMediaRequestHandler(
      criarRespostaAoPedidoDeMidia({
        desktopCapturer,
        screen,
        obterJanelaPrincipal: () => janelaPrincipal,
        modoInvisivelAtivo: () => modoInvisivel !== null,
        escutaManualLigada: () => escutaManualLigada,
        plataforma: process.platform,
        registrar: (texto) => registrarNoLog("escuta", texto),
      }),
      // O seletor do sistema (só macOS 15+) ignoraria o handler; aqui não é usado.
      { useSystemPicker: false },
    );
  } catch (erro) {
    registrarNoLog("escuta", `Falha ao registrar a escuta do modo invisível: ${erro.message || erro}`);
  }
}

// ──────────────────────────────────────────────────────────────────────────
// IPC — configuração (usado pela tela principal).
// ──────────────────────────────────────────────────────────────────────────
function idiomaDoSistema() {
  return idiomaDoLocale(app.getPreferredSystemLanguages?.()[0] ?? app.getLocale());
}

// A preferência precisa estar disponível antes da primeira janela, mesmo sem servidor.
function idiomaInicial() {
  try {
    const salvo = fs.readFileSync(path.join(pastaDoUsuario(), "idioma.txt"), "utf8").trim();
    if (salvo === "pt-BR" || salvo === "en") return salvo;
  } catch (erro) {
    if (erro.code !== "ENOENT") registrarNoLog("idioma", erro.message);
  }
  return idiomaDoSistema();
}

ipcMain.on("idioma:definir", (evento, idioma) => {
  if (evento.sender !== janelaPrincipal?.webContents || evento.senderFrame !== evento.sender.mainFrame) return;
  if (idioma !== "pt-BR" && idioma !== "en" && idioma !== "sistema") return;
  const escolhido = idioma === "sistema" ? idiomaDoSistema() : idioma;
  if (escolhido !== obterIdioma()) {
    definirIdioma(escolhido);
    Menu.setApplicationMenu(mac.menuDoApp(Menu, config.nomeExibido));
    bandeja.atualizarIcone();
  }
  try {
    const arquivo = path.join(pastaDoUsuario(), "idioma.txt");
    if (idioma === "sistema") fs.rmSync(arquivo, { force: true });
    else fs.writeFileSync(arquivo, idioma, "utf8");
  } catch (erro) {
    registrarNoLog("idioma", erro.message);
  }
});

// O tema efetivo da tela (já resolvido: Automático vira claro ou escuro; o modo invisível segue o tema).
function temaInicial() {
  try {
    return interpretarTema(fs.readFileSync(path.join(pastaDoUsuario(), "tema.txt"), "utf8").trim()) ?? "escuro";
  } catch (erro) {
    if (erro.code !== "ENOENT") registrarNoLog("tema", erro.message);
    return "escuro";
  }
}

ipcMain.on("tema:definir", (evento, tema) => {
  if (evento.sender !== janelaPrincipal?.webContents || evento.senderFrame !== evento.sender.mainFrame) return;
  const novo = interpretarTema(tema);
  if (novo === null || novo === temaEfetivo) return;
  temaEfetivo = novo;
  try {
    fs.writeFileSync(path.join(pastaDoUsuario(), "tema.txt"), novo, "utf8");
  } catch (erro) {
    registrarNoLog("tema", erro.message);
  }
  for (const janela of BrowserWindow.getAllWindows()) {
    if (janela.isDestroyed()) continue;
    // A principal é transparente (o fundo vem do CSS): só as outras têm cor própria.
    if (janela !== janelaPrincipal) janela.setBackgroundColor(COR_BARRA());
    if (janela === janelaAtivacao || janela === janelaConfiguracao) {
      janela.setTitleBarOverlay?.({ color: COR_BARRA(), symbolColor: COR_SIMBOLOS(), height: ALTURA_DA_BARRA_DE_TITULO });
    }
  }
});

ipcMain.on("idioma:sistema", (evento) => {
  evento.returnValue = app.getPreferredSystemLanguages?.()[0] ?? app.getLocale();
});

ipcMain.handle("configuracao:obter", () => {
  const atual = lerConfiguracaoSegura();
  return {
    pastaRaizDosProjetos: atual ? atual.pastaRaizDosProjetos : "",
    caminhoDoClaudeCode: atual ? atual.caminhoDoClaudeCode : "",
    caminhoDoCodex: atual ? atual.caminhoDoCodex : "",
    caminhoDoCopilot: atual ? atual.caminhoDoCopilot : "",
    caminhoDoAntigravity: atual ? atual.caminhoDoAntigravity : "",
  };
});
ipcMain.handle("configuracao:abrir-ajustes", () => {
  abrirJanelaDeConfiguracao("ajustes");
});

// ──────────────────────────────────────────────────────────────────────────
// IPC — janela de primeira abertura / ajustes. Só aceito dessa janela: a tela
// principal não grava configuração nem dispara importações.
// ──────────────────────────────────────────────────────────────────────────
function exigirJanelaDeConfiguracao(evento) {
  if (!janelaConfiguracao || evento.sender !== janelaConfiguracao.webContents) {
    throw new Error("Operação permitida só na janela de configuração.");
  }
}

function historicoParaImportar(atual) {
  if (atual && atual.historicoImportadoDe) return null;
  const encontrado = localizarHistoricoAntigo({
    empacotado: app.isPackaged,
    pastaDoApp: app.getAppPath(),
    ambiente: process.env,
    destinoDados: pastaDeDados(),
  });
  return encontrado || (app.isPackaged ? mac.historicoDoRepositorio(lerPacoteDoApp(), ehPasta) : null);
}

// Caminho gravado; vazio, o CLI achado no PATH (o servidor também o acha assim).
function caminhoDoMotor(atual, campo, executavel) {
  return caminhoDoMotorNaTela(
    atual,
    campo,
    () => detectarCliDoWindows(executavel, process.env, ehArquivo) || mac.executavelDoPath(executavel, ehArquivo),
  );
}

ipcMain.handle("primeira-abertura:carregar", (e) => {
  exigirJanelaDeConfiguracao(e);
  const atual = lerConfiguracaoSegura();
  return {
    modo: modoDaConfiguracao,
    aviso: avisoDaConfiguracao,
    pastaRaizDosProjetos:
      (atual && atual.pastaRaizDosProjetos) || sugerirPastaDosProjetos(process.env, ehPasta) || "",
    caminhoDoClaudeCode: (atual && atual.caminhoDoClaudeCode) || detectarClaudeCode(process.env, ehArquivo) || mac.claudeCodeDoPath(ehArquivo) || "",
    // Campo gravado vazio (config.json de antes do motor) também detecta: o servidor usa o CLI do PATH de qualquer jeito.
    caminhoDoCodex: caminhoDoMotor(atual, "caminhoDoCodex", "codex"),
    caminhoDoCopilot: caminhoDoMotor(atual, "caminhoDoCopilot", "copilot"),
    caminhoDoAntigravity: caminhoDoMotor(atual, "caminhoDoAntigravity", "agy"),
    historicoAntigo: historicoParaImportar(atual),
    // Modo Simples: a pasta padrão é Documentos; o modo e a IA já escolhidos (null na primeira vez).
    pastaDocumentos: pastaDocumentosDoUsuario(),
    modoDoApp: atual ? atual.modoDoApp : null,
    motorPadrao: atual ? atual.motorPadrao : null,
  };
});

function pastaDocumentosDoUsuario() {
  try {
    return app.getPath("documents");
  } catch {
    return sugerirPastaDosProjetos(process.env, ehPasta) || "";
  }
}

// ──────────────────────────────────────────────────────────────────────────
// IPC — instalar e conectar a IA (Claude ou ChatGPT) sem terminal. Vale na
// janela de configuração (primeira abertura) e na principal (botão Entrar).
// ──────────────────────────────────────────────────────────────────────────
const CAMPO_DO_MOTOR = { claude: "caminhoDoClaudeCode", codex: "caminhoDoCodex" };

const motoresDoComputador = criarMotoresDoComputador({
  existe: ehArquivo,
  procurarNoPath: (nome) => detectarCliDoWindows(nome, process.env, ehArquivo) || mac.executavelDoPath(nome, ehArquivo),
  caminhoGravado: (motor) => {
    const atual = lerConfiguracaoSegura();
    return atual && CAMPO_DO_MOTOR[motor] ? atual[CAMPO_DO_MOTOR[motor]] : null;
  },
});

function exigirJanelaDosMotores(evento) {
  const deConfiguracao = janelaConfiguracao && evento.sender === janelaConfiguracao.webContents;
  const dePrincipal = janelaPrincipal && !janelaPrincipal.isDestroyed() && evento.sender === janelaPrincipal.webContents;
  if (!deConfiguracao && !dePrincipal) throw new Error("Operação permitida só nas janelas do app.");
}

function motorDaTela(valor) {
  if (!Object.prototype.hasOwnProperty.call(CAMPO_DO_MOTOR, valor)) {
    throw new Error(`IA desconhecida: ${String(valor)}.`);
  }
  return valor;
}

// Sem lançar pelo IPC (o Electron embrulha a mensagem): { ok, ...dados } ou { ok: false, codigo, mensagem }.
async function respostaDosMotores(acao) {
  try {
    return { ok: true, ...((await acao()) || {}) };
  } catch (erro) {
    return { ok: false, codigo: (erro && erro.codigo) || "erro", mensagem: (erro && erro.message) || String(erro) };
  }
}

function enviarSeViva(sender, canal, dados) {
  try {
    if (!sender.isDestroyed()) sender.send(canal, dados);
  } catch {
    /* a janela fechou no meio */
  }
}

// Com o config.json já gravado (botão Entrar da tela), guarda o caminho achado se o campo estiver vazio.
// O servidor só passa a usá-lo na próxima vez que subir.
function gravarCaminhoInstalado(motor, caminho) {
  const atual = lerConfiguracaoSegura();
  const campo = CAMPO_DO_MOTOR[motor];
  if (!atual || !campo || atual[campo]) return;
  try {
    gravarConfiguracaoLocal(pastaDoUsuario(), { ...atual, [campo]: caminho });
  } catch (erro) {
    registrarNoLog("app", `Falha ao gravar o caminho de ${motor}: ${erro.message || erro}`);
  }
}

ipcMain.handle("motores-do-computador:situacao", (e, motor) => {
  exigirJanelaDosMotores(e);
  return respostaDosMotores(() => motoresDoComputador.situacao(motorDaTela(motor)));
});

ipcMain.handle("motores-do-computador:instalar", (e, motor) => {
  exigirJanelaDosMotores(e);
  const sender = e.sender;
  return respostaDosMotores(async () => {
    const qual = motorDaTela(motor);
    registrarNoLog("app", `Instalando ${qual} pelo instalador oficial.`);
    const { caminho } = await motoresDoComputador.instalar(qual, (progresso) =>
      enviarSeViva(sender, "motores-do-computador:progresso", { motor: qual, ...progresso }),
    );
    registrarNoLog("app", `${qual} instalado em ${caminho}.`);
    gravarCaminhoInstalado(qual, caminho);
    return { caminho };
  });
});

ipcMain.handle("motores-do-computador:entrar", (e, motor) => {
  exigirJanelaDosMotores(e);
  const sender = e.sender;
  return respostaDosMotores(async () => {
    const qual = motorDaTela(motor);
    await motoresDoComputador.entrar(qual, (endereco) =>
      enviarSeViva(sender, "motores-do-computador:progresso", {
        motor: qual,
        etapa: "Abrimos o navegador para você entrar.",
        endereco,
      }),
    );
  });
});

ipcMain.handle("motores-do-computador:cancelar-entrada", (e, motor) => {
  exigirJanelaDosMotores(e);
  return motoresDoComputador.cancelarEntrada(motorDaTela(motor));
});

ipcMain.handle("motores-do-computador:abrir-endereco", async (e, endereco) => {
  exigirJanelaDosMotores(e);
  // Só os endereços de entrada das duas contas.
  if (typeof endereco !== "string" || !/^https:\/\/([\w-]+\.)*(claude\.ai|anthropic\.com|openai\.com|chatgpt\.com)\//.test(endereco)) {
    return false;
  }
  await shell.openExternal(endereco);
  return true;
});

ipcMain.handle("primeira-abertura:escolher-pasta", async (e, atual) => {
  exigirJanelaDeConfiguracao(e);
  const resultado = await dialog.showOpenDialog(janelaConfiguracao, {
    title: t("main.pastaRaiz"),
    properties: ["openDirectory"],
    defaultPath: typeof atual === "string" && ehPasta(atual) ? atual : undefined,
  });
  return resultado.canceled ? null : resultado.filePaths[0] || null;
});

function registrarEscolhaDeMotor(canal, titulo, nomeDoFiltro, extensoesDoWindows) {
  ipcMain.handle(canal, async (e, atual) => {
    exigirJanelaDeConfiguracao(e);
    const resultado = await dialog.showOpenDialog(janelaConfiguracao, {
      title: t(titulo),
      // No Mac o ~/.local/bin, onde ficam os CLIs, é oculto.
      properties: mac.ehMac ? ["openFile", "showHiddenFiles"] : ["openFile"],
      defaultPath: typeof atual === "string" && ehArquivo(atual) ? atual : undefined,
      filters:
        process.platform === "win32"
          ? [
              { name: nomeDoFiltro, extensions: extensoesDoWindows },
              { name: t("main.todosOsArquivos"), extensions: ["*"] },
            ]
          : [],
    });
    return resultado.canceled ? null : resultado.filePaths[0] || null;
  });
}

registrarEscolhaDeMotor(
  "primeira-abertura:escolher-claude-code",
  "main.ondeEstaClaude",
  "Claude Code",
  ["exe"],
);
registrarEscolhaDeMotor("primeira-abertura:escolher-codex", "main.ondeEstaCodex", "Codex", ["exe", "cmd", "bat"]);
registrarEscolhaDeMotor(
  "primeira-abertura:escolher-copilot",
  "main.ondeEstaCopilot",
  "GitHub Copilot CLI",
  ["exe", "cmd", "bat"],
);
registrarEscolhaDeMotor("primeira-abertura:escolher-antigravity", "main.ondeEstaAntigravity", "Antigravity CLI", [
  "exe",
  "cmd",
  "bat",
]);

ipcMain.handle("primeira-abertura:salvar", async (e, dados) => {
  exigirJanelaDeConfiguracao(e);
  if (salvandoConfiguracao) return { ok: false, erros: [t("config.aguarde")] };
  const entrada = dados && typeof dados === "object" ? dados : {};
  const erros = validarConfiguracao(entrada, { ehPasta, ehArquivo });
  if (erros.length > 0) return { ok: false, erros };

  salvandoConfiguracao = true;
  const janelaDaConfiguracao = janelaConfiguracao;
  const reconfigurando = Boolean(janelaPrincipal);
  try {
    const anterior = lerConfiguracaoSegura();
    let historicoImportadoDe = anterior ? anterior.historicoImportadoDe : null;

    // Com o servidor parado, nada grava nos dados enquanto a cópia acontece.
    if (reconfigurando) await pararServidor();

    if (entrada.importarHistorico === true) {
      // A origem é recalculada aqui: o main não confia num caminho vindo da tela.
      const origem = historicoParaImportar(anterior);
      if (origem) {
        const resumo = importarHistorico(origem, pastaDeDados());
        historicoImportadoDe = origem;
        registrarNoLog(
          "app",
          `Histórico importado de ${origem}: ${resumo.arquivosCopiados} arquivo(s) em ` +
            `${resumo.pastas.join(", ") || "nenhuma pasta"}; ${resumo.ignorados.length} já existiam e foram mantidos.`,
        );
      }
    }

    gravarConfiguracaoLocal(pastaDoUsuario(), {
      pastaRaizDosProjetos: entrada.pastaRaizDosProjetos,
      caminhoDoClaudeCode: entrada.caminhoDoClaudeCode,
      caminhoDoCodex: entrada.caminhoDoCodex,
      caminhoDoCopilot: entrada.caminhoDoCopilot,
      caminhoDoAntigravity: entrada.caminhoDoAntigravity,
      historicoImportadoDe,
      porta: (anterior && anterior.porta) || portaDaInstalacao,
      // A tela do Avançado não manda esses campos: valem os gravados (o normalizar descarta valores estranhos).
      modoDoApp: entrada.modoDoApp !== undefined ? entrada.modoDoApp : anterior ? anterior.modoDoApp : null,
      motorPadrao: entrada.motorPadrao !== undefined ? entrada.motorPadrao : anterior ? anterior.motorPadrao : null,
    });

    if (reconfigurando) {
      // Mesma porta e mesma chave: a tela só precisa recarregar.
      servidor.quedas = [];
      servidor.desistiu = false;
      if (janelaPrincipal) await carregarTela(janelaPrincipal);
    } else {
      await abrirJanelaPrincipal();
    }
    if (janelaDaConfiguracao && !janelaDaConfiguracao.isDestroyed()) janelaDaConfiguracao.close();
    return { ok: true };
  } catch (erro) {
    registrarNoLog("app", `Falha ao salvar a configuração: ${erro.message || erro}`);
    // Se o servidor foi parado para reconfigurar, volta com o que estiver gravado.
    if (reconfigurando && !servidor.filho) {
      try {
        subirServidor();
      } catch {
        /* a página de erro da tela principal aparece no próximo carregamento */
      }
    }
    return { ok: false, erros: [t("config.salvar", { erro: erro.message || erro })] };
  } finally {
    salvandoConfiguracao = false;
  }
});

// ──────────────────────────────────────────────────────────────────────────
// Ciclo de vida.
// ──────────────────────────────────────────────────────────────────────────
// Instância única (por pasta do usuário): um segundo lançamento foca a janela
// já aberta.
// Dados da pasta antiga (`electron .` antes da pasta única): copiados uma vez.
function trazerDadosDaPastaAntiga() {
  if (PASTA_DO_USUARIO_TROCADA) return;
  try {
    const resumo = copiarDaPastaAntiga({
      pastaNova: pastaDoUsuario(),
      pastaAntiga: path.join(app.getPath("appData"), NOME_DA_PASTA_ANTIGA),
    });
    if (resumo) {
      registrarNoLog(
        "app",
        `Copiados de ${resumo.de} para ${resumo.para}: config.json${resumo.copiouDados ? " e dados/" : ""}. A pasta antiga foi mantida.`,
      );
    }
  } catch (erro) {
    registrarNoLog("app", `Falha ao copiar os dados da pasta antiga: ${erro.message || erro}`);
  }
}

const conseguiuLock = app.requestSingleInstanceLock();
if (!conseguiuLock) {
  // Sem passar pelos handlers de saída (will-quit etc.), que só valem com o app pronto.
  app.exit(0);
} else {
  trazerDadosDaPastaAntiga();

  app.on("second-instance", () => {
    focar(janelaPrincipal || janelaConfiguracao || janelaAtivacao || telaDeCarregamento.janela());
  });

  app.whenReady().then(async () => {
    definirIdioma(idiomaInicial());
    temaEfetivo = temaInicial();
    // Mesmo appId do atalho do instalador: a barra de tarefas agrupa e mostra o ícone do app.
    if (process.platform === "win32") app.setAppUserModelId(config.appId);
    // Remove File/Edit/View/Window. No Mac o menu é quem faz Cmd+C/Cmd+V
    // funcionarem: volta só com o essencial (fora dele menuDoApp devolve null).
    Menu.setApplicationMenu(mac.menuDoApp(Menu, config.nomeExibido));
    // Logo de cara: a licença (rede), o servidor local e a página demoram e o usuário acharia que não abriu.
    telaDeCarregamento.abrir();
    // Antes de subir o servidor e da primeira abertura (que procura o `claude`).
    mac.carregarPathDoShell();
    // No Mac o ícone da janela não vale: o do Dock vem daqui fora do app empacotado.
    if (mac.ehMac && app.dock) app.dock.setIcon(path.join(__dirname, "icones", "icone.png"));
    // A sessão da licença é um segredo: cifrada com o cofre do sistema.
    const cifraDisponivel = safeStorage.isEncryptionAvailable();
    if (!cifraDisponivel) {
      registrarNoLog("licenca", "Cofre do sistema (safeStorage) indisponível: a sessão da licença ficará sem cifra.");
    }
    licenca.iniciar(pastaDoUsuario(), {
      log: registrarNoLog,
      ...(cifraDisponivel
        ? {
            cifrar: (texto) => safeStorage.encryptString(texto).toString("base64"),
            decifrar: (texto) => safeStorage.decryptString(Buffer.from(texto, "base64")),
          }
        : {}),
    });
    // Antes de abrir a janela principal (a sessão só existe depois do ready).
    registrarEscutaDoModoInvisivel();
    // Ctrl+\ (alternar o modo invisível) vale do ready até o will-quit.
    atalhosDoModoInvisivel.registrarPermanentes();
    try {
      prepararTranscricaoNativa();
    } catch (erro) {
      registrarNoLog("transcricao", `Falha ao preparar o motor nativo de transcrição: ${erro.message || erro}`);
    }
    // Sem atualização o app ainda abre: a falha só vai para o log.
    try {
      prepararAtualizacao();
    } catch (erro) {
      registrarNoLog("atualizacao", `Falha ao preparar a atualização automática: ${erro.message || erro}`);
    }
    // Versão baixada e não instalada na sessão anterior: instala agora, antes
    // da bandeja, do servidor e da janela principal; o app fecha e reabre já
    // atualizado. Qualquer falha (ou o tempo limite) segue a abertura normal.
    if (await instalarAtualizacaoBaixadaAoAbrir()) {
      // A instalação disparou: o app deve fechar em instantes. Se ele continuar
      // vivo (instalador que não iniciou e não avisou), não fica preso no aviso
      // "Atualizando…": passado o limite, segue a abertura normal.
      await new Promise((resolver) => setTimeout(resolver, TEMPO_PARA_O_APP_FECHAR_APOS_INSTALAR_MS));
      registrarNoLog(
        "atualizacao",
        "A instalação ao abrir foi disparada, mas o app não fechou; abrindo normalmente na versão atual.",
      );
      telaDeCarregamento.abrir();
      const aviso = janelaDoAvisoDeAtualizacao;
      if (aviso && !aviso.isDestroyed()) aviso.hide();
    }
    // Só no Windows; sem o ícone (falha ou outra plataforma) o app se comporta como antes.
    bandeja.iniciar();
    try {
      PORTA = await escolherPorta();
    } catch (erro) {
      telaDeCarregamento.fechar();
      dialog.showErrorBox(config.nomeExibido, t("main.portaIndisponivel", { erro: erro.message || erro }));
      app.quit();
      return;
    }
    try {
      await abrirConformeEstado();
    } catch (erro) {
      registrarNoLog("app", `Falha ao abrir o app: ${erro.message || erro}`);
      telaDeCarregamento.fechar();
      dialog.showErrorBox(config.nomeExibido, t("main.naoAbriu", { erro: erro.message || erro }));
      app.quit();
      return;
    }
    // Garantia: a tela de carregamento nunca fica presa depois da abertura.
    telaDeCarregamento.fechar();
    // O aviso da instalação ao abrir que não deu certo ficou só escondido.
    descartarAvisoDeAtualizacaoAoAbrir();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) abrirConformeEstado();
    });
  });

  app.on("window-all-closed", () => {
    // No macOS o app continua vivo sem janelas; o before-quit encerra depois.
    if (process.platform === "darwin") return;
    app.quit();
  });

  // Segura o fechamento até o servidor se desligar (ou o limite passar); as
  // janelas somem na hora. O "quit" fica como garantia.
  let servidorDesligado = false;
  app.on("before-quit", (evento) => {
    // Daqui em diante fechar a janela encerra de verdade, mesmo com Rotinas ativas (senão o "close" cancelaria a saída).
    bandeja.marcarSaida();
    // Mac com a versão em "pronta"/"aguardando": troca o app sem reabrir (a
    // tela promete "instala quando você fechar o app"). Uma vez só: o serviço
    // ignora o segundo before-quit e a saída do "Reiniciar agora".
    if (servicoDeAtualizacao) servicoDeAtualizacao.instalarAoFechar();
    if (servidorDesligado || !servidor.filho) {
      encerrarServidorAoFechar();
      return;
    }
    evento.preventDefault();
    for (const janela of BrowserWindow.getAllWindows()) janela.hide();
    desligarServidorComCalma().finally(() => {
      servidorDesligado = true;
      app.quit();
    });
  });
  app.on("quit", encerrarServidorAoFechar);
}

