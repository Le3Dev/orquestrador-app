import { describe, expect, it, vi } from "vitest";
import type { FerramentaMcp } from "../GrupoDeFerramentasMcp";
import { criarGrupoDoOutlook } from "./outlook";

const ctx = { orquestradorId: "o1", sinal: new AbortController().signal };
const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });

function montar(fetchFalso: ReturnType<typeof vi.fn>, confirmar = true) {
  const confirmarEscrita = vi.fn().mockResolvedValue(confirmar);
  const grupo = criarGrupoDoOutlook({ tokenValido: async () => "tk", confirmarEscrita, fetch: fetchFalso as unknown as typeof fetch });
  const f = (n: string): FerramentaMcp => grupo.ferramentas.find((x) => x.nome === n)!;
  return { f, confirmarEscrita };
}
const textoDe = (r: { conteudo: readonly { tipo: string; texto?: string }[] }) => r.conteudo[0]?.texto ?? "";

describe("outlook", () => {
  it("busca e-mails", async () => {
    const fetchFalso = vi.fn().mockResolvedValue(json({ value: [{ id: "m1", subject: "Olá", from: { emailAddress: { address: "x@y.com" } }, bodyPreview: "oi" }] }));
    const r = await montar(fetchFalso).f("outlook_buscar_emails").executar({ texto: "olá" }, ctx);
    expect(r.erro).toBeUndefined();
    expect(textoDe(r)).toContain("Conteúdo externo");
    expect(textoDe(r)).toContain("Olá");
  });

  it("lê o corpo sem HTML", async () => {
    const fetchFalso = vi.fn().mockResolvedValue(json({ subject: "S", body: { contentType: "html", content: "<p>corpo aqui</p>" } }));
    const r = await montar(fetchFalso).f("outlook_ler_email").executar({ id: "m1" }, ctx);
    expect(textoDe(r)).toContain("corpo aqui");
    expect(textoDe(r)).not.toContain("<p>");
  });

  it("lista eventos", async () => {
    const fetchFalso = vi.fn().mockResolvedValue(json({ value: [{ id: "e1", subject: "Reunião", start: { dateTime: "2026-12-15T14:00:00", timeZone: "UTC" }, end: { dateTime: "2026-12-15T15:00:00" } }] }));
    const r = await montar(fetchFalso).f("outlook_listar_eventos").executar({ inicio: "2026-12-15T00:00:00", fim: "2026-12-16T00:00:00" }, ctx);
    expect(textoDe(r)).toContain("Reunião");
  });

  it("envia após confirmar (resposta 202 vazia)", async () => {
    const fetchFalso = vi.fn().mockResolvedValue(new Response(null, { status: 202 }));
    const { f, confirmarEscrita } = montar(fetchFalso);
    const r = await f("outlook_enviar_email").executar({ para: "a@b.com", assunto: "Oi", corpo: "texto" }, ctx);
    expect(confirmarEscrita).toHaveBeenCalledOnce();
    expect(fetchFalso).toHaveBeenCalledOnce();
    expect(textoDe(r)).toContain("enviado");
  });

  it("cria evento após confirmar", async () => {
    const fetchFalso = vi.fn().mockResolvedValue(json({ id: "e9" }));
    const r = await montar(fetchFalso).f("outlook_criar_evento").executar({ titulo: "T", inicio: "2026-12-15T14:00:00", fim: "2026-12-15T15:00:00" }, ctx);
    expect(fetchFalso).toHaveBeenCalledOnce();
    expect(textoDe(r)).toContain("e9");
  });

  it("não escreve se recusado", async () => {
    const fetchFalso = vi.fn();
    const { f } = montar(fetchFalso, false);
    const a = await f("outlook_enviar_email").executar({ para: "a@b.com", assunto: "Oi", corpo: "t" }, ctx);
    const b = await f("outlook_criar_evento").executar({ titulo: "T", inicio: "a", fim: "b" }, ctx);
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(textoDe(a)).toContain("O usuário recusou");
    expect(textoDe(b)).toContain("O usuário recusou");
  });

  it("401 vira erro claro", async () => {
    const r = await montar(vi.fn().mockResolvedValue(json({}, 401))).f("outlook_buscar_emails").executar({}, ctx);
    expect(r.erro).toBe(true);
    expect(textoDe(r)).toContain("Integrações");
  });
});
