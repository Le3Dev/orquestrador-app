// Antes do build distribuído do Mac (arm64 e x64 a partir do mesmo node_modules,
// com npmRebuild: false): garante os binários do sharp das duas arquiteturas.
// O npm só instala os opcionais da máquina que roda o install; o que faltar é
// baixado com `npm pack` e extraído em node_modules/@img/<pacote>, na versão
// pedida pelo sharp. Idempotente.
//
// node-pty já traz prebuilds darwin-arm64 e darwin-x64. O onnxruntime-node
// 1.30.0 só publica darwin/arm64: no Mac Intel o app sobe sem a transcrição
// nativa (TRANSCRICAO_NATIVA_DISPONIVEL = false).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ARQUITETURAS = ['arm64', 'x64'];

/** Pacotes @img do Mac que faltam, com a versão pedida pelo sharp. */
function nativosQueFaltam({ dependenciasDoSharp, existe, arquiteturas = ARQUITETURAS }) {
  const faltam = [];
  for (const arquitetura of arquiteturas) {
    for (const pacote of [`@img/sharp-darwin-${arquitetura}`, `@img/sharp-libvips-darwin-${arquitetura}`]) {
      const versao = dependenciasDoSharp[pacote];
      if (!versao) throw new Error(`O sharp não lista ${pacote} nos optionalDependencies.`);
      if (!existe(pacote)) faltam.push({ pacote, versao });
    }
  }
  return faltam;
}

function main() {
  if (process.platform !== 'darwin') return;
  const modulos = path.join(__dirname, '..', 'node_modules');
  const sharp = JSON.parse(fs.readFileSync(path.join(modulos, 'sharp', 'package.json'), 'utf8'));
  const faltam = nativosQueFaltam({
    dependenciasDoSharp: sharp.optionalDependencies || {},
    existe: (pacote) => fs.existsSync(path.join(modulos, pacote, 'package.json')),
  });
  if (faltam.length === 0) {
    console.log('[nativosDoMac] sharp arm64 e x64 presentes.');
    return;
  }
  const temporaria = fs.mkdtempSync(path.join(os.tmpdir(), 'nativos-mac-'));
  try {
    for (const { pacote, versao } of faltam) {
      const saida = execFileSync('npm', ['pack', `${pacote}@${versao}`, '--pack-destination', temporaria, '--silent'], {
        encoding: 'utf8',
      });
      const tarball = path.join(temporaria, saida.trim().split('\n').pop());
      const destino = path.join(modulos, pacote);
      fs.mkdirSync(destino, { recursive: true });
      execFileSync('tar', ['-xzf', tarball, '-C', destino, '--strip-components=1']);
      console.log(`[nativosDoMac] ${pacote}@${versao} instalado.`);
    }
  } finally {
    fs.rmSync(temporaria, { recursive: true, force: true });
  }
}

if (require.main === module) main();

module.exports = { nativosQueFaltam, ARQUITETURAS };
