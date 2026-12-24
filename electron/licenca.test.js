"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
// O vitest não pode ser carregado por require(); o resto do arquivo segue em CommonJS.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { criarServicoDeLicenca, normalizarCodigoDeAtivacao, ENTRADA_POR_EMAIL, TESTE_GRATIS } = require("./licenca");

const CODIGO = "ORQ-AB12-CD34-EF56";

const HORA = 60 * 60 * 1000;
const DIA = 24 * HORA;
const INICIO = Date.UTC(2026, 0, 10, 12, 0, 0);

const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
const chavePublica = publicKey.export({ type: "spki", format: "pem" });
const ID_DESTA_MAQUINA = crypto.createHash("sha256").update("guid-desta-maquina").digest("hex");

function b64(objeto) {
  return Buffer.from(JSON.stringify(objeto)).toString("base64url");
}

function emitirToken(sobrescrever = {}, chave = privateKey) {
  const payload = {
    v: 1,
    licenca: "lic-1",
    maquina: ID_DESTA_MAQUINA,
    plano: "mensal",
    pagaAte: INICIO + 20 * DIA,
    emitidoEm: INICIO,
    expiraEm: INICIO + 7 * DIA,
    ...sobrescrever,
  };
  const cabecalho = b64({ alg: "EdDSA", typ: "JWT" });
  const corpo = b64(payload);
  const assinatura = crypto.sign(null, Buffer.from(`${cabecalho}.${corpo}`), chave).toString("base64url");
  return `${cabecalho}.${corpo}.${assinatura}`;
}

function resposta(status, json) {
  return { status, json: async () => json };
}

const cifrado = (t) => `cifrado:${Buffer.from(t).toString("base64")}`;
const semRede = () => {
  throw new Error("sem rede");
};

describe("config.js (só valores públicos)", () => {
  const config = require("./config");

  it("a chave pública é um SPKI Ed25519 válido e não há chave privada", () => {
    const chave = crypto.createPublicKey(config.chavePublicaDaLicenca);
    expect(chave.asymmetricKeyType).toBe("ed25519");
    expect(JSON.stringify(config)).not.toMatch(/PRIVATE/i);
  });

  it("aponta para o serviço e a landing e exige licença", () => {
    expect(config.urlDoServicoDeLicencas).toMatch(/^https:\/\/[^/]+$/);
    expect(config.urlParaAssinar).toMatch(/^https:\/\//);
    expect(config.urlDoPortalDoCliente).toMatch(/^https:\/\/billing\.stripe\.com\//);
    expect(config.exigirLicenca).toBe(true);
  });
});

describe("normalização do código de ativação", () => {
  it.each([
    [CODIGO, CODIGO],
    ["orq-ab12-cd34-ef56", CODIGO],
    ["  orqab12cd34ef56  ", CODIGO],
    ["ORQ AB12 CD34 EF56", CODIGO],
    ["ab12-cd34-ef56", CODIGO],
    ["ab12 cd34 ef56", CODIGO],
    ["ORQ–AB12–CD34–EF56", CODIGO],
  ])("%j vira %s", (entrada, esperado) => {
    expect(normalizarCodigoDeAtivacao(entrada)).toBe(esperado);
  });

  it("devolve só o texto limpo quando o tamanho não confere", () => {
    expect(normalizarCodigoDeAtivacao("ab-12")).toBe("AB12");
    expect(normalizarCodigoDeAtivacao("")).toBe("");
    expect(normalizarCodigoDeAtivacao(null)).toBe("");
  });
});

describe("serviço de licença (ativação por código e teste grátis)", () => {
  let pasta;
  let agoraMs;
  let chamadas;
  let respostaDoServidor; // função (rota, corpo) => resposta ou lança erro

  function criar(opcoes = {}) {
    return criarServicoDeLicenca({
      fetch: async (url, init) => {
        const rota = url.split("licencas.exemplo.test")[1];
        const corpo = JSON.parse(init.body);
        chamadas.push({ rota, corpo, url });
        return respostaDoServidor(rota, corpo);
      },
      agora: () => agoraMs,
      pastaDoUsuario: pasta,
      urlDoServicoDeLicencas: "https://licencas.exemplo.test/",
      chavePublicaDaLicenca: chavePublica,
      cifrar: cifrado,
      decifrar: (t) => Buffer.from(t.replace(/^cifrado:/, ""), "base64").toString("utf8"),
      lerMachineGuid: () => "guid-desta-maquina",
      nomeDoComputador: () => "PC-DO-LEANDRO",
      intervaloDeRevalidacaoMs: DIA,
      // O padrão do app é sem teste grátis (config.testeGratis false); aqui o
      // teste fica ligado para cobrir o fluxo, e o describe "desligado" usa o padrão.
      testeGratis: true,
      ...opcoes,
    });
  }

  const arquivo = () => path.join(pasta, "licenca.json");
  const lerArquivo = () => JSON.parse(fs.readFileSync(arquivo(), "utf8"));
  const gravarArquivo = (dados) => fs.writeFileSync(arquivo(), JSON.stringify(dados), "utf8");

  beforeEach(() => {
    pasta = fs.mkdtempSync(path.join(os.tmpdir(), "licenca-"));
    agoraMs = INICIO;
    chamadas = [];
    respostaDoServidor = (rota) => {
      if (rota === "/v1/entrar/codigo") return resposta(200, { ok: true });
      if (rota === "/v1/entrar/confirmar" || rota === "/v1/entrar/ativar") {
        return resposta(200, { token: emitirToken(), sessao: "sessao-secreta", plano: "mensal", email: "a@b.com" });
      }
      if (rota === "/v1/entrar/teste") {
        return resposta(200, {
          token: emitirToken({ plano: "teste", pagaAte: INICIO + 7 * DIA }),
          sessao: "sessao-do-teste",
          plano: "teste",
          email: "a@b.com",
        });
      }
      if (rota === "/v1/licencas/validar") return resposta(200, { token: emitirToken() });
      if (rota === "/v1/sair") return resposta(200, { ok: true });
      return resposta(404, {});
    };
  });

  afterEach(() => {
    fs.rmSync(pasta, { recursive: true, force: true });
  });

  const conectar = (servico) => servico.ativar({ email: "a@b.com", codigo: CODIGO });

  describe("teste Stripe com cartão", () => {
    it.each(["mensal", "anual"])("ativa por código, atualiza o cancelamento e mantém a contagem offline (%s)", async (plano) => {
      const servico = criar({ testeGratis: false });
      const testeAte = INICIO + 7 * DIA;
      const dados = { plano, testeAte, cancelamentoAgendado: false };
      respostaDoServidor = () => resposta(200, { token: emitirToken(dados), sessao: "s" });
      expect((await conectar(servico)).status).toMatchObject({ ...dados, diasRestantesDoTeste: 7 });
      expect(chamadas[0].rota).toBe("/v1/entrar/ativar");

      dados.cancelamentoAgendado = true;
      agoraMs += DIA + HORA;
      expect(await servico.validar()).toMatchObject({ ok: true, ...dados, diasRestantesDoTeste: 6 });
      respostaDoServidor = semRede;
      agoraMs = testeAte - 1;
      expect(await servico.validar()).toMatchObject({ ok: true, online: false, ...dados, diasRestantesDoTeste: 1 });
      expect(servico.status()).toMatchObject({ ...dados, diasRestantesDoTeste: 1 });
      agoraMs = testeAte;
      expect(await servico.validar()).toMatchObject({ ok: false, motivo: "token-expirado" });
      expect(servico.status()).not.toHaveProperty("testeAte");
    });

    it("remove o teste na conversão sem trocar a sessão", async () => {
      const servico = criar();
      respostaDoServidor = () => resposta(200, { token: emitirToken({ testeAte: INICIO + DIA }), sessao: "s" });
      await conectar(servico);
      expect(servico.status().diasRestantesDoTeste).toBe(1);
      respostaDoServidor = () => resposta(200, { token: emitirToken() });
      expect(await servico.validar()).toMatchObject({ ok: true, plano: "mensal" });
      expect(servico.status()).not.toHaveProperty("testeAte");
      expect(servico.status()).not.toHaveProperty("diasRestantesDoTeste");
    });

    it.each([undefined, String(INICIO + DIA), 9e15])("preserva a licença sem teste vigente (%s)", async (testeAte) => {
      const servico = criar();
      respostaDoServidor = () => resposta(200, { token: emitirToken({ testeAte }), sessao: "s", testeAte: INICIO + DIA });
      await conectar(servico);
      respostaDoServidor = semRede;
      expect(await servico.validar()).toMatchObject({ ok: true, online: false });
      expect(servico.status()).not.toHaveProperty("testeAte");
      expect(servico.status()).not.toHaveProperty("diasRestantesDoTeste");
      expect(servico.status()).not.toHaveProperty("cancelamentoAgendado");
    });
  });

  describe("ativar (cliente que pagou)", () => {
    it("sucesso: normaliza e-mail e código, chama /v1/entrar/ativar e grava a sessão cifrada", async () => {
      const servico = criar();
      const r = await servico.ativar({ email: " A@B.com ", codigo: " orq ab12 cd34 ef56 " });
      expect(r.ok).toBe(true);
      expect(chamadas).toHaveLength(1);
      expect(chamadas[0].url).toBe("https://licencas.exemplo.test/v1/entrar/ativar");
      expect(chamadas[0].corpo).toEqual({
        email: "a@b.com",
        codigo: CODIGO,
        maquina: { id: ID_DESTA_MAQUINA, nome: "PC-DO-LEANDRO" },
      });
      const gravado = lerArquivo();
      expect(gravado.email).toBe("a@b.com");
      expect(gravado.sessao).toBe(cifrado("sessao-secreta"));
      expect(fs.readFileSync(arquivo(), "utf8")).not.toContain('"sessao-secreta"');
      expect(gravado.token).toBeTruthy();
      expect(gravado.ultimaHoraVista).toBe(INICIO);
      expect(servico.status()).toMatchObject({ conectado: true, email: "a@b.com", plano: "mensal", nomeDaMaquina: "PC-DO-LEANDRO" });
      expect(servico.status().diasRestantesDoTeste).toBeUndefined();
    });

    it("aceita o código sem o prefixo ORQ e sem hífens", async () => {
      await criar().ativar({ email: "a@b.com", codigo: "ab12cd34ef56" });
      expect(chamadas[0].corpo.codigo).toBe(CODIGO);
    });

    it("não manda substituirOutraMaquina por padrão", async () => {
      await conectar(criar());
      expect("substituirOutraMaquina" in chamadas[0].corpo).toBe(false);
    });

    it("grava o e-mail devolvido pelo serviço", async () => {
      respostaDoServidor = () =>
        resposta(200, { token: emitirToken(), sessao: "s", plano: "mensal", email: "Dono@Loja.com" });
      await criar().ativar({ email: "outro@x.com", codigo: CODIGO });
      expect(lerArquivo().email).toBe("dono@loja.com");
    });

    it("e-mail vazio ou inválido e código vazio ou fora do formato não chamam o serviço", async () => {
      const servico = criar();
      expect(await servico.ativar({ email: "", codigo: CODIGO })).toMatchObject({ ok: false, motivo: "email-invalido" });
      expect(await servico.ativar({ email: "sem-arroba", codigo: CODIGO })).toMatchObject({ ok: false, motivo: "email-invalido" });
      expect(await servico.ativar({ email: "a@b.com", codigo: "  " })).toMatchObject({ ok: false, motivo: "codigo-vazio" });
      expect(await servico.ativar({ email: "a@b.com", codigo: "123456" })).toMatchObject({ ok: false, motivo: "codigo-formato" });
      expect(await servico.ativar()).toMatchObject({ ok: false, motivo: "email-invalido" });
      expect(chamadas).toHaveLength(0);
    });

    it.each([
      ["codigo-invalido", 403, "E-mail ou código de ativação incorretos. Confira os dois e tente de novo."],
      ["assinatura-inativa", 403, "A assinatura desta conta não está ativa. Renove a assinatura para continuar usando o app."],
      ["muitas-tentativas", 429, "Muitas tentativas. Aguarde alguns minutos e tente de novo."],
    ])("recusa %s: devolve a mensagem em português e não grava nada", async (motivo, status, mensagem) => {
      respostaDoServidor = () => resposta(status, { erro: "texto do servidor", motivo });
      const servico = criar();
      const r = await conectar(servico);
      expect(r).toMatchObject({ ok: false, motivo, mensagem });
      expect(fs.existsSync(arquivo())).toBe(false);
      expect(servico.status().conectado).toBe(false);
    });

    it("limite-de-maquinas devolve outraMaquina; reenviar com substituir troca de computador", async () => {
      const outra = { nome: "NOTEBOOK", ultimoUsoEm: INICIO - DIA };
      const normal = respostaDoServidor;
      respostaDoServidor = (rota, corpo) =>
        rota === "/v1/entrar/ativar" && !corpo.substituirOutraMaquina
          ? resposta(403, { erro: "Em uso.", motivo: "limite-de-maquinas", outraMaquina: outra })
          : normal(rota, corpo);
      const servico = criar();
      const primeira = await conectar(servico);
      expect(primeira).toMatchObject({ ok: false, motivo: "limite-de-maquinas", outraMaquina: outra });
      expect(fs.existsSync(arquivo())).toBe(false);
      const segunda = await servico.ativar({ email: "a@b.com", codigo: CODIGO, substituirOutraMaquina: true });
      expect(segunda.ok).toBe(true);
      expect(chamadas[1].corpo.substituirOutraMaquina).toBe(true);
      expect(chamadas[1].corpo.codigo).toBe(CODIGO);
      expect(servico.status().conectado).toBe(true);
    });

    it("sem rede devolve offline; 5xx também", async () => {
      respostaDoServidor = semRede;
      expect(await conectar(criar())).toMatchObject({ ok: false, motivo: "offline" });
      respostaDoServidor = () => resposta(503, {});
      expect(await conectar(criar())).toMatchObject({ ok: false, motivo: "offline" });
      expect(fs.existsSync(arquivo())).toBe(false);
    });

    it("rejeita token assinado por outra chave ou de outra máquina, sem gravar", async () => {
      const outraChave = crypto.generateKeyPairSync("ed25519").privateKey;
      respostaDoServidor = () => resposta(200, { token: emitirToken({}, outraChave), sessao: "s", email: "a@b.com" });
      expect(await conectar(criar())).toMatchObject({ ok: false, motivo: "token-invalido" });
      respostaDoServidor = () => resposta(200, { token: emitirToken({ maquina: "outra" }), sessao: "s", email: "a@b.com" });
      expect(await conectar(criar())).toMatchObject({ ok: false, motivo: "outra-maquina" });
      expect(fs.existsSync(arquivo())).toBe(false);
    });

    it("sem configuração bloqueia", async () => {
      const r = await criar({ urlDoServicoDeLicencas: null }).ativar({ email: "a@b.com", codigo: CODIGO });
      expect(r).toMatchObject({ ok: false, motivo: "sem-configuracao" });
      expect(chamadas).toHaveLength(0);
    });

    it("ativar de novo com a mesma conta apenas regrava o arquivo (idempotente)", async () => {
      const servico = criar();
      await conectar(servico);
      await conectar(servico);
      expect(lerArquivo()).toMatchObject({ email: "a@b.com" });
      expect(servico.status().conectado).toBe(true);
    });
  });

  describe("iniciarTeste (7 dias grátis, só com o e-mail)", () => {
    it("sucesso: chama /v1/entrar/teste só com e-mail e máquina e informa os dias restantes", async () => {
      const servico = criar();
      const r = await servico.iniciarTeste("  Ana@Exemplo.COM ");
      expect(r.ok).toBe(true);
      expect(chamadas).toHaveLength(1);
      expect(chamadas[0].url).toBe("https://licencas.exemplo.test/v1/entrar/teste");
      expect(chamadas[0].corpo).toEqual({
        email: "ana@exemplo.com",
        maquina: { id: ID_DESTA_MAQUINA, nome: "PC-DO-LEANDRO" },
      });
      expect(lerArquivo().sessao).toBe(cifrado("sessao-do-teste"));
      expect(servico.status()).toMatchObject({ conectado: true, email: "a@b.com", plano: "teste", diasRestantesDoTeste: 7 });
    });

    it("status do teste mostra os dias que faltam", async () => {
      const servico = criar();
      await servico.iniciarTeste("a@b.com");
      agoraMs = INICIO + 2 * DIA + HORA;
      expect(servico.status().diasRestantesDoTeste).toBe(5);
    });

    it.each([
      ["teste-ja-usado", "O teste grátis deste e-mail já foi usado. Assine para continuar."],
      ["use-codigo-de-ativacao", "Este e-mail já é de um cliente. Entre com o código de ativação mostrado na tela de sucesso da compra."],
    ])("recusa %s com mensagem em português e sem gravar", async (motivo, mensagem) => {
      respostaDoServidor = () => resposta(403, { erro: "texto do servidor", motivo });
      const servico = criar();
      const r = await servico.iniciarTeste("a@b.com");
      expect(r).toMatchObject({ ok: false, motivo, mensagem });
      expect(fs.existsSync(arquivo())).toBe(false);
      expect(servico.status().conectado).toBe(false);
    });

    it("429 devolve muitas-tentativas", async () => {
      respostaDoServidor = () => resposta(429, { erro: "x", motivo: "muitas-tentativas" });
      expect(await criar().iniciarTeste("a@b.com")).toMatchObject({ ok: false, motivo: "muitas-tentativas" });
    });

    it("e-mail inválido não chama o serviço; sem configuração bloqueia", async () => {
      expect(await criar().iniciarTeste("")).toMatchObject({ ok: false, motivo: "email-invalido" });
      expect(await criar().iniciarTeste("sem-arroba")).toMatchObject({ ok: false, motivo: "email-invalido" });
      expect(await criar({ chavePublicaDaLicenca: null }).iniciarTeste("a@b.com")).toMatchObject({ ok: false, motivo: "sem-configuracao" });
      expect(chamadas).toHaveLength(0);
    });
  });

  describe("teste grátis desligado (decisão do dono: config.testeGratis false)", () => {
    it("o padrão do app é false (config.js e constante TESTE_GRATIS)", () => {
      expect(require("./config").testeGratis).toBe(false);
      expect(TESTE_GRATIS).toBe(false);
    });

    it("iniciarTeste recusa com teste-desativado e mensagem amigável, sem chamar a rede nem gravar", async () => {
      const servico = criar({ testeGratis: false });
      const r = await servico.iniciarTeste("a@b.com");
      expect(r).toMatchObject({
        ok: false,
        motivo: "teste-desativado",
        mensagem: "O teste grátis não está disponível. Assine para usar o app ou entre com seu código de ativação.",
      });
      expect(chamadas).toHaveLength(0);
      expect(fs.existsSync(arquivo())).toBe(false);
      expect(servico.status().conectado).toBe(false);
    });

    it("sem informar a opção, o serviço usa o padrão do config (desligado)", async () => {
      const servico = criarServicoDeLicenca({
        fetch: async (url, init) => {
          chamadas.push({ url, corpo: JSON.parse(init.body) });
          return respostaDoServidor("", {});
        },
        agora: () => agoraMs,
        pastaDoUsuario: pasta,
        urlDoServicoDeLicencas: "https://licencas.exemplo.test/",
        chavePublicaDaLicenca: chavePublica,
        lerMachineGuid: () => "guid-desta-maquina",
      });
      expect(await servico.iniciarTeste("a@b.com")).toMatchObject({ ok: false, motivo: "teste-desativado" });
      expect(chamadas).toHaveLength(0);
    });

    it("teste-desativado vindo do serviço também vira mensagem amigável", async () => {
      respostaDoServidor = () => resposta(403, { erro: "texto do servidor", motivo: "teste-desativado" });
      const r = await criar({ testeGratis: true }).iniciarTeste("a@b.com");
      expect(r).toMatchObject({ ok: false, motivo: "teste-desativado" });
      expect(r.mensagem).toMatch(/não está disponível/);
    });

    it("ativar (Já sou cliente) continua funcionando com o teste desligado", async () => {
      const servico = criar({ testeGratis: false });
      expect((await conectar(servico)).ok).toBe(true);
      expect(chamadas[0].url).toBe("https://licencas.exemplo.test/v1/entrar/ativar");
    });

    it("a tela esconde a aba do teste por padrão e mostra Assinar e o texto 'Ainda não é cliente?'", () => {
      const html = fs.readFileSync(path.join(__dirname, "ativacao.html"), "utf8");
      expect(html).toMatch(/<div id="abas"[^>]*\bhidden>/);
      expect(html).toContain("Ainda não é cliente? Assine para usar o app.");
      expect(html).toMatch(/links\.testeGratis/);
      expect(html).toContain("teste-desativado");
    });
  });

  describe("entrada por código enviado ao e-mail (desligada)", () => {
    it("a constante ENTRADA_POR_EMAIL é false", () => {
      expect(ENTRADA_POR_EMAIL).toBe(false);
    });

    it("pedirCodigo e entrar recusam sem chamar o serviço", async () => {
      const servico = criar();
      expect(await servico.pedirCodigo("a@b.com")).toMatchObject({ ok: false, motivo: "entrada-por-email-desligada" });
      expect(await servico.entrar({ email: "a@b.com", codigo: "123456" })).toMatchObject({ ok: false, motivo: "entrada-por-email-desligada" });
      expect(chamadas).toHaveLength(0);
      expect(fs.existsSync(arquivo())).toBe(false);
    });

    it("religada (entradaPorEmail: true), o fluxo antigo continua funcionando", async () => {
      const servico = criar({ entradaPorEmail: true });
      const pedido = await servico.pedirCodigo("  Ana@Exemplo.COM ");
      expect(pedido.ok).toBe(true);
      expect(chamadas[0].url).toBe("https://licencas.exemplo.test/v1/entrar/codigo");
      expect(chamadas[0].corpo).toEqual({ email: "ana@exemplo.com" });
      const r = await servico.entrar({ email: " A@B.com ", codigo: "123 456" });
      expect(r.ok).toBe(true);
      expect(chamadas[1].url).toBe("https://licencas.exemplo.test/v1/entrar/confirmar");
      expect(chamadas[1].corpo).toEqual({
        email: "a@b.com",
        codigo: "123456",
        maquina: { id: ID_DESTA_MAQUINA, nome: "PC-DO-LEANDRO" },
      });
      expect(servico.status().conectado).toBe(true);
    });

    it("religada, pedirCodigo repassa o erro do servidor quando o motivo é desconhecido", async () => {
      respostaDoServidor = () => resposta(400, { erro: "Aguarde um pouco.", motivo: "pedido-invalido" });
      const r = await criar({ entradaPorEmail: true }).pedirCodigo("a@b.com");
      expect(r).toMatchObject({ ok: false, motivo: "pedido-invalido", mensagem: "Aguarde um pouco." });
    });
  });

  describe("código de ativação guardado", () => {
    it("grava cifrado, status devolve o código e a revalidação não o perde", async () => {
      const servico = criar();
      await servico.ativar({ email: "a@b.com", codigo: " orq ab12 cd34 ef56 " });
      expect(lerArquivo().codigo).toBe(cifrado(CODIGO));
      expect(fs.readFileSync(arquivo(), "utf8")).not.toContain(CODIGO);
      expect(servico.status()).toMatchObject({ conectado: true, codigoDeAtivacao: CODIGO });

      agoraMs = INICIO + 2 * DIA;
      respostaDoServidor = () => resposta(200, { token: emitirToken({ expiraEm: INICIO + 9 * DIA }) });
      await servico.validar();
      expect(servico.status().codigoDeAtivacao).toBe(CODIGO);

      respostaDoServidor = () => resposta(403, { motivo: "assinatura-inativa" });
      await servico.validar();
      expect(servico.status()).toMatchObject({ conectado: false, codigoDeAtivacao: CODIGO });
    });

    it("arquivo antigo sem código, ou sem arquivo, devolve null", async () => {
      const servico = criar();
      await conectar(servico);
      const { codigo, ...antigo } = lerArquivo();
      gravarArquivo(antigo);
      expect(servico.status().codigoDeAtivacao).toBeNull();
      fs.rmSync(arquivo());
      expect(servico.status().codigoDeAtivacao).toBeNull();
    });
  });

  it("validar usa a sessão (decifrada) e guarda o novo token", async () => {
    const servico = criar();
    await conectar(servico);
    agoraMs = INICIO + 2 * DIA;
    respostaDoServidor = () => resposta(200, { token: emitirToken({ expiraEm: INICIO + 9 * DIA }) });
    const r = await servico.validar();
    expect(r).toMatchObject({ ok: true, online: true, plano: "mensal" });
    const ultima = chamadas[chamadas.length - 1];
    expect(ultima.url).toBe("https://licencas.exemplo.test/v1/licencas/validar");
    expect(ultima.corpo).toEqual({ sessao: "sessao-secreta", maquina: { id: ID_DESTA_MAQUINA } });
    expect(lerArquivo().ultimaHoraVista).toBe(INICIO + 2 * DIA);
  });

  it.each([
    ["teste-expirado", "Seu teste grátis terminou. Assine com o mesmo e-mail para continuar."],
    ["maquina-substituida", "Sua conta foi usada em outro computador. Entre de novo para usar aqui."],
    ["assinatura-inativa", null],
    ["sessao-invalida", null],
  ])("403 %s bloqueia e apaga token e sessão mantendo o e-mail", async (motivo, mensagem) => {
    const servico = criar();
    await conectar(servico);
    respostaDoServidor = () => resposta(403, { motivo });
    const r = await servico.validar();
    expect(r).toMatchObject({ ok: false, motivo, online: true });
    if (mensagem) expect(r.mensagem).toBe(mensagem);
    expect(r.mensagem).toBeTruthy();
    const gravado = lerArquivo();
    expect(gravado.email).toBe("a@b.com");
    expect(gravado.sessao).toBeNull();
    expect(gravado.token).toBeNull();
    expect(servico.status()).toMatchObject({ conectado: false, email: "a@b.com" });
    expect((await servico.validar()).motivo).toBe("sem-licenca");
  });

  it("offline com token válido libera e avisa perto do vencimento", async () => {
    const servico = criar();
    await conectar(servico);
    respostaDoServidor = semRede;
    agoraMs = INICIO + 1 * DIA;
    expect(await servico.validar()).toMatchObject({ ok: true, online: false, motivo: "offline" });
    agoraMs = INICIO + 7 * DIA - HORA;
    const perto = await servico.validar();
    expect(perto.ok).toBe(true);
    expect(perto.avisoOffline).toBeTruthy();
  });

  it("5xx cai no token guardado", async () => {
    const servico = criar();
    await conectar(servico);
    respostaDoServidor = () => resposta(503, {});
    expect(await servico.validar()).toMatchObject({ ok: true, online: false });
  });

  it("token de outra máquina bloqueia offline", async () => {
    const servico = criar();
    await conectar(servico);
    gravarArquivo({ ...lerArquivo(), token: emitirToken({ maquina: "outra" }) });
    respostaDoServidor = semRede;
    expect(await servico.validar()).toMatchObject({ ok: false, motivo: "outra-maquina" });
  });

  it("token de outra chave ou adulterado bloqueia offline", async () => {
    const servico = criar();
    await conectar(servico);
    const dados = lerArquivo();
    respostaDoServidor = semRede;
    const outraChave = crypto.generateKeyPairSync("ed25519").privateKey;
    gravarArquivo({ ...dados, token: emitirToken({}, outraChave) });
    expect(await servico.validar()).toMatchObject({ ok: false, motivo: "token-invalido" });
    const [c, , a] = dados.token.split(".");
    const corpoFalso = b64({ v: 1, maquina: ID_DESTA_MAQUINA, plano: "anual", expiraEm: INICIO + 900 * DIA });
    gravarArquivo({ ...dados, token: `${c}.${corpoFalso}.${a}` });
    expect(await servico.validar()).toMatchObject({ ok: false, motivo: "token-invalido" });
  });

  it("token vencido bloqueia offline", async () => {
    const servico = criar();
    await conectar(servico);
    respostaDoServidor = semRede;
    agoraMs = INICIO + 8 * DIA;
    expect(await servico.validar()).toMatchObject({ ok: false, motivo: "token-expirado" });
  });

  it("relógio voltado bloqueia offline, mas tolera pequenos ajustes", async () => {
    const servico = criar();
    await conectar(servico);
    agoraMs = INICIO + 3 * DIA;
    await servico.validar();
    respostaDoServidor = semRede;
    agoraMs = INICIO + 3 * DIA - 5 * 60 * 1000;
    expect((await servico.validar()).ok).toBe(true);
    agoraMs = INICIO + 1 * DIA;
    expect(await servico.validar()).toMatchObject({ ok: false, motivo: "relogio-alterado" });
  });

  it("sair chama /v1/sair e apaga o arquivo, mesmo offline", async () => {
    const servico = criar();
    await conectar(servico);
    await servico.sair();
    const ultima = chamadas[chamadas.length - 1];
    expect(ultima.url).toBe("https://licencas.exemplo.test/v1/sair");
    expect(ultima.corpo).toEqual({ sessao: "sessao-secreta", maquina: { id: ID_DESTA_MAQUINA } });
    expect(fs.existsSync(arquivo())).toBe(false);

    await conectar(servico);
    respostaDoServidor = semRede;
    expect((await servico.sair()).ok).toBe(true);
    expect(fs.existsSync(arquivo())).toBe(false);
  });

  it("arquivo antigo com chave = não conectado", async () => {
    gravarArquivo({ chave: "ORQ-AAAA", token: emitirToken(), ultimaHoraVista: INICIO });
    const servico = criar();
    expect(servico.status().conectado).toBe(false);
    expect(await servico.validar()).toMatchObject({ ok: false, motivo: "sem-licenca" });
    expect(chamadas).toHaveLength(0);
  });

  it("sem URL ou sem chave pública bloqueia", async () => {
    for (const opcoes of [{ urlDoServicoDeLicencas: "" }, { chavePublicaDaLicenca: null }]) {
      const servico = criar(opcoes);
      expect(await servico.validar()).toMatchObject({ ok: false, motivo: "sem-configuracao" });
      expect(await servico.ativar({ email: "a@b.com", codigo: CODIGO })).toMatchObject({ ok: false, motivo: "sem-configuracao" });
      expect(await servico.iniciarTeste("a@b.com")).toMatchObject({ ok: false, motivo: "sem-configuracao" });
      expect(servico.status().conectado).toBe(false);
    }
    expect(chamadas).toHaveLength(0);
  });

  describe("pagamento do teste Stripe", () => {
    const prazo = INICIO + DIA;
    const pendente = { motivo: "pagamento-pendente" };
    const pagamento = () => resposta(200, { token: emitirToken() });

    it("na entrada, 202 e teste encerrado sem pagamento nunca gravam dados", async () => {
      const servico = criar();
      for (const retorno of [resposta(202, pendente), resposta(200, {
        token: emitirToken({ testeAte: INICIO }), sessao: "nova",
      })]) {
        respostaDoServidor = () => retorno;
        expect(await conectar(servico)).toMatchObject({ ok: false, ...pendente });
        expect(servico.status()).toMatchObject({ conectado: false, email: null, codigoDeAtivacao: null });
        expect(servico.status().pagamentoPendente).toBeFalsy();
      }
    });

    it("202 invalida o cache mesmo offline e permite converter na mesma sessao", async () => {
      const servico = criar();
      await conectar(servico);
      respostaDoServidor = () => resposta(202, pendente);
      expect(await servico.validar()).toMatchObject({ ok: false, ...pendente });
      const reiniciado = criar();
      for (const falha of [semRede, () => resposta(503, {})]) {
        respostaDoServidor = falha;
        expect(await reiniciado.validar()).toMatchObject({ ok: false, online: false, ...pendente });
        expect(reiniciado.status()).toMatchObject({ conectado: false, pagamentoPendente: true });
      }
      respostaDoServidor = pagamento;
      expect(await reiniciado.validar()).toMatchObject({ ok: true, online: true });
      expect(reiniciado.status().pagamentoPendente).toBeFalsy();
      expect(chamadas.at(-1).corpo.sessao).toBe(chamadas[1].corpo.sessao);
    });

    it.each(["mensal", "anual"])("aceita somente a conversao confirmada (%s)", async (plano) => {
      const servico = criar();
      const token = emitirToken({ plano, testeAte: prazo, expiraEm: prazo });
      respostaDoServidor = () => resposta(200, { token, sessao: "s" });
      await conectar(servico);
      agoraMs = prazo;
      expect(await servico.validar()).toMatchObject({ ok: false, ...pendente });
      expect(servico.status().pagamentoPendente).toBe(true);
      respostaDoServidor = () => resposta(403, { motivo: "assinatura-inativa" });
      expect(await servico.validar()).toMatchObject({ ok: false, motivo: "assinatura-inativa" });
      expect(servico.status().pagamentoPendente).toBeFalsy();
      expect(await servico.validar()).toMatchObject({ motivo: "sem-licenca" });
    });

    it.each([{ cancelamentoAgendado: true }, { maquina: "outra" }, { v: 2 }, { plano: "teste" }])(
      "nao trata token recusado como pendente %j", async (dados) => {
        const servico = criar();
        await conectar(servico);
        const token = emitirToken({ testeAte: INICIO, expiraEm: INICIO, ...dados });
        respostaDoServidor = () => resposta(200, { token });
        expect((await servico.validar()).ok).toBe(false);
        expect(servico.status().pagamentoPendente).toBeFalsy();
        expect(await servico.validar()).toMatchObject({ motivo: "sem-licenca" });
      },
    );

    it("deduplica e descarta resposta recebida depois de sair", async () => {
      const servico = criar();
      await conectar(servico);
      let concluir;
      respostaDoServidor = () => new Promise((resolve) => { concluir = resolve; });
      const a = servico.validar();
      const b = servico.validar();
      expect(chamadas).toHaveLength(2);
      respostaDoServidor = pagamento;
      await servico.sair();
      concluir(pagamento());
      expect((await a).ok).toBe(false);
      expect((await b).ok).toBe(false);
      expect(servico.status().email).toBeNull();
    });

    it("bloqueia no prazo antes do intervalo e aguarda a tela para repetir", async () => {
      vi.useFakeTimers();
      try {
        const servico = criar();
        const token = emitirToken({ testeAte: INICIO + 500 });
        respostaDoServidor = () => resposta(200, { token, sessao: "s" });
        await conectar(servico);
        const aoBloquear = vi.fn();
        const aoVerificarPrazo = vi.fn();
        servico.iniciarRevalidacaoPeriodica({ aoBloquear, aoVerificarPrazo });
        respostaDoServidor = semRede;
        agoraMs += 500;
        await vi.advanceTimersByTimeAsync(500);
        expect(aoVerificarPrazo).toHaveBeenCalledWith(true);
        expect(aoBloquear).toHaveBeenCalledWith(expect.objectContaining(pendente));
        await vi.advanceTimersByTimeAsync(DIA);
        expect(chamadas).toHaveLength(2);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it("revalidação periódica bloqueia e chama aoBloquear", async () => {
    let tarefa = null;
    const servico = criar({
      agendar: (fn) => {
        tarefa = fn;
        return 1;
      },
      cancelarAgendamento: () => {},
    });
    await conectar(servico);
    const bloqueios = [];
    servico.iniciarRevalidacaoPeriodica({ aoBloquear: (d) => bloqueios.push(d) });
    respostaDoServidor = () => resposta(403, { motivo: "maquina-substituida" });
    await tarefa();
    expect(bloqueios).toHaveLength(1);
    expect(bloqueios[0].motivo).toBe("maquina-substituida");
  });

  describe("id da máquina estável no Mac", () => {
    const sha = (t) => crypto.createHash("sha256").update(t).digest("hex");
    const ID_DO_MAC = sha("UUID-DO-MAC");
    let hostname;
    let mac;

    // Servidor que ecoa o id recebido no token (como o serviço real faz).
    function servidorQueEcoa() {
      respostaDoServidor = (rota, corpo) => {
        if (rota === "/v1/licencas/validar") return resposta(200, { token: emitirToken({ maquina: corpo.maquina.id }) });
        if (rota === "/v1/entrar/ativar") {
          return resposta(200, { token: emitirToken({ maquina: corpo.maquina.id }), sessao: "s", email: "a@b.com" });
        }
        if (rota === "/v1/sair") return resposta(200, { ok: true });
        return resposta(404, {});
      };
    }

    const criarMac = (opcoes = {}) => criar({
      lerMachineGuid: () => "",
      lerUuidDoMac: () => "UUID-DO-MAC",
      nomeDoComputador: () => hostname,
      lerMacFisico: () => mac,
      ...opcoes,
    });

    beforeEach(() => {
      hostname = "MacBook-Air-de-Pedro.local";
      mac = "aa:97:95:0d:2b:f8";
      servidorQueEcoa();
    });

    it("usa o IOPlatformUUID e grava o id da entrada no arquivo", async () => {
      const servico = criarMac();
      expect(servico.idDaMaquina()).toBe(ID_DO_MAC);
      expect((await conectar(servico)).ok).toBe(true);
      expect(chamadas[0].corpo.maquina.id).toBe(ID_DO_MAC);
      expect(lerArquivo().maquina).toBe(ID_DO_MAC);
    });

    it("cai em hostname::MAC quando o ioreg falha ou não traz o UUID", () => {
      const reserva = sha(`${hostname}::${mac}`);
      expect(criarMac({ lerUuidDoMac: () => { throw new Error("ioreg"); } }).idDaMaquina()).toBe(reserva);
      expect(criarMac({ lerUuidDoMac: () => "" }).idDaMaquina()).toBe(reserva);
    });

    it("hostname e MAC mudando com sessão ativa não derrubam a sessão (local e /validar)", async () => {
      // Pior caso: ioreg falhou na entrada, então o id dependia de hostname::MAC.
      const semUuid = { lerUuidDoMac: () => "" };
      await conectar(criarMac(semUuid));
      const idDaEntrada = lerArquivo().maquina;
      expect(idDaEntrada).toBe(sha("MacBook-Air-de-Pedro.local::aa:97:95:0d:2b:f8"));

      hostname = "MacBook-Air-de-Pedro-5.local";
      mac = "3e:11:22:33:44:55";
      const depois = criarMac(semUuid); // app reaberto: sem cache do id
      expect(depois.status().conectado).toBe(true);

      respostaDoServidor = semRede;
      expect(await depois.validar()).toMatchObject({ ok: true, online: false });

      servidorQueEcoa();
      chamadas = [];
      expect(await depois.validar()).toMatchObject({ ok: true, online: true });
      expect(chamadas[0].corpo.maquina.id).toBe(idDaEntrada);
      expect(lerArquivo().maquina).toBe(idDaEntrada);
    });

    it("arquivo antigo sem `maquina` e com o id legado é adotado e gravado", async () => {
      const legado = sha(`${hostname}::${mac}`);
      gravarArquivo({ email: "a@b.com", sessao: cifrado("s"), token: emitirToken({ maquina: legado }), ultimaHoraVista: INICIO });
      const servico = criarMac();
      expect(servico.status().conectado).toBe(true);
      expect(await servico.validar()).toMatchObject({ ok: true, online: true });
      expect(chamadas[0].corpo.maquina.id).toBe(legado);
      expect(lerArquivo().maquina).toBe(legado);

      hostname = "MacBook-Air-de-Pedro-6.local";
      respostaDoServidor = semRede;
      expect(await criarMac().validar()).toMatchObject({ ok: true, online: false });
    });

    it("arquivo antigo com token de outra máquina continua recusado", async () => {
      gravarArquivo({ email: "a@b.com", sessao: cifrado("s"), token: emitirToken({ maquina: "outra" }), ultimaHoraVista: INICIO });
      respostaDoServidor = semRede;
      expect(await criarMac().validar()).toMatchObject({ ok: false, motivo: "outra-maquina" });
      expect(lerArquivo().maquina).toBeUndefined();
    });

    it("entrada nova (depois de sair) usa o id estável, não o guardado", async () => {
      const legado = sha(`${hostname}::${mac}`);
      gravarArquivo({ email: "a@b.com", sessao: cifrado("s"), maquina: legado, token: emitirToken({ maquina: legado }), ultimaHoraVista: INICIO });
      const servico = criarMac();
      await servico.sair();
      expect(chamadas[0]).toMatchObject({ rota: "/v1/sair", corpo: { maquina: { id: legado } } });
      expect(fs.existsSync(arquivo())).toBe(false);

      chamadas = [];
      expect((await conectar(servico)).ok).toBe(true);
      expect(chamadas[0].corpo.maquina.id).toBe(ID_DO_MAC);
      expect(lerArquivo().maquina).toBe(ID_DO_MAC);
    });

    it("recusa do servidor limpa o id guardado junto com a sessão", async () => {
      const servico = criarMac();
      await conectar(servico);
      respostaDoServidor = () => resposta(403, { motivo: "assinatura-inativa" });
      await servico.validar();
      expect(lerArquivo()).toMatchObject({ sessao: null, token: null });
      expect(lerArquivo().maquina).toBeUndefined();
    });

    it("Windows sem mudança: MachineGuid, sem consultar o ioreg", async () => {
      const lerUuidDoMac = vi.fn(() => "UUID-DO-MAC");
      const servico = criar({ lerUuidDoMac });
      expect(servico.idDaMaquina()).toBe(ID_DESTA_MAQUINA);
      await conectar(servico);
      expect(chamadas[0].corpo.maquina.id).toBe(ID_DESTA_MAQUINA);
      expect(lerArquivo().maquina).toBe(ID_DESTA_MAQUINA);
      expect(lerUuidDoMac).not.toHaveBeenCalled();

      // Arquivo antigo do Windows (sem `maquina`) segue valendo pelo MachineGuid.
      gravarArquivo({ email: "a@b.com", sessao: cifrado("s"), token: emitirToken(), ultimaHoraVista: INICIO });
      chamadas = [];
      respostaDoServidor = (rota) => resposta(200, { token: emitirToken() });
      expect(await criar({ lerUuidDoMac }).validar()).toMatchObject({ ok: true, online: true });
      expect(chamadas[0].corpo.maquina.id).toBe(ID_DESTA_MAQUINA);
    });
  });
});
