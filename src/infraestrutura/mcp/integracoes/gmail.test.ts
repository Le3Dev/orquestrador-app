import { describe, expect, it, vi } from "vitest";
import { ErroDeIntegracao } from "../../../integracoes";
import type { FerramentaMcp } from "../GrupoDeFerramentasMcp";
import { criarGrupoDoGmail } from "./gmail";

const ctx = { orquestradorId: "o1", sinal: new AbortController().signal };
const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });

function montar(fetchFalso: ReturnType<typeof vi.fn>, confirmar = true) {
  const confirmarEscrita = vi.fn().mockResolvedValue(confirmar);
  const grupo = criarGrupoDoGmail({ tokenValido: async () => "tk", confirmarEscrita, fetch: fetchFalso as unknown as typeof fetch });
  const f = (n: string): FerramentaMcp => grupo.ferramentas.find((x) => x.nome === n)!;
  return { f, confirmarEscrita };
}
const textoDe = (r: { conteudo: readonly { tipo: string; texto?: string }[] }) => r.conteudo[0]?.texto ?? "";

describe("gmail", () => {
  it("busca e-mails", async () => {
    const fetchFalso = vi
      .fn()
      .mockResolvedValueOnce(json({ messages: [{ id: "a1" }] }))
      .mockResolvedValueOnce(json({ id: "a1", snippet: "oi", payload: { headers: [{ name: "Subject", value: "Olá" }, { name: "From", value: "x@y.com" }] } }));
    const r = await montar(fetchFalso).f("gmail_buscar").executar({ consulta: "in:sent" }, ctx);
    expect(r.erro).toBeUndefined();
    expect(textoDe(r)).toContain("Conteúdo externo");
    expect(textoDe(r)).toContain("Olá");
  });

  it("lê o corpo", async () => {
    const data = Buffer.from("corpo aqui").toString("base64url");
    const fetchFalso = vi.fn().mockResolvedValue(json({ id: "a1", payload: { mimeType: "text/plain", body: { data }, headers: [] } }));
    const r = await montar(fetchFalso).f("gmail_ler").executar({ id: "a1" }, ctx);
    expect(textoDe(r)).toContain("corpo aqui");
  });

  it("envia após confirmar", async () => {
    const fetchFalso = vi.fn().mockResolvedValue(json({ id: "n1" }));
    const { f, confirmarEscrita } = montar(fetchFalso);
    const r = await f("gmail_enviar").executar({ para: "a@b.com", assunto: "Oi", corpo: "texto" }, ctx);
    expect(confirmarEscrita).toHaveBeenCalledOnce();
    expect(fetchFalso).toHaveBeenCalledOnce();
    expect(textoDe(r)).toContain("enviado");
  });

  it("não envia se recusado", async () => {
    const fetchFalso = vi.fn();
    const r = await montar(fetchFalso, false).f("gmail_enviar").executar({ para: "a@b.com", assunto: "Oi", corpo: "t" }, ctx);
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(textoDe(r)).toContain("O usuário recusou");
  });

  it("401 vira erro claro", async () => {
    const r = await montar(vi.fn().mockResolvedValue(json({}, 401))).f("gmail_buscar").executar({ consulta: "x" }, ctx);
    expect(r.erro).toBe(true);
    expect(textoDe(r)).toContain("Integrações");
  });

  it("não conectado vira erro", async () => {
    const grupo = criarGrupoDoGmail({
      tokenValido: async () => {
        throw new ErroDeIntegracao("nao_conectada", "Gmail não conectado: conecte em Configurações > Integrações");
      },
      confirmarEscrita: vi.fn(),
      fetch: vi.fn() as unknown as typeof fetch,
    });
    const r = await grupo.ferramentas[0]!.executar({ consulta: "x" }, ctx);
    expect(r.erro).toBe(true);
    expect(textoDe(r)).toContain("não conectado");
  });
});
