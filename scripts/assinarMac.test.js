"use strict";

// O vitest não pode ser carregado por require(); o resto segue em CommonJS.
import { describe, expect, it } from "vitest";

const path = require("node:path");
const {
  SHA1_DO_CERTIFICADO,
  decidirAssinatura,
  validarAmbiente,
  ehMachO,
  ordenarParaAssinar,
  argumentosDoCodesign,
  requisitoDesignado,
  lerListaDeChaveiros,
  temIdentidade,
  conferirRequisito,
} = require("./assinarMac.cjs");
const { nativosQueFaltam } = require("./nativosDoMac.cjs");

const APP = "/saida/mac-arm64/Orquestrador de Agentes.app";
const em = (...partes) => path.join(APP, ...partes);

describe("decidirAssinatura", () => {
  it("assina o build distribuído do Mac", () => {
    expect(decidirAssinatura({ plataforma: "darwin", extraMetadata: undefined })).toBe("assinar");
    expect(decidirAssinatura({ plataforma: "darwin", extraMetadata: { buildDeTeste: true } })).toBe("assinar");
  });

  it("pula o dist:mac de desenvolvimento e as outras plataformas", () => {
    expect(decidirAssinatura({ plataforma: "darwin", extraMetadata: { repositorioDoMac: "/x" } })).toBe(
      "build-de-desenvolvimento",
    );
    expect(decidirAssinatura({ plataforma: "win32", extraMetadata: undefined })).toBe("outra-plataforma");
  });
});

describe("validarAmbiente", () => {
  it("lê o p12 e a senha, sem espaços no base64", () => {
    expect(validarAmbiente({ MAC_CERT_P12_BASE64: "QUJD\nREVG", MAC_CERT_SENHA: "s" })).toEqual({
      p12Base64: "QUJDREVG",
      senha: "s",
    });
  });

  it("falha dizendo o que falta", () => {
    expect(() => validarAmbiente({})).toThrow(/MAC_CERT_P12_BASE64 e MAC_CERT_SENHA/);
    expect(() => validarAmbiente({ MAC_CERT_P12_BASE64: "QUJD" })).toThrow(/defina MAC_CERT_SENHA/);
    expect(() => validarAmbiente({ MAC_CERT_SENHA: "s" })).toThrow(/defina MAC_CERT_P12_BASE64 \(/);
  });

  it("recusa base64 inválido", () => {
    expect(() => validarAmbiente({ MAC_CERT_P12_BASE64: "nao é base64!", MAC_CERT_SENHA: "s" })).toThrow(/base64/);
  });
});

describe("ehMachO", () => {
  it("reconhece Mach-O fino e universal", () => {
    expect(ehMachO(Buffer.from([0xcf, 0xfa, 0xed, 0xfe]))).toBe(true);
    expect(ehMachO(Buffer.from([0xca, 0xfe, 0xba, 0xbe]))).toBe(true);
  });

  it("recusa o resto", () => {
    expect(ehMachO(Buffer.from("#!/b"))).toBe(false);
    expect(ehMachO(Buffer.from([0xcf, 0xfa]))).toBe(false);
  });
});

describe("ordenarParaAssinar", () => {
  it("de dentro para fora, sem os executáveis principais, e o .app por último", () => {
    const pty = em("Contents", "Resources", "app.asar.unpacked", "node_modules", "node-pty", "prebuilds", "darwin-arm64", "pty.node");
    const framework = em("Contents", "Frameworks", "Electron Framework.framework");
    const binarioDoFramework = path.join(framework, "Versions", "A", "Electron Framework");
    const dylib = path.join(framework, "Versions", "A", "Libraries", "libEGL.dylib");
    const helper = em("Contents", "Frameworks", "Orquestrador de Agentes Helper.app");
    const executavelDoHelper = path.join(helper, "Contents", "MacOS", "Orquestrador de Agentes Helper");
    const executavel = em("Contents", "MacOS", "Orquestrador de Agentes");

    const ordem = ordenarParaAssinar([APP, helper, executavel, framework, dylib, binarioDoFramework, pty, executavelDoHelper, pty], APP);

    expect(ordem).toEqual([pty, dylib, framework, helper, APP]);
  });
});

describe("argumentosDoCodesign", () => {
  it("sem hardened runtime e sem carimbo de tempo", () => {
    const argumentos = argumentosDoCodesign({ identidade: "ABC", chaveiro: "/tmp/k.keychain-db", caminho: "/x.app" });
    expect(argumentos).toEqual(["--force", "--timestamp=none", "--sign", "ABC", "--keychain", "/tmp/k.keychain-db", "/x.app"]);
    expect(argumentos).not.toContain("--options");
  });

  it("fixa o DR com o leaf do certificado só quando pedido (o .app)", () => {
    const requisito = requisitoDesignado({ identificador: "com.gosubagents.app", sha1: "ABCDEF" });
    expect(requisito).toBe('identifier "com.gosubagents.app" and certificate leaf = H"abcdef"');
    const argumentos = argumentosDoCodesign({ identidade: "ABC", chaveiro: "/k", caminho: "/x.app", requisito });
    expect(argumentos.at(-2)).toBe(`--requirements==designated => ${requisito}`);
    expect(argumentos.at(-1)).toBe("/x.app");
  });
});

describe("chaveiros e identidade", () => {
  it("lê a lista de chaveiros do security", () => {
    const saida = '    "/Users/x/Library/Keychains/login.keychain-db"\n    "/tmp/a b.keychain-db"\n';
    expect(lerListaDeChaveiros(saida)).toEqual(["/Users/x/Library/Keychains/login.keychain-db", "/tmp/a b.keychain-db"]);
  });

  it("acha a identidade pelo SHA-1 mesmo não confiável", () => {
    const saida = `  1) ${SHA1_DO_CERTIFICADO} "Go SubAgents" (CSSMERR_TP_NOT_TRUSTED)\n     1 identities found`;
    expect(temIdentidade(saida, SHA1_DO_CERTIFICADO)).toBe(true);
    expect(temIdentidade("0 valid identities found", SHA1_DO_CERTIFICADO)).toBe(false);
  });
});

describe("conferirRequisito", () => {
  const leaf = SHA1_DO_CERTIFICADO.toLowerCase();
  const alvo = { identificador: "com.gosubagents.app", sha1: SHA1_DO_CERTIFICADO };

  it("aceita o DR com o leaf do certificado", () => {
    const saida = `Executable=/x\ndesignated => identifier "com.gosubagents.app" and certificate leaf = H"${leaf}"\n`;
    expect(conferirRequisito(saida, alvo)).toBe(`identifier "com.gosubagents.app" and certificate leaf = H"${leaf}"`);
  });

  it("recusa ad hoc (cdhash), outro certificado ou outro identificador", () => {
    expect(() => conferirRequisito('designated => cdhash H"0123456789abcdef0123456789abcdef01234567"', alvo)).toThrow(
      /certificate leaf/,
    );
    expect(() =>
      conferirRequisito('designated => identifier "com.gosubagents.app" and certificate leaf = H"' + "0".repeat(40) + '"', alvo),
    ).toThrow(/certificate leaf/);
    expect(() =>
      conferirRequisito(`designated => identifier "com.outro.app" and certificate leaf = H"${leaf}"`, alvo),
    ).toThrow(/identificador/);
    expect(() => conferirRequisito("nada", alvo)).toThrow(/designated requirement/);
  });
});

describe("nativosQueFaltam", () => {
  const dependenciasDoSharp = {
    "@img/sharp-darwin-arm64": "0.35.5",
    "@img/sharp-darwin-x64": "0.35.5",
    "@img/sharp-libvips-darwin-arm64": "1.3.4",
    "@img/sharp-libvips-darwin-x64": "1.3.4",
  };

  it("lista só o que não existe, na versão do sharp", () => {
    const existe = (pacote) => pacote.endsWith("arm64");
    expect(nativosQueFaltam({ dependenciasDoSharp, existe })).toEqual([
      { pacote: "@img/sharp-darwin-x64", versao: "0.35.5" },
      { pacote: "@img/sharp-libvips-darwin-x64", versao: "1.3.4" },
    ]);
    expect(nativosQueFaltam({ dependenciasDoSharp, existe: () => true })).toEqual([]);
  });

  it("falha se o sharp não listar o pacote", () => {
    expect(() => nativosQueFaltam({ dependenciasDoSharp: {}, existe: () => false })).toThrow(/optionalDependencies/);
  });
});
