"use strict";

// Atualização pelo botão no Mac, e a espera pelos orquestradores antes de
// reiniciar (esta vale no Windows e no Mac).
//
// No Mac o electron-updater não instala (o app não tem assinatura da Apple).
// Há dois modos, escolhidos por modoDaAtualizacaoDoMac (o main.js decide):
//
// MODO "git" (build de desenvolvimento: o `npm run dist:mac` grava
// "repositorioDoMac" e "commitDoMac" no package.json empacotado). O app se gera
// de novo a partir da pasta do código de onde veio:
//   1. Verificar: `git fetch <remoto> main` (remoto "upstream" se existir,
//      senão "origin") e compara <remoto>/main com o commit do app. Igual (ou o
//      app já à frente) → "em-dia".
//   2. Versão nova: confere antes que a pasta não tem alterações rastreadas sem
//      commit e que a branch avança direto (fast-forward); senão "erro" e nada
//      é alterado. Depois "baixando", com as etapas "Baixando o código" (merge
//      --ff-only, ou checkout --detach com o HEAD destacado), "Instalando
//      dependências" (npm ci e npm --prefix web ci, que seguem o
//      package-lock.json sem reescrevê-lo) e "Gerando o app"
//      (npm run dist:mac). Concluído → "pronta".
//   3. Instalar: um script desacoplado (trocarAppDoMac.sh) espera o app
//      fechar, guarda o .app atual num backup na pasta temporária, copia o novo
//      com `ditto` para a mesma pasta com o nome novo ("Go subagents.app"; um
//      "Orquestrador de Agentes.app" em uso vai para o backup e não fica para
//      trás) e o abre; o app encerra o servidor e sai. Fechar o app com
//      a versão em "pronta" (ou "aguardando") também troca, sem reabrir.
// Verificação automática (~10 s depois da janela e a cada 4 h, o intervalo do
// Windows). Um erro na busca automática (sem internet, pasta com alterações) só vai
// para o log; depois que a geração começou, um erro aparece sempre. Uma
// geração por vez.
//
// MODO "release" (build distribuído pelo `npm run dist:mac:release`, sem
// "repositorioDoMac"; assinado com o certificado próprio "Go SubAgents"):
//   1. Verificar: baixa por HTTPS o latest-mac.yml da última release do GitHub
//      (owner e repo do app-update.yml empacotado), seguindo redirecionamentos
//      só para hosts do GitHub, com tempo limite. `version` igual ou menor que
//      a do app (semver) → "em-dia".
//   2. Versão nova: "baixando" com percentual (etapa null, como no Windows) do
//      zip da arquitetura (process.arch) numa pasta temporária; confere tamanho
//      e sha512; extrai com `ditto -x -k`; exige `codesign --verify --deep
//      --strict`, o requisito designado (DR) do app em execução satisfeito pelo
//      app novo (impede instalar um app de outra origem) e
//      CFBundleShortVersionString igual à `version`. Qualquer falha → "erro" e
//      a pasta temporária é apagada. Tira a quarentena e fica "pronta".
//   3. Instalar: o mesmo trocarAppDoMac.sh do modo git.
// Um erro na busca ou no download automático só vai para o log; depois do
// download, uma falha de integridade ou de assinatura aparece sempre.
//
// Este módulo NÃO carrega o Electron: os comandos, a troca do app e o
// registro de processos chegam por injeção (testável com falsos).
//
// Estado público (o de electron/atualizacao.js com dois campos a mais, sempre
// presentes, também no Windows):
//   situacao: ... | "aguardando"  // pronta, esperando os orquestradores terminarem
//   etapa: string | null          // no Mac, em "verificando" e "baixando"; null no Windows
//   orquestradoresTrabalhando: number | null  // só em "aguardando"
// No Mac, modo git, "progresso" em "baixando" é null (indeterminado); no modo
// release é o percentual do download (0 a 100).

const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const https = require("node:https");
const os = require("node:os");
const path = require("node:path");
const { Transform } = require("node:stream");
const { pipeline } = require("node:stream/promises");

const { INTERVALO_ENTRE_VERIFICACOES_MS, estadoInicial, mensagemDoErro } = require("./atualizacao");
const { t } = require("./textos");

// No Mac a primeira verificação continua ~10 s depois da janela (a do Windows
// passou a ser mais cedo, por causa da instalação ao abrir).
const ATRASO_DA_PRIMEIRA_VERIFICACAO_MS = 10_000;

const INTERVALO_DA_ESPERA_MS = 15_000;

// Funções (e não constantes) porque o idioma só é definido depois que o módulo carrega.
const etapaProcurando = () => t("atualizacaoMac.etapaProcurando");
const etapaCodigo = () => t("atualizacaoMac.etapaCodigo");
const etapaDependencias = () => t("atualizacaoMac.etapaDependencias");
const etapaApp = () => t("atualizacaoMac.etapaApp");
const etapaConferindo = () => t("atualizacaoMac.etapaConferindo");

// Modo release: a publicação padrão (a mesma do build.publish), usada só se o
// app-update.yml empacotado faltar ou vier sem owner e repo.
const PUBLICACAO_PADRAO = Object.freeze({ owner: "Le3Dev", repo: "orquestrador-app" });
// O GitHub responde em github.com e redireciona os arquivos da release para
// release-assets.githubusercontent.com (antes objects.githubusercontent.com).
const HOSTS_DO_GITHUB = Object.freeze(["github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com"]);
const TEMPO_OCIOSO_DA_REDE_MS = 30_000;
const MAXIMO_DE_REDIRECIONAMENTOS = 5;
const LIMITE_DO_YML = 1024 * 1024;
const TEMPO_DA_EXTRACAO_MS = 10 * 60_000;
const TEMPO_DO_CODESIGN_MS = 5 * 60_000;

// Nome do app (build.productName). O antigo ainda vale: o app instalado segue
// "Orquestrador de Agentes.app" até a primeira troca, e um build gerado de um
// código mais antigo traz o nome antigo. A troca sempre termina no nome novo.
const NOME_DO_APP = "Go subagents";
const NOMES_ANTIGOS_DO_APP = Object.freeze(["Orquestrador de Agentes"]);

const TEMPO_DO_GIT_MS = 2 * 60_000;
const TEMPO_DAS_DEPENDENCIAS_MS = 20 * 60_000;
const TEMPO_DA_GERACAO_MS = 30 * 60_000;

// Guardado da saída de cada comando (para o fim do log na mensagem de erro).
const LIMITE_DA_SAIDA = 64 * 1024;
const LIMITE_DO_ARQUIVO_DE_LOG = 5 * 1024 * 1024;

// ──────────────────────────────────────────────────────────────────────────
// Funções puras.
// ──────────────────────────────────────────────────────────────────────────
function commitCurto(commit) {
  return typeof commit === "string" && commit.trim() ? commit.trim().slice(0, 7) : null;
}

function versaoComCommit(versao, commit) {
  const curto = commitCurto(commit);
  const base = String(versao || "");
  return curto ? `${base} (${curto})` : base;
}

// As últimas linhas não vazias, até `limite` caracteres.
function fimDoLog(texto, linhas = 15, limite = 1500) {
  const fim = String(texto || "")
    .split(/\r?\n/)
    .map((linha) => linha.trimEnd())
    .filter((linha) => linha.length > 0)
    .slice(-linhas)
    .join("\n");
  return fim.length > limite ? fim.slice(-limite) : fim;
}

// "upstream" se existir, senão "origin"; null sem nenhum dos dois.
function remotoPreferido(remotos) {
  const lista = (Array.isArray(remotos) ? remotos : String(remotos || "").split(/\r?\n/)).map((nome) => String(nome).trim());
  if (lista.includes("upstream")) return "upstream";
  if (lista.includes("origin")) return "origin";
  return null;
}

// A pasta do código gravada pelo dist:mac, se ainda for um repositório git.
function pastaDoCodigoDoMac(pacote, ehRepositorio) {
  if (!pacote || typeof pacote.repositorioDoMac !== "string" || !pacote.repositorioDoMac.trim()) return null;
  const pasta = pacote.repositorioDoMac.trim();
  try {
    return ehRepositorio(pasta) ? pasta : null;
  } catch {
    return null;
  }
}

// Qual atualização o app instalado do Mac usa:
//   { modo: "git", pastaDoCodigo }  build de desenvolvimento (repositorioDoMac
//                                   gravado e ainda um repositório git);
//   { modo: "release" }             build distribuído (sem repositorioDoMac);
//   null                            repositorioDoMac gravado, mas a pasta não é
//                                   mais um repositório ("indisponivel").
function modoDaAtualizacaoDoMac(pacote, ehRepositorio) {
  const gravado = Boolean(pacote && typeof pacote.repositorioDoMac === "string" && pacote.repositorioDoMac.trim());
  if (!gravado) return { modo: "release" };
  const pasta = pastaDoCodigoDoMac(pacote, ehRepositorio);
  return pasta ? { modo: "git", pastaDoCodigo: pasta } : null;
}

// "chave: valor" de uma linha de YAML simples (aspas simples ou duplas tiradas).
function lerParDoYaml(linha) {
  const casou = /^([A-Za-z0-9_.-]+):(?:\s+(.*))?$/.exec(String(linha).trim());
  if (!casou) return null;
  let valor = (casou[2] || "").trim();
  if (valor.length >= 2 && valor.startsWith("'") && valor.endsWith("'")) valor = valor.slice(1, -1).replace(/''/g, "'");
  else if (valor.length >= 2 && valor.startsWith('"') && valor.endsWith('"')) valor = valor.slice(1, -1).replace(/\\"/g, '"');
  return { chave: casou[1], valor };
}

// O latest-mac.yml do electron-builder: chaves no topo e a lista "files" de
// { url, sha512, size }. Só esse formato (sem depender de um parser de YAML).
function lerLatestMacYml(texto) {
  const info = { version: null, files: [] };
  let naLista = false;
  let atual = null;
  for (const bruta of String(texto || "").split(/\r?\n/)) {
    if (!bruta.trim() || bruta.trim().startsWith("#")) continue;
    const recuo = /^\s*/.exec(bruta)[0].length;
    let linha = bruta.trim();
    if (recuo === 0 && !linha.startsWith("-")) {
      atual = null;
      const par = lerParDoYaml(linha);
      naLista = Boolean(par && par.chave === "files" && par.valor === "");
      if (par && par.chave !== "files") info[par.chave] = par.valor;
      continue;
    }
    if (!naLista) continue;
    if (linha === "-" || linha.startsWith("- ")) {
      atual = {};
      info.files.push(atual);
      linha = linha.slice(1).trim();
      if (!linha) continue;
    }
    const par = atual && lerParDoYaml(linha);
    if (par) atual[par.chave] = par.valor;
  }
  info.files = info.files.map((arquivo) => ({
    url: typeof arquivo.url === "string" ? arquivo.url : "",
    sha512: typeof arquivo.sha512 === "string" ? arquivo.sha512 : "",
    size: /^\d+$/.test(String(arquivo.size || "")) ? Number(arquivo.size) : null,
  }));
  info.version = typeof info.version === "string" && info.version ? info.version : null;
  return info;
}

// owner e repo do app-update.yml empacotado (Contents/Resources), ou null.
function lerPublicacaoDoMac(texto) {
  const dados = {};
  for (const linha of String(texto || "").split(/\r?\n/)) {
    const par = /^\S/.test(linha) ? lerParDoYaml(linha) : null;
    if (par) dados[par.chave] = par.valor;
  }
  const valido = (nome) => typeof nome === "string" && /^[A-Za-z0-9_.-]+$/.test(nome);
  if ((dados.provider && dados.provider !== "github") || !valido(dados.owner) || !valido(dados.repo)) return null;
  return { owner: dados.owner, repo: dados.repo };
}

function urlDasAtualizacoesDoMac(publicacao) {
  const { owner, repo } = publicacao || PUBLICACAO_PADRAO;
  return `https://github.com/${owner}/${repo}/releases/latest/download`;
}

function partesDaVersao(versao) {
  const casou = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(String(versao || "").trim());
  if (!casou) return null;
  return { numeros: [Number(casou[1]), Number(casou[2]), Number(casou[3])], pre: casou[4] ? casou[4].split(".") : [] };
}

// Semver: -1, 0 ou 1 (a < b, igual, a > b); null se alguma não for semver.
function compararVersoes(a, b) {
  const pa = partesDaVersao(a);
  const pb = partesDaVersao(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i += 1) {
    if (pa.numeros[i] !== pb.numeros[i]) return pa.numeros[i] > pb.numeros[i] ? 1 : -1;
  }
  // Sem pré-lançamento vale mais que com (1.0.0 > 1.0.0-beta).
  if (!pa.pre.length || !pb.pre.length) return pa.pre.length === pb.pre.length ? 0 : pa.pre.length ? -1 : 1;
  for (let i = 0; i < Math.max(pa.pre.length, pb.pre.length); i += 1) {
    const x = pa.pre[i];
    const y = pb.pre[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    const nx = /^\d+$/.test(x);
    const ny = /^\d+$/.test(y);
    if (nx && ny) return Number(x) > Number(y) ? 1 : -1;
    if (nx !== ny) return nx ? -1 : 1;
    return x > y ? 1 : -1;
  }
  return 0;
}

// O zip da arquitetura pelo nome ("...-arm64.zip", "...-x64.zip"), ou null.
function escolherZipDaArquitetura(arquivos, arquitetura) {
  const fim = `-${String(arquitetura || "").toLowerCase()}.zip`;
  return (Array.isArray(arquivos) ? arquivos : []).find((arquivo) => arquivo && String(arquivo.url || "").toLowerCase().endsWith(fim)) || null;
}

// O requisito designado na saída de `codesign -d -r-` ("designated => ..."), ou null.
function requisitoDesignado(saida) {
  const casou = /^designated => (.+)$/m.exec(String(saida || ""));
  return casou ? casou[1].trim() : null;
}

// Um repositório git (pasta .git, ou arquivo .git de um worktree).
function ehRepositorioGit(pasta) {
  return fs.existsSync(path.join(pasta, ".git"));
}

function caminhoDoAppGerado(pastaDoCodigo, nomeDoApp) {
  return path.join(pastaDoCodigo, "dist_electron", "mac-arm64", `${nomeDoApp}.app`);
}

// O nome novo primeiro e depois os antigos, sem repetir.
function nomesAceitosDoApp(nomeDoApp = NOME_DO_APP) {
  return [...new Set([nomeDoApp, NOME_DO_APP, ...NOMES_ANTIGOS_DO_APP])];
}

// Onde o app fica depois da troca: a pasta do app em uso, com o nome novo
// ("/Applications/Orquestrador de Agentes.app" → "/Applications/Go subagents.app").
function caminhoDoAppInstalado(appAtual, nomeDoApp = NOME_DO_APP) {
  return path.join(path.dirname(appAtual), `${nomeDoApp}.app`);
}

// O .app extraído do zip: pelo nome novo, depois pelos antigos; sem nenhum
// deles, o único .app que vier (a assinatura é conferida do mesmo jeito).
// null se não houver um .app só para escolher.
function escolherAppExtraido(nomes, nomeDoApp = NOME_DO_APP) {
  const apps = (Array.isArray(nomes) ? nomes : []).filter((nome) => String(nome).endsWith(".app"));
  const conhecido = nomesAceitosDoApp(nomeDoApp)
    .map((nome) => `${nome}.app`)
    .find((nome) => apps.includes(nome));
  if (conhecido) return conhecido;
  return apps.length === 1 ? apps[0] : null;
}

// O ".app" que contém o executável (process.execPath), ou null.
function pastaDoAppPeloExecutavel(executavel) {
  const partes = String(executavel || "").split("/");
  for (let i = partes.length - 1; i > 0; i -= 1) {
    if (partes[i].endsWith(".app")) return partes.slice(0, i + 1).join("/");
  }
  return null;
}

function carimboDeData(data) {
  const dois = (n) => String(n).padStart(2, "0");
  return (
    `${data.getFullYear()}-${dois(data.getMonth() + 1)}-${dois(data.getDate())}-` +
    `${dois(data.getHours())}${dois(data.getMinutes())}${dois(data.getSeconds())}`
  );
}

function caminhoDoBackup(pastaTemporaria, nomeDoApp, data) {
  return path.join(pastaTemporaria, `${nomeDoApp} (backup ${carimboDeData(data)}).app`);
}

// Ambiente dos comandos: sem ELECTRON_RUN_AS_NODE (o npm e o electron-builder
// rodariam como o Node do Electron) e sem o git pedir senha no terminal.
function ambienteDosComandos(ambiente = process.env) {
  const copia = { ...ambiente };
  delete copia.ELECTRON_RUN_AS_NODE;
  copia.GIT_TERMINAL_PROMPT = "0";
  return copia;
}

function pidVivo(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (erro) {
    return Boolean(erro && erro.code === "EPERM");
  }
}

// Orquestradores com algum processo vivo no registro (processos-em-execucao.json:
// [{ pid, orquestradorId, sessaoId, iniciadoEm }]). Conta orquestradores, não
// processos: os subagentes de um mesmo orquestrador contam uma vez.
function contarOrquestradoresTrabalhando(processos, vivo = pidVivo) {
  const ids = new Set();
  for (const processo of Array.isArray(processos) ? processos : []) {
    if (!processo || typeof processo !== "object") continue;
    const { pid, orquestradorId } = processo;
    if (!Number.isInteger(pid) || pid <= 0 || !vivo(pid)) continue;
    ids.add(typeof orquestradorId === "string" && orquestradorId ? orquestradorId : `pid:${pid}`);
  }
  return ids.size;
}

// Sem arquivo (ou ilegível) não há ninguém trabalhando.
function lerProcessosEmExecucao(arquivo, lerArquivo = (caminho) => fs.readFileSync(caminho, "utf8")) {
  try {
    const conteudo = JSON.parse(lerArquivo(arquivo));
    return Array.isArray(conteudo) ? conteudo : [];
  } catch {
    return [];
  }
}

function detalheDoErro(erro) {
  if (erro == null) return "erro desconhecido";
  if (typeof erro === "string") return erro;
  return String(erro.message || erro);
}

// Completa um estado com os campos do contrato novo (no Windows chegam sem eles).
function completarEstado(estado) {
  return {
    ...estado,
    etapa: typeof estado.etapa === "string" ? estado.etapa : null,
    orquestradoresTrabalhando: Number.isInteger(estado.orquestradoresTrabalhando) ? estado.orquestradoresTrabalhando : null,
  };
}

const CAMPOS_DO_ESTADO = ["situacao", "versaoAtual", "versaoNova", "progresso", "mensagemDeErro", "etapa", "orquestradoresTrabalhando"];

function mesmoEstado(a, b) {
  return CAMPOS_DO_ESTADO.every((campo) => a[campo] === b[campo]);
}

function agendarComTimeout(funcao, atrasoMs) {
  const timer = setTimeout(funcao, atrasoMs);
  return () => clearTimeout(timer);
}

// ──────────────────────────────────────────────────────────────────────────
// Executor de comandos (o de verdade; os testes usam um falso).
// executar(comando, args, { cwd, timeoutMs }) → Promise<{ codigo, saida }>
//   codigo: o código de saída, ou null se não rodou ou estourou o tempo.
//   saida: stdout e stderr juntos (o fim, até LIMITE_DA_SAIDA).
// Nunca rejeita. A saída completa vai para `arquivoDeLog` (anexando; passando
// de ~5 MB, o atual vira .1).
// ──────────────────────────────────────────────────────────────────────────
function criarExecutorDeComandos({ arquivoDeLog = null, ambiente = () => ambienteDosComandos(process.env), gerarProcesso = spawn } = {}) {
  function escrever(texto) {
    if (!arquivoDeLog || !texto) return;
    try {
      fs.mkdirSync(path.dirname(arquivoDeLog), { recursive: true });
      if (fs.existsSync(arquivoDeLog) && fs.statSync(arquivoDeLog).size > LIMITE_DO_ARQUIVO_DE_LOG) {
        fs.rmSync(`${arquivoDeLog}.1`, { force: true });
        fs.renameSync(arquivoDeLog, `${arquivoDeLog}.1`);
      }
      fs.appendFileSync(arquivoDeLog, texto, "utf8");
    } catch {
      /* sem log a atualização segue */
    }
  }

  return function executar(comando, args = [], { cwd, timeoutMs = TEMPO_DO_GIT_MS } = {}) {
    return new Promise((resolver) => {
      let saida = "";
      let terminou = false;
      let estourou = false;
      let limite = null;
      const concluir = (codigo, extra = "") => {
        if (terminou) return;
        terminou = true;
        clearTimeout(limite);
        if (extra) {
          saida = `${saida}\n${extra}`.slice(-LIMITE_DA_SAIDA);
          escrever(`${extra}\n`);
        }
        escrever(`(código de saída: ${codigo === null ? "não concluiu" : codigo})\n`);
        resolver({ codigo, saida });
      };
      escrever(`\n${new Date().toISOString()} $ ${[comando, ...args].join(" ")}  (em ${cwd})\n`);

      let filho;
      try {
        // Grupo próprio: no tempo esgotado o npm cai junto com os filhos dele.
        filho = gerarProcesso(comando, args, { cwd, env: ambiente(), stdio: ["ignore", "pipe", "pipe"], detached: true });
      } catch (erro) {
        concluir(null, `não foi possível rodar ${comando}: ${detalheDoErro(erro)}`);
        return;
      }
      limite = setTimeout(() => {
        estourou = true;
        try {
          process.kill(-filho.pid, "SIGTERM");
        } catch {
          try {
            filho.kill("SIGTERM");
          } catch {
            /* já saiu */
          }
        }
      }, timeoutMs);
      const guardar = (pedaco) => {
        const texto = pedaco.toString("utf8");
        saida = (saida + texto).slice(-LIMITE_DA_SAIDA);
        escrever(texto);
      };
      if (filho.stdout) filho.stdout.on("data", guardar);
      if (filho.stderr) filho.stderr.on("data", guardar);
      filho.on("error", (erro) => concluir(null, `não foi possível rodar ${comando}: ${detalheDoErro(erro)}`));
      filho.on("close", (codigo) =>
        estourou ? concluir(null, `tempo esgotado (${Math.round(timeoutMs / 1000)} s); o comando foi interrompido.`) : concluir(codigo),
      );
    });
  };
}

// ──────────────────────────────────────────────────────────────────────────
// Baixador (modo release; o de verdade usa https, os testes um falso).
// Cada endereço, inclusive o de cada redirecionamento, precisa ser de um host
// permitido e de um protocolo permitido; sem atividade por `tempoOciosoMs`, a
// conexão cai.
//   baixarTexto(url, { limiteBytes }) → Promise<string>
//   baixarArquivo(url, destino, { aoProgredir(recebidos, total) }) → Promise<void>
// Um status diferente de 200 rejeita com `statusCode` (mensagemDoErro o traduz).
// ──────────────────────────────────────────────────────────────────────────
function criarBaixador({
  hostsPermitidos = HOSTS_DO_GITHUB,
  protocolos = { "https:": https },
  tempoOciosoMs = TEMPO_OCIOSO_DA_REDE_MS,
  maximoDeRedirecionamentos = MAXIMO_DE_REDIRECIONAMENTOS,
} = {}) {
  const hosts = hostsPermitidos.map((host) => String(host).toLowerCase());

  function conferirEndereco(endereco) {
    let url;
    try {
      url = new URL(endereco);
    } catch {
      throw new ErroDaAtualizacao(t("atualizacaoMac.enderecoInvalido", { endereco }));
    }
    if (!Object.prototype.hasOwnProperty.call(protocolos, url.protocol)) {
      throw new ErroDaAtualizacao(t("atualizacaoMac.soHttps", { origem: url.origin }));
    }
    if (!hosts.includes(url.hostname.toLowerCase())) {
      throw new ErroDaAtualizacao(t("atualizacaoMac.soGitHub", { host: url.hostname }));
    }
    return url;
  }

  function abrir(endereco, restantes) {
    return new Promise((resolver, rejeitar) => {
      let url;
      try {
        url = conferirEndereco(endereco);
      } catch (erro) {
        rejeitar(erro);
        return;
      }
      const pedido = protocolos[url.protocol].get(
        url,
        { headers: { "user-agent": "orquestrador-de-agentes-atualizador", accept: "*/*" } },
        (resposta) => {
          const status = resposta.statusCode;
          if ([301, 302, 303, 307, 308].includes(status) && resposta.headers && resposta.headers.location) {
            resposta.resume();
            if (restantes <= 0) {
              rejeitar(new ErroDaAtualizacao(t("atualizacaoMac.redirecionamentosDemais", { caminho: url.pathname })));
              return;
            }
            let proximo;
            try {
              proximo = new URL(resposta.headers.location, url).toString();
            } catch {
              rejeitar(new ErroDaAtualizacao(t("atualizacaoMac.redirecionamentoInvalido", { caminho: url.pathname })));
              return;
            }
            abrir(proximo, restantes - 1).then(resolver, rejeitar);
            return;
          }
          if (status !== 200) {
            resposta.resume();
            const erro = new Error(`HTTP ${status} em ${url.hostname}${url.pathname}`);
            erro.statusCode = status;
            rejeitar(erro);
            return;
          }
          resolver({ resposta, pedido });
        },
      );
      pedido.setTimeout(tempoOciosoMs, () => {
        const erro = new Error(`tempo esgotado (${Math.round(tempoOciosoMs / 1000)} s sem resposta de ${url.hostname})`);
        erro.code = "ETIMEDOUT";
        pedido.destroy(erro);
      });
      pedido.on("error", rejeitar);
    });
  }

  async function baixarTexto(endereco, { limiteBytes = LIMITE_DO_YML } = {}) {
    const { resposta, pedido } = await abrir(endereco, maximoDeRedirecionamentos);
    return new Promise((resolver, rejeitar) => {
      const pedacos = [];
      let total = 0;
      resposta.on("data", (pedaco) => {
        total += pedaco.length;
        if (total > limiteBytes) {
          pedido.destroy();
          rejeitar(new ErroDaAtualizacao(`A resposta de ${endereco} passou de ${limiteBytes} bytes.`));
          return;
        }
        pedacos.push(pedaco);
      });
      resposta.on("end", () => resolver(Buffer.concat(pedacos).toString("utf8")));
      resposta.on("error", rejeitar);
      resposta.on("aborted", () => rejeitar(new Error(`a conexão com ${endereco} caiu`)));
    });
  }

  async function baixarArquivo(endereco, destino, { aoProgredir = () => {} } = {}) {
    const { resposta } = await abrir(endereco, maximoDeRedirecionamentos);
    const total = Number(resposta.headers && resposta.headers["content-length"]) || null;
    let recebidos = 0;
    const contador = new Transform({
      transform(pedaco, _codificacao, pronto) {
        recebidos += pedaco.length;
        try {
          aoProgredir(recebidos, total);
        } catch {
          /* o progresso não interrompe o download */
        }
        pronto(null, pedaco);
      },
    });
    await pipeline(resposta, contador, fs.createWriteStream(destino));
  }

  return { baixarTexto, baixarArquivo };
}

// Operações de arquivo do modo release (as de verdade; os testes podem trocar).
const ARQUIVOS_DE_VERDADE = Object.freeze({
  criarPastaTemporaria: (prefixo) => fs.mkdtempSync(prefixo),
  remover: (caminho) => fs.rmSync(caminho, { recursive: true, force: true }),
  tamanho: (caminho) => fs.statSync(caminho).size,
  listar: (pasta) => fs.readdirSync(pasta),
  sha512: (caminho) =>
    new Promise((resolver, rejeitar) => {
      const hash = crypto.createHash("sha512");
      fs.createReadStream(caminho)
        .on("data", (pedaco) => hash.update(pedaco))
        .on("end", () => resolver(hash.digest("base64")))
        .on("error", rejeitar);
    }),
});

// ──────────────────────────────────────────────────────────────────────────
// Troca do app (instalar).
// ──────────────────────────────────────────────────────────────────────────
// Copia o trocarAppDoMac.sh para a pasta temporária (de dentro do app.asar o
// bash não o leria) e o roda desacoplado: sobrevive ao app fechando.
// reabrir: false → troca sem abrir o app depois (o usuário fechou o app).
// O app novo fica na pasta do app em uso com o nome novo (destino); se o app em
// uso tinha o nome antigo, ele vai para o backup e não fica para trás.
function iniciarTrocaDoApp({
  pid,
  appAtual,
  appNovo,
  nomeDoApp = NOME_DO_APP,
  arquivoDeLog,
  reabrir = true,
  pastaTemporaria = os.tmpdir(),
  agora = new Date(),
  gerarProcesso = spawn,
  ambiente = ambienteDosComandos(process.env),
}) {
  const backup = caminhoDoBackup(pastaTemporaria, path.basename(appAtual, ".app"), agora);
  const destino = caminhoDoAppInstalado(appAtual, nomeDoApp);
  const script = path.join(pastaTemporaria, `orquestrador-troca-do-app-${carimboDeData(agora)}.sh`);
  fs.writeFileSync(script, fs.readFileSync(path.join(__dirname, "trocarAppDoMac.sh"), "utf8"), { encoding: "utf8", mode: 0o755 });
  fs.mkdirSync(path.dirname(arquivoDeLog), { recursive: true });
  const saida = fs.openSync(arquivoDeLog, "a");
  try {
    const filho = gerarProcesso("/usr/bin/nohup", ["/bin/bash", script, String(pid), appAtual, appNovo, backup, destino], {
      detached: true,
      stdio: ["ignore", saida, saida],
      env: reabrir ? ambiente : { ...ambiente, ORQUESTRADOR_TROCA_REABRIR: "0" },
    });
    filho.unref();
  } finally {
    fs.closeSync(saida);
  }
  return { script, backup, destino };
}

// ──────────────────────────────────────────────────────────────────────────
// Serviço do Mac.
// ──────────────────────────────────────────────────────────────────────────
class ErroDaAtualizacao extends Error {
  // sempre: aparece na tela mesmo numa verificação automática.
  constructor(mensagem, { sempre = false } = {}) {
    super(mensagem);
    this.sempre = sempre;
  }
}

// Registro que nunca lança (sem log o serviço segue).
function registroSeguro(registrar) {
  return (texto) => {
    try {
      registrar(texto);
    } catch {
      /* sem log o serviço segue */
    }
  };
}

// O que os dois modos têm em comum: o estado público, um ciclo de verificação
// por vez, a verificação automática e a instalação. Cada modo traz o seu ciclo:
// rodarCiclo(meu, ctx) → Promise; meu.gerando = true faz os erros aparecerem
// mesmo numa verificação automática. ctx:
//   definir(parcial)            muda o estado público (e avisa a tela);
//   ajustarVersaoAtual(versao)  muda a versão atual sem avisar;
//   definirAppNovo(caminho)     o .app que a instalação vai copiar.
function criarServicoBaseDoMac({ ligado, versaoAtual, appNovoInicial = null, rodarCiclo, instalarApp, registrar, aoMudar, agendar }) {
  let estado = completarEstado(estadoInicial(versaoAtual, ligado));
  let ciclo = null; // { manual, gerando, anterior, promessa }
  let instalando = false;
  let iniciado = false;
  let cancelarAgendamento = null;
  let appNovo = appNovoInicial;
  const registrarSeguro = registroSeguro(registrar);

  const obter = () => ({ ...estado });

  function definir(parcial) {
    const novo = {
      versaoAtual: estado.versaoAtual,
      versaoNova: null,
      progresso: null,
      mensagemDeErro: null,
      etapa: null,
      orquestradoresTrabalhando: null,
      ...parcial,
    };
    if (mesmoEstado(novo, estado)) return;
    estado = novo;
    try {
      aoMudar(obter());
    } catch (erro) {
      registrarSeguro(`Falha ao avisar a tela sobre a atualização: ${detalheDoErro(erro)}`);
    }
  }

  const ctx = {
    definir,
    ajustarVersaoAtual: (versao) => {
      estado = { ...estado, versaoAtual: versao };
    },
    definirAppNovo: (caminho) => {
      appNovo = caminho;
    },
  };

  function aoFalhar(meu, erro) {
    const mensagem = detalheDoErro(erro);
    const mostrar = meu.manual || meu.gerando || Boolean(erro && erro.sempre);
    if (mostrar) {
      registrarSeguro(`Falha na atualização: ${mensagem}`);
      definir({ situacao: "erro", mensagemDeErro: mensagem });
      return;
    }
    registrarSeguro(`Falha na verificação automática (a tela não foi avisada): ${mensagem}`);
    const anterior = meu.anterior && meu.anterior.situacao !== "indisponivel" ? meu.anterior : { situacao: "em-dia" };
    definir({ ...anterior, versaoAtual: estado.versaoAtual });
  }

  // Dispara uma verificação e devolve o estado logo em seguida (não espera a
  // geração nem o download). manual: pedida pelo usuário (um erro aparece na tela).
  function verificar({ manual = false } = {}) {
    if (!ligado || estado.situacao === "pronta" || instalando) return obter();
    if (ciclo) {
      if (manual) ciclo.manual = true;
      return obter();
    }
    const meu = { manual, gerando: false, anterior: obter(), promessa: null };
    ciclo = meu;
    definir({ situacao: "verificando", etapa: etapaProcurando() });
    meu.promessa = rodarCiclo(meu, ctx)
      .catch((erro) => aoFalhar(meu, erro))
      .finally(() => {
        if (ciclo === meu) ciclo = null;
      });
    return obter();
  }

  // A verificação (ou geração) em andamento, para quem precisa esperar (testes).
  function emAndamento() {
    return ciclo ? ciclo.promessa : Promise.resolve();
  }

  function verificacaoAutomatica() {
    cancelarAgendamento = agendar(verificacaoAutomatica, INTERVALO_ENTRE_VERIFICACOES_MS);
    try {
      verificar({ manual: false });
    } catch (erro) {
      registrarSeguro(`Falha na verificação automática: ${detalheDoErro(erro)}`);
    }
  }

  function iniciar() {
    if (!ligado || iniciado) return;
    iniciado = true;
    cancelarAgendamento = agendar(verificacaoAutomatica, ATRASO_DA_PRIMEIRA_VERIFICACAO_MS);
  }

  function parar() {
    if (cancelarAgendamento) cancelarAgendamento();
    cancelarAgendamento = null;
    iniciado = false;
  }

  // Só em "pronta": `antesDeInstalar` (o main encerra o servidor) e a troca do
  // app. Devolve true se a troca começou.
  function instalarAgora({ antesDeInstalar } = {}) {
    if (!ligado || estado.situacao !== "pronta" || instalando) return false;
    instalando = true;
    registrarSeguro(`Instalando a versão ${estado.versaoNova || "nova"} agora; o app reabre sozinho.`);
    try {
      if (typeof antesDeInstalar === "function") antesDeInstalar();
      instalarApp({ appGerado: appNovo });
      return true;
    } catch (erro) {
      instalando = false;
      const mensagem = t("atualizacaoMac.falhaTroca", { versao: estado.versaoNova || t("atualizacao.nova"), detalhe: detalheDoErro(erro) });
      registrarSeguro(`Falha na atualização: ${mensagem}`);
      definir({ situacao: "erro", mensagemDeErro: mensagem });
      return false;
    }
  }

  // O app está fechando com a versão em "pronta" (ou "aguardando", que por
  // dentro é "pronta"): troca sem reabrir, como o Windows instala ao fechar.
  // Não repete se o "Reiniciar agora" (ou um fechamento anterior) já trocou.
  // Devolve true se a troca começou.
  function instalarAoFechar() {
    if (!ligado || estado.situacao !== "pronta" || instalando) return false;
    instalando = true;
    registrarSeguro(`O app está fechando: instalando a versão ${estado.versaoNova || "nova"} sem reabrir.`);
    try {
      instalarApp({ appGerado: appNovo, reabrir: false });
      return true;
    } catch (erro) {
      registrarSeguro(`Falha ao instalar a atualização ao fechar o app: ${detalheDoErro(erro)}`);
      return false;
    }
  }

  return { obter, verificar, iniciar, parar, instalarAgora, instalarAoFechar, emAndamento };
}

const instalacaoIndisponivel = () => {
  throw new Error("instalação indisponível");
};

// MODO GIT.
// pastaDoCodigo: o repositório de onde o app foi gerado (repositorioDoMac).
// commitDoApp: commitDoMac do package.json empacotado (null → o HEAD da pasta
//   na primeira verificação).
// executar: o executor de comandos (criarExecutorDeComandos ou um falso).
// instalarApp({ appGerado }): troca o app e fecha (lança se não conseguir).
// existe(caminho): o app gerado existe? (fs.existsSync).
// arquivoDoLog: citado nas mensagens de erro.
function criarServicoDeAtualizacaoDoMac({
  pastaDoCodigo,
  commitDoApp = null,
  versaoDoApp,
  nomeDoApp = NOME_DO_APP,
  executar,
  instalarApp = instalacaoIndisponivel,
  existe = fs.existsSync,
  arquivoDoLog = null,
  ativo = true,
  registrar = () => {},
  aoMudar = () => {},
  agendar = agendarComTimeout,
} = {}) {
  const ligado = Boolean(ativo && pastaDoCodigo && typeof executar === "function");
  let commitBase = typeof commitDoApp === "string" && commitDoApp.trim() ? commitDoApp.trim() : null;
  // O nome novo primeiro; o antigo se o código gerado ainda for de antes da troca de nome.
  const appsGerados = ligado ? nomesAceitosDoApp(nomeDoApp).map((nome) => caminhoDoAppGerado(pastaDoCodigo, nome)) : [];
  const appGerado = ligado ? appsGerados[0] : null;
  const ondeEstaOLog = arquivoDoLog ? t("atualizacaoMac.logCompleto", { arquivo: arquivoDoLog }) : "";
  const registrarSeguro = registroSeguro(registrar);

  async function git(args, { aceitarFalha = false } = {}) {
    const resultado = await executar("git", args, { cwd: pastaDoCodigo, timeoutMs: TEMPO_DO_GIT_MS });
    if (resultado.codigo !== 0 && !aceitarFalha) {
      throw new ErroDaAtualizacao(
        `O comando "git ${args.join(" ")}" falhou na pasta ${pastaDoCodigo}: ${fimDoLog(resultado.saida, 5, 500) || "sem detalhes"}`,
      );
    }
    return { codigo: resultado.codigo, saida: String(resultado.saida || "").trim() };
  }

  // Uma etapa da geração: falha → erro com a etapa e o fim do log.
  async function etapa(nome, comando, args, timeoutMs) {
    registrarSeguro(`${nome}: ${[comando, ...args].join(" ")} (em ${pastaDoCodigo}).`);
    const resultado = await executar(comando, args, { cwd: pastaDoCodigo, timeoutMs });
    if (resultado.codigo === 0) return;
    const fim = fimDoLog(resultado.saida);
    registrarSeguro(`Falha na etapa "${nome}" (${[comando, ...args].join(" ")}): ${fim || "sem saída"}`);
    throw new ErroDaAtualizacao(
      t("atualizacaoMac.falhaEtapa", { nome, comando: [comando, ...args].join(" "), fim: fim || t("atualizacaoMac.semSaida"), onde: ondeEstaOLog }),
      { sempre: true },
    );
  }

  async function rodarCiclo(meu, { definir, ajustarVersaoAtual, definirAppNovo }) {
    const remoto = remotoPreferido((await git(["remote"])).saida);
    if (!remoto) throw new ErroDaAtualizacao(t("atualizacaoMac.semRemoto", { pasta: pastaDoCodigo }));
    const buscar = await git(["fetch", remoto, "main"], { aceitarFalha: true });
    if (buscar.codigo !== 0) {
      throw new ErroDaAtualizacao(
        t("atualizacaoMac.falhaBuscar", {
          remoto,
          pasta: pastaDoCodigo,
          detalhe: fimDoLog(buscar.saida, 5, 500) || t("atualizacaoMac.semDetalhes"),
        }),
      );
    }
    const alvo = (await git(["rev-parse", "--verify", `${remoto}/main^{commit}`])).saida;
    if (!commitBase) {
      commitBase = (await git(["rev-parse", "--verify", "HEAD^{commit}"])).saida;
      ajustarVersaoAtual(versaoComCommit(versaoDoApp, commitBase));
    }
    // Em dia: o mesmo commit, ou o app gerado já à frente do remoto.
    const contido = alvo === commitBase || (await git(["merge-base", "--is-ancestor", alvo, commitBase], { aceitarFalha: true })).codigo === 0;
    if (contido) {
      registrarSeguro(`Em dia com ${remoto}/main (${commitCurto(alvo)}).`);
      definir({ situacao: "em-dia" });
      return;
    }

    // Antes de mexer em qualquer coisa: a pasta limpa e a branch avançando direto.
    const pendentes = (await git(["status", "--porcelain", "--untracked-files=no"])).saida;
    if (pendentes) {
      throw new ErroDaAtualizacao(
        t("atualizacaoMac.pastaSuja", { pasta: pastaDoCodigo }),
      );
    }
    const ramo = await git(["symbolic-ref", "-q", "--short", "HEAD"], { aceitarFalha: true });
    const branch = ramo.codigo === 0 && ramo.saida ? ramo.saida : null;
    if (branch) {
      const avanca = await git(["merge-base", "--is-ancestor", "HEAD", `${remoto}/main`], { aceitarFalha: true });
      if (avanca.codigo !== 0) {
        throw new ErroDaAtualizacao(
          t("atualizacaoMac.branchDivergente", { branch, pasta: pastaDoCodigo, remoto }),
        );
      }
    }

    const versaoNova = commitCurto(alvo);
    registrarSeguro(`Versão nova em ${remoto}/main: ${versaoNova}. Gerando o app em segundo plano.`);
    meu.gerando = true;
    definir({ situacao: "baixando", versaoNova, etapa: etapaCodigo() });
    await etapa(etapaCodigo(), "git", branch ? ["merge", "--ff-only", `${remoto}/main`] : ["checkout", "--detach", `${remoto}/main`], TEMPO_DO_GIT_MS);

    definir({ situacao: "baixando", versaoNova, etapa: etapaDependencias() });
    await etapa(etapaDependencias(), "npm", ["ci"], TEMPO_DAS_DEPENDENCIAS_MS);
    await etapa(etapaDependencias(), "npm", ["--prefix", "web", "ci"], TEMPO_DAS_DEPENDENCIAS_MS);

    definir({ situacao: "baixando", versaoNova, etapa: etapaApp() });
    await etapa(etapaApp(), "npm", ["run", "dist:mac"], TEMPO_DA_GERACAO_MS);
    const gerado = appsGerados.find((caminho) => existe(caminho));
    if (!gerado) {
      throw new ErroDaAtualizacao(t("atualizacaoMac.appNaoApareceu", { app: appGerado, onde: ondeEstaOLog }), {
        sempre: true,
      });
    }
    definirAppNovo(gerado);
    registrarSeguro(`Versão ${versaoNova} gerada em ${gerado}: instala ao reiniciar pelo botão.`);
    definir({ situacao: "pronta", versaoNova });
  }

  return criarServicoBaseDoMac({
    ligado,
    versaoAtual: versaoComCommit(versaoDoApp, commitBase),
    appNovoInicial: appGerado,
    rodarCiclo,
    instalarApp,
    registrar,
    aoMudar,
    agendar,
  });
}

// MODO RELEASE (build distribuído).
// versaoDoApp: app.getVersion().
// appAtual: o .app em execução (o DR dele é a referência da assinatura).
// urlBase: ".../releases/latest/download" (urlDasAtualizacoesDoMac).
// arquitetura: process.arch ("arm64" ou "x64").
// baixador: criarBaixador() ou um falso. executar: o executor de comandos.
// arquivos: ARQUIVOS_DE_VERDADE ou falsos. pastaTemporaria: onde baixar.
// instalarApp({ appGerado, reabrir }): troca o app (iniciarTrocaDoApp no main).
function criarServicoDeAtualizacaoDoMacPorRelease({
  versaoDoApp,
  appAtual,
  urlBase,
  arquitetura = process.arch,
  nomeDoApp = NOME_DO_APP,
  baixador = null,
  executar,
  arquivos = ARQUIVOS_DE_VERDADE,
  pastaTemporaria = os.tmpdir(),
  instalarApp = instalacaoIndisponivel,
  arquivoDoLog = null,
  ativo = true,
  registrar = () => {},
  aoMudar = () => {},
  agendar = agendarComTimeout,
} = {}) {
  const ligado = Boolean(ativo && appAtual && urlBase && typeof executar === "function");
  const rede = baixador || criarBaixador();
  const ondeEstaOLog = arquivoDoLog ? t("atualizacaoMac.logCompleto", { arquivo: arquivoDoLog }) : "";
  const registrarSeguro = registroSeguro(registrar);
  let pastaDaUltimaVersao = null;

  const recusar = (mensagem) => new ErroDaAtualizacao(`${mensagem} Nada foi trocado.`, { sempre: true });

  async function comando(nome, args, timeoutMs) {
    return executar(nome, args, { cwd: pastaTemporaria, timeoutMs });
  }

  // O .app novo, já extraído, conferido de ponta a ponta.
  async function validarApp(appNovo, versaoEsperada) {
    const assinatura = await comando("/usr/bin/codesign", ["--verify", "--deep", "--strict", appNovo], TEMPO_DO_CODESIGN_MS);
    if (assinatura.codigo !== 0) {
      throw recusar(t("atualizacaoMac.assinaturaInvalida", { versao: versaoEsperada, detalhe: fimDoLog(assinatura.saida, 3, 300) || t("atualizacaoMac.codesignRecusou") }));
    }
    const atual = await comando("/usr/bin/codesign", ["-d", "-r-", appAtual], TEMPO_DO_CODESIGN_MS);
    const requisito = atual.codigo === 0 ? requisitoDesignado(atual.saida) : null;
    if (!requisito) {
      throw recusar(t("atualizacaoMac.assinaturaAtualIlegivel", { app: appAtual }));
    }
    const mesmaOrigem = await comando("/usr/bin/codesign", ["--verify", `-R=${requisito}`, appNovo], TEMPO_DO_CODESIGN_MS);
    if (mesmaOrigem.codigo !== 0) {
      registrarSeguro(`A versão ${versaoEsperada} não satisfaz o requisito "${requisito}": ${fimDoLog(mesmaOrigem.saida, 3, 300)}`);
      throw recusar(t("atualizacaoMac.outroCertificado", { versao: versaoEsperada }));
    }
    const plist = path.join(appNovo, "Contents", "Info.plist");
    const versao = await comando("/usr/bin/plutil", ["-extract", "CFBundleShortVersionString", "raw", "-o", "-", plist], TEMPO_DO_GIT_MS);
    const versaoDoBundle = versao.codigo === 0 ? String(versao.saida || "").trim() : "";
    if (versaoDoBundle !== versaoEsperada) {
      throw recusar(t("atualizacaoMac.versaoDiferente", { encontrada: versaoDoBundle || t("atualizacaoMac.desconhecida"), esperada: versaoEsperada }));
    }
  }

  async function rodarCiclo(meu, { definir, definirAppNovo }) {
    let texto;
    try {
      texto = await rede.baixarTexto(`${urlBase}/latest-mac.yml`);
    } catch (erro) {
      registrarSeguro(`Falha ao baixar o latest-mac.yml: ${detalheDoErro(erro)}`);
      throw new ErroDaAtualizacao(mensagemDoErro(erro));
    }
    const info = lerLatestMacYml(texto);
    const comparacao = compararVersoes(info.version, versaoDoApp);
    if (comparacao === null) {
      throw new ErroDaAtualizacao(t("atualizacaoMac.releaseSemVersao", { versao: info.version || t("atualizacaoMac.semVersion") }));
    }
    if (comparacao <= 0) {
      registrarSeguro(`Em dia: a release publicada é a ${info.version} e o app é o ${versaoDoApp}.`);
      definir({ situacao: "em-dia" });
      return;
    }
    const versaoNova = info.version;
    const zip = escolherZipDaArquitetura(info.files, arquitetura);
    if (!zip || !zip.sha512 || !zip.size) {
      throw new ErroDaAtualizacao(t("atualizacaoMac.semZip", { versao: versaoNova, arquitetura }));
    }

    if (pastaDaUltimaVersao) arquivos.remover(pastaDaUltimaVersao);
    pastaDaUltimaVersao = null;
    const pasta = arquivos.criarPastaTemporaria(path.join(pastaTemporaria, "orquestrador-atualizacao-"));
    try {
      const destino = path.join(pasta, path.basename(zip.url));
      const enderecoDoZip = new URL(zip.url, `${urlBase}/`).toString();
      registrarSeguro(`Versão nova ${versaoNova}: baixando ${enderecoDoZip} para ${destino}.`);
      definir({ situacao: "baixando", versaoNova, progresso: 0 });
      try {
        await rede.baixarArquivo(enderecoDoZip, destino, {
          aoProgredir: (recebidos, total) => {
            const esperado = zip.size || total;
            if (!esperado) return;
            definir({ situacao: "baixando", versaoNova, progresso: Math.min(100, Math.max(0, Math.floor((recebidos / esperado) * 100))) });
          },
        });
      } catch (erro) {
        registrarSeguro(`Falha ao baixar ${enderecoDoZip}: ${detalheDoErro(erro)}`);
        throw new ErroDaAtualizacao(t("atualizacaoMac.falhaBaixar", { versao: versaoNova, detalhe: mensagemDoErro(erro) }));
      }

      // Daqui em diante um erro aparece sempre (a versão chegou e foi recusada).
      meu.gerando = true;
      definir({ situacao: "baixando", versaoNova, etapa: etapaConferindo() });
      const tamanho = arquivos.tamanho(destino);
      if (tamanho !== zip.size) {
        throw recusar(t("atualizacaoMac.tamanhoDiferente", { versao: versaoNova, tamanho, esperado: zip.size }));
      }
      const sha512 = await arquivos.sha512(destino);
      if (sha512 !== zip.sha512) {
        throw recusar(t("atualizacaoMac.arquivoCorrompido", { versao: versaoNova }));
      }

      const extraido = path.join(pasta, "app");
      const extracao = await comando("/usr/bin/ditto", ["-x", "-k", destino, extraido], TEMPO_DA_EXTRACAO_MS);
      if (extracao.codigo !== 0) {
        throw recusar(t("atualizacaoMac.falhaExtrair", { versao: versaoNova, detalhe: fimDoLog(extracao.saida, 3, 300) || t("atualizacaoMac.dittoFalhou"), onde: ondeEstaOLog }));
      }
      arquivos.remover(destino);
      const nomes = arquivos.listar(extraido);
      const escolhido = escolherAppExtraido(nomes, nomeDoApp);
      if (!escolhido) {
        const apps = nomes.filter((nome) => nome.endsWith(".app"));
        throw recusar(t("atualizacaoMac.zipSemApp", { versao: versaoNova, quantidade: apps.length }));
      }
      const appNovo = path.join(extraido, escolhido);
      await validarApp(appNovo, versaoNova);

      // Sem a quarentena o Gatekeeper não pede liberação de novo nos Ajustes.
      const quarentena = await comando("/usr/bin/xattr", ["-dr", "com.apple.quarantine", appNovo], TEMPO_DO_GIT_MS);
      if (quarentena.codigo !== 0) registrarSeguro(`Aviso: não foi possível tirar a quarentena de ${appNovo}: ${fimDoLog(quarentena.saida, 3, 300)}`);

      pastaDaUltimaVersao = pasta;
      definirAppNovo(appNovo);
      registrarSeguro(`Versão ${versaoNova} baixada e conferida em ${appNovo}: instala ao reiniciar pelo botão.`);
      definir({ situacao: "pronta", versaoNova });
    } catch (erro) {
      try {
        arquivos.remover(pasta);
      } catch (erroAoApagar) {
        registrarSeguro(`Não foi possível apagar ${pasta}: ${detalheDoErro(erroAoApagar)}`);
      }
      throw erro;
    }
  }

  return criarServicoBaseDoMac({ ligado, versaoAtual: versaoDoApp, rodarCiclo, instalarApp, registrar, aoMudar, agendar });
}

// ──────────────────────────────────────────────────────────────────────────
// Espera pelos orquestradores (Windows e Mac): envolve o serviço de dentro
// (o do electron-updater ou o do Mac).
//   instalarAgora({ forcar }) → { iniciou, orquestradoresTrabalhando }: sem
//     forcar e com orquestradores trabalhando, não reinicia.
//   instalarQuandoLivre(): "aguardando"; confere o registro a cada 15 s e
//     instala quando zerar.
//   cancelarEspera(): volta para "pronta".
//   instalarAoFechar(): o app está fechando; repassa ao serviço de dentro.
// O serviço de dentro deve receber `aoMudarDoServico` como o aoMudar dele e
// ser ligado com `ligar(servico)`.
// contarTrabalhando(): orquestradores trabalhando agora.
// instalar(): instala de verdade (o main encerra o servidor e chama o
//   instalarAgora do serviço de dentro); devolve (ou resolve) true se começou.
// ──────────────────────────────────────────────────────────────────────────
function criarEsperaDosOrquestradores({
  contarTrabalhando = () => 0,
  instalar = () => false,
  registrar = () => {},
  aoMudar = () => {},
  agendar = agendarComTimeout,
  intervaloMs = INTERVALO_DA_ESPERA_MS,
} = {}) {
  let servico = null;
  let espera = null; // { contagem, cancelar }
  let instalandoAgora = false;

  function registrarSeguro(texto) {
    try {
      registrar(texto);
    } catch {
      /* sem log segue */
    }
  }

  function completar(estado) {
    const base = { ...completarEstado(estado), orquestradoresTrabalhando: null };
    if (espera && base.situacao === "pronta") {
      return { ...base, situacao: "aguardando", orquestradoresTrabalhando: espera.contagem };
    }
    return base;
  }

  const situacaoDeDentro = () => (servico ? servico.obter().situacao : "indisponivel");
  const obter = () => completar(servico ? servico.obter() : estadoInicial("", false));

  function avisar(estado) {
    try {
      aoMudar(estado);
    } catch (erro) {
      registrarSeguro(`Falha ao avisar a tela sobre a atualização: ${detalheDoErro(erro)}`);
    }
  }

  function encerrarEspera() {
    if (!espera) return false;
    if (espera.cancelar) espera.cancelar();
    espera = null;
    return true;
  }

  function aoMudarDoServico(estado) {
    if (espera && estado && estado.situacao !== "pronta") encerrarEspera();
    avisar(completar(estado));
  }

  function contar() {
    try {
      const numero = Number(contarTrabalhando());
      return Number.isFinite(numero) && numero > 0 ? Math.floor(numero) : 0;
    } catch (erro) {
      registrarSeguro(`Não foi possível contar os orquestradores trabalhando: ${detalheDoErro(erro)}`);
      return 0;
    }
  }

  async function instalarAgora({ forcar = false } = {}) {
    const orquestradoresTrabalhando = contar();
    if (!forcar && orquestradoresTrabalhando > 0) return { iniciou: false, orquestradoresTrabalhando };
    if (!servico || situacaoDeDentro() !== "pronta" || instalandoAgora) return { iniciou: false, orquestradoresTrabalhando };
    instalandoAgora = true;
    if (encerrarEspera()) avisar(obter());
    let iniciou = false;
    try {
      iniciou = Boolean(await instalar());
    } catch (erro) {
      registrarSeguro(`Falha ao instalar a atualização: ${detalheDoErro(erro)}`);
    } finally {
      instalandoAgora = iniciou;
    }
    return { iniciou, orquestradoresTrabalhando };
  }

  function conferir() {
    if (!espera) return;
    espera.cancelar = null;
    const contagem = contar();
    if (contagem === 0) {
      registrarSeguro("Os orquestradores terminaram: instalando a atualização.");
      instalarAgora({ forcar: true });
      return;
    }
    if (contagem !== espera.contagem) {
      espera.contagem = contagem;
      avisar(obter());
    }
    espera.cancelar = agendar(conferir, intervaloMs);
  }

  function instalarQuandoLivre() {
    if (!servico || situacaoDeDentro() !== "pronta" || espera || instalandoAgora) return obter();
    const contagem = contar();
    if (contagem === 0) {
      instalarAgora({ forcar: true });
      return obter();
    }
    registrarSeguro(`Atualização pronta: instala quando ${contagem} orquestrador(es) terminarem.`);
    espera = { contagem, cancelar: agendar(conferir, intervaloMs) };
    avisar(obter());
    return obter();
  }

  function cancelarEspera() {
    if (encerrarEspera()) {
      registrarSeguro("Espera pelos orquestradores cancelada.");
      avisar(obter());
    }
    return obter();
  }

  return {
    ligar: (servicoDeDentro) => {
      servico = servicoDeDentro;
    },
    aoMudarDoServico,
    obter,
    verificar: (opcoes) => completar(servico ? servico.verificar(opcoes) : obter()),
    iniciar: () => servico && servico.iniciar(),
    parar: () => {
      encerrarEspera();
      if (servico) servico.parar();
    },
    instalarAgora,
    instalarQuandoLivre,
    cancelarEspera,
    // App fechando: encerra a espera e, se o serviço de dentro souber (o do
    // Mac; o electron-updater já instala sozinho ao fechar), instala sem
    // reabrir. Nada se o "Reiniciar agora" já disparou a instalação.
    instalarAoFechar: () => {
      encerrarEspera();
      if (!servico || instalandoAgora || typeof servico.instalarAoFechar !== "function") return false;
      try {
        return Boolean(servico.instalarAoFechar());
      } catch (erro) {
        registrarSeguro(`Falha ao instalar a atualização ao fechar o app: ${detalheDoErro(erro)}`);
        return false;
      }
    },
  };
}

module.exports = {
  ARQUIVOS_DE_VERDADE,
  get ETAPA_APP() {
    return etapaApp();
  },
  get ETAPA_CODIGO() {
    return etapaCodigo();
  },
  get ETAPA_CONFERINDO() {
    return etapaConferindo();
  },
  get ETAPA_DEPENDENCIAS() {
    return etapaDependencias();
  },
  get ETAPA_PROCURANDO() {
    return etapaProcurando();
  },
  HOSTS_DO_GITHUB,
  INTERVALO_DA_ESPERA_MS,
  NOME_DO_APP,
  NOMES_ANTIGOS_DO_APP,
  PUBLICACAO_PADRAO,
  ATRASO_DA_PRIMEIRA_VERIFICACAO_DO_MAC_MS: ATRASO_DA_PRIMEIRA_VERIFICACAO_MS,
  ambienteDosComandos,
  caminhoDoAppGerado,
  caminhoDoAppInstalado,
  caminhoDoBackup,
  commitCurto,
  compararVersoes,
  completarEstado,
  contarOrquestradoresTrabalhando,
  criarBaixador,
  criarEsperaDosOrquestradores,
  criarExecutorDeComandos,
  criarServicoDeAtualizacaoDoMac,
  criarServicoDeAtualizacaoDoMacPorRelease,
  ehRepositorioGit,
  escolherAppExtraido,
  escolherZipDaArquitetura,
  fimDoLog,
  iniciarTrocaDoApp,
  lerLatestMacYml,
  lerProcessosEmExecucao,
  lerPublicacaoDoMac,
  modoDaAtualizacaoDoMac,
  nomesAceitosDoApp,
  pastaDoAppPeloExecutavel,
  pastaDoCodigoDoMac,
  pidVivo,
  remotoPreferido,
  requisitoDesignado,
  urlDasAtualizacoesDoMac,
  versaoComCommit,
};
