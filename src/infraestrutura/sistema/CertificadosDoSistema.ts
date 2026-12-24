import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import tls from "node:tls";

const LIMITE_DE_TEMPO_EM_MS = 60_000;
const TAMANHO_MAXIMO = 32 * 1024 * 1024;

export type ExecutorDeComando = (comando: string, argumentos: string[]) => Promise<string>;
export type LeitorDeArquivo = (caminho: string) => Promise<string>;

export interface OpcoesDosCertificados {
  plataforma?: NodeJS.Platform;
  executar?: ExecutorDeComando;
  lerArquivo?: LeitorDeArquivo;
  /** `tls.getCACertificates`, quando o Node a oferece (>= 22.15). */
  obterDoNode?: ((tipo: "system") => string[]) | null;
}

const BLOCO_PEM = /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g;

/** Extrai e deduplica os blocos PEM de um texto qualquer. */
export function extrairPem(texto: string): string[] {
  return [...new Set((texto.match(BLOCO_PEM) ?? []).map((bloco) => bloco.replace(/\r\n/g, "\n")))];
}

const SCRIPT_DO_WINDOWS = [
  "$ErrorActionPreference='SilentlyContinue'",
  "foreach($r in 'Cert:\\LocalMachine\\Root','Cert:\\CurrentUser\\Root'){",
  "foreach($c in Get-ChildItem $r){",
  "'-----BEGIN CERTIFICATE-----';[Convert]::ToBase64String($c.RawData,'InsertLineBreaks');'-----END CERTIFICATE-----'}}",
].join(";");

const BUNDLES_DO_LINUX = [
  "/etc/ssl/certs/ca-certificates.crt",
  "/etc/pki/tls/certs/ca-bundle.crt",
  "/etc/ssl/ca-bundle.pem",
];

/** Ambiente sem o PSModulePath herdado: o do PowerShell 7 impede o Windows PowerShell de carregar a unidade Cert:. */
function ambienteSemPSModulePath(): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(process.env).filter(([chave]) => chave.toLowerCase() !== "psmodulepath"));
}

const executarPadrao: ExecutorDeComando = (comando, argumentos) =>
  new Promise((resolver, rejeitar) => {
    execFile(
      comando,
      argumentos,
      { windowsHide: true, timeout: LIMITE_DE_TEMPO_EM_MS, maxBuffer: TAMANHO_MAXIMO, env: ambienteSemPSModulePath() },
      (erro, saida) => (erro === null ? resolver(saida) : rejeitar(erro)),
    );
  });

function obterDoNodePadrao(): ((tipo: "system") => string[]) | null {
  const funcao = (tls as unknown as { getCACertificates?: (tipo: string) => string[] }).getCACertificates;
  return typeof funcao === "function" ? (tipo) => funcao.call(tls, tipo) : null;
}

/** Lê os certificados raiz do sistema operacional em PEM. Nunca lança: na falha, devolve lista vazia. */
export async function lerCertificadosDoSistema(opcoes: OpcoesDosCertificados = {}): Promise<string[]> {
  const {
    plataforma = process.platform,
    executar = executarPadrao,
    lerArquivo = (caminho) => readFile(caminho, "utf8"),
    obterDoNode = obterDoNodePadrao(),
  } = opcoes;
  try {
    if (obterDoNode !== null) {
      return [...new Set(obterDoNode("system"))];
    }
    if (plataforma === "win32") {
      const saida = await executar("powershell.exe", [
        "-NoProfile",
        "-NonInteractive",
        "-WindowStyle",
        "Hidden",
        "-Command",
        SCRIPT_DO_WINDOWS,
      ]);
      return extrairPem(saida);
    }
    if (plataforma === "darwin") {
      const saida = await executar("security", [
        "find-certificate",
        "-a",
        "-p",
        "/System/Library/Keychains/SystemRootCertificates.keychain",
        "/Library/Keychains/System.keychain",
      ]);
      return extrairPem(saida);
    }
    for (const caminho of BUNDLES_DO_LINUX) {
      try {
        const certificados = extrairPem(await lerArquivo(caminho));
        if (certificados.length > 0) {
          return certificados;
        }
      } catch {
        // tenta o próximo caminho
      }
    }
    return [];
  } catch {
    return [];
  }
}

let emCache: Promise<string[]> | null = null;

/** Os certificados do sistema, carregados uma única vez por processo. */
export function certificadosDoSistema(): Promise<string[]> {
  emCache ??= lerCertificadosDoSistema();
  return emCache;
}

/** Só para testes. */
export function esquecerCertificadosEmCache(): void {
  emCache = null;
}
