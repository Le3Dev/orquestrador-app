// Hook afterPack do electron-builder: liga os fuses (scripts/ligarFuses.cjs) e,
// no build distribuído do Mac, assina o .app com o certificado próprio
// autoassinado "Go SubAgents".
//
// Por que aqui e não no electron-builder: ele só aceita identidades listadas por
// `security find-identity -v -p codesigning`, e um certificado autoassinado não
// confiável não aparece ali (CSSMERR_TP_NOT_TRUSTED). Com `mac.identity: null`
// ele não assina, e por isso também não roda o afterSign; a assinatura fica
// neste afterPack, antes de o dmg e o zip serem gerados.
//
// Por que um certificado fixo: com ele o designated requirement fica
// `identifier "<appId>" and certificate leaf = H"<sha1>"` entre as versões, e o
// macOS mantém as permissões (microfone) na atualização. Com a assinatura ad hoc
// o requisito muda a cada build e a permissão se perde.
//
// Variáveis (só no build distribuído):
//   MAC_CERT_P12_BASE64  o .p12 em base64
//   MAC_CERT_SENHA       a senha do .p12
// O `dist:mac` de desenvolvimento (com repositorioDoMac) pula a assinatura: ele
// assina ad hoc depois. O Windows só liga os fuses.
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const ligarFuses = require('./ligarFuses.cjs');

// SHA-1 do certificado "Go SubAgents". Trocar o certificado muda o DR e faz o
// macOS esquecer as permissões dadas ao app: só trocar de propósito.
const SHA1_DO_CERTIFICADO = 'BDBE82D03EC893D076CAA6D11C5CDCE69F07E0E8';

// ── Lógica pura ─────────────────────────────────────────────────────────────

/** "assinar", ou o motivo de pular. */
function decidirAssinatura({ plataforma, extraMetadata }) {
  if (plataforma !== 'darwin') return 'outra-plataforma';
  if (extraMetadata && typeof extraMetadata.repositorioDoMac === 'string') return 'build-de-desenvolvimento';
  return 'assinar';
}

/** Lê o certificado do ambiente; falha com mensagem clara se faltar algo. */
function validarAmbiente(ambiente) {
  const p12Base64 = String(ambiente.MAC_CERT_P12_BASE64 || '').replace(/\s+/g, '');
  const senha = ambiente.MAC_CERT_SENHA;
  const faltando = [];
  if (!p12Base64) faltando.push('MAC_CERT_P12_BASE64');
  if (typeof senha !== 'string' || senha === '') faltando.push('MAC_CERT_SENHA');
  if (faltando.length > 0) {
    throw new Error(
      `Build do Mac sem certificado: defina ${faltando.join(' e ')} (o .p12 do "Go SubAgents" em base64 e a senha). ` +
        'Para o build de desenvolvimento, use `npm run dist:mac`.',
    );
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(p12Base64)) {
    throw new Error('MAC_CERT_P12_BASE64 não é base64 válido.');
  }
  return { p12Base64, senha };
}

const MAGICOS_MACHO = new Set([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe, 0xbebafeca]);

/** Os 4 primeiros bytes são de um Mach-O (fino ou universal)? */
function ehMachO(cabecalho) {
  if (!cabecalho || cabecalho.length < 4) return false;
  return MAGICOS_MACHO.has(cabecalho.readUInt32BE(0));
}

/**
 * Executável principal de um bundle: assinado junto com o próprio bundle, não
 * à parte (Contents/MacOS/* de um .app; Versions/<v>/<Nome> de um .framework).
 */
function ehExecutavelPrincipal(caminho) {
  const partes = caminho.split(path.sep);
  const n = partes.length;
  if (n >= 3 && partes[n - 2] === 'MacOS' && partes[n - 3] === 'Contents') return true;
  if (n >= 4 && partes[n - 3] === 'Versions') {
    const framework = partes[n - 4];
    if (framework.endsWith('.framework') && framework.slice(0, -'.framework'.length) === partes[n - 1]) return true;
  }
  return false;
}

/**
 * Ordem de assinatura, de dentro para fora: o mais fundo primeiro (um bundle
 * só depois de tudo o que está dentro dele) e o .app por último.
 * `itens`: caminhos absolutos de Mach-O soltos e de bundles (.app, .framework).
 */
function ordenarParaAssinar(itens, raizDoApp) {
  const profundidade = (caminho) => path.relative(raizDoApp, caminho).split(path.sep).length;
  const unicos = [...new Set(itens)].filter(
    (caminho) => caminho !== raizDoApp && !ehExecutavelPrincipal(path.relative(raizDoApp, caminho)),
  );
  unicos.sort((a, b) => profundidade(b) - profundidade(a) || (a < b ? -1 : a > b ? 1 : 0));
  return [...unicos, raizDoApp];
}

/**
 * DR fixado no .app. Sem ele o codesign gera `certificate root = H"..."` para
 * um autoassinado (a cadeia tem um certificado só); fixar o leaf deixa o
 * requisito igual mesmo se a cadeia mudar um dia.
 */
function requisitoDesignado({ identificador, sha1 }) {
  return `identifier "${identificador}" and certificate leaf = H"${sha1.toLowerCase()}"`;
}

/**
 * Argumentos do codesign: sem hardened runtime e sem carimbo de tempo (não há
 * notarização). `requisito` só no .app principal.
 */
function argumentosDoCodesign({ identidade, chaveiro, caminho, requisito = null }) {
  const argumentos = ['--force', '--timestamp=none', '--sign', identidade, '--keychain', chaveiro];
  if (requisito) argumentos.push(`--requirements==designated => ${requisito}`);
  return [...argumentos, caminho];
}

/** Caminhos da saída de `security list-keychains -d user`. */
function lerListaDeChaveiros(saida) {
  return String(saida)
    .split('\n')
    .map((linha) => linha.trim().replace(/^"(.*)"$/, '$1'))
    .filter(Boolean);
}

/** A identidade com esse SHA-1 aparece na saída de `security find-identity -p codesigning`? */
function temIdentidade(saida, sha1) {
  return new RegExp(`\\b${sha1}\\b`, 'i').test(String(saida));
}

/** Confere o DR (saída de `codesign -d -r-`): identificador e certificate leaf = H"<sha1>". */
function conferirRequisito(saida, { identificador, sha1 }) {
  const texto = String(saida);
  const linha = texto.split('\n').find((l) => l.startsWith('designated =>'));
  if (!linha) throw new Error(`codesign não mostrou o designated requirement:\n${texto}`);
  const leaf = /certificate leaf = H"([0-9a-fA-F]{40})"/.exec(linha);
  if (!leaf || leaf[1].toLowerCase() !== sha1.toLowerCase()) {
    throw new Error(`DR sem o certificate leaf do certificado ${sha1}: ${linha}`);
  }
  if (!linha.includes(`identifier "${identificador}"`)) {
    throw new Error(`DR com outro identificador (esperado "${identificador}"): ${linha}`);
  }
  return linha.slice('designated =>'.length).trim();
}

// ── Execução ────────────────────────────────────────────────────────────────

/** execFile que nunca põe os segredos na mensagem de erro (ela traz a linha de comando). */
function executar(comando, argumentos, segredos = []) {
  return new Promise((resolve, reject) => {
    execFile(comando, argumentos, { maxBuffer: 16 * 1024 * 1024 }, (erro, stdout, stderr) => {
      if (!erro) return resolve({ stdout: String(stdout), stderr: String(stderr) });
      let detalhe = `${String(stderr).trim()} ${String(stdout).trim()}`.trim();
      for (const segredo of segredos) if (segredo) detalhe = detalhe.split(segredo).join('***');
      reject(new Error(`${path.basename(comando)} ${argumentos[0]} falhou (código ${erro.code}): ${detalhe}`));
    });
  });
}

/** Mach-O soltos e bundles dentro do .app (sem seguir links simbólicos). */
function listarAssinaveis(raizDoApp) {
  const itens = [];
  const visitar = (pasta) => {
    for (const entrada of fs.readdirSync(pasta, { withFileTypes: true })) {
      const caminho = path.join(pasta, entrada.name);
      if (entrada.isSymbolicLink()) continue;
      if (entrada.isDirectory()) {
        if (entrada.name.endsWith('.app') || entrada.name.endsWith('.framework')) itens.push(caminho);
        visitar(caminho);
      } else if (entrada.isFile()) {
        const cabecalho = Buffer.alloc(4);
        const fd = fs.openSync(caminho, 'r');
        try {
          if (fs.readSync(fd, cabecalho, 0, 4, 0) === 4 && ehMachO(cabecalho)) itens.push(caminho);
        } finally {
          fs.closeSync(fd);
        }
      }
    }
  };
  visitar(raizDoApp);
  return itens;
}

/**
 * Assina o .app com um chaveiro temporário. A lista de chaveiros do usuário é
 * restaurada e o chaveiro apagado no `finally`, dê certo ou não.
 */
async function assinarApp(raizDoApp, { p12Base64, senha, identificador, registrar = console.log }) {
  const security = '/usr/bin/security';
  const codesign = '/usr/bin/codesign';
  const pastaTemporaria = fs.mkdtempSync(path.join(os.tmpdir(), 'assinar-mac-'));
  const chaveiro = path.join(pastaTemporaria, 'assinatura.keychain-db');
  const arquivoP12 = path.join(pastaTemporaria, 'certificado.p12');
  const senhaDoChaveiro = crypto.randomBytes(24).toString('hex');
  const segredos = [senha, senhaDoChaveiro];

  const listaOriginal = lerListaDeChaveiros((await executar(security, ['list-keychains', '-d', 'user'])).stdout);
  let listaTrocada = false;
  try {
    fs.writeFileSync(arquivoP12, Buffer.from(p12Base64, 'base64'), { mode: 0o600 });
    await executar(security, ['create-keychain', '-p', senhaDoChaveiro, chaveiro], segredos);
    await executar(security, ['set-keychain-settings', chaveiro], segredos);
    await executar(security, ['unlock-keychain', '-p', senhaDoChaveiro, chaveiro], segredos);
    await executar(security, ['import', arquivoP12, '-k', chaveiro, '-P', senha, '-T', codesign], segredos);
    await executar(
      security,
      ['set-key-partition-list', '-S', 'apple-tool:,apple:,codesign:', '-s', '-k', senhaDoChaveiro, chaveiro],
      segredos,
    );
    fs.rmSync(arquivoP12, { force: true });

    listaTrocada = true;
    await executar(security, ['list-keychains', '-d', 'user', '-s', chaveiro, ...listaOriginal]);

    const identidades = (await executar(security, ['find-identity', '-p', 'codesigning', chaveiro])).stdout;
    if (!temIdentidade(identidades, SHA1_DO_CERTIFICADO)) {
      throw new Error(`O .p12 não traz o certificado esperado (SHA-1 ${SHA1_DO_CERTIFICADO}).`);
    }

    const ordem = ordenarParaAssinar(listarAssinaveis(raizDoApp), raizDoApp);
    registrar(`[assinarMac] assinando ${ordem.length} itens de ${path.basename(raizDoApp)}`);
    const requisito = requisitoDesignado({ identificador, sha1: SHA1_DO_CERTIFICADO });
    for (const caminho of ordem) {
      const doApp = caminho === raizDoApp ? requisito : null;
      await executar(codesign, argumentosDoCodesign({ identidade: SHA1_DO_CERTIFICADO, chaveiro, caminho, requisito: doApp }));
    }

    await executar(codesign, ['--verify', '--deep', '--strict', '--verbose=2', raizDoApp]);
    const { stdout, stderr } = await executar(codesign, ['-d', '-r-', raizDoApp]);
    const obtido = conferirRequisito(`${stdout}\n${stderr}`, { identificador, sha1: SHA1_DO_CERTIFICADO });
    registrar(`[assinarMac] DR: ${obtido}`);
  } finally {
    let erroAoRestaurar = null;
    if (listaTrocada) {
      try {
        await executar(security, ['list-keychains', '-d', 'user', '-s', ...listaOriginal]);
      } catch (erro) {
        erroAoRestaurar = erro;
      }
    }
    await executar(security, ['delete-keychain', chaveiro]).catch(() => {});
    fs.rmSync(pastaTemporaria, { recursive: true, force: true });
    if (erroAoRestaurar) {
      throw new Error(
        `Não deu para restaurar a lista de chaveiros (${listaOriginal.join(', ')}): ${erroAoRestaurar.message}`,
      );
    }
  }
}

async function afterPack(context) {
  await ligarFuses(context);
  const { electronPlatformName, appOutDir, packager } = context;
  const decisao = decidirAssinatura({
    plataforma: electronPlatformName,
    extraMetadata: packager.config && packager.config.extraMetadata,
  });
  if (decisao === 'outra-plataforma') return;
  if (decisao === 'build-de-desenvolvimento') {
    console.log('[assinarMac] build de desenvolvimento (repositorioDoMac): sem o certificado, assinatura ad hoc depois.');
    return;
  }
  const { p12Base64, senha } = validarAmbiente(process.env);
  const raizDoApp = path.join(appOutDir, `${packager.appInfo.productFilename}.app`);
  await assinarApp(raizDoApp, { p12Base64, senha, identificador: packager.appInfo.id });
}

module.exports = afterPack;
module.exports.afterPack = afterPack;
module.exports.SHA1_DO_CERTIFICADO = SHA1_DO_CERTIFICADO;
module.exports.decidirAssinatura = decidirAssinatura;
module.exports.validarAmbiente = validarAmbiente;
module.exports.ehMachO = ehMachO;
module.exports.ehExecutavelPrincipal = ehExecutavelPrincipal;
module.exports.ordenarParaAssinar = ordenarParaAssinar;
module.exports.requisitoDesignado = requisitoDesignado;
module.exports.argumentosDoCodesign = argumentosDoCodesign;
module.exports.lerListaDeChaveiros = lerListaDeChaveiros;
module.exports.temIdentidade = temIdentidade;
module.exports.conferirRequisito = conferirRequisito;
module.exports.listarAssinaveis = listarAssinaveis;
module.exports.assinarApp = assinarApp;
