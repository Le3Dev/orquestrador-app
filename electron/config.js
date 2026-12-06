"use strict";

// Configuração do app desktop (Electron) e da licença por assinatura.
//
// A licença é emitida por um SERVIÇO DE LICENÇAS próprio (repositório privado
// `Le3Dev/orquestrador-licencas`), que assina um token com Ed25519. O acesso é
// por e-mail + CÓDIGO DE ATIVAÇÃO (ORQ-XXXX-XXXX-XXXX, mostrado na tela de
// sucesso da compra, ou entregue pelo dono em cortesias). O teste grátis de 7
// dias (só e-mail) está desligado em `testeGratis`. (Sem domínio próprio o serviço não envia e-mail; o login por código de
// 6 dígitos enviado ao e-mail está desligado em electron/licenca.js.)
// O app só guarda a chave PÚBLICA: nada secreto fica neste arquivo (o
// repositório é público); a privada fica só no serviço.

//
// ATIVAR A LICENÇA — siga esta ordem; a virada (passo 4) é SEMPRE a última.
// A atualização automática leva a mudança a TODOS os apps instalados, e com os
// campos abaixo vazios o app instalado BLOQUEIA ("app sem configuração de
// licença"). Checklist completo: docs/ativar-licenca.md.
//   1. Serviço de licenças NO AR (Cloudflare Workers, endereço *.workers.dev) e
//      testado: ativação por código, webhook do Stripe e a
//      landing na Vercel (*.vercel.app, sem domínio próprio) funcionando.
//   2. Preencher os campos abaixo (urlDoServicoDeLicencas,
//      chavePublicaDaLicenca, urlParaAssinar e, quando existir,
//      urlDoPortalDoCliente) com exigirLicenca ainda em false. FEITO.
//   3. Testar localmente com exigirLicenca: true num build NORMAL empacotado
//      (`npm run dist:win`, que não publica) e rodar o .exe de
//      dist_electron/win-unpacked. `npm run desktop`, `desktop:dev` e o build
//      de teste (`dist:win:teste`) PULAM a licença: não servem para este teste.
//   4. Só então deixar exigirLicenca: true no commit, subir a versão e publicar
//      (merge na main ou `npm run release:win`), avisando os testadores antes.
// Para reverter: exigirLicenca: false e publicar uma versão nova.

module.exports = {
  // Exigir licença no app instalado. true: o app pede e-mail + código de
  // ativação (compra, cortesia ou chave coringa) na abertura. Ligado em
  // 30/11/2026 depois do teste real de compra, ativação e cancelamento. Para
  // reverter: mudar para false e publicar uma versão nova — a atualização
  // automática a leva a todos os apps instalados.
  exigirLicenca: true,

  // Teste grátis de 7 dias na tela de entrada. false = sem teste grátis: a aba
  // "Teste grátis de 7 dias" some e o app recusa a ação sem chamar a rede,
  // ficando só "Já sou cliente" (e-mail + código de ativação).
  // Religar (true) só se o serviço também tiver TESTE_GRATIS_ATIVO=true.
  testeGratis: false,

  // ⇩ Campos do passo 2, já preenchidos. Com
  // urlDoServicoDeLicencas ou chavePublicaDaLicenca vazio (null) e a licença
  // exigida, o app BLOQUEIA. Os outros dois só habilitam os botões "Assinar" e
  // "Gerenciar assinatura": vazios, os botões não abrem nada.
  // Nada aqui é segredo (o repositório é público): só URLs e a chave PÚBLICA.

  // Endereço do serviço de licenças, sem barra no final (Cloudflare Workers,
  // em workers.dev).
  urlDoServicoDeLicencas: "https://servico-de-licencas.servico-de-licencas.workers.dev",

  // Chave PÚBLICA Ed25519 em formato SPKI PEM, com as linhas
  // "-----BEGIN PUBLIC KEY-----" e "-----END PUBLIC KEY-----" (use crase/template
  // string com quebras de linha, ou "\n" dentro de aspas). Vem do script de
  // chaves do repositório privado `Le3Dev/orquestrador-licencas`
  // (`node scripts/gerarChaves.mjs`, bloco "CHAVE PUBLICA (SPKI PEM)"). Cole
  // aqui SÓ a pública; a privada (PKCS8) vai apenas como segredo
  // CHAVE_PRIVADA_DA_LICENCA do serviço e NUNCA entra neste repositório.
  // Precisa ser o par da privada que o serviço usa, senão toda licença é
  // rejeitada ("token-invalido"). Só a PÚBLICA está aqui.
  chavePublicaDaLicenca: `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA2bMOgo/zV0BtkwKyCwPOdEvghP4naXtcpEDjwTIa5tU=
-----END PUBLIC KEY-----`,

  // Seção de planos da landing (âncora #comprar), aberta pelo link "Assinar"
  // da tela de entrada. A landing fica na Vercel, sem domínio próprio.
  urlParaAssinar: "https://orquestrador-landing.vercel.app/#comprar",

  // Portal do cliente do Stripe (trocar cartão, cancelar, ver faturas), aberto
  // por "Gerenciar assinatura". Link de login do portal em Stripe >
  // Configurações > Billing > Portal do cliente. (null esconderia o botão.)
  urlDoPortalDoCliente: "https://billing.stripe.com/p/login/bJe14fgHV0H16j27RicbC00",

  // Tempo máximo (ms) de espera nas chamadas ao serviço de licenças.
  tempoLimiteDaChamadaMs: 15000,

  // De quanto em quanto tempo (ms) a licença é revalidada com o app aberto.
  intervaloDeRevalidacaoMs: 24 * 60 * 60 * 1000,

  // Identidade do app desktop (também usada pelo electron-builder).
  // productName é o nome novo ("Go subagents.app", "Go subagents.exe"); o
  // atualizador do Mac troca um app instalado com o nome antigo pelo novo. O
  // appId do Windows continua o antigo (dele depende o app já instalado), e a
  // pasta de dados continua "Orquestrador de Agentes" (fixada no main.js). O
  // que o usuário lê (títulos de janela, menu do Mac, bandeja, notificações,
  // caixas de erro) usa nomeExibido.
  appId: "com.orquestradoragentes.app",
  productName: "Go subagents",
  nomeExibido: "Go subagents",

  // A porta do servidor local não é mais fixa: o main.js escolhe uma porta
  // livre em 127.0.0.1 a cada abertura (ou usa a env PORTA, se existir).

  // Página de download do app (a última Release pública no GitHub), repassada
  // ao servidor como ORQUESTRADOR_URL_DE_DOWNLOAD. null = não repassa.
  urlDeDownload: "https://github.com/Le3Dev/orquestrador-app/releases/latest",
};
