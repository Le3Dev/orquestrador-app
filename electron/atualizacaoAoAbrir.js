"use strict";

// Instalação ao abrir (só Windows, caminho do electron-updater): uma versão
// baixada numa sessão anterior e que não chegou a ser instalada (app morto, PC
// desligado, instalação ao fechar que falhou) entra na abertura seguinte, antes
// da janela principal, e o app reabre já atualizado.
//
// Este módulo NÃO carrega o Electron: arquivo, atualizador, aviso e relógio
// chegam por injeção (testável com falsos). O main.js liga as peças.
//
// Fluxo (tentarInstalarAoAbrir):
//   1. Lê o registro da versão baixada (gravado a cada "update-downloaded").
//   2. Decide (decidirInstalacaoAoAbrir): só instala se a versão do registro
//      for MAIOR que a do app, se a instalação dela ainda não foi disparada ao
//      abrir, se as falhas ao abrir não chegaram ao limite e se não há
//      orquestradores trabalhando. Registro de versão menor ou igual à do app
//      é apagado (a atualização entrou).
//   3. Confere que o registro pode ser gravado (sem isso não há como marcar a
//      tentativa nem contar a falha: abre normalmente).
//   4. Mostra o aviso "Atualizando para a versão X…" e pede a verificação. O
//      electron-updater confere o sha512 do instalador em cache com o da
//      release e o reaproveita, emitindo "update-downloaded" sem baixar de novo.
//   5. "update-downloaded" → marca a tentativa no registro e, logo em seguida,
//      instala em silêncio e reabre (quitAndInstall). A marca só é gravada
//      aqui, quando a instalação é de fato disparada: se o app abrir de novo
//      ainda na versão antiga, não tenta outra vez (sem laço) até um download
//      de outra versão regravar o registro. Sem conseguir gravar a marca, não
//      instala.
//   6. Falha ANTES de disparar (erro de rede, sem atualização, tempo limite,
//      exceção) → não gasta a tentativa: conta uma falha ao abrir no registro,
//      fecha o aviso e o app abre normalmente na versão atual. Com
//      LIMITE_DE_FALHAS_AO_ABRIR falhas, para de tentar ao abrir aquela versão
//      (não atrasa toda abertura numa máquina onde isso sempre falha). Tudo vai
//      para o log. Nada aqui impede o app de abrir: qualquer exceção cai na
//      abertura normal.

const { compararVersoes } = require("./atualizacaoDoMac");
const { obterIdioma, t } = require("./textos");

// Tempo para a verificação e a conferência do instalador em cache ficarem
// prontas; passou disso, o app abre na versão atual.
const TEMPO_LIMITE_DA_INSTALACAO_AO_ABRIR_MS = 45_000;

// Falhas antes de disparar a instalação (sem rede, tempo limite…) toleradas por
// versão baixada; chegou a isso, o app não tenta mais ao abrir aquela versão.
const LIMITE_DE_FALHAS_AO_ABRIR = 3;

const NOME_DO_REGISTRO_DA_VERSAO_BAIXADA = "atualizacao-baixada.json";

function detalheDoErro(erro) {
  if (erro == null) return "erro desconhecido";
  if (typeof erro === "string") return erro;
  return String(erro.message || erro);
}

function agendarComTimeout(funcao, atrasoMs) {
  const timer = setTimeout(funcao, atrasoMs);
  return () => clearTimeout(timer);
}

// ──────────────────────────────────────────────────────────────────────────
// Registro da versão baixada: { versao, tentouInstalarAoAbrir, falhasAoAbrir }.
//   tentouInstalarAoAbrir: a instalação dessa versão já foi disparada ao abrir.
//   falhasAoAbrir: aberturas em que a tentativa falhou antes de disparar.
// ──────────────────────────────────────────────────────────────────────────
// lerArquivo(): texto do arquivo (lança se não existir).
// gravarArquivo(texto) e apagarArquivo(): gravam e removem o arquivo.
function criarRegistroDaVersaoBaixada({ lerArquivo, gravarArquivo, apagarArquivo }) {
  // Sem arquivo, ilegível ou sem versão: não há versão pendente.
  function ler() {
    try {
      const conteudo = JSON.parse(lerArquivo());
      if (!conteudo || typeof conteudo !== "object") return null;
      const versao = typeof conteudo.versao === "string" ? conteudo.versao.trim() : "";
      if (!versao) return null;
      // Registro antigo, sem o campo: nenhuma falha.
      const falhas = Number.isInteger(conteudo.falhasAoAbrir) && conteudo.falhasAoAbrir > 0 ? conteudo.falhasAoAbrir : 0;
      return { versao, tentouInstalarAoAbrir: conteudo.tentouInstalarAoAbrir === true, falhasAoAbrir: falhas };
    } catch {
      return null;
    }
  }

  function gravar(registro) {
    gravarArquivo(`${JSON.stringify(registro, null, 2)}\n`);
  }

  return {
    ler,
    // Chamado a cada "update-downloaded". A mesma versão de novo (o instalador
    // em cache reaproveitado, inclusive na própria instalação ao abrir) mantém
    // a marca de tentativa e as falhas; outra versão começa do zero.
    registrarDownload(versao) {
      const nova = typeof versao === "string" ? versao.trim() : "";
      if (!nova) return;
      const atual = ler();
      if (atual && atual.versao === nova) return;
      gravar({ versao: nova, tentouInstalarAoAbrir: false, falhasAoAbrir: 0 });
    },
    // Regrava o registro como está: lança se o arquivo não puder ser gravado.
    conferirGravacao() {
      const atual = ler();
      if (atual) gravar(atual);
    },
    marcarTentativa() {
      const atual = ler();
      if (!atual) return;
      gravar({ ...atual, tentouInstalarAoAbrir: true });
    },
    contarFalha() {
      const atual = ler();
      if (!atual) return;
      gravar({ ...atual, falhasAoAbrir: atual.falhasAoAbrir + 1 });
    },
    apagar() {
      apagarArquivo();
    },
  };
}

// ──────────────────────────────────────────────────────────────────────────
// Decisão (função pura).
// ──────────────────────────────────────────────────────────────────────────
// Devolve { instalar, versao, apagarRegistro, motivo }.
function decidirInstalacaoAoAbrir({ registro, versaoAtual, orquestradoresTrabalhando = 0 }) {
  const abrir = (motivo, apagarRegistro = false) => ({ instalar: false, versao: null, apagarRegistro, motivo });
  if (!registro || !registro.versao) return abrir("sem versão baixada pendente");

  const comparacao = compararVersoes(registro.versao, versaoAtual);
  if (comparacao === null) {
    return abrir(`registro com versão inválida (${registro.versao}; app na ${versaoAtual})`, true);
  }
  if (comparacao <= 0) {
    return abrir(`a versão baixada (${registro.versao}) já entrou: o app está na ${versaoAtual}`, true);
  }
  if (registro.tentouInstalarAoAbrir) {
    return abrir(
      `a instalação ao abrir da versão ${registro.versao} já foi tentada e o app continua na ${versaoAtual}; não tenta de novo`,
    );
  }
  if ((registro.falhasAoAbrir || 0) >= LIMITE_DE_FALHAS_AO_ABRIR) {
    return abrir(
      `a instalação ao abrir da versão ${registro.versao} falhou ${registro.falhasAoAbrir} vez(es) antes de disparar; não tenta de novo`,
    );
  }
  if (orquestradoresTrabalhando > 0) {
    return abrir(
      `há ${orquestradoresTrabalhando} orquestrador(es) trabalhando; a versão ${registro.versao} não é instalada ao abrir`,
    );
  }
  return { instalar: true, versao: registro.versao, apagarRegistro: false, motivo: `versão ${registro.versao} baixada e ainda não instalada` };
}

// ──────────────────────────────────────────────────────────────────────────
// Espera o instalador ficar pronto e instala. Nunca rejeita.
// ──────────────────────────────────────────────────────────────────────────
// atualizador: o autoUpdater do electron-updater (só os eventos são usados).
// verificar(): dispara a verificação (o serviço de atualização).
// instalar(): instala a versão pronta, em silêncio e reabrindo; true se disparou.
// Resolve { instalou, motivo }.
function esperarEInstalar({
  atualizador,
  verificar,
  instalar,
  agendar = agendarComTimeout,
  tempoLimiteMs = TEMPO_LIMITE_DA_INSTALACAO_AO_ABRIR_MS,
}) {
  return new Promise((resolver) => {
    let terminou = false;
    let cancelarTempoLimite = null;
    const ouvintes = [];

    function terminar(instalou, motivo) {
      if (terminou) return;
      terminou = true;
      try {
        if (cancelarTempoLimite) cancelarTempoLimite();
      } catch {
        /* o resultado já está decidido */
      }
      for (const [evento, ouvinte] of ouvintes) {
        try {
          atualizador.removeListener(evento, ouvinte);
        } catch {
          /* o resultado já está decidido */
        }
      }
      resolver({ instalou, motivo });
    }

    function ouvir(evento, ouvinte) {
      ouvintes.push([evento, ouvinte]);
      atualizador.on(evento, ouvinte);
    }

    try {
      ouvir("update-downloaded", () => {
        if (terminou) return;
        try {
          if (instalar()) terminar(true, "instalação disparada");
          else terminar(false, "a instalação não disparou");
        } catch (erro) {
          terminar(false, `falha ao instalar: ${detalheDoErro(erro)}`);
        }
      });
      ouvir("update-not-available", () => terminar(false, "a release publicada não é mais nova que o app"));
      ouvir("error", (erro) => terminar(false, `erro do atualizador: ${detalheDoErro(erro)}`));
      cancelarTempoLimite = agendar(
        () => terminar(false, `tempo limite de ${Math.round(tempoLimiteMs / 1000)} s`),
        tempoLimiteMs,
      );
      verificar();
    } catch (erro) {
      terminar(false, `falha ao verificar: ${detalheDoErro(erro)}`);
    }
  });
}

// ──────────────────────────────────────────────────────────────────────────
// O fluxo inteiro. Resolve true se a instalação foi disparada (o app vai
// fechar e reabrir: o main não segue com a abertura); false → abertura normal.
// Nunca rejeita.
// ──────────────────────────────────────────────────────────────────────────
// registro: criarRegistroDaVersaoBaixada(...).
// contarTrabalhando(): orquestradores trabalhando agora.
// mostrarAviso(versao): abre o aviso e devolve a função que o fecha.
// registrar(texto): grava no log.
async function tentarInstalarAoAbrir({
  registro,
  versaoAtual,
  contarTrabalhando = () => 0,
  atualizador,
  verificar,
  instalar,
  mostrarAviso = () => () => {},
  registrar = () => {},
  agendar = agendarComTimeout,
  tempoLimiteMs = TEMPO_LIMITE_DA_INSTALACAO_AO_ABRIR_MS,
}) {
  function registrarSeguro(texto) {
    try {
      registrar(texto);
    } catch {
      /* sem log o app abre igual */
    }
  }

  let fecharAviso = null;
  function fecharAvisoSeAberto() {
    const fechar = fecharAviso;
    fecharAviso = null;
    if (typeof fechar !== "function") return;
    try {
      fechar();
    } catch (erro) {
      registrarSeguro(`Falha ao fechar o aviso da instalação ao abrir: ${detalheDoErro(erro)}`);
    }
  }

  // A tentativa começou (passou da decisão) e a instalação ainda não foi
  // disparada: é o intervalo em que uma falha conta como falha ao abrir.
  let tentando = false;
  let marcouTentativa = false;

  // Falha antes de disparar: não gasta a tentativa de instalação, só soma uma
  // falha ao abrir (no limite, decidirInstalacaoAoAbrir para de tentar).
  function contarFalhaSeNaoDisparou() {
    if (!tentando || marcouTentativa) return;
    tentando = false;
    try {
      registro.contarFalha();
      const falhas = registro.ler()?.falhasAoAbrir ?? 0;
      if (falhas >= LIMITE_DE_FALHAS_AO_ABRIR) {
        registrarSeguro(`Instalação ao abrir: ${falhas} falha(s) antes de disparar; não tenta mais ao abrir esta versão.`);
      } else {
        registrarSeguro(`Instalação ao abrir: falha ${falhas} de ${LIMITE_DE_FALHAS_AO_ABRIR}; tenta de novo na próxima abertura.`);
      }
    } catch (erro) {
      registrarSeguro(`Instalação ao abrir: não foi possível contar a falha no registro: ${detalheDoErro(erro)}`);
    }
  }

  // Imediatamente antes de disparar: sem a marca gravada não há como garantir
  // que não vira laço, então sem ela não instala.
  function marcarEInstalar() {
    try {
      registro.marcarTentativa();
    } catch (erro) {
      throw new Error(`não foi possível marcar a tentativa no registro: ${detalheDoErro(erro)}`);
    }
    const marcado = registro.ler();
    if (!marcado || !marcado.tentouInstalarAoAbrir) {
      throw new Error("não foi possível marcar a tentativa no registro");
    }
    marcouTentativa = true;
    return instalar();
  }

  try {
    const pendente = registro.ler();
    if (!pendente) return false;

    const decisao = decidirInstalacaoAoAbrir({
      registro: pendente,
      versaoAtual,
      orquestradoresTrabalhando: Number(contarTrabalhando()) || 0,
    });
    if (decisao.apagarRegistro) registro.apagar();
    if (!decisao.instalar) {
      registrarSeguro(`Instalação ao abrir: não instala (${decisao.motivo}).`);
      return false;
    }

    // Registro que não grava não marca a tentativa nem conta a falha: sem essa
    // conferência, toda abertura esperaria a verificação à toa.
    registro.conferirGravacao();
    tentando = true;

    registrarSeguro(`Instalação ao abrir: ${decisao.motivo}; instalando antes de abrir a janela.`);
    try {
      fecharAviso = mostrarAviso(decisao.versao);
    } catch (erro) {
      registrarSeguro(`Falha ao mostrar o aviso da instalação ao abrir: ${detalheDoErro(erro)}`);
    }

    const resultado = await esperarEInstalar({ atualizador, verificar, instalar: marcarEInstalar, agendar, tempoLimiteMs });
    if (resultado.instalou) {
      registrarSeguro(`Instalação ao abrir: versão ${decisao.versao} sendo instalada; o app reabre sozinho.`);
      return true;
    }
    registrarSeguro(
      `Instalação ao abrir: a versão ${decisao.versao} não foi instalada (${resultado.motivo}); abrindo na versão ${versaoAtual}.`,
    );
    contarFalhaSeNaoDisparou();
    fecharAvisoSeAberto();
    return false;
  } catch (erro) {
    registrarSeguro(`Instalação ao abrir: falha (${detalheDoErro(erro)}); abrindo normalmente.`);
    contarFalhaSeNaoDisparou();
    fecharAvisoSeAberto();
    return false;
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Aviso "Atualizando para a versão X…" (HTML inline, carregado por data URL).
// ──────────────────────────────────────────────────────────────────────────
// Tokens de cor do tema escuro do app (web/src/theme/index.css); o hex só
// aparece aqui. O surface também é a cor de fundo da janela (main.js).
const TOKENS_DO_AVISO = Object.freeze({
  surface: "#201c18",
  "surface-3": "#362f29",
  primary: "#faf9f5",
  caption: "#e8e6dc",
  brand: "#d97757",
  ambar: "#f3dfa0",
});

// Ícone em traço (setas de atualizar), na cor do texto ao redor.
const ICONE_DO_AVISO =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M20 11a8 8 0 0 0-14.6-4.5L4 8" /><path d="M4 3v5h5" />' +
  '<path d="M4 13a8 8 0 0 0 14.6 4.5L20 16" /><path d="M20 21v-5h-5" /></svg>';

function escaparHtml(texto) {
  return String(texto ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function paginaDoAvisoDeAtualizacao({ versao, nomeDoApp = "" }) {
  const tokens = Object.entries(TOKENS_DO_AVISO)
    .map(([nome, cor]) => `--${nome}: ${cor};`)
    .join(" ");
  const titulo = escaparHtml(nomeDoApp);
  return `<!doctype html>
<html lang="${obterIdioma()}">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'" />
    <title>${titulo}</title>
    <style>
      :root { ${tokens} }
      * { box-sizing: border-box; }
      html, body { margin: 0; height: 100%; overflow: hidden; }
      body {
        background: var(--surface);
        color: var(--primary);
        font-family: -apple-system, system-ui, "Segoe UI", Roboto, sans-serif;
        font-size: 13px;
        display: flex;
        flex-direction: column;
        justify-content: center;
        gap: 18px;
        padding: 0 24px;
        border: 1px solid color-mix(in srgb, var(--primary) 12%, transparent);
        -webkit-app-region: drag;
        user-select: none;
      }
      .cabecalho { display: flex; align-items: center; gap: 12px; min-width: 0; }
      .icone {
        flex: none;
        display: grid; place-items: center;
        width: 36px; height: 36px; border-radius: 10px;
        background: color-mix(in srgb, var(--brand) 14%, transparent);
        border: 1px solid color-mix(in srgb, var(--brand) 28%, transparent);
        color: var(--brand);
      }
      .textos { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
      h1 {
        margin: 0; font-size: 15px; font-weight: 600;
        font-family: "Poppins", -apple-system, system-ui, "Segoe UI", sans-serif;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .estado { margin: 0; color: var(--caption); opacity: 0.82; }
      .medidor {
        position: relative; width: 100%; height: 4px; border-radius: 99px;
        background: var(--surface-3); overflow: hidden;
      }
      .medidor > span {
        display: block; width: 35%; height: 100%; border-radius: 99px;
        background: linear-gradient(90deg, var(--brand), var(--ambar));
        animation: varrer 1.4s ease-in-out infinite;
      }
      @keyframes varrer { from { transform: translateX(-100%); } to { transform: translateX(300%); } }
      @media (prefers-reduced-motion: reduce) { .medidor > span { animation-duration: 4s; } }
    </style>
  </head>
  <body>
    <div class="cabecalho">
      <span class="icone">${ICONE_DO_AVISO}</span>
      <div class="textos">
        <h1>${titulo}</h1>
        <p class="estado" role="status">${escaparHtml(t("atualizacao.atualizando", { versao }))}</p>
      </div>
    </div>
    <div class="medidor" aria-hidden="true"><span></span></div>
  </body>
</html>
`;
}

const urlDoAvisoDeAtualizacao = (opcoes) =>
  `data:text/html;charset=utf-8,${encodeURIComponent(paginaDoAvisoDeAtualizacao(opcoes))}`;

module.exports = {
  LIMITE_DE_FALHAS_AO_ABRIR,
  NOME_DO_REGISTRO_DA_VERSAO_BAIXADA,
  TEMPO_LIMITE_DA_INSTALACAO_AO_ABRIR_MS,
  TOKENS_DO_AVISO,
  criarRegistroDaVersaoBaixada,
  decidirInstalacaoAoAbrir,
  esperarEInstalar,
  paginaDoAvisoDeAtualizacao,
  tentarInstalarAoAbrir,
  urlDoAvisoDeAtualizacao,
};
