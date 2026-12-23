import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { EventEmitter } from "node:events";
import type https from "node:https";
import tls from "node:tls";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  type BuscadorHttp,
  buscadorHttpsComCertificadosDoSistema,
  ConsultorDeUsoDaConta,
  leitorDoTokenDoClaudeCode,
} from "./ConsultorDeUsoDaConta";

const corpo = {
  five_hour: { utilization: 37, resets_at: "2026-12-06T18:00:00.000000+00:00" },
  seven_day: { utilization: 85.5, resets_at: "2026-12-10T00:00:00Z" },
  seven_day_opus: null,
  extra_usage: { utilization: 3 },
};

const resposta = (status: number, json: unknown = corpo): ReturnType<BuscadorHttp> =>
  Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(json) });

function consultor(buscar: BuscadorHttp, token: string | null = "tok") {
  return new ConsultorDeUsoDaConta({ lerToken: () => Promise.resolve(token), buscar });
}

describe("ConsultorDeUsoDaConta", () => {
  it("normaliza as janelas para 0-1, ignora as nulas e manda os cabeçalhos", async () => {
    const buscar = vi.fn<BuscadorHttp>(() => resposta(200));
    const resultado = await consultor(buscar).consultar();
    expect(resultado).toEqual({
      tipo: "janelas",
      janelas: [
        { motor: "claude-code", lidaEm: expect.any(String), nome: "5 horas", utilizacao: 0.37, renovaEm: "2026-12-06T18:00:00.000Z", situacao: "allowed" },
        { motor: "claude-code", lidaEm: expect.any(String), nome: "7 dias", utilizacao: 0.855, renovaEm: "2026-12-10T00:00:00.000Z", situacao: "allowed_warning" },
      ],
    });
    const [endereco, opcoes] = buscar.mock.calls[0] ?? [];
    expect(endereco).toBe("https://api.anthropic.com/api/oauth/usage");
    expect(opcoes?.headers).toEqual({ Authorization: "Bearer tok", "anthropic-beta": "oauth-2025-04-20" });
  });

  it("sem token não consulta", async () => {
    const buscar = vi.fn<BuscadorHttp>(() => resposta(200));
    expect(await consultor(buscar, null).consultar()).toEqual({ tipo: "indisponivel", limitado: false });
    expect(buscar).not.toHaveBeenCalled();
  });

  it("401 falha em silêncio", async () => {
    expect(await consultor(() => resposta(401)).consultar()).toEqual({ tipo: "indisponivel", limitado: false });
  });

  it("429 pede recuo", async () => {
    expect(await consultor(() => resposta(429)).consultar()).toEqual({ tipo: "indisponivel", limitado: true });
  });

  it("erro de rede e JSON inesperado falham em silêncio, sem vazar o token", async () => {
    expect(await consultor(() => Promise.reject(new Error("rede tok"))).consultar()).toEqual({ tipo: "indisponivel", limitado: false });
    expect(await consultor(() => resposta(200, "lixo")).consultar()).toEqual({ tipo: "indisponivel", limitado: false });
    expect(await consultor(() => resposta(200, { five_hour: { utilization: "x" } })).consultar()).toEqual({ tipo: "indisponivel", limitado: false });
  });
});

describe("leitorDoTokenDoClaudeCode", () => {
  let pasta = "";
  afterEach(async () => {
    if (pasta !== "") {
      await rm(pasta, { recursive: true, force: true });
    }
  });

  it("lê o accessToken de CLAUDE_CONFIG_DIR ou de ~/.claude, e devolve nulo se faltar", async () => {
    pasta = await mkdtemp(path.join(tmpdir(), "cota-"));
    await mkdir(path.join(pasta, ".claude"));
    await writeFile(path.join(pasta, ".claude", ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "abc" } }));
    expect(await leitorDoTokenDoClaudeCode({}, pasta)()).toBe("abc");
    await writeFile(path.join(pasta, ".credentials.json"), JSON.stringify({ claudeAiOauth: {} }));
    expect(await leitorDoTokenDoClaudeCode({ CLAUDE_CONFIG_DIR: pasta }, "/nao-existe")()).toBeNull();
    expect(await leitorDoTokenDoClaudeCode({}, path.join(pasta, "vazio"))()).toBeNull();
  });
});

describe("buscadorHttpsComCertificadosDoSistema", () => {
  function requisitarFalso(status: number, corpoJson: string) {
    const opcoesRecebidas: https.RequestOptions[] = [];
    const requisitar = ((_endereco: string, opcoes: https.RequestOptions, aoResponder: (r: EventEmitter & { statusCode: number }) => void) => {
      opcoesRecebidas.push(opcoes);
      const requisicao = Object.assign(new EventEmitter(), {
        end: () => {
          const resposta = Object.assign(new EventEmitter(), { statusCode: status });
          aoResponder(resposta);
          resposta.emit("data", Buffer.from(corpoJson));
          resposta.emit("end");
        },
      });
      return requisicao;
    }) as unknown as typeof https.request;
    return { requisitar, opcoesRecebidas };
  }

  it("confia nas raízes do Node mais as do sistema e devolve o JSON", async () => {
    const { requisitar, opcoesRecebidas } = requisitarFalso(200, JSON.stringify(corpo));
    const buscar = buscadorHttpsComCertificadosDoSistema(() => Promise.resolve(["PEM-DO-SISTEMA"]), requisitar);
    const resposta = await buscar("https://api.anthropic.com/api/oauth/usage", { headers: { A: "b" }, limiteDeTempoEmMs: 10_000 });
    expect(resposta.ok).toBe(true);
    expect(await resposta.json()).toEqual(corpo);
    const ca = opcoesRecebidas[0]?.ca as string[];
    expect(ca).toEqual([...tls.rootCertificates, "PEM-DO-SISTEMA"]);
    expect(opcoesRecebidas[0]?.headers).toEqual({ A: "b" });
  });

  it("certificados lentos não consomem o tempo da requisição", async () => {
    const { requisitar } = requisitarFalso(200, JSON.stringify(corpo));
    const eventos: string[] = [];
    const armar = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      eventos.push(`timeout:${ms}`);
      return new AbortController().signal;
    });
    try {
      const lentos = async () => {
        await new Promise((resolver) => setTimeout(resolver, 20));
        eventos.push("certificados");
        return ["PEM"];
      };
      const buscar = buscadorHttpsComCertificadosDoSistema(lentos, requisitar);
      await buscar("https://api.anthropic.com/api/oauth/usage", { headers: {}, limiteDeTempoEmMs: 10_000 });
      expect(eventos).toEqual(["certificados", "timeout:10000"]);
    } finally {
      armar.mockRestore();
    }
  });
});

describe("aviso de falha", () => {
  afterEach(() => vi.restoreAllMocks());

  it("avisa uma vez, com o código e sem o token", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const erro = Object.assign(new Error("self signed"), { code: "SELF_SIGNED_CERT_IN_CHAIN" });
    const c = consultor(() => Promise.reject(erro), "segredo");
    expect(await c.consultar()).toEqual({ tipo: "indisponivel", limitado: false });
    await c.consultar();
    expect(aviso).toHaveBeenCalledTimes(1);
    const mensagem = String(aviso.mock.calls[0]?.[0]);
    expect(mensagem).toContain("[cota] Não foi possível consultar o uso da assinatura: SELF_SIGNED_CERT_IN_CHAIN");
    expect(mensagem).not.toContain("segredo");
  });
});
