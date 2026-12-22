import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ConsumoDoDia } from "./ConsumoDoDia";
import { EnviadorDoConsumoDaEquipe } from "./EnviadorDoConsumoDaEquipe";

function token(payload: Record<string, unknown>): string {
  const parte = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${parte({ alg: "EdDSA" })}.${parte(payload)}.assinatura`;
}

function dias(quantidade: number): ConsumoDoDia[] {
  return Array.from({ length: quantidade }, (_, i) =>
    ConsumoDoDia.criar({ dia: `2026-12-${String(15 + i).padStart(2, "0")}`, pedidos: i + 1, subagentes: i, tokensDeEntrada: 100, tokensDeSaida: 10 }),
  );
}

describe("EnviadorDoConsumoDaEquipe", () => {
  let aviso: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    aviso = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => aviso.mockRestore());

  function montar(opcoes: { licenca?: string | null; resposta?: () => Promise<Response> }) {
    const pedidoDeDias = vi.fn((quantidade: number) => dias(quantidade));
    const busca = vi.fn(opcoes.resposta ?? (async () => new Response(JSON.stringify({ ok: true, gravados: 7 }), { status: 200 })));
    const enviador = new EnviadorDoConsumoDaEquipe({
      base: "https://licencas.exemplo/",
      licenca: () => (opcoes.licenca === undefined ? token({ equipe: "e1" }) : opcoes.licenca),
      consumo: { ultimosDias: pedidoDeDias },
      busca: busca as unknown as typeof fetch,
    });
    return { enviador, busca, pedidoDeDias };
  }

  it("envia os últimos 7 dias com o token quando ele tem equipe", async () => {
    const { enviador, busca, pedidoDeDias } = montar({});
    await expect(enviador.enviar()).resolves.toBe("enviado");
    expect(pedidoDeDias).toHaveBeenCalledWith(7);
    const [url, init] = busca.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://licencas.exemplo/v1/consumo");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${token({ equipe: "e1" })}`);
    const corpo = JSON.parse(String(init.body)) as { dias: unknown[] };
    expect(corpo.dias).toHaveLength(7);
    expect(corpo.dias[0]).toEqual({ dia: "2026-12-15", pedidos: 1, subagentes: 0, tokensDeEntrada: 100, tokensDeSaida: 10 });
  });

  it("não envia sem equipe no token nem sem licença", async () => {
    const semEquipe = montar({ licenca: token({ plano: "pro" }) });
    await expect(semEquipe.enviador.enviar()).resolves.toBe("sem-equipe");
    const semLicenca = montar({ licenca: null });
    await expect(semLicenca.enviador.enviar()).resolves.toBe("sem-equipe");
    expect(semEquipe.busca).not.toHaveBeenCalled();
    expect(semLicenca.busca).not.toHaveBeenCalled();
  });

  it("depois de um 403 para de enviar", async () => {
    const { enviador, busca } = montar({
      resposta: async () => new Response(JSON.stringify({ motivo: "sem-assento" }), { status: 403 }),
    });
    await expect(enviador.enviar()).resolves.toBe("sem-assento");
    await expect(enviador.enviar()).resolves.toBe("sem-assento");
    expect(busca).toHaveBeenCalledTimes(1);
  });

  it("falha de rede, 401 e 5xx tentam de novo no próximo ciclo sem perder os dados", async () => {
    const respostas = [
      () => Promise.reject(new TypeError("fetch failed")),
      async () => new Response("", { status: 401 }),
      async () => new Response("", { status: 503 }),
      async () => new Response(JSON.stringify({ ok: true, gravados: 7 }), { status: 200 }),
    ];
    let i = 0;
    const { enviador, busca } = montar({ resposta: () => respostas[i++]!() });
    await expect(enviador.enviar()).resolves.toBe("falhou");
    await expect(enviador.enviar()).resolves.toBe("falhou");
    await expect(enviador.enviar()).resolves.toBe("falhou");
    await expect(enviador.enviar()).resolves.toBe("enviado");
    const ultimo = busca.mock.calls[3] as unknown as [string, RequestInit];
    expect((JSON.parse(String(ultimo[1].body)) as { dias: unknown[] }).dias).toHaveLength(7);
  });
});
