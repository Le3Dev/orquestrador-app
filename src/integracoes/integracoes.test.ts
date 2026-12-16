import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { CofreDeTokens } from "./cofre";
import { RepositorioDeIntegracoes } from "./repositorio";
import { descreverFalhaDeRede, gerarPKCE, ServicoDeIntegracoes } from "./servico";
import { ErroDeIntegracao } from "./tipos";
import { integracoesLigadas, registrarServicoDeIntegracoes, tokenValido } from "./index";
import { createHash } from "node:crypto";

interface Chamada {
  url: string;
  corpo: string;
  cabecalhos: Record<string, string>;
}

describe("núcleo das integrações", () => {
  let pasta: string;
  let agora: number;
  let chamadas: Chamada[];
  let respostas: Array<(url: string) => { status?: number; json: unknown }>;
  let abertas: string[];
  let servico: ServicoDeIntegracoes;
  let repositorio: RepositorioDeIntegracoes;
  let cofre: CofreDeTokens;

  const busca = (async (url: string, init?: RequestInit) => {
    chamadas.push({ url, corpo: String(init?.body ?? ""), cabecalhos: (init?.headers ?? {}) as Record<string, string> });
    const r = respostas.shift();
    if (r === undefined) throw new Error(`sem resposta para ${url}`);
    const { status = 200, json } = r(url);
    return new Response(JSON.stringify(json), { status });
  }) as unknown as typeof fetch;

  const ambiente = {
    INTEGRACAO_GITHUB_CLIENT_ID: "gh-id",
    INTEGRACAO_GITHUB_CLIENT_SECRET: "gh-seg",
    INTEGRACAO_GOOGLE_CLIENT_ID: "g-id",
    INTEGRACAO_NOTION_CLIENT_ID: "n-id",
    INTEGRACAO_NOTION_CLIENT_SECRET: "n-seg",
    INTEGRACAO_MICROSOFT_CLIENT_ID: "m-id",
    INTEGRACAO_ATLASSIAN_CLIENT_ID: "a-id",
    INTEGRACAO_ATLASSIAN_CLIENT_SECRET: "a-seg",
  };

  beforeEach(async () => {
    pasta = await mkdtemp(path.join(tmpdir(), "integracoes-teste-"));
    agora = 1_000_000;
    chamadas = [];
    respostas = [];
    abertas = [];
    repositorio = await RepositorioDeIntegracoes.abrir(pasta);
    cofre = await CofreDeTokens.abrir(pasta, {});
    servico = new ServicoDeIntegracoes({
      repositorio,
      cofre,
      ambiente,
      busca,
      agora: () => agora,
      abrirNavegador: (url) => void abertas.push(url),
      redirectDoPopup: "http://127.0.0.1:3200/api/integracoes/retorno",
      pausaDaNovaTentativaMs: 0,
    });
  });

  afterEach(async () => {
    registrarServicoDeIntegracoes(null);
    await rm(pasta, { recursive: true, force: true });
  });

  async function conectarGitHub(expiraEm?: number, refresh?: string): Promise<void> {
    const inicio = await servico.iniciarConexao("github");
    const estado = new URL(inicio.url).searchParams.get("state");
    respostas.push(() => ({ json: { access_token: "tok1", ...(expiraEm ? { expires_in: expiraEm } : {}), ...(refresh ? { refresh_token: refresh } : {}) } }));
    respostas.push(() => ({ json: { login: "leandro" } }));
    await servico.concluir(`${inicio.redirectUri}?code=abc&state=${estado}`);
  }

  describe("cofre", () => {
    it("cifra e decifra, sem o token em claro", () => {
      const texto = cofre.cifrar({ accessToken: "segredo", refreshToken: "r", expiraEm: 5 });
      expect(texto).not.toContain("segredo");
      expect(cofre.decifrar(texto)).toEqual({ accessToken: "segredo", refreshToken: "r", expiraEm: 5 });
    });

    it("recusa texto adulterado ou de outra chave", async () => {
      const texto = cofre.cifrar({ accessToken: "x", refreshToken: null, expiraEm: null });
      expect(cofre.decifrar(`${texto.slice(0, -2)}AA`)).toBeNull();
      const outro = await CofreDeTokens.abrir(pasta, { ORQUESTRADOR_CHAVE_DO_COFRE: "ab".repeat(32) });
      expect(outro.decifrar(texto)).toBeNull();
    });

    it("reaproveita a chave de desenvolvimento gravada e valida a do ambiente", async () => {
      const texto = cofre.cifrar({ accessToken: "x", refreshToken: null, expiraEm: null });
      expect((await CofreDeTokens.abrir(pasta, {})).decifrar(texto)?.accessToken).toBe("x");
      await expect(CofreDeTokens.abrir(pasta, { ORQUESTRADOR_CHAVE_DO_COFRE: "curta" })).rejects.toThrow(/inválida/);
    });
  });

  describe("PKCE", () => {
    it("o challenge é o SHA-256 em base64url do verifier", () => {
      const { verifier, challenge } = gerarPKCE();
      expect(challenge).toBe(createHash("sha256").update(verifier).digest("base64url"));
      expect(verifier.length).toBeGreaterThanOrEqual(43);
    });
  });

  describe("repositório", () => {
    it("persiste e relê, sem token em claro no arquivo", async () => {
      await conectarGitHub();
      await servico.ligar("github", "orq-1", true);
      const arquivo = await readFile(path.join(pasta, "integracoes.json"), "utf8");
      expect(arquivo).not.toContain("tok1");
      const novo = await RepositorioDeIntegracoes.abrir(pasta);
      expect(novo.buscar("github")?.orquestradores).toEqual(["orq-1"]);
      expect(novo.buscar("github")?.conta).toBe("leandro");
    });
  });

  describe("fluxo OAuth", () => {
    it("sem client ID responde integração não configurada", async () => {
      await expect(servico.iniciarConexao("slack")).rejects.toMatchObject({ motivo: "nao_configurada", message: expect.stringMatching(/não configurada/) });
      expect(servico.buscar("slack").configurada).toBe(false);
    });

    it("monta a URL com PKCE e troca o código, enviando o verifier", async () => {
      const inicio = await servico.iniciarConexao("github");
      expect(inicio.modo).toBe("popup");
      const url = new URL(inicio.url);
      expect(url.searchParams.get("client_id")).toBe("gh-id");
      expect(url.searchParams.get("code_challenge_method")).toBe("S256");
      expect(url.searchParams.get("scope")).toBe("repo");
      respostas.push(() => ({ json: { access_token: "tok1" } }));
      respostas.push(() => ({ json: { login: "leandro" } }));
      const estado = url.searchParams.get("state");
      const resultado = await servico.concluir(`${inicio.redirectUri}?code=abc&state=${estado}`);
      const troca = new URLSearchParams(chamadas[0]?.corpo);
      expect(troca.get("code")).toBe("abc");
      expect(createHash("sha256").update(troca.get("code_verifier") ?? "").digest("base64url")).toBe(url.searchParams.get("code_challenge"));
      expect(resultado).toMatchObject({ conectada: true, conta: "leandro" });
      expect(JSON.stringify(resultado)).not.toContain("tok1");
    });

    it("recusa estado desconhecido", async () => {
      await expect(servico.concluir("http://127.0.0.1/x?code=a&state=zzz")).rejects.toBeInstanceOf(ErroDeIntegracao);
    });

    it("Notion usa Basic e corpo JSON", async () => {
      const inicio = await servico.iniciarConexao("notion");
      respostas.push(() => ({ json: { access_token: "nt", workspace_name: "Casa" } }));
      respostas.push(() => ({ json: { name: "Bot" } }));
      await servico.concluir(`${inicio.redirectUri}?code=c&state=${new URL(inicio.url).searchParams.get("state")}`);
      expect(chamadas[0]?.cabecalhos.Authorization).toMatch(/^Basic /);
      expect(JSON.parse(chamadas[0]?.corpo ?? "{}")).toMatchObject({ grant_type: "authorization_code", code: "c" });
      expect(servico.buscar("notion").conta).toBe("Bot");
    });

    it("Drive, Docs e Planilhas pedem só o escopo próprio no Google", async () => {
      for (const [id, escopo] of [
        ["drive", "https://www.googleapis.com/auth/drive.readonly"],
        ["docs", "https://www.googleapis.com/auth/documents"],
        ["planilhas", "https://www.googleapis.com/auth/spreadsheets"],
      ] as const) {
        const inicio = await servico.iniciarConexao(id);
        expect(inicio.modo).toBe("navegador");
        const escopos = (new URL(inicio.url).searchParams.get("scope") ?? "").split(" ");
        expect(escopos).toContain(escopo);
        expect(escopos).toContain("email");
        servico.cancelarConexao(id);
      }
    });

    it("Outlook usa a janela do app, a Microsoft (tenant common) e PKCE", async () => {
      const inicio = await servico.iniciarConexao("outlook");
      const url = new URL(inicio.url);
      expect(inicio.modo).toBe("popup");
      expect(url.origin + url.pathname).toBe("https://login.microsoftonline.com/common/oauth2/v2.0/authorize");
      expect(url.searchParams.get("client_id")).toBe("m-id");
      expect(url.searchParams.get("code_challenge_method")).toBe("S256");
      expect(url.searchParams.get("scope")).toContain("Mail.Send");
      respostas.push(() => ({ json: { access_token: "mt", refresh_token: "mr", expires_in: 3600 } }));
      respostas.push(() => ({ json: { userPrincipalName: "eu@empresa.com" } }));
      const estado = url.searchParams.get("state");
      const retorno = `${inicio.redirectUri}?code=c&state=${estado}`;
      await servico.concluir(retorno);
      expect(new URLSearchParams(chamadas[0]?.corpo).get("code_verifier")).toBeTruthy();
      expect(servico.buscar("outlook")).toMatchObject({ conectada: true, conta: "eu@empresa.com" });
    });

    it("Jira e Confluence compartilham o app da Atlassian (JSON, audience e consent)", async () => {
      const inicio = await servico.iniciarConexao("jira");
      const url = new URL(inicio.url);
      expect(inicio.modo).toBe("popup");
      expect(url.searchParams.get("audience")).toBe("api.atlassian.com");
      expect(url.searchParams.get("prompt")).toBe("consent");
      expect(url.searchParams.get("code_challenge")).toBeNull();
      expect(url.searchParams.get("scope")).toContain("write:jira-work");
      respostas.push(() => ({ json: { access_token: "at", refresh_token: "ar", expires_in: 3600 } }));
      respostas.push(() => ({ json: { email: "eu@empresa.com" } }));
      await servico.concluir(`${inicio.redirectUri}?code=c&state=${url.searchParams.get("state")}`);
      expect(JSON.parse(chamadas[0]?.corpo ?? "{}")).toMatchObject({ grant_type: "authorization_code", client_id: "a-id", client_secret: "a-seg" });
      expect(servico.buscar("jira").conta).toBe("eu@empresa.com");
      expect(servico.buscar("confluence").configurada).toBe(true);
    });

    it("Netlify sem client ID fica não configurada", () => {
      expect(servico.buscar("netlify")).toMatchObject({ provedor: "netlify", configurada: false, escopos: [] });
    });

    it("Google abre o navegador e conclui pelo retorno em loopback", async () => {
      const inicio = await servico.iniciarConexao("gmail");
      expect(inicio.modo).toBe("navegador");
      expect(abertas).toHaveLength(1);
      const url = new URL(abertas[0] ?? "");
      expect(url.searchParams.get("scope")).toContain("gmail.send");
      expect(url.searchParams.get("access_type")).toBe("offline");
      expect(inicio.redirectUri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/retorno$/);
      respostas.push(() => ({ json: { access_token: "gt", refresh_token: "gr", expires_in: 3600 } }));
      respostas.push(() => ({ json: { email: "eu@x.com" } }));
      const resposta = await fetch(`${inicio.redirectUri}?code=zz&state=${url.searchParams.get("state")}`);
      expect(await resposta.text()).toContain("Pronto, pode voltar ao app");
      expect(servico.buscar("gmail")).toMatchObject({ conectada: true, conta: "eu@x.com", conectando: false });
    });
  });

  describe("cancelar e falhas do login", () => {
    it("cancelar fecha o loopback e limpa conectando", async () => {
      const inicio = await servico.iniciarConexao("gmail");
      expect(servico.buscar("gmail").conectando).toBe(true);
      const estado = servico.cancelarConexao("gmail");
      expect(estado).toMatchObject({ conectando: false, conectada: false, erro: null });
      await expect(fetch(`${inicio.redirectUri}?code=zz&state=x`)).rejects.toThrow();
    });

    it("cancelar sem login pendente é inofensivo; id inválido falha", () => {
      expect(servico.cancelarConexao("github").conectando).toBe(false);
      expect(() => servico.cancelarConexao("xyz" as never)).toThrow();
    });

    it("retorno recusado não deixa a integração em conectando", async () => {
      const inicio = await servico.iniciarConexao("github");
      const estado = new URL(inicio.url).searchParams.get("state");
      await expect(servico.concluir(`${inicio.redirectUri}?error=access_denied&state=${estado}`)).rejects.toBeInstanceOf(ErroDeIntegracao);
      expect(servico.buscar("github")).toMatchObject({ conectando: false, conectada: false });
    });
  });

  describe("tokenValido e renovação", () => {
    it("devolve o token vigente sem renovar", async () => {
      await conectarGitHub(3600, "rr");
      chamadas.length = 0;
      expect(await servico.tokenValido("github")).toBe("tok1");
      expect(chamadas).toHaveLength(0);
    });

    it("renova com o refresh_token perto de expirar e guarda o novo", async () => {
      await conectarGitHub(3600, "rr");
      agora += 3600_000;
      respostas.push(() => ({ json: { access_token: "tok2", expires_in: 3600 } }));
      expect(await servico.tokenValido("github")).toBe("tok2");
      const corpo = new URLSearchParams(chamadas.at(-1)?.corpo);
      expect(corpo.get("grant_type")).toBe("refresh_token");
      expect(corpo.get("refresh_token")).toBe("rr");
      chamadas.length = 0;
      expect(await servico.tokenValido("github")).toBe("tok2");
      expect(chamadas).toHaveLength(0);
    });

    it("renovações simultâneas viram uma só chamada", async () => {
      await conectarGitHub(10, "rr");
      chamadas.length = 0;
      respostas.push(() => ({ json: { access_token: "tok3", expires_in: 3600 } }));
      const [a, b] = await Promise.all([servico.tokenValido("github"), servico.tokenValido("github")]);
      expect([a, b]).toEqual(["tok3", "tok3"]);
      expect(chamadas).toHaveLength(1);
    });

    it("sem refresh_token expirado pede nova conexão; desconectado também", async () => {
      await conectarGitHub(10);
      await expect(servico.tokenValido("github")).rejects.toMatchObject({ motivo: "nao_conectada" });
      await expect(servico.tokenValido("slack")).rejects.toMatchObject({ motivo: "nao_conectada" });
    });

    it("falha na renovação vira erro e registra no estado", async () => {
      await conectarGitHub(10, "rr");
      respostas.push(() => ({ status: 400, json: { error: "invalid_grant" } }));
      await expect(servico.tokenValido("github")).rejects.toMatchObject({ motivo: "nao_conectada" });
      expect(servico.buscar("github").erro).toMatch(/invalid_grant/);
    });
  });

  describe("ligação por orquestrador", () => {
    it("liga, lista e desliga; só conectadas contam; desconectar limpa", async () => {
      await expect(servico.ligar("github", "o1", true)).rejects.toMatchObject({ motivo: "nao_conectada" });
      await conectarGitHub();
      await servico.ligar("github", "o1", true);
      await servico.ligar("github", "o1", true);
      expect(servico.integracoesLigadas("o1")).toEqual(["github"]);
      expect(servico.integracoesLigadas("o2")).toEqual([]);
      await servico.ligar("github", "o1", false);
      expect(servico.integracoesLigadas("o1")).toEqual([]);
      await servico.ligar("github", "o1", true);
      await servico.desconectar("github");
      expect(servico.integracoesLigadas("o1")).toEqual([]);
    });

    it("a API do índice usa o serviço registrado", async () => {
      expect(integracoesLigadas("o1")).toEqual([]);
      await expect(tokenValido("github")).rejects.toThrow();
      registrarServicoDeIntegracoes(servico);
      await conectarGitHub();
      await servico.ligar("github", "o1", true);
      expect(integracoesLigadas("o1")).toEqual(["github"]);
      expect(await tokenValido("github")).toBe("tok1");
    });

    it("testar consulta a conta no provedor", async () => {
      await conectarGitHub();
      respostas.push(() => ({ json: { login: "leandro" } }));
      expect(await servico.testar("github")).toEqual({ conta: "leandro" });
      respostas.push(() => ({ status: 401, json: {} }));
      await expect(servico.testar("github")).rejects.toMatchObject({ motivo: "falha_oauth" });
    });
  });

  describe("falhas de rede e nome da conta", () => {
    const falhaDeRede = (causa: unknown): (() => never) => () => {
      throw new TypeError("fetch failed", { cause: causa });
    };

    it("DNS: a mensagem do Testar traz o host e a causa", async () => {
      await conectarGitHub();
      respostas.push(falhaDeRede(Object.assign(new Error("getaddrinfo ENOTFOUND api.github.com"), { code: "ENOTFOUND" })));
      const erro = await servico.testar("github").catch((e: unknown) => e);
      expect(erro).toMatchObject({ motivo: "falha_oauth" });
      expect((erro as Error).message).toMatch(/api\.github\.com/);
      expect((erro as Error).message).toMatch(/DNS/);
      expect((erro as Error).message).not.toMatch(/fetch failed/);
    });

    it("certificado (inclusive dentro de AggregateError) vira mensagem de certificado", () => {
      const causa = new AggregateError([Object.assign(new Error("x"), { code: "SELF_SIGNED_CERT_IN_CHAIN" })]);
      expect(descreverFalhaDeRede(new TypeError("fetch failed", { cause: causa }), "api.github.com")).toMatch(/certificado não confiável em api\.github\.com/);
      expect(descreverFalhaDeRede(new TypeError("fetch failed", { cause: { code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE" } }), "h")).toMatch(/certificado/);
      expect(descreverFalhaDeRede(new TypeError("fetch failed", { cause: { code: "EQUALQUER" } }), "h")).toMatch(/EQUALQUER/);
    });

    it("Testar com sucesso grava a conta e avisa a mudança", async () => {
      const mudancas: string[] = [];
      servico = new ServicoDeIntegracoes({
        repositorio,
        cofre,
        ambiente,
        busca,
        agora: () => agora,
        abrirNavegador: () => undefined,
        redirectDoPopup: "http://127.0.0.1:3200/api/integracoes/retorno",
        pausaDaNovaTentativaMs: 0,
        aoMudar: (id) => void mudancas.push(id),
      });
      const inicio = await servico.iniciarConexao("github");
      respostas.push(() => ({ json: { access_token: "tok1" } }));
      respostas.push(falhaDeRede({ code: "ECONNRESET" }));
      respostas.push(falhaDeRede({ code: "ECONNRESET" }));
      await servico.concluir(`${inicio.redirectUri}?code=abc&state=${new URL(inicio.url).searchParams.get("state")}`);
      expect(servico.buscar("github").conta).toBeNull();
      mudancas.length = 0;
      respostas.push(() => ({ json: { login: "leandro" } }));
      expect(await servico.testar("github")).toEqual({ conta: "leandro" });
      expect(repositorio.buscar("github")?.conta).toBe("leandro");
      expect(mudancas).toContain("github");
    });

    it("login tenta a conta de novo quando a primeira consulta falha", async () => {
      const inicio = await servico.iniciarConexao("github");
      respostas.push(() => ({ json: { access_token: "tok1" } }));
      respostas.push(falhaDeRede({ code: "ETIMEDOUT" }));
      respostas.push(() => ({ json: { login: "leandro" } }));
      await servico.concluir(`${inicio.redirectUri}?code=abc&state=${new URL(inicio.url).searchParams.get("state")}`);
      expect(servico.buscar("github").conta).toBe("leandro");
    });

    it("401 no Testar diz que o token foi recusado e sugere reconectar", async () => {
      await conectarGitHub();
      respostas.push(() => ({ status: 401, json: {} }));
      await expect(servico.testar("github")).rejects.toThrow(/recusou o token.*conecte de novo/);
    });
  });
});
