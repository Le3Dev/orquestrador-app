"use strict";

// Ponte segura entre o processo main (Node) e as páginas (renderer). Com
// contextIsolation ligado, a página só enxerga o que for exposto aqui.
// Exposto em window.electron:
//   - janela: controles min/max/fechar (barra de título customizada).
//   - licenca: ativar/iniciarTeste/sair/status e links (assinar/portal) da tela de entrada.
//   - configuracao: ler a configuração local e abrir a janela de ajustes.
//   - atualizacao: estado da atualização automática (obter/verificar), instalar
//     a versão já baixada (instalarAgora, só da janela principal e só na
//     situação "pronta"), esperar os orquestradores terminarem
//     (instalarQuandoLivre/cancelarEspera) e aoMudar (canal
//     "atualizacao:estado"). Fora do app instalado a situação é sempre
//     "indisponivel".
//   - previa: vista nativa da Prévia para endereços externos (sessão própria
//     `persist:previa`); o main só aceita da janela principal e valida tudo.
//   - rotinas: a bandeja do Windows (electron/bandeja.js). informarSituacao conta
//     ao app as rotinas ativas e as execuções aguardando aprovação; aoPedirPainel
//     avisa quando o usuário clica na notificação de aprovação. O main só aceita
//     da janela principal.
//   - notificacoes: notificação do sistema quando um pedido termina, pergunta ou
//     falha (electron/notificacaoDoPedido.js); o clique pede o Orquestrador à tela.
//   - primeiraAbertura: usado só pela tela electron/primeiraAbertura.html; o
//     main recusa essas chamadas vindas de qualquer outra janela.

const { contextBridge, ipcRenderer } = require("electron");

// Cópia de teste: o nome da instância de desenvolvimento, que o main passa
// como argumento da janela (--copia-de-teste=<nome>, nunca no app instalado).
const ARGUMENTO_DA_COPIA_DE_TESTE = "--copia-de-teste=";
const argumentoDaCopiaDeTeste = process.argv.find((argumento) => argumento.startsWith(ARGUMENTO_DA_COPIA_DE_TESTE));
const copiaDeTeste = argumentoDaCopiaDeTeste ? argumentoDaCopiaDeTeste.slice(ARGUMENTO_DA_COPIA_DE_TESTE.length) || null : null;

contextBridge.exposeInMainWorld("electron", {
  // Marca para a SPA detectar que está rodando dentro do app desktop.
  desktop: true,
  plataforma: process.platform,
  // Cópia de teste: string com o nome da cópia, ou null (sempre null no app instalado).
  copiaDeTeste,

  janela: {
    minimizar: () => ipcRenderer.invoke("janela:minimizar"),
    // Alterna entre maximizado e restaurado.
    maximizar: () => ipcRenderer.invoke("janela:maximizar"),
    fechar: () => ipcRenderer.invoke("janela:fechar"),
    estaMaximizada: () => ipcRenderer.invoke("janela:esta-maximizada"),
    // Chama `callback(maximizada)` a cada maximizar/restaurar; devolve a
    // função que cancela a inscrição.
    aoMudarMaximizada: (callback) => {
      const ouvinte = (_evento, maximizada) => callback(Boolean(maximizada));
      ipcRenderer.on("janela:maximizada", ouvinte);
      return () => ipcRenderer.removeListener("janela:maximizada", ouvinte);
    },
  },

  integracoes: {
    // { url, prefixoDeRetorno }: abre o login numa janela do app e devolve a URL de retorno
    // (com ?code=&state=), para a tela entregar a POST /api/integracoes/:id/concluir.
    loginPopup: (dados) => ipcRenderer.invoke("integracoes:login-popup", dados),
  },

  licenca: {
    // { email, codigo (ORQ-XXXX-XXXX-XXXX), substituirOutraMaquina? }: cliente que pagou.
    ativar: (dados) => ipcRenderer.invoke("licenca:ativar", dados),
    // Teste grátis de 7 dias, só com o e-mail. Desligado por config.testeGratis
    // (recusa com motivo "teste-desativado", sem chamar a rede).
    iniciarTeste: (email) => ipcRenderer.invoke("licenca:iniciar-teste", email),
    // Entrada por código enviado ao e-mail: DESLIGADA (ENTRADA_POR_EMAIL em licenca.js).
    pedirCodigo: (email) => ipcRenderer.invoke("licenca:pedir-codigo", email),
    // { email, codigo, substituirOutraMaquina? }
    entrar: (dados) => ipcRenderer.invoke("licenca:entrar", dados),
    sair: () => ipcRenderer.invoke("licenca:sair"),
    status: () => ipcRenderer.invoke("licenca:status"),
    revalidar: () => ipcRenderer.invoke("licenca:revalidar"),
    bloqueio: () => ipcRenderer.invoke("licenca:bloqueio"),
    links: () => ipcRenderer.invoke("licenca:links"),
    abrirLink: (qual) => ipcRenderer.invoke("licenca:abrir-link", qual),
  },

  // Idioma do sistema (ex.: "pt-BR"), de forma síncrona: o idioma inicial do app.
  idiomaDoSistema: () => ipcRenderer.sendSync("idioma:sistema"),
  // Informa o idioma escolhido no app ("pt-BR" | "en" | "sistema") para os textos do Electron (menus, bandeja, diálogos).
  definirIdioma: (idioma) => ipcRenderer.send("idioma:definir", idioma),

  // Informa o tema efetivo ("claro" | "escuro") para a barra e o fundo das janelas.
  definirTema: (tema) => ipcRenderer.send("tema:definir", tema),

  configuracao: {
    // { pastaRaizDosProjetos, caminhoDoClaudeCode }
    obter: () => ipcRenderer.invoke("configuracao:obter"),
    abrirAjustes: () => ipcRenderer.invoke("configuracao:abrir-ajustes"),
  },

  // EstadoDaAtualizacao: { situacao: "indisponivel" | "verificando" | "em-dia" |
  // "baixando" | "pronta" | "aguardando" | "erro", versaoAtual, versaoNova,
  // progresso (no Mac, null em "baixando"), mensagemDeErro, etapa (texto da
  // etapa no Mac; null no Windows), orquestradoresTrabalhando (só em
  // "aguardando") }
  atualizacao: {
    obter: () => ipcRenderer.invoke("atualizacao:obter"),
    // Dispara a verificação e devolve o estado logo em seguida.
    verificar: () => ipcRenderer.invoke("atualizacao:verificar"),
    // Reinicia o app instalando a versão baixada (só em "pronta"). Sem
    // `{ forcar: true }` e com orquestradores trabalhando, não reinicia.
    // Resolve { iniciou, orquestradoresTrabalhando }.
    instalarAgora: (opcoes) =>
      ipcRenderer.invoke("atualizacao:instalar-agora", { forcar: Boolean(opcoes && opcoes.forcar === true) }),
    // "aguardando": instala sozinho quando nenhum orquestrador estiver trabalhando.
    instalarQuandoLivre: () => ipcRenderer.invoke("atualizacao:instalar-quando-livre"),
    // Desiste da espera: volta para "pronta".
    cancelarEspera: () => ipcRenderer.invoke("atualizacao:cancelar-espera"),
    // Chama `callback(estado)` a cada mudança; devolve a função que cancela.
    aoMudar: (callback) => {
      const ouvinte = (_evento, estado) => callback(estado);
      ipcRenderer.on("atualizacao:estado", ouvinte);
      return () => ipcRenderer.removeListener("atualizacao:estado", ouvinte);
    },
  },

  // Modo invisível da janela principal (transparente, sempre no topo, fora de
  // capturas). Atalhos globais (electron/atalhosDoModoInvisivel.js): Ctrl+\
  // alterna (entra / oculta / mostra, sempre ativo); no modo: Ctrl+Shift+I sai,
  // Ctrl+Shift+S captura, e as demais viram ações via `aoAtalho` (responder-agora,
  // focar-campo, mover-cima/baixo/esquerda/direita, rolar-acima/abaixo,
  // opacidade-mais/menos). No modo a janela não é focável (não rouba o teclado do
  // app de trás): `definirFocavel(true)` a foca para digitar. Enquanto ativo, a
  // tela escuta o áudio do sistema (electron/escutaDoModoInvisivel.js).
  modoInvisivel: {
    // Mesmo efeito do Ctrl+\ (entra no modo, ou oculta/mostra o overlay).
    alternar: () => ipcRenderer.invoke("modo-invisivel:alternar").then(() => undefined),
    // true = janela focável e focada (teclado); false = devolve o foco. Só no modo.
    definirFocavel: (focavel) => ipcRenderer.invoke("modo-invisivel:definir-focavel", Boolean(focavel)).then(() => undefined),
    // Ações dos atalhos globais (strings listadas acima); devolve o cancelamento.
    aoAtalho: (callback) => {
      const ouvinte = (_evento, acao) => callback(String(acao));
      ipcRenderer.on("modo-invisivel:atalho", ouvinte);
      return () => ipcRenderer.removeListener("modo-invisivel:atalho", ouvinte);
    },
    // true quando o overlay é ocultado (opacidade 0, sem sair do modo); devolve o cancelamento.
    aoMudarOculto: (callback) => {
      const ouvinte = (_evento, oculto) => callback(Boolean(oculto));
      ipcRenderer.on("modo-invisivel:oculto", ouvinte);
      return () => ipcRenderer.removeListener("modo-invisivel:oculto", ouvinte);
    },
    entrar: () => ipcRenderer.invoke("modo-invisivel:entrar").then(() => undefined),
    sair: () => ipcRenderer.invoke("modo-invisivel:sair").then(() => undefined),
    // true = a janela recebe cliques; false = cliques passam aos apps atrás.
    capturarMouse: (capturar) => ipcRenderer.invoke("modo-invisivel:capturar-mouse", Boolean(capturar)).then(() => undefined),
    // { nome, tipoDeMidia: "image/jpeg", base64 }; rejeita fora do modo.
    capturarTela: () => ipcRenderer.invoke("tela:capturar"),
    // Botão "capturar agora": devolve o quadro atual (mesmo formato).
    capturarAgora: () => ipcRenderer.invoke("modo-invisivel:capturar-agora"),
    // Quadros capturados pelo atalho global Ctrl+Shift+S; devolve o cancelamento.
    aoCapturarQuadro: (callback) => {
      const ouvinte = (_evento, captura) => callback(captura);
      ipcRenderer.on("modo-invisivel:quadro-capturado", ouvinte);
      return () => ipcRenderer.removeListener("modo-invisivel:quadro-capturado", ouvinte);
    },
    aoMudar: (callback) => {
      const ouvinte = (_evento, ativo) => callback(Boolean(ativo));
      ipcRenderer.on("modo-invisivel:estado", ouvinte);
      return () => ipcRenderer.removeListener("modo-invisivel:estado", ouvinte);
    },
    // Estado atual (para a tela que monta com o modo já ligado).
    estaAtivo: () => ipcRenderer.invoke("modo-invisivel:consultar").then(Boolean),
    // A escuta do áudio do sistema (getDisplayMedia + loopback) só existe no
    // Windows. process.platform faz parte do `process` do preload com sandbox.
    escutaDisponivel: process.platform === "win32",
    // Liga/desliga a escuta fora do modo invisível (botão do chat).
    definirEscutaLigada: (ligada) => ipcRenderer.invoke("escuta:definir-ligada", Boolean(ligada)).then(() => undefined),
  },

  // Motor nativo de transcrição (electron/transcricaoNativa.js). `disponivel`:
  // o binário do onnxruntime-node desta plataforma existe (o main avisa pelo
  // argumento da janela; o preload com sandbox não lê o disco). `conectar`
  // pede a porta do motor, que chega por window.postMessage com
  // { tipo: "orquestrador:porta-da-transcricao" } e a porta em `ports[0]`
  // (pode chegar de novo depois: a nova substitui a antiga). Rejeita fora da
  // janela principal ou com o motor desligado (aí a tela usa o navegador).
  transcricaoNativa: {
    disponivel: process.argv.includes("--transcricao-nativa-disponivel"),
    conectar: () => ipcRenderer.invoke("transcricao:conectar").then(() => undefined),
  },

  // Vista nativa da Prévia (electron/vistaDaPrevia.js). `id` é o previaId.
  previa: {
    // Cria a vista escondida e carrega o endereço (http/https externo). Resolve false se recusou.
    abrir: (id, url, retangulo) => ipcRenderer.invoke("previa:abrir", { id, url, retangulo }),
    // Mostra (com foco) ou esconde a vista; `retangulo` é obrigatório ao ativar.
    ativar: (id, ativa, retangulo) => ipcRenderer.invoke("previa:ativar", { id, ativa, retangulo }),
    // { x, y, largura, altura, zoom }: onde o corpo da prévia está na tela, a cada mudança.
    retangulo: (id, retangulo) => ipcRenderer.send("previa:retangulo", { id, retangulo }),
    recarregar: (id) => ipcRenderer.invoke("previa:recarregar", { id }),
    // Voltar e avançar no histórico da vista; resolvem false se não há para onde ir.
    voltar: (id) => ipcRenderer.invoke("previa:voltar", { id }),
    avancar: (id) => ipcRenderer.invoke("previa:avancar", { id }),
    fechar: (id) => ipcRenderer.invoke("previa:fechar", { id }),
    // Apaga o login e os dados da sessão persist:previa e recarrega as vistas abertas.
    sairDasContas: () => ipcRenderer.invoke("previa:sair-das-contas"),
    // Eventos: { tipo: "foto", id, foto } | { tipo: "estado", id, carregando, erro, origem, podeVoltar, podeAvancar } (origem: só
    // protocolo e host da página atual, ou null; podeVoltar e podeAvancar: o histórico da vista) | { tipo: "desativada", id } | { tipo: "sessao-limpa" } (descartar as fotos guardadas).
    aoMudar: (callback) => {
      const ouvinte = (_evento, evento) => callback(evento);
      ipcRenderer.on("previa:evento", ouvinte);
      return () => ipcRenderer.removeListener("previa:evento", ouvinte);
    },
  },

  // Navegador do agente (electron/navegadorDoAgente.js): um Chromium por Orquestrador, que os agentes
  // controlam por ferramentas MCP. A tela (próxima onda) mostra um nó do canvas por Orquestrador; `orquestradorId`
  // identifica o navegador. A vista nativa fica POR BAIXO da tela, pintando, até o nó pedir `mostrar`.
  //
  // Fluxo da tela: `aoAtivar` avisa que o agente usou o navegador pela primeira vez (abra o nó); com o nó
  // aberto, `mostrar` com o retângulo do corpo do nó e `posicionar` a cada mudança dele; ao fechar o nó,
  // `ocultar` (a vista desce, o agente segue usando); "assumir" = `pausar` (o agente é recusado com "O usuário
  // assumiu o navegador; tente depois." e a vista recebe o teclado) e "devolver" = `retomar`; ao excluir o
  // Orquestrador, `fechar(id, true)`. Ao carregar, `estados()` devolve os navegadores já abertos.
  navegadorDoAgente: {
    // { x, y, largura, altura, zoom }: onde o corpo do nó está na tela (pixels CSS; zoom = escala do canvas).
    // Só vale com a vista mostrada; enviar a cada quadro em que muda.
    posicionar: (orquestradorId, retangulo) => ipcRenderer.send("navegador-do-agente:posicionar", { orquestradorId, retangulo }),
    // Põe a vista sobre o nó (acima da tela). Resolve false se recusou (sem navegador aberto, modo invisível).
    mostrar: (orquestradorId, retangulo) => ipcRenderer.invoke("navegador-do-agente:mostrar", { orquestradorId, retangulo }),
    // Devolve a vista para baixo da tela; ela continua viva e o agente segue usando.
    ocultar: (orquestradorId) => ipcRenderer.invoke("navegador-do-agente:ocultar", { orquestradorId }),
    // O usuário assume: comandos do agente são recusados e o que está rodando é cancelado.
    pausar: (orquestradorId) => ipcRenderer.invoke("navegador-do-agente:pausar", { orquestradorId }),
    // O usuário devolve o navegador ao agente.
    retomar: (orquestradorId) => ipcRenderer.invoke("navegador-do-agente:retomar", { orquestradorId }),
    // Navegação do usuário (botões do nó, com o agente pausado); resolvem false se não há navegador aberto ou,
    // no voltar e no avançar, não há para onde ir.
    voltar: (orquestradorId) => ipcRenderer.invoke("navegador-do-agente:voltar", { orquestradorId }),
    avancar: (orquestradorId) => ipcRenderer.invoke("navegador-do-agente:avancar", { orquestradorId }),
    recarregar: (orquestradorId) => ipcRenderer.invoke("navegador-do-agente:recarregar", { orquestradorId }),
    // Fecha o navegador do Orquestrador; `apagarDados` (true ao excluir o Orquestrador) apaga também login e cookies.
    fechar: (orquestradorId, apagarDados = false) =>
      ipcRenderer.invoke("navegador-do-agente:fechar", { orquestradorId, apagarDados: apagarDados === true }),
    // Os navegadores abertos: [{ orquestradorId, url, titulo, carregando, ultimaAcao, emUsoPeloAgente, pausado, podeVoltar, podeAvancar }].
    estados: () => ipcRenderer.invoke("navegador-do-agente:estados"),
    // Data URI (JPEG, até 1000 px) da página, para o nó mostrar enquanto a vista nativa está por baixo; null se falhou.
    foto: (orquestradorId) => ipcRenderer.invoke("navegador-do-agente:foto", { orquestradorId }),
    // Mudanças: { orquestradorId, url, titulo, carregando, ultimaAcao, emUsoPeloAgente, pausado, podeVoltar, podeAvancar }
    // (url e titulo atuais; ultimaAcao: texto curto do que o agente está fazendo ou fez, sem o texto digitado;
    // emUsoPeloAgente: um comando está rodando). Só vem quando algo muda. Devolve a função que cancela a inscrição.
    aoMudar: (callback) => {
      const ouvinte = (_evento, estado) => callback(estado);
      ipcRenderer.on("navegador-do-agente:mudou", ouvinte);
      return () => ipcRenderer.removeListener("navegador-do-agente:mudou", ouvinte);
    },
    // O agente usou o navegador de um Orquestrador pela primeira vez (ou de novo, depois de fechado): { orquestradorId }.
    // A tela abre o nó. Devolve a função que cancela a inscrição.
    aoAtivar: (callback) => {
      const ouvinte = (_evento, dados) => callback(dados);
      ipcRenderer.on("navegador-do-agente:ativado", ouvinte);
      return () => ipcRenderer.removeListener("navegador-do-agente:ativado", ouvinte);
    },
  },

  // Rotinas e a bandeja do Windows (electron/bandeja.js). Só a janela principal fala com o app.
  rotinas: {
    // { ativas, aguardandoAprovacao, pendentes: [{ id, rotina }] }: `ativas` = rotinas ligadas (com pelo
    // menos uma, fechar a janela esconde o app na bandeja); `pendentes` = execuções aguardando aprovação,
    // com o id da execução e o nome da rotina (o app avisa uma vez por execução, com notificação do
    // Windows). Reenviar a cada mudança; resolve depois que o app registrou.
    informarSituacao: (situacao) => {
      const dados = situacao !== null && typeof situacao === "object" ? situacao : {};
      return ipcRenderer
        .invoke("rotinas:informar-situacao", {
          ativas: Number(dados.ativas),
          aguardandoAprovacao: Number(dados.aguardandoAprovacao),
          pendentes: Array.isArray(dados.pendentes)
            ? dados.pendentes
                .filter((pendente) => pendente !== null && typeof pendente === "object" && typeof pendente.id === "string")
                .map((pendente) => ({ id: pendente.id, rotina: typeof pendente.rotina === "string" ? pendente.rotina : "" }))
            : [],
        })
        .then(() => undefined);
    },
    // O usuário clicou na notificação de aprovação: a tela deve abrir o painel das rotinas. Devolve o cancelamento.
    aoPedirPainel: (callback) => {
      const ouvinte = () => callback();
      ipcRenderer.on("rotinas:abrir-painel", ouvinte);
      return () => ipcRenderer.removeListener("rotinas:abrir-painel", ouvinte);
    },
  },

  // Notificação do fim do pedido (electron/notificacaoDoPedido.js). Só a janela principal fala com o app.
  notificacoes: {
    // { chave (id do pedido), orquestradorId, tipo: "termino" | "pergunta" | "erro", nome, trecho }: o app
    // notifica só com a janela fora de foco, uma vez por chave. Resolve true se a notificação apareceu.
    avisarFimDoPedido: (aviso) => {
      const dados = aviso !== null && typeof aviso === "object" ? aviso : {};
      const texto = (valor) => (typeof valor === "string" ? valor : "");
      return ipcRenderer
        .invoke("notificacoes:fim-do-pedido", {
          chave: texto(dados.chave),
          orquestradorId: texto(dados.orquestradorId),
          tipo: texto(dados.tipo),
          nome: texto(dados.nome),
          trecho: texto(dados.trecho),
        })
        .then(Boolean);
    },
    // O usuário clicou na notificação: { orquestradorId } para a tela enquadrar. Devolve o cancelamento.
    aoAbrirOrquestrador: (callback) => {
      const ouvinte = (_evento, dados) =>
        callback({ orquestradorId: dados !== null && typeof dados === "object" ? String(dados.orquestradorId) : "" });
      ipcRenderer.on("notificacoes:abrir-orquestrador", ouvinte);
      return () => ipcRenderer.removeListener("notificacoes:abrir-orquestrador", ouvinte);
    },
  },

  // Comando por voz (electron/comandoPorVoz.js): o painel `?tela=voz` ouve quando o atalho global manda.
  voz: {
    // Começar a ouvir (1º aperto do atalho). Um aviso que chegou antes da tela se inscrever é entregue
    // na inscrição (a janela é criada no próprio aperto). Devolve o cancelamento.
    aoComecar: (callback) => {
      ouvintesDoComecoDaVoz.add(callback);
      if (comecoDaVozPendente) {
        comecoDaVozPendente = false;
        setTimeout(() => callback(), 0);
      }
      return () => ouvintesDoComecoDaVoz.delete(callback);
    },
    // Parar de ouvir e enviar (2º aperto). Devolve o cancelamento.
    aoParar: (callback) => {
      const ouvinte = () => callback();
      ipcRenderer.on("voz:parar", ouvinte);
      return () => ipcRenderer.removeListener("voz:parar", ouvinte);
    },
    // O painel parou sozinho (silêncio): o próximo aperto volta a começar.
    informarParou: () => ipcRenderer.invoke("voz:parou").then(() => undefined),
    fechar: () => ipcRenderer.invoke("voz:fechar").then(() => undefined),
    lerAtalho: () => ipcRenderer.invoke("voz:ler-atalho").then(String),
    // { ok, erro? }: valida, registra e guarda; recusa atalho já em uso.
    definirAtalho: (acelerador) => ipcRenderer.invoke("voz:definir-atalho", String(acelerador ?? "")),
  },

  primeiraAbertura: {
    carregar: () => ipcRenderer.invoke("primeira-abertura:carregar"),
    escolherPasta: (atual) => ipcRenderer.invoke("primeira-abertura:escolher-pasta", atual),
    escolherClaudeCode: (atual) => ipcRenderer.invoke("primeira-abertura:escolher-claude-code", atual),
    escolherCodex: (atual) => ipcRenderer.invoke("primeira-abertura:escolher-codex", atual),
    escolherCopilot: (atual) => ipcRenderer.invoke("primeira-abertura:escolher-copilot", atual),
    escolherAntigravity: (atual) => ipcRenderer.invoke("primeira-abertura:escolher-antigravity", atual),
    salvar: (dados) => ipcRenderer.invoke("primeira-abertura:salvar", dados),
  },
});

// Avisos de "começar a ouvir" do comando por voz; guarda o que chegar antes da tela se inscrever.
const ouvintesDoComecoDaVoz = new Set();
let comecoDaVozPendente = false;
ipcRenderer.on("voz:comecar", () => {
  if (ouvintesDoComecoDaVoz.size === 0) {
    comecoDaVozPendente = true;
    return;
  }
  for (const ouvinte of ouvintesDoComecoDaVoz) ouvinte();
});
ipcRenderer.on("voz:parar", () => {
  comecoDaVozPendente = false;
});

// O contextBridge não passa MessagePort: a porta do motor nativo vai à página
// pelo window.postMessage (padrão da documentação do Electron).
ipcRenderer.on("transcricao:porta", (evento) => {
  window.postMessage({ tipo: "orquestrador:porta-da-transcricao" }, "*", evento.ports);
});
