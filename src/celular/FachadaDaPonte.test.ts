import { describe, expect, it } from "vitest";

import { ErroDoCelular } from "./ErroDoCelular";
import { FachadaDaPonte } from "./FachadaDaPonte";

interface Chamada {
  url: string;
  metodo: string;
  autorizacao: string | null;
  corpo: unknown;
}

function montar(responder: (chamada: Chamada) => Response, token: string | null = "tok", base: string | null = "https://licencas.exemplo/") {
  const chamadas: Chamada[] = [];
  const busca = (async (url: string, init?: RequestInit) => {
    const chamada: Chamada = {
      url,
      metodo: init?.method ?? "GET",
      autorizacao: new Headers(init?.headers).get("Authorization"),
      corpo: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    };
    chamadas.push(chamada);
    return responder(chamada);
  }) as typeof fetch;
  return { fachada: new FachadaDaPonte({ base, licenca: () => token, busca }), chamadas };
}

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });

async function capturar(acao: () => Promise<unknown>): Promise<ErroDoCelular> {
  try {
    await acao();
  } catch (erro) {
    if (erro instanceof ErroDoCelular) return erro;
    throw erro;
  }
  throw new Error("Era esperado um ErroDoCelular.");
}

describe("FachadaDaPonte", () => {
  it("chama as rotas v1 com o Bearer da licença e lê as respostas", async () => {
    const { fachada, chamadas } = montar((c) =>
      c.url.endsWith("/pareamentos")
        ? json({ pareamentoId: "p1", segredo: "s1", expiraEm: "2026-12-23T12:10:00Z" }, 201)
        : new Response(null, { status: 204 }),
    );
    expect(await fachada.criarPareamento({ nomeDoComputador: "PC" })).toEqual({
      pareamentoId: "p1",
      segredo: "s1",
      expiraEm: "2026-12-23T12:10:00Z",
    });
    await fachada.revogarDispositivo("cel 1");
    expect(chamadas).toEqual([
      { url: "https://licencas.exemplo/v1/celular/pareamentos", metodo: "POST", autorizacao: "Bearer tok", corpo: { nomeDoComputador: "PC" } },
      { url: "https://licencas.exemplo/v1/celular/dispositivos/cel%201", metodo: "DELETE", autorizacao: "Bearer tok", corpo: undefined },
    ]);
  });

  it("monta o wss com o ticket e diz a disponibilidade", () => {
    expect(montar(() => json({})).fachada.urlDaConexao("a b")).toBe("wss://licencas.exemplo/v1/celular/conexao?ticket=a%20b");
    expect(montar(() => json({})).fachada.disponibilidade()).toBe("disponivel");
    expect(montar(() => json({}), null).fachada.disponibilidade()).toBe("sem-licenca");
    expect(montar(() => json({}), "tok", " ").fachada.disponibilidade()).toBe("sem-servico");
  });

  it("converte os erros da ponte e a falta de rede", async () => {
    const expirado = montar(() => json({ erro: "pareamento-expirado" }, 410)).fachada;
    const erro = await capturar(() => expirado.consultarPareamento("p1"));
    expect([erro.status, erro.motivo, erro.message]).toEqual([410, "pareamento-expirado", "O QR expirou. Gere um novo."]);

    const caiu = montar(() => {
      throw new TypeError("fetch failed");
    }).fachada;
    expect((await capturar(() => caiu.listarDispositivos())).motivo).toBe("servidor-indisponivel");

    const semLicenca = montar(() => json({}), null).fachada;
    expect((await capturar(() => semLicenca.criarConexao())).motivo).toBe("sem-licenca");

    const formatoErrado = montar(() => json({ situacao: "outra" })).fachada;
    expect((await capturar(() => formatoErrado.consultarPareamento("p1"))).motivo).toBe("resposta-invalida");
  });
});
