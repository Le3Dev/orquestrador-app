"use strict";

// Licença por assinatura (Stripe) via SERVIÇO DE LICENÇAS próprio. Como ainda
// não há domínio próprio para enviar e-mail, a entrada é por duas ações:
//   - ativar(email, codigo): cliente que pagou, com o CÓDIGO DE ATIVAÇÃO
//     (ORQ-XXXX-XXXX-XXXX) mostrado na tela de sucesso da compra;
//   - iniciarTeste(email): teste grátis de 7 dias, só com o e-mail. DESLIGADO
//     por config.testeGratis = false (padrão): recusa com `teste-desativado`
//     sem chamar a rede.
// O fluxo antigo (código de 6 dígitos enviado por e-mail: pedirCodigo/entrar)
// continua no arquivo, mas DESLIGADO por ENTRADA_POR_EMAIL = false; religue
// quando houver domínio para o envio de e-mail.
// Roda no processo MAIN do Electron; o preload expõe estas funções à tela de
// entrada via IPC.
//
// Modelo: o login devolve uma SESSÃO (segredo, guardada cifrada) e um TOKEN
// assinado com Ed25519, preso a esta máquina e de validade curta. O app guarda
// e-mail, sessão cifrada e token em `licenca.json` e confere a assinatura com a
// CHAVE PÚBLICA (a privada fica só no serviço, repositório privado
// Le3Dev/orquestrador-licencas). Sem rede, o app abre enquanto o token guardado
// for válido, desta máquina e o relógio não tiver voltado.
//
// Como em atualizacao.js, o serviço é criado com dependências injetadas
// (fetch, relógio, pasta, cifra, configuração), o que o deixa testável sem
// Electron. No fim do arquivo há um serviço padrão, ligado ao config.js.

const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execSync } = require("node:child_process");

const config = require("./config");

// Tolerância do relógio: abaixo disso, "voltar no tempo" não bloqueia
// (ajuste automático de horário, horário de verão, etc.).
const TOLERANCIA_DO_RELOGIO_MS = 10 * 60 * 1000;
const VERSAO_DO_TOKEN = 1;
const TAMANHO_MAXIMO_DO_NOME = 80;
// Offline com o token vencendo em menos que isso: a tela avisa para conectar.
const AVISO_DE_VENCIMENTO_MS = 48 * 60 * 60 * 1000;

const UM_DIA_MS = 24 * 60 * 60 * 1000;

// Entrada por código de 6 dígitos enviado por e-mail (pedirCodigo/entrar).
// DESLIGADA: o serviço não envia e-mail sem domínio próprio. Para religar,
// mude para true (ou passe `entradaPorEmail: true` ao criar o serviço) e leve
// a tela (ativacao.html) de volta aos dois passos e-mail → código.
const ENTRADA_POR_EMAIL = false;

// Teste grátis de 7 dias: segue config.testeGratis (false = desligado). Só
// religue se o serviço também tiver TESTE_GRATIS_ATIVO=true.
const TESTE_GRATIS = config.testeGratis === true;

const { t } = require("./textos");

function mensagemLocal(motivo) {
  const chave = `licenca.${motivo}`;
  const texto = t(chave);
  return texto === chave ? undefined : texto;
}

// A mensagem local (no idioma da tela) vale para todo motivo
// conhecido; o texto do servidor só entra em `pedido-invalido` (detalhe do que
// faltou) e em motivos que o app ainda não conhece.
function mensagemDoMotivo(motivo, mensagemDoServidor) {
  if (motivo === "pedido-invalido") return mensagemDoServidor || mensagemLocal(motivo);
  return mensagemLocal(motivo) || mensagemDoServidor || t("licenca.falha");
}

// Código de ativação: ORQ-XXXX-XXXX-XXXX. Aceita colado em minúsculas, com ou
// sem hífens/espaços e sem o prefixo ORQ. Devolve o código no formato
// canônico, ou o que sobrou da limpeza (maiúsculas, sem separadores) quando
// não tem o tamanho esperado, para o chamador decidir a mensagem.
const FORMATO_DO_CODIGO = /^ORQ-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

function normalizarCodigoDeAtivacao(texto) {
  let limpo = String(texto || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (limpo.length === 12) limpo = `ORQ${limpo}`;
  if (limpo.length !== 15 || !limpo.startsWith("ORQ")) return limpo;
  return `ORQ-${limpo.slice(3, 7)}-${limpo.slice(7, 11)}-${limpo.slice(11, 15)}`;
}

const FORMATO_DE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ──────────────────────────────────────────────────────────────────────────
// Token: JWS compacto, header {"alg":"EdDSA"}, assinatura Ed25519.
// ──────────────────────────────────────────────────────────────────────────
function decodificarBase64Url(texto) {
  return Buffer.from(String(texto), "base64url");
}

// Devolve o payload quando a assinatura confere; senão null. Nunca lança.
function conferirAssinatura(token, chavePublicaPem) {
  try {
    if (typeof token !== "string" || !chavePublicaPem) return null;
    const partes = token.split(".");
    if (partes.length !== 3) return null;
    const [cabecalho, corpo, assinatura] = partes;
    const dadosDoCabecalho = JSON.parse(decodificarBase64Url(cabecalho).toString("utf8"));
    if (!dadosDoCabecalho || dadosDoCabecalho.alg !== "EdDSA") return null;
    const confere = crypto.verify(
      null,
      Buffer.from(`${cabecalho}.${corpo}`),
      chavePublicaPem,
      decodificarBase64Url(assinatura),
    );
    if (!confere) return null;
    const payload = JSON.parse(decodificarBase64Url(corpo).toString("utf8"));
    return payload && typeof payload === "object" ? payload : null;
  } catch {
    return null;
  }
}

function sha256Hex(texto) {
  return crypto.createHash("sha256").update(texto).digest("hex");
}

// ──────────────────────────────────────────────────────────────────────────
// Identidade da máquina (leituras reais, trocáveis nos testes).
// ──────────────────────────────────────────────────────────────────────────
function primeiroMacFisico() {
  const interfaces = os.networkInterfaces();
  for (const nome of Object.keys(interfaces)) {
    for (const rede of interfaces[nome] || []) {
      if (!rede.internal && rede.mac && rede.mac !== "00:00:00:00:00:00") return rede.mac;
    }
  }
  return "sem-mac";
}

function lerMachineGuidDoWindows() {
  if (process.platform !== "win32") return "";
  try {
    const saida = execSync(
      'reg query "HKLM\\SOFTWARE\\Microsoft\\Cryptography" /v MachineGuid',
      { encoding: "utf8", windowsHide: true, timeout: 4000 },
    );
    const m = saida.match(/MachineGuid\s+REG_SZ\s+([\w-]+)/i);
    return m ? m[1] : "";
  } catch {
    return "";
  }
}

// No Mac, o IOPlatformUUID (fixo do hardware). hostname e MAC do Wi-Fi não
// servem: o macOS troca o MAC privado do Wi-Fi e põe sufixo no hostname
// ("-5") em conflito Bonjour, e a sessão caía como "outra-maquina".
function lerUuidDaPlataformaDoMac() {
  if (process.platform !== "darwin") return "";
  try {
    const saida = execSync("ioreg -rd1 -c IOPlatformExpertDevice", {
      encoding: "utf8",
      timeout: 4000,
    });
    const m = saida.match(/"IOPlatformUUID"\s*=\s*"([^"]+)"/);
    return m ? m[1] : "";
  } catch {
    return "";
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Serviço.
// ──────────────────────────────────────────────────────────────────────────
function criarServicoDeLicenca({
  fetch: fetchInjetado = (...a) => fetch(...a),
  agora = () => Date.now(),
  pastaDoUsuario,
  urlDoServicoDeLicencas,
  chavePublicaDaLicenca,
  cifrar = (texto) => texto,
  decifrar = (texto) => texto,
  lerMachineGuid = lerMachineGuidDoWindows,
  lerUuidDoMac = lerUuidDaPlataformaDoMac,
  nomeDoComputador = () => os.hostname(),
  lerMacFisico = primeiroMacFisico,
  tempoLimiteDaChamadaMs = 15000,
  intervaloDeRevalidacaoMs = 24 * 60 * 60 * 1000,
  agendar = (fn, ms) => setInterval(fn, ms),
  cancelarAgendamento = (h) => clearInterval(h),
  entradaPorEmail = ENTRADA_POR_EMAIL,
  testeGratis = TESTE_GRATIS,
  log = () => {},
} = {}) {
  const arquivoDeLicenca = pastaDoUsuario ? path.join(pastaDoUsuario, "licenca.json") : null;
  const urlBase = String(urlDoServicoDeLicencas || "").replace(/\/+$/, "");
  let idDaMaquinaEmCache = null;
  let temporizador = null;
  let vencimento = null;
  let geracao = 0;
  let validacao = null;

  function trocarSessao() {
    geracao++;
    validacao = null;
  }

  function configurado() {
    return Boolean(urlBase && chavePublicaDaLicenca);
  }

  function resultadoSemConfiguracao() {
    log("licenca", "App sem configuração de licença (urlDoServicoDeLicencas/chavePublicaDaLicenca vazias): bloqueado.");
    return { ok: false, motivo: "sem-configuracao", online: false, mensagem: mensagemLocal("sem-configuracao") };
  }

  function lerComSeguranca(leitura) {
    try {
      return String(leitura() || "").trim();
    } catch {
      return "";
    }
  }

  // id da máquina para uma ENTRADA NOVA: sha256 do MachineGuid (Windows) ou do
  // IOPlatformUUID (Mac); sem os dois (erro/Linux), sha256 de hostname::MAC.
  function idDaMaquina() {
    if (idDaMaquinaEmCache) return idDaMaquinaEmCache;
    const fixo = lerComSeguranca(lerMachineGuid) || lerComSeguranca(lerUuidDoMac);
    idDaMaquinaEmCache = fixo ? sha256Hex(fixo) : idLegado();
    return idDaMaquinaEmCache;
  }

  // id usado antes desta correção no Mac (muda com hostname e MAC). Sem cache:
  // serve só para reconhecer arquivos antigos.
  function idLegado() {
    return sha256Hex(`${nomeDoComputador()}::${lerMacFisico()}`);
  }

  // id que o app usava antes da correção (MachineGuid ou hostname::MAC).
  function idAnterior() {
    const guid = lerComSeguranca(lerMachineGuid);
    return guid ? sha256Hex(guid) : idLegado();
  }

  // id da máquina DA SESSÃO guardada. A entrada grava em `maquina` o id usado
  // no login; enquanto houver sessão, ele vale para conferir o token e para o
  // /validar, mesmo que hostname ou MAC mudem depois. Não abre brecha de cópia:
  // a sessão segue cifrada pelo safeStorage (chaveiro do Mac / DPAPI), então o
  // licenca.json copiado para outro computador não decifra a sessão.
  // Arquivo antigo, sem `maquina`: adota o id do token se ele bater com o id
  // legado (hostname::MAC) ou com o novo; senão, o id que o app usava antes.
  // Devolve { id, adotado } (adotado = deve ser gravado no arquivo).
  function maquinaDaSessao(arquivo) {
    if (arquivo && arquivo.maquina) return { id: arquivo.maquina, adotado: false };
    const payload = arquivo && arquivo.token ? conferirAssinatura(arquivo.token, chavePublicaDaLicenca) : null;
    const doToken = payload && typeof payload.maquina === "string" ? payload.maquina : "";
    if (doToken && (doToken === idLegado() || doToken === idDaMaquina())) {
      return { id: doToken, adotado: true };
    }
    return { id: idAnterior(), adotado: false };
  }

  function nomeDaMaquina() {
    return String(nomeDoComputador() || "").slice(0, TAMANHO_MAXIMO_DO_NOME);
  }

  // ── Arquivo local ──────────────────────────────────────────────────────
  // Formato: { email, sessao (cifrada), maquina (id da entrada), token,
  // ultimaHoraVista }. Quando o
  // servidor recusa, `token` e `sessao` somem e o e-mail fica para preencher a
  // tela. Arquivo no formato antigo (`chave`, sem e-mail) = não conectado.
  function lerArquivo() {
    if (!arquivoDeLicenca || !fs.existsSync(arquivoDeLicenca)) return null;
    try {
      const dados = JSON.parse(fs.readFileSync(arquivoDeLicenca, "utf8"));
      if (!dados || typeof dados !== "object" || typeof dados.email !== "string" || !dados.email) return null;
      let sessao = null;
      if (typeof dados.sessao === "string" && dados.sessao) {
        try {
          sessao = decifrar(dados.sessao) || null;
        } catch (erro) {
          log("licenca", `Não foi possível decifrar a sessão guardada: ${erro.message || erro}`);
        }
      }
      let codigo = null;
      if (typeof dados.codigo === "string" && dados.codigo) {
        try {
          codigo = decifrar(dados.codigo) || null;
        } catch (erro) {
          log("licenca", `Não foi possível decifrar o código guardado: ${erro.message || erro}`);
        }
      }
      return {
        email: dados.email,
        sessao,
        codigo,
        pagamentoPendente: dados.pagamentoPendente === true,
        token: typeof dados.token === "string" ? dados.token : null,
        maquina: typeof dados.maquina === "string" && dados.maquina ? dados.maquina : null,
        ultimaHoraVista: Number.isFinite(dados.ultimaHoraVista) ? dados.ultimaHoraVista : 0,
      };
    } catch {
      return null; // corrompido/adulterado: trata como sem licença
    }
  }

  // `maquina` (id usado na entrada) só fica enquanto houver sessão.
  function gravarArquivo({ email, sessao, codigo, token, ultimaHoraVista, pagamentoPendente, maquina }) {
    if (!arquivoDeLicenca) return;
    try {
      fs.mkdirSync(path.dirname(arquivoDeLicenca), { recursive: true });
      const dados = {
        email,
        sessao: sessao ? cifrar(sessao) : null,
        codigo: codigo ? cifrar(codigo) : null,
        ...(sessao && maquina ? { maquina } : {}),
        ...(pagamentoPendente ? { pagamentoPendente: true } : {}),
        token: token || null,
        ultimaHoraVista,
      };
      fs.writeFileSync(arquivoDeLicenca, JSON.stringify(dados, null, 2), "utf8");
    } catch (erro) {
      log("licenca", `Não foi possível gravar a licença local: ${erro.message || erro}`);
    }
  }

  function apagarArquivo() {
    try {
      if (arquivoDeLicenca) fs.rmSync(arquivoDeLicenca, { force: true });
    } catch (erro) {
      log("licenca", `Não foi possível apagar a licença local: ${erro.message || erro}`);
    }
  }

  // Confere assinatura, versão, máquina e prazo. { payload } ou { motivo }.
  // `idEsperado`: o id da sessão guardada (maquinaDaSessao) ou, na entrada, o
  // id estável desta máquina.
  function conferirToken(token, idEsperado = idDaMaquina()) {
    const payload = conferirAssinatura(token, chavePublicaDaLicenca);
    if (!payload || payload.v !== VERSAO_DO_TOKEN) return { motivo: "token-invalido" };
    if (payload.maquina !== idEsperado) return { motivo: "outra-maquina" };
    if (!Number.isFinite(payload.expiraEm)) return { motivo: "token-invalido" };
    const testeStripe = (payload.plano === "mensal" || payload.plano === "anual")
      && Number.isSafeInteger(payload.testeAte) && payload.testeAte > 0
      && Number.isFinite(new Date(payload.testeAte).getTime());
    const agoraMs = agora();
    if (testeStripe && payload.testeAte <= agoraMs
        && (payload.cancelamentoAgendado === false || payload.cancelamentoAgendado === undefined)) {
      return { motivo: "pagamento-pendente" };
    }
    if (payload.expiraEm <= agoraMs || (testeStripe && payload.testeAte <= agoraMs)) {
      return { motivo: "token-expirado" };
    }
    return { payload };
  }

  // ── HTTP ───────────────────────────────────────────────────────────────
  async function postar(rota, corpo) {
    const controlador = new AbortController();
    const limite = setTimeout(() => controlador.abort(), tempoLimiteDaChamadaMs);
    try {
      const resposta = await fetchInjetado(`${urlBase}${rota}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(corpo),
        signal: controlador.signal,
      });
      const json = await resposta.json().catch(() => ({}));
      return { status: resposta.status, json: json || {} };
    } finally {
      clearTimeout(limite);
    }
  }

  function normalizarEmail(email) {
    return String(email || "").trim().toLowerCase();
  }

  function diasRestantes(pagaAte) {
    return Math.max(0, Math.ceil((pagaAte - agora()) / UM_DIA_MS));
  }

  function resumo(payload) {
    if (!payload) return {};
    const dados = { plano: payload.plano || null, expiraEm: payload.expiraEm, pagaAte: payload.pagaAte ?? null };
    if (payload.plano === "mensal" || payload.plano === "anual") {
      if (typeof payload.cancelamentoAgendado === "boolean") {
        dados.cancelamentoAgendado = payload.cancelamentoAgendado;
      }
      // O teste Stripe é informativo. A validade offline segue expiraEm.
      if (Number.isSafeInteger(payload.testeAte) && Number.isFinite(new Date(payload.testeAte).getTime())) {
        const dias = diasRestantes(payload.testeAte);
        if (dias > 0) {
          dados.testeAte = payload.testeAte;
          dados.diasRestantesDoTeste = dias;
        }
      }
    } else if (payload.plano === "teste" && Number.isFinite(payload.pagaAte)) {
      dados.diasRestantesDoTeste = diasRestantes(payload.pagaAte);
    }
    return dados;
  }

  function falha(motivo, mensagemDoServidor, extra = {}) {
    return { ok: false, motivo, mensagem: mensagemDoMotivo(motivo, mensagemDoServidor), ...extra };
  }

  function semConfiguracao() {
    const r = resultadoSemConfiguracao();
    return { ok: false, motivo: r.motivo, mensagem: r.mensagem };
  }

  // Envia o pedido de entrada (ativar, teste ou, desligado, o código por
  // e-mail), confere o token recebido e grava o arquivo da sessão. Em
  // `limite-de-maquinas` nada é gasto nem gravado: a tela pergunta e reenvia
  // com substituirOutraMaquina: true.
  async function receberEntrada(rota, corpo, email, rotulo, codigoDeAtivacao = null) {
    const inicio = geracao;
    let resposta;
    try {
      resposta = await postar(rota, corpo);
    } catch (erro) {
      log("licenca", `Falha de rede ao ${rotulo}: ${erro.message || erro}`);
      return falha("offline");
    }

    if (inicio !== geracao) return falha("sem-licenca");
    const json = resposta.json;
    if (resposta.status !== 200 || typeof json.token !== "string" || typeof json.sessao !== "string") {
      const motivo = json.motivo || (resposta.status >= 500 ? "offline" : "pedido-invalido");
      if (motivo === "limite-de-maquinas") {
        return falha(motivo, json.erro, { outraMaquina: json.outraMaquina || null });
      }
      return falha(motivo, json.erro);
    }

    const conferido = conferirToken(json.token);
    if (!conferido.payload) {
      log("licenca", `Token recebido ao ${rotulo} foi rejeitado (${conferido.motivo}).`);
      if (conferido.motivo === "pagamento-pendente") return falha(conferido.motivo);
      return { ok: false, motivo: conferido.motivo, mensagem: t("licenca.invalida") };
    }

    trocarSessao();
    gravarArquivo({
      email: normalizarEmail(json.email) || email,
      sessao: json.sessao,
      codigo: codigoDeAtivacao,
      token: json.token,
      maquina: idDaMaquina(),
      ultimaHoraVista: agora(),
    });
    return { ok: true, mensagem: t("licenca.entrou"), status: status() };
  }

  function dadosDaMaquina() {
    return { id: idDaMaquina(), nome: nomeDaMaquina() };
  }

  // ── ativar (cliente que pagou) ─────────────────────────────────────────
  // POST /v1/entrar/ativar. Em `limite-de-maquinas` devolve `outraMaquina`.
  async function ativar({ email: emailDigitado, codigo: codigoDigitado, substituirOutraMaquina } = {}) {
    const email = normalizarEmail(emailDigitado);
    if (!FORMATO_DE_EMAIL.test(email)) return falha("email-invalido");
    const codigo = normalizarCodigoDeAtivacao(codigoDigitado);
    if (!codigo) return falha("codigo-vazio");
    if (!FORMATO_DO_CODIGO.test(codigo)) return falha("codigo-formato");
    if (!configurado()) return semConfiguracao();

    const corpo = { email, codigo, maquina: dadosDaMaquina() };
    if (substituirOutraMaquina === true) corpo.substituirOutraMaquina = true;
    return receberEntrada("/v1/entrar/ativar", corpo, email, "ativar", codigo);
  }

  // ── iniciarTeste (teste grátis de 7 dias, só com o e-mail) ─────────────
  // POST /v1/entrar/teste. Recusas: teste-desativado (local, sem rede, com
  // testeGratis false), teste-ja-usado, use-codigo-de-ativacao e, do serviço,
  // teste-desativado quando o TESTE_GRATIS_ATIVO dele está desligado.
  async function iniciarTeste(emailDigitado) {
    if (!testeGratis) return falha("teste-desativado");
    const email = normalizarEmail(emailDigitado);
    if (!FORMATO_DE_EMAIL.test(email)) return falha("email-invalido");
    if (!configurado()) return semConfiguracao();
    return receberEntrada("/v1/entrar/teste", { email, maquina: dadosDaMaquina() }, email, "iniciar o teste");
  }

  // ── Entrada por código enviado ao e-mail (DESLIGADA: ENTRADA_POR_EMAIL) ─
  function porEmailDesligada() {
    return falha("entrada-por-email-desligada");
  }

  async function pedirCodigo(emailDigitado) {
    if (!entradaPorEmail) return porEmailDesligada();
    const email = normalizarEmail(emailDigitado);
    if (!email) return falha("email-invalido");
    if (!configurado()) {
      const r = resultadoSemConfiguracao();
      return { ok: false, motivo: r.motivo, mensagem: r.mensagem };
    }
    let resposta;
    try {
      resposta = await postar("/v1/entrar/codigo", { email });
    } catch (erro) {
      log("licenca", `Falha de rede ao pedir o código: ${erro.message || erro}`);
      return falha("offline");
    }
    if (resposta.status === 200 && resposta.json.ok === true) {
      return { ok: true, mensagem: t("licenca.enviado") };
    }
    const motivo = resposta.json.motivo || (resposta.status >= 500 ? "offline" : "pedido-invalido");
    return falha(motivo, resposta.json.erro);
  }

  // Em `limite-de-maquinas` o código NÃO é gasto: a tela pergunta e reenvia com
  // substituirOutraMaquina: true.
  async function entrar({ email: emailDigitado, codigo: codigoDigitado, substituirOutraMaquina } = {}) {
    if (!entradaPorEmail) return porEmailDesligada();
    const email = normalizarEmail(emailDigitado);
    const codigo = String(codigoDigitado || "").replace(/\s+/g, "");
    if (!email) return falha("email-invalido");
    if (!codigo) return falha("codigo-vazio");
    if (!configurado()) return semConfiguracao();

    const corpo = { email, codigo, maquina: dadosDaMaquina() };
    if (substituirOutraMaquina === true) corpo.substituirOutraMaquina = true;
    return receberEntrada("/v1/entrar/confirmar", corpo, email, "entrar");
  }

  // ── validar ────────────────────────────────────────────────────────────
  // Resultado: { ok, motivo, online, mensagem?, plano?, expiraEm?, pagaAte?, avisoOffline? }.
  function validar() {
    if (!validacao) {
      const inicio = geracao;
      validacao = validarSessao(inicio).finally(() => {
        if (inicio === geracao) validacao = null;
      });
    }
    return validacao;
  }

  function aguardarPagamento(arquivo, online) {
    if (!arquivo.pagamentoPendente) {
      gravarArquivo({ ...arquivo, token: null, pagamentoPendente: true });
    }
    return { ...falha("pagamento-pendente"), online };
  }

  async function validarSessao(inicio) {
    if (!configurado()) return resultadoSemConfiguracao();
    let arquivo = lerArquivo();
    if (!arquivo || !arquivo.sessao) {
      return { ok: false, motivo: "sem-licenca", online: false, mensagem: mensagemLocal("sem-licenca") };
    }
    const maquina = maquinaDaSessao(arquivo);
    if (maquina.adotado) {
      arquivo = { ...arquivo, maquina: maquina.id };
      gravarArquivo(arquivo);
      log("licenca", "Arquivo de licença antigo: id da máquina da sessão adotado e gravado.");
    }

    let resposta = null;
    try {
      resposta = await postar("/v1/licencas/validar", { sessao: arquivo.sessao, maquina: { id: maquina.id } });
    } catch (erro) {
      log("licenca", `Sem rede para validar (${erro.message || erro}); usando o token guardado.`);
    }

    if (inicio !== geracao) return { ...falha("sem-licenca"), online: false };
    if (resposta?.status === 202 && resposta.json.motivo === "pagamento-pendente") {
      return aguardarPagamento(arquivo, true);
    }
    if (resposta?.status === 200) {
      const conferido = conferirToken(resposta.json.token, maquina.id);
      if (conferido.motivo === "pagamento-pendente") return aguardarPagamento(arquivo, true);
      if (conferido.payload) {
        gravarArquivo({
          ...arquivo,
          pagamentoPendente: false,
          token: resposta.json.token,
          ultimaHoraVista: Math.max(arquivo.ultimaHoraVista, agora()),
        });
        return { ok: true, motivo: "valida", online: true, ...resumo(conferido.payload) };
      }
      log("licenca", `Token recebido na validação foi rejeitado (${conferido.motivo}).`);
      desconectarMantendoEmail(arquivo);
      return { ok: false, motivo: conferido.motivo, online: true, mensagem: mensagemLocal(conferido.motivo) };
    }

    if (resposta && resposta.status === 403) {
      const motivo = resposta.json.motivo || "assinatura-inativa";
      desconectarMantendoEmail(arquivo);
      return { ok: false, motivo, online: true, mensagem: mensagemDoMotivo(motivo, resposta.json.erro) };
    }

    // Sem rede, timeout, 5xx ou resposta inesperada: confia no token guardado.
    return validarOffline(arquivo);
  }

  // Apaga token e sessão; o e-mail fica para preencher a tela de entrada.
  function desconectarMantendoEmail(arquivo) {
    trocarSessao();
    gravarArquivo({
      email: arquivo.email,
      sessao: null,
      codigo: arquivo.codigo,
      token: null,
      ultimaHoraVista: Math.max(arquivo.ultimaHoraVista, agora()),
    });
  }

  function validarOffline(arquivo) {
    if (arquivo.pagamentoPendente) return aguardarPagamento(arquivo, false);
    if (!arquivo.token) {
      return { ok: false, motivo: "sem-licenca", online: false, mensagem: mensagemLocal("sem-licenca") };
    }
    const conferido = conferirToken(arquivo.token, maquinaDaSessao(arquivo).id);
    if (conferido.motivo === "pagamento-pendente") return aguardarPagamento(arquivo, false);
    if (!conferido.payload) {
      return { ok: false, motivo: conferido.motivo, online: false, mensagem: mensagemLocal(conferido.motivo) };
    }
    const agoraMs = agora();
    if (agoraMs < arquivo.ultimaHoraVista - TOLERANCIA_DO_RELOGIO_MS) {
      return { ok: false, motivo: "relogio-alterado", online: false, mensagem: mensagemLocal("relogio-alterado") };
    }
    gravarArquivo({ ...arquivo, ultimaHoraVista: Math.max(arquivo.ultimaHoraVista, agoraMs) });
    const restante = conferido.payload.expiraEm - agoraMs;
    return {
      ok: true,
      motivo: "offline",
      online: false,
      ...resumo(conferido.payload),
      ...(restante < AVISO_DE_VENCIMENTO_MS
        ? { avisoOffline: t("licenca.aviso") }
        : {}),
    };
  }

  // ── sair ───────────────────────────────────────────────────────────────
  // Avisa o servidor (libera o computador) e apaga o arquivo, mesmo offline.
  async function sair() {
    const arquivo = lerArquivo();
    pararRevalidacao();
    trocarSessao();
    apagarArquivo();
    if (arquivo && arquivo.sessao && configurado()) {
      try {
        await postar("/v1/sair", { sessao: arquivo.sessao, maquina: { id: maquinaDaSessao(arquivo).id } });
      } catch (erro) {
        log("licenca", `Não foi possível avisar o servidor da saída: ${erro.message || erro}`);
      }
    }
    return { ok: true, mensagem: arquivo ? t("licenca.saiu") : t("licenca.semConta") };
  }

  // ── status (sem rede) ──────────────────────────────────────────────────
  function status() {
    const arquivo = lerArquivo();
    const base = {
      conectado: false,
      email: arquivo ? arquivo.email : null,
      codigoDeAtivacao: arquivo ? arquivo.codigo : null,
      plano: null,
      expiraEm: null,
      pagaAte: null,
      nomeDaMaquina: nomeDaMaquina(),
    };
    if (!arquivo?.sessao || !configurado()) return base;
    if (arquivo.pagamentoPendente) return { ...base, pagamentoPendente: true };
    if (!arquivo.token) return base;
    const conferido = conferirToken(arquivo.token, maquinaDaSessao(arquivo).id);
    if (conferido.motivo === "pagamento-pendente") return { ...base, pagamentoPendente: true };
    if (!conferido.payload) return base;
    return { ...base, conectado: true, ...resumo(conferido.payload) };
  }

  async function liberadoParaAbrir() {
    const detalhe = await validar();
    return { liberado: detalhe.ok, detalhe };
  }

  // ── revalidação com o app aberto ───────────────────────────────────────
  function pararRevalidacao() {
    if (temporizador) cancelarAgendamento(temporizador);
    temporizador = null;
    clearTimeout(vencimento);
    vencimento = null;
  }

  function iniciarRevalidacaoPeriodica({ aoBloquear, aoVerificarPrazo } = {}) {
    pararRevalidacao();
    let emAndamento = false;
    function agendarVencimento() {
      clearTimeout(vencimento);
      const dados = status();
      if (!dados.testeAte && !dados.pagamentoPendente) return;
      const prazo = dados.testeAte ? Math.min(dados.testeAte, dados.expiraEm) : agora();
      vencimento = setTimeout(() => {
        if (temporizador !== ciclo) return;
        aoVerificarPrazo?.(true);
        verificar();
      }, Math.max(0, prazo - agora()));
      vencimento.unref?.();
    }
    async function verificar() {
      if (emAndamento) return;
      emAndamento = true;
      try {
        const detalhe = await validar();
        if (temporizador !== ciclo) return;
        if (detalhe.ok) {
          aoVerificarPrazo?.(false);
          agendarVencimento();
        } else {
          pararRevalidacao();
          if (typeof aoBloquear === "function") aoBloquear(detalhe);
        }
      } catch (erro) {
        log("licenca", `Falha na revalidação periódica: ${erro.message || erro}`);
      } finally {
        emAndamento = false;
      }
    }
    const ciclo = agendar(verificar, intervaloDeRevalidacaoMs);
    temporizador = ciclo;
    agendarVencimento();
    if (temporizador && typeof temporizador.unref === "function") temporizador.unref();
    return pararRevalidacao;
  }

  return {
    ativar,
    iniciarTeste,
    pedirCodigo,
    entrar,
    validar,
    sair,
    status,
    liberadoParaAbrir,
    iniciarRevalidacaoPeriodica,
    pararRevalidacao,
    idDaMaquina,
  };
}

// ──────────────────────────────────────────────────────────────────────────
// Serviço padrão, ligado ao config.js (usado pelo main.js).
// ──────────────────────────────────────────────────────────────────────────
let servicoPadrao = null;

function iniciar(pastaDoUsuario, { log, cifrar, decifrar } = {}) {
  if (servicoPadrao) servicoDoPadraoParar();
  servicoPadrao = criarServicoDeLicenca({
    pastaDoUsuario,
    urlDoServicoDeLicencas: config.urlDoServicoDeLicencas,
    chavePublicaDaLicenca: config.chavePublicaDaLicenca,
    tempoLimiteDaChamadaMs: config.tempoLimiteDaChamadaMs,
    intervaloDeRevalidacaoMs: config.intervaloDeRevalidacaoMs,
    ...(cifrar && decifrar ? { cifrar, decifrar } : {}),
    log,
  });
  return servicoPadrao;
}

function servicoDoPadraoParar() {
  try {
    servicoPadrao.pararRevalidacao();
  } catch {
    /* nada a parar */
  }
}

function usar() {
  if (!servicoPadrao) throw new Error("Serviço de licença não iniciado.");
  return servicoPadrao;
}

module.exports = {
  criarServicoDeLicenca,
  conferirAssinatura,
  mensagemDoMotivo,
  normalizarCodigoDeAtivacao,
  ENTRADA_POR_EMAIL,
  TESTE_GRATIS,
  TOLERANCIA_DO_RELOGIO_MS,
  iniciar,
  ativar: (dados) => usar().ativar(dados),
  iniciarTeste: (email) => usar().iniciarTeste(email),
  pedirCodigo: (email) => usar().pedirCodigo(email),
  entrar: (dados) => usar().entrar(dados),
  validar: () => usar().validar(),
  sair: () => usar().sair(),
  status: () => usar().status(),
  liberadoParaAbrir: () => usar().liberadoParaAbrir(),
  iniciarRevalidacaoPeriodica: (opcoes) => usar().iniciarRevalidacaoPeriodica(opcoes),
  pararRevalidacao: () => usar().pararRevalidacao(),
};
