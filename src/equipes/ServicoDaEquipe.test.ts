import { describe, expect, it } from "vitest";

import { situacaoDoToken } from "./AdaptadorDaEquipe";
import { ErroDaEquipe } from "./Equipe";
import { FachadaDoServidorDeEquipes } from "./FachadaDoServidorDeEquipes";
import { ServicoDaEquipe } from "./ServicoDaEquipe";

const tokenCom = (payload: unknown): string =>
  `cabecalho.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.assinatura`;

describe("situacaoDoToken", () => {
  it("reconhece o gestor", () => {
    expect(situacaoDoToken(tokenCom({ sub: "x", equipe: "eq1", nomeDaEquipe: "ACME", gestor: true }))).toEqual({
      ehGestor: true,
      equipe: { id: "eq1", nome: "ACME" },
    });
  });

  it("reconhece o membro (sem gestor)", () => {
    expect(situacaoDoToken(tokenCom({ equipe: "eq1", nomeDaEquipe: "ACME" }))).toEqual({
      ehGestor: false,
      equipe: { id: "eq1", nome: "ACME" },
    });
  });

  it("cliente comum, sem token ou token malformado não tem equipe", () => {
    const nenhuma = { ehGestor: false, equipe: null };
    expect(situacaoDoToken(tokenCom({ sub: "x", gestor: true }))).toEqual(nenhuma);
    expect(situacaoDoToken(null)).toEqual(nenhuma);
    expect(situacaoDoToken("nao-e-jws")).toEqual(nenhuma);
    expect(situacaoDoToken("a.%%%.c")).toEqual(nenhuma);
    expect(situacaoDoToken(`a.${Buffer.from("[1]").toString("base64url")}.c`)).toEqual(nenhuma);
  });
});

describe("ServicoDaEquipe", () => {
  const servicoCom = (resposta: Response | Error, chamadas: { url: string; init: RequestInit | undefined }[] = []) =>
    new ServicoDaEquipe(
      new FachadaDoServidorDeEquipes({
        base: "https://licencas.exemplo/",
        licenca: () => "tok",
        busca: (async (url: string, init?: RequestInit) => {
          chamadas.push({ url, init });
          if (resposta instanceof Error) throw resposta;
          return resposta;
        }) as typeof fetch,
      }),
    );

  it("rejeita resposta fora do contrato com 502", async () => {
    const servico = servicoCom(new Response(JSON.stringify({ equipe: { id: "e" }, assentos: [] }), { status: 200 }));
    await expect(servico.minhaEquipe()).rejects.toMatchObject({ status: 502, motivo: "resposta-invalida" });
  });

  const equipeComExcedentes = (assentosExcedentes: unknown) => ({
    equipe: {
      id: "e",
      razaoSocial: "ACME",
      cnpj: "1",
      assentosContratados: 2,
      assentosOcupados: 4,
      plano: "mensal",
      situacao: "ativa",
      pagaAte: null,
      assentosExcedentes,
    },
    assentos: [],
  });

  it.each([0, 2])("aceita assentosExcedentes numérico (%i)", async (n) => {
    const servico = servicoCom(new Response(JSON.stringify(equipeComExcedentes(n)), { status: 200 }));
    expect((await servico.minhaEquipe()).equipe.assentosExcedentes).toBe(n);
  });

  it.each([true, -1, 1.5])("rejeita assentosExcedentes inválido (%s)", async (v) => {
    const servico = servicoCom(new Response(JSON.stringify(equipeComExcedentes(v)), { status: 200 }));
    await expect(servico.minhaEquipe()).rejects.toMatchObject({ status: 502, motivo: "resposta-invalida" });
  });

  it("repassa qualquer { erro, motivo } 4xx do servidor", async () => {
    const servico = servicoCom(
      new Response(JSON.stringify({ erro: "Já está na equipe.", motivo: "email-ja-na-equipe" }), { status: 409 }),
    );
    await expect(servico.minhaEquipe()).rejects.toMatchObject({ status: 409, motivo: "email-ja-na-equipe" });
  });

  it("valida o e-mail e a quantidade antes de ir à rede", async () => {
    const chamadas: { url: string; init: RequestInit | undefined }[] = [];
    const servico = servicoCom(new Response("{}"), chamadas);
    await expect(servico.vincular("a1", "  ")).rejects.toBeInstanceOf(ErroDaEquipe);
    await expect(servico.alterarAssentosContratados(2.5)).rejects.toMatchObject({ status: 400, motivo: "quantidade-invalida" });
    expect(chamadas).toHaveLength(0);
  });

  it("5xx do servidor vira 503 servidor-indisponivel", async () => {
    const servico = servicoCom(new Response("oops", { status: 500 }));
    await expect(servico.minhaEquipe()).rejects.toMatchObject({ status: 503, motivo: "servidor-indisponivel" });
  });
});
