# Ativar a licença e publicar a versão

Guia para ligar a licença por assinatura no app instalado e publicar a release. Complementa o README (seção *Serviço de licenças* e *Publicar uma nova versão*) e os ADR-29, 43 e 44.

> **Regra de ouro:** a virada (`exigirLicenca: true`) é a **última** etapa. A atualização automática leva a mudança a **todos** os apps instalados. Com `urlDoServicoDeLicencas` ou `chavePublicaDaLicenca` vazios, o app instalado fica **bloqueado** ("app sem configuração de licença"). `exigirLicenca` está `true` (ligado em 30/11/2026); `urlDoServicoDeLicencas`, `chavePublicaDaLicenca` e `urlParaAssinar` e `urlDoPortalDoCliente` já estão preenchidos.

> **Atenção:** o workflow `.github/workflows/release.yml` publica uma release **a cada push na `main`**. Um merge na `main` com `exigirLicenca: true` já distribui a licença a todos. Só faça esse merge quando o checklist abaixo estiver completo.

Este repositório é **público**: só URLs e a chave **pública** entram aqui. A chave privada, a chave do Stripe, o segredo do webhook e a chave do Resend ficam só como segredos do serviço (repositório privado `Le3Dev/orquestrador-licencas`).

## Como o app valida a licença

- `electron/main.js`: `EXIGE_LICENCA = app.isPackaged && !BUILD_DE_TESTE && config.exigirLicenca === true`. Em desenvolvimento (`npm run desktop`, `desktop:dev`) e no build de teste (`dist:win:teste`) a licença é **sempre pulada**.
- `electron/licenca.js` só considera o app configurado se `urlDoServicoDeLicencas` **e** `chavePublicaDaLicenca` estiverem preenchidos. Sem eles, devolve `sem-configuracao` e bloqueia.
- **Entrada por código de ativação** para assinaturas em teste, assinaturas pagas e cortesias.
  - *Já sou cliente*: e-mail + **código de ativação** (`ORQ-XXXX-XXXX-XXXX`, mostrado na tela de sucesso da compra na landing) → `POST /v1/entrar/ativar`. O app aceita o código em minúsculas, colado com ou sem hífens/espaços e até sem o `ORQ`.
  - **Quem recebeu um código de cortesia** entra pelo mesmo fluxo: "Já sou cliente" com o e-mail e o código que o dono entrega. Não há tela separada.
  - Novos clientes escolhem o plano na página aberta por `urlParaAssinar`.
  - **Teste legado só por e-mail** permanece desligado. Com `testeGratis: false`, `iniciarTeste` recusa localmente com `teste-desativado`. Mantenha também `TESTE_GRATIS_ATIVO` desligado no serviço.
  - Recusas tratadas na tela: `codigo-invalido`, `assinatura-inativa`, `limite-de-maquinas` (a tela pergunta se quer trocar de computador e reenvia com `substituirOutraMaquina: true`), `muitas-tentativas` e `teste-desativado`. Com o teste religado também aparecem `teste-ja-usado` e `use-codigo-de-ativacao` (e-mail de cliente pago tentando o teste: a tela leva para a aba do código).
  - O botão "Gerenciar assinatura" (portal do Stripe) e a troca de computador continuam iguais.
- Depois da entrada o app chama `/v1/licencas/validar` (a cada abertura e a cada 24 h com o app aberto) e `/v1/sair`. `sessao-invalida` na revalidação desconecta e leva de volta à tela de entrada. Recebe um token JWS (`alg: EdDSA`, Ed25519) e confere a assinatura com `chavePublicaDaLicenca` (**SPKI PEM**, `-----BEGIN PUBLIC KEY-----`), a versão do token, a máquina e a validade.
- **Id da máquina** (`maquina.id` enviado ao serviço e conferido no token): sha256 do `MachineGuid` no Windows e do `IOPlatformUUID` no Mac (`ioreg -rd1 -c IOPlatformExpertDevice`, timeout de 4 s). Só se a leitura falhar cai em sha256 de `hostname::MAC`. No Mac, hostname e MAC não servem sozinhos: o Wi-Fi usa endereço privado que roda e o hostname ganha sufixo por conflito Bonjour (`-5`), o que derrubava a sessão com `outra-maquina` a cada poucos dias.
  - O `licenca.json` guarda em `maquina` o id usado na entrada. Enquanto houver sessão, esse id vale para conferir o token e para `/v1/licencas/validar` e `/v1/sair`, mesmo que a máquina passe a calcular outro. Uma entrada nova (ativar depois de sair ou de uma recusa) usa o id estável; sair, apagar o arquivo ou a recusa do servidor limpam o campo.
  - Arquivo antigo sem `maquina`: se o `maquina` do token bate com o id legado (hostname::MAC de agora) ou com o novo, o app adota esse id e grava no arquivo, sem novo login. Se o hostname já tinha mudado antes da atualização, o token não bate e é preciso entrar de novo uma vez.
  - Copiar o `licenca.json` para outro computador não funciona: a sessão é cifrada pelo `safeStorage` (chaveiro do Mac, DPAPI no Windows).
- **Login por código de 6 dígitos enviado ao e-mail** (`/v1/entrar/codigo` e `/v1/entrar/confirmar`): continua no código, mas **desligado** pela constante `ENTRADA_POR_EMAIL = false` em `electron/licenca.js` (`pedirCodigo` e `entrar` respondem `entrada-por-email-desligada`). Para religar quando houver domínio: mude a constante para `true` **e** devolva a tela `ativacao.html` aos passos e-mail → código (o código do app não os mostra mais).
- `urlParaAssinar` e `urlDoPortalDoCliente` não bloqueiam nada: só habilitam os botões "Assinar" e "Gerenciar assinatura" (vazios, não abrem nada). O portal do cliente já está configurado, então "Gerenciar assinatura" aparece.

Os 3 campos que bloqueiam ou habilitam o fluxo (`urlDoServicoDeLicencas`, `chavePublicaDaLicenca`, `urlParaAssinar`) já estão preenchidos. Cobertura de teste: `electron/licenca.test.js` (ativar, teste grátis desligado e religado, normalização do código, assinatura, máquina, validade, relógio, falta de configuração e o fluxo por e-mail desligado).

## Teste Stripe com cartão

O cliente escolhe mensal ou anual, cadastra um cartão obrigatório no Stripe e ativa pelo código da página de sucesso. O acesso é integral por sete dias. O teste com cartão independe de `testeGratis`.

O JWS de ativação e validação mantém `plano` mensal ou anual. Somente no estado `em-teste` o serviço inclui `testeAte` numérico (`trial_end` em segundos multiplicado por 1000). O booleano opcional `cancelamentoAgendado` vale `true` quando a assinatura termina no fim do período. O status repassa esse indicador e, enquanto o prazo for futuro, expõe `testeAte` e `diasRestantesDoTeste` arredondados para cima. A idade da licença e `pagaAte` não identificam o teste Stripe. Offline, vale o último token assinado até `expiraEm`. O serviço deve limitar esse prazo ao acesso autorizado. O fim da contagem por si só não confirma pagamento.

### Homologação no modo de teste do Stripe

- [ ] Nos dois planos, confirme que o checkout exige cartão, mostra a primeira cobrança após sete dias e entrega o código. Ative e confira acesso integral e contagem.
- [ ] Abra o app duas vezes no mesmo dia local. Confira um único aviso com contagem e data e hora locais previstas. Clique em **Gerenciar assinatura** e confira o portal. Verifique também a entrega do lembrete prévio do Stripe com o app fechado.
- [ ] Agende o cancelamento no portal e revalide. No próximo aviso, confira o fim do acesso sem anúncio de cobrança. Avance o relógio de teste do Stripe até o término, aguarde os webhooks e confirme ausência de débito e bloqueio na validação.
- [ ] Em outra conta, deixe converter. Confira uma única cobrança no plano escolhido e, após validar, acesso sem contagem nem aviso, com o mesmo código.
- [ ] Simule falha na primeira cobrança. Confira o estado no serviço após os webhooks, sem novo teste, e o bloqueio quando o serviço recusar a licença. Regularize pelo portal e valide novamente.
- [ ] Repita o checkout com o mesmo cliente, inclusive trocando de plano, e reenvie o webhook. Confira que não recebe outros sete dias nem lembrete duplicado.

## Checklist de ativação (nesta ordem)

### 1. Serviço no ar e testado (fora deste repositório)

- [ ] Serviço publicado no Cloudflare Workers (`npm run migrar` e `npm run deploy` no repositório do serviço). O endereço é `https://<nome>.<conta>.workers.dev`.
- [ ] Par de chaves Ed25519 gerado (`node scripts/gerarChaves.mjs` no repositório do serviço); privada gravada como segredo `CHAVE_PRIVADA_DA_LICENCA` (`wrangler secret put`).
- [ ] Stripe: produto com dois preços (mensal R$ 19,90 e anual R$ 199,00), Payment Links, Portal do cliente configurado e webhook apontando para `<serviço>/v1/webhooks/stripe`.
- [ ] Sem e-mail: **não** depende do Resend nem de domínio. O cliente recebe o código de ativação na tela de sucesso da landing; confirme que o serviço o devolve e a página o mostra.
- [ ] Landing na Vercel (`https://<projeto>.vercel.app`) com os planos (âncora `#comprar`) e a página de sucesso que mostra o código de ativação, e o Payment Link redirecionando para ela.
- [ ] Teste do serviço: ativar com código (e, para cortesias, ativar com o código que você gerou), validar e sair (testes do repositório do serviço e uma chamada real).

### 2. Preencher `electron/config.js` (`exigirLicenca: true`, ligado em 30/11/2026)

Estado atual (já feito no repositório):

- [x] `urlDoServicoDeLicencas`: `https://servico-de-licencas.servico-de-licencas.workers.dev` (**sem barra no final**).
- [x] `chavePublicaDaLicenca`: bloco SPKI PEM completo (par da privada do serviço). Se o par de chaves mudar, troque aqui **e** publique, senão toda licença é rejeitada (`token-invalido`).
- [x] `urlParaAssinar`: `https://orquestrador-landing.vercel.app/#comprar` (seção de planos da landing).
- [ ] `urlDoPortalDoCliente`: link do portal do cliente do Stripe. **Preenchido** (link de login do portal); o botão "Gerenciar assinatura" aparece.
- [ ] Conferir que **nenhum segredo** entrou no arquivo (`git diff electron/config.js`: só URLs e a chave pública).

### 3. Testar localmente com `exigirLicenca: true`

`npm run desktop` e `dist:win:teste` pulam a licença, então o teste precisa de um build **normal empacotado**, sem publicar.

1. Troque temporariamente `exigirLicenca` para `true` em `electron/config.js`.
2. `npm run dist:win` (roda `npm run build` e `electron-builder --win --publish never`; nunca publica). O app sai em `dist_electron/win-unpacked/Orquestrador de Agentes.exe`, mais o instalador em `dist_electron/`.
3. Abra esse `.exe` e confira:
   - [ ] a tela de entrada oferece ativação por e-mail e código e acesso aos planos, sem a aba de teste só por e-mail.
   - [ ] um código de cortesia entregue por você entra pelo mesmo "Já sou cliente";
   - [ ] "Assinar" abre a seção de planos da landing; "Gerenciar assinatura" abre o portal do cliente do Stripe;
   - [ ] fechar e abrir de novo mantém a sessão; sem internet o app abre enquanto o token valer;
   - [ ] e-mail com código errado e assinatura inativa são recusados com a mensagem correta.
4. Faça o **roteiro ponta a ponta** abaixo com uma compra real (ou do modo de teste do Stripe).
5. Se algo falhar, volte `exigirLicenca` para `false` e corrija antes de seguir.

#### Roteiro de teste ponta a ponta

Use o `.exe` do passo 3 e um e-mail que você controla. Marque cada etapa:

1. [ ] **Pagar**: na landing (`https://orquestrador-landing.vercel.app/#comprar`) escolha um plano e pague no Stripe (cartão de teste `4242 4242 4242 4242` se estiver no modo de teste).
2. [ ] **Copiar o código**: na tela de sucesso da landing, copie o código de ativação (`ORQ-XXXX-XXXX-XXXX`). Guarde-o: é a forma de entrar em outro computador.
3. [ ] **Ativar no app**: "Já sou cliente", e-mail da compra + código (teste colar em minúsculas e sem hífens). O app abre e mostra o plano contratado. Teste também o e-mail certo com o código errado: deve recusar com "e-mail ou código incorretos".
4. [ ] **Trocar de computador**: num segundo computador (ou apagando o `licenca.json` da pasta de dados do app e usando outro nome de máquina), ative com o mesmo e-mail e código. A tela deve avisar "já está em uso em <nome do outro>" e perguntar se quer usar aqui; ao confirmar, entra. De volta ao primeiro computador, na próxima validação (ou ao reabrir) ele é desconectado (`maquina-substituida` / `sessao-invalida`) e volta à tela de entrada.
5. [ ] **Cancelar**: cancele a assinatura no Stripe (Dashboard ou Portal). Reabra o app: enquanto o período pago não acabar o app segue liberado; depois de vencido, a validação recusa com `assinatura-inativa` e a tela de entrada mostra a mensagem com o botão "Assinar".
6. [ ] **Offline 7 dias**: com uma conta ativa, desligue a internet (ou bloqueie o endereço do serviço) e abra o app: deve abrir normalmente enquanto o token guardado valer (até 7 dias sem validar). Para simular sem esperar, adiante o relógio do computador em 6 dias (ainda abre, com aviso de que precisa conectar) e em 8 dias (bloqueia: `token-expirado`); depois volte o relógio e confira que o app **não** abre se o relógio ficar para trás do último uso (`relogio-alterado`). Reconecte a internet e confirme que valida de novo.
7. [ ] Confirme que o app não inicia teste só por e-mail e execute a homologação com cartão abaixo.

Se o `dist:win` parar com erro de symlink no Windows, veja a seção do README sobre `winCodeSign` (Modo de Desenvolvedor ou extração manual do `.7z`).

### 4. Verificações antes de publicar

- [ ] `npm run typecheck`
- [ ] `npm test` (inclui `electron/licenca.test.js` e `scripts/proximaVersao.test.js`)
- [ ] **Avisar os testadores**: na primeira abertura da versão nova todos passam a ver a tela de entrada (código de ativação ou Assinar) e não abrem sem ela.

## Checklist de release no GitHub

O repositório de publicação é o público `Le3Dev/orquestrador-app` (`build.publish` no `package.json`). A página de download que o app repassa ao servidor é `urlDeDownload` = <https://github.com/Le3Dev/orquestrador-app/releases/latest>, ou seja, a **última release publicada**. A release traz o instalador `.exe`, o `.blockmap` e o `latest.yml`.

Há dois caminhos. Use um só por versão.

### A. Automático (workflow `release.yml`, push na `main`)

A cada push na `main` o workflow (Windows, Node 22) faz `npm ci`, `npm --prefix web ci`, calcula a versão, roda `npm run typecheck`, `npm test` e `npm run release:win`, usando o `GITHUB_TOKEN` do próprio GitHub.

- A versão é calculada por `scripts/proximaVersao.cjs`: maior tag `vX.Y.Z` + 1 no patch, ou a `version` do `package.json` se ela for maior que a maior tag. É aplicada só no runner (não volta para o repositório).
- Para publicar um minor/major, suba a `version` do `package.json` antes: `npm version minor --no-git-tag-version`.
- [ ] Faça o merge (ou push) na `main` com o `config.js` já pronto e acompanhe a aba *Actions*.

### B. Manual, a partir do seu PC

1. [ ] `git checkout main` e `git pull` (publique sempre o código da `main`).
2. [ ] Suba a versão: `npm version patch --no-git-tag-version` (correção) ou `npm version minor --no-git-tag-version` (novidade). **Sem versão maior, nenhum app se atualiza.**
3. [ ] Token do GitHub *fine-grained*, só no repositório `orquestrador-app`, com **Contents: Read and write**, definido apenas na sessão: `$env:GH_TOKEN = "..."`. Nunca commite o token nem o coloque no `.env`.
4. [ ] `npm run release:win` (roda `npm run build && electron-builder --win --publish always`).
5. [ ] Nunca publique o build de teste (`dist:win:teste`): ele abre sem licença.

### Conferir a release

- [ ] Em <https://github.com/Le3Dev/orquestrador-app/releases> existe a release `v<versão>` com o `.exe`, o `.blockmap` e o `latest.yml`, **marcada como a mais recente** (não rascunho nem pré-lançamento).
- [ ] `https://github.com/Le3Dev/orquestrador-app/releases/latest` abre essa release (é o link de download).
- [ ] Atualização automática (`electron-updater`): os apps instalados leem o `latest.yml` e baixam a versão maior; checam uns 10 s depois de abrir e a cada 4 h com o app aberto. Instale a versão anterior numa máquina de teste e confirme que ela se atualiza e passa a pedir o login.
- [ ] Depois da virada, acompanhe os primeiros logins e o serviço (logs do Worker, entregas do webhook no Stripe).

## Como reverter

Se a licença precisar sair do ar (serviço fora, ativação por código falhando, configuração errada):

1. [ ] Em `electron/config.js`, volte `exigirLicenca: false` (pode deixar os 4 campos preenchidos).
2. [ ] Publique uma **versão nova** (maior que a que está instalada), pelo mesmo caminho A ou B. Repetir a mesma versão não atualiza ninguém.
3. [ ] Quem está com o app **aberto e já liberado** recebe a atualização automática e volta a abrir sem login. **Quem está preso na tela de entrada não se atualiza:** no `electron/main.js` a primeira verificação de atualização só é agendada quando a janela principal aparece (`janela.once("show", ...)`), e com a licença exigida e sem liberação só a janela de entrada abre. Esses clientes precisam instalar a versão nova manualmente, em <https://github.com/Le3Dev/orquestrador-app/releases/latest>. Por isso a reversão pelo auto-update é limitada: teste bem antes de ligar.
4. [ ] Para tirar do ar uma release ruim, marque-a como rascunho/pré-lançamento ou apague-a no GitHub, de modo que `releases/latest` volte a apontar para a anterior. Mas a correção de verdade é a versão nova do passo 2.

Dica: por causa disso, só ligue a licença com o serviço estável. Como a atualização automática não alcança quem está bloqueado na tela de entrada, mantenha o link de download (`urlDeDownload`) sempre apontando para uma release funcional.
