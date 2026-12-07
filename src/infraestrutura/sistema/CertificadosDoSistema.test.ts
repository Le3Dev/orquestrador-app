import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  certificadosDoSistema,
  esquecerCertificadosEmCache,
  extrairPem,
  lerCertificadosDoSistema,
} from "./CertificadosDoSistema";

const pem = (corpo: string) => `-----BEGIN CERTIFICATE-----\n${corpo}\n-----END CERTIFICATE-----`;

describe("extrairPem", () => {
  it("extrai os blocos, normaliza CRLF e remove repetidos", () => {
    const texto = `lixo\r\n${pem("AAA").replace(/\n/g, "\r\n")}\r\n${pem("BBB")}\n${pem("AAA")}`;
    expect(extrairPem(texto)).toEqual([pem("AAA"), pem("BBB")]);
  });

  it("sem certificados devolve lista vazia", () => {
    expect(extrairPem("nada")).toEqual([]);
  });
});

describe("lerCertificadosDoSistema", () => {
  it("usa getCACertificates('system') quando o Node oferece", async () => {
    const obterDoNode = vi.fn(() => [pem("X"), pem("X"), pem("Y")]);
    const executar = vi.fn();
    expect(await lerCertificadosDoSistema({ obterDoNode, executar })).toEqual([pem("X"), pem("Y")]);
    expect(obterDoNode).toHaveBeenCalledWith("system");
    expect(executar).not.toHaveBeenCalled();
  });

  it("no Windows exporta os dois repositórios pelo powershell.exe", async () => {
    const executar = vi.fn(() => Promise.resolve(pem("W1") + "\r\n" + pem("W2")));
    const certificados = await lerCertificadosDoSistema({ plataforma: "win32", obterDoNode: null, executar });
    expect(certificados).toEqual([pem("W1"), pem("W2")]);
    const [comando, argumentos] = executar.mock.calls[0] as unknown as [string, string[]];
    expect(comando).toBe("powershell.exe");
    expect(argumentos).toContain("-NoProfile");
    expect(argumentos.join(" ")).toContain("Cert:\\LocalMachine\\Root");
    expect(argumentos.join(" ")).toContain("Cert:\\CurrentUser\\Root");
  });

  it("no macOS usa security find-certificate", async () => {
    const executar = vi.fn(() => Promise.resolve(pem("M")));
    expect(await lerCertificadosDoSistema({ plataforma: "darwin", obterDoNode: null, executar })).toEqual([pem("M")]);
    expect(executar).toHaveBeenCalledWith("security", expect.arrayContaining(["find-certificate", "-a", "-p"]));
  });

  it("no Linux lê o primeiro bundle existente", async () => {
    const lerArquivo = vi.fn((caminho: string) =>
      caminho.endsWith("ca-bundle.crt") ? Promise.resolve(pem("L")) : Promise.reject(new Error("ENOENT")),
    );
    expect(await lerCertificadosDoSistema({ plataforma: "linux", obterDoNode: null, lerArquivo })).toEqual([pem("L")]);
  });

  it("qualquer falha devolve lista vazia, sem lançar", async () => {
    const executar = vi.fn(() => Promise.reject(new Error("timeout")));
    expect(await lerCertificadosDoSistema({ plataforma: "win32", obterDoNode: null, executar })).toEqual([]);
    const falha = () => {
      throw new Error("boom");
    };
    expect(await lerCertificadosDoSistema({ obterDoNode: falha })).toEqual([]);
    const semArquivo = () => Promise.reject(new Error("ENOENT"));
    expect(await lerCertificadosDoSistema({ plataforma: "linux", obterDoNode: null, lerArquivo: semArquivo })).toEqual([]);
  });
});

describe("certificadosDoSistema (cache)", () => {
  beforeEach(() => esquecerCertificadosEmCache());

  it("carrega uma única vez e reaproveita a mesma promessa", async () => {
    const primeira = certificadosDoSistema();
    expect(certificadosDoSistema()).toBe(primeira);
    expect(Array.isArray(await primeira)).toBe(true);
  });
});
