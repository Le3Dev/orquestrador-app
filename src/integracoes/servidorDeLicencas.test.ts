import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { CofreDeTokens } from "./cofre";
import { RepositorioDeIntegracoes } from "./repositorio";
import { ClienteDoServidorDeLicencas } from "./servidorDeLicencas";
import { ServicoDeIntegracoes } from "./servico";

const BASE = "https://licencas.exemplo";

describe("integrações via servidor de licenças", () => {
  let pasta: string;
  let agora: number;
  let licenca: string | null;
  let chamadas: Array<{ url: string; corpo: string }>;
  let rotas: Record<string, () => { status?: number; json: unknown } | "falha">;
  let outras: Array<() => { status?: number; json: unknown }>;

  const busca = (async (url: string, init?: RequestInit) => {
    chamadas.push({ url, corpo: String(init?.body ?? "") });
    const rota = url.startsWith(BASE) ? rotas[url.slice(BASE.length)] : outras.shift();
    if (rota === undefined) throw new Error(`sem resposta para ${url}`);
    const r = rota();
    if (r === "falha") throw new Error("rede");
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200 });
  }) as unknown as typeof fetch;

  async function criar(ambiente: Record<string, string>, comServidor = true): Promise<ServicoDeIntegracoes> {
    const servidor = new ClienteDoServidorDeLicencas({ base: comServidor ? BASE : null, licenca: () => licenca, busca, agora: () => agora });
    return new ServicoDeIntegracoes({
      repositorio: await RepositorioDeIntegracoes.abrir(pasta),
      cofre: await CofreDeTokens.abrir(pasta, {}),
      ambiente,
      busca,
      servidor,
      agora: () => agora,
      abrirNavegador: () => undefined,
      redirectDoPopup: "http://127.0.0.1:3200/api/integracoes/retorno",
    });
  }

  beforeEach(async () => {
    pasta = await mkdtemp(path.join(tmpdir(), "integracoes-servidor-"));
    agora = 1_000_000;
    licenca = "licenca-assinada";
    chamadas = [];
    outras = [];
    rotas = {
      "/integracoes/configuracao": () => ({ json: { provedores: { github: { clientId: "gh-servidor" } }, redirectPopup: "https://app.exemplo/retorno" } }),
    };
  });

  afterEach(async () => {
    await rm(pasta, { recursive: true, force: true });
  });

  it("usa client ID e redirect vindos do servidor", async () => {
    const servico = await criar({});
    const inicio = await servico.iniciarConexao("github");
    const url = new URL(inicio.url);
    expect(url.searchParams.get("client_id")).toBe("gh-servidor");
    expect(inicio.redirectUri).toBe("https://app.exemplo/retorno");
    expect(servico.buscar("github").configurada).toBe(true);
    expect(servico.buscar("slack").configurada).toBe(false);
  });

  it("o redirect do .env vence o do servidor", async () => {
    const servico = await criar({ INTEGRACAO_REDIRECT_POPUP: "https://env/retorno" });
    const inicio = await servico.iniciarConexao("github");
    expect(inicio.redirectUri).toBe("http://127.0.0.1:3200/api/integracoes/retorno");
  });

  it("troca o código pelo servidor e renova pelo servidor", async () => {
    const servico = await criar({});
    const inicio = await servico.iniciarConexao("github");
    const estado = new URL(inicio.url).searchParams.get("state");
    rotas["/integracoes/token"] = () => ({ json: { access_token: "t1", refresh_token: "r1", expires_in: 3600 } });
    outras.push(() => ({ json: { login: "leandro" } }));
    await servico.concluir(`${inicio.redirectUri}?code=abc&state=${estado}`);
    const troca = chamadas.find((c) => c.url === `${BASE}/integracoes/token`);
    expect(JSON.parse(troca?.corpo ?? "{}")).toMatchObject({ licenca: "licenca-assinada", provedor: "github", tipo: "codigo", code: "abc" });
    expect(troca?.corpo).not.toContain("secret");
    expect(chamadas.some((c) => c.url.includes("github.com/login/oauth"))).toBe(false);

    agora += 3600_000;
    rotas["/integracoes/token"] = () => ({ json: { access_token: "t2", expires_in: 3600 } });
    expect(await servico.tokenValido("github")).toBe("t2");
    const renovacao = JSON.parse(chamadas.filter((c) => c.url === `${BASE}/integracoes/token`)[1]?.corpo ?? "{}");
    expect(renovacao).toMatchObject({ tipo: "renovacao", refresh_token: "r1", provedor: "github" });
  });

  it("401 vira mensagem de licença inválida e não deixa 'conectando' preso", async () => {
    const servico = await criar({});
    const inicio = await servico.iniciarConexao("github");
    const estado = new URL(inicio.url).searchParams.get("state");
    rotas["/integracoes/token"] = () => ({ status: 401, json: { erro: "licenca-invalida" } });
    await expect(servico.concluir(`${inicio.redirectUri}?code=abc&state=${estado}`)).rejects.toThrow(
      "Licença inválida ou vencida: renove para usar as integrações",
    );
    expect(servico.buscar("github")).toMatchObject({ conectando: false, conectada: false, erro: expect.stringContaining("Licença inválida") });
  });

  it("falha de rede na configuração usa a última conhecida", async () => {
    const servico = await criar({});
    await servico.iniciarConexao("github");
    agora += 2 * 3600_000;
    rotas["/integracoes/configuracao"] = () => "falha";
    const inicio = await servico.iniciarConexao("github");
    expect(new URL(inicio.url).searchParams.get("client_id")).toBe("gh-servidor");
  });

  it("com secret no .env, usa o modo direto com o provedor", async () => {
    const servico = await criar({ INTEGRACAO_GITHUB_CLIENT_ID: "gh-env", INTEGRACAO_GITHUB_CLIENT_SECRET: "seg" });
    const inicio = await servico.iniciarConexao("github");
    expect(new URL(inicio.url).searchParams.get("client_id")).toBe("gh-env");
    const estado = new URL(inicio.url).searchParams.get("state");
    outras.push(() => ({ json: { access_token: "d1" } }), () => ({ json: { login: "x" } }));
    await servico.concluir(`${inicio.redirectUri}?code=abc&state=${estado}`);
    expect(chamadas.some((c) => c.url === `${BASE}/integracoes/token`)).toBe(false);
    expect(chamadas.find((c) => c.url.includes("github.com/login"))?.corpo).toContain("client_secret=seg");
  });

  it("sem licença (dev), segue o .env e não chama o servidor", async () => {
    licenca = null;
    const servico = await criar({ INTEGRACAO_GITHUB_CLIENT_ID: "gh-env" });
    const inicio = await servico.iniciarConexao("github");
    expect(new URL(inicio.url).searchParams.get("client_id")).toBe("gh-env");
    expect(chamadas).toHaveLength(0);
    expect((await criar({}, false)).buscar("github").configurada).toBe(false);
  });
});
