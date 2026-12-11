import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { Credencial } from "./tipos";

const VERSAO = "v1";

/**
 * Cifra as credenciais (AES-256-GCM) antes de irem ao disco. O formato é
 * `v1.<iv>.<tag>.<dados>` em base64url. Nunca devolve nem registra o conteúdo.
 */
export class CofreDeTokens {
  constructor(private readonly chave: Buffer) {
    if (chave.length !== 32) {
      throw new Error("A chave do cofre deve ter 32 bytes.");
    }
  }

  /**
   * A chave vem de ORQUESTRADOR_CHAVE_DO_COFRE (64 hex), que o Electron gera e
   * guarda cifrada pelo safeStorage do sistema. Fora do app (npm run dev), sem a
   * variável, usa-se (e cria-se) o arquivo `integracoes.chave` na pasta de dados:
   * só para desenvolvimento, protegido apenas pelas permissões do arquivo.
   */
  static async abrir(pastaDeDados: string, ambiente: Record<string, string | undefined>): Promise<CofreDeTokens> {
    const doAmbiente = ambiente.ORQUESTRADOR_CHAVE_DO_COFRE?.trim();
    if (doAmbiente !== undefined && doAmbiente !== "") {
      if (!/^[0-9a-fA-F]{64}$/.test(doAmbiente)) {
        throw new Error("ORQUESTRADOR_CHAVE_DO_COFRE inválida: informe 64 caracteres hexadecimais.");
      }
      return new CofreDeTokens(Buffer.from(doAmbiente, "hex"));
    }
    const caminho = path.join(pastaDeDados, "integracoes.chave");
    try {
      const existente = (await readFile(caminho, "utf8")).trim();
      if (/^[0-9a-fA-F]{64}$/.test(existente)) {
        return new CofreDeTokens(Buffer.from(existente, "hex"));
      }
    } catch {
      // Ainda não existe: cria abaixo.
    }
    const nova = randomBytes(32);
    await mkdir(pastaDeDados, { recursive: true });
    await writeFile(caminho, nova.toString("hex"), { mode: 0o600 });
    await chmod(caminho, 0o600).catch(() => undefined);
    return new CofreDeTokens(nova);
  }

  cifrar(credencial: Credencial): string {
    const iv = randomBytes(12);
    const cifra = createCipheriv("aes-256-gcm", this.chave, iv);
    const dados = Buffer.concat([cifra.update(JSON.stringify(credencial), "utf8"), cifra.final()]);
    return [VERSAO, iv.toString("base64url"), cifra.getAuthTag().toString("base64url"), dados.toString("base64url")].join(".");
  }

  /** Devolve null se o texto foi adulterado ou a chave mudou. */
  decifrar(texto: string): Credencial | null {
    const partes = texto.split(".");
    if (partes.length !== 4 || partes[0] !== VERSAO) {
      return null;
    }
    try {
      const decifra = createDecipheriv("aes-256-gcm", this.chave, Buffer.from(partes[1] ?? "", "base64url"));
      decifra.setAuthTag(Buffer.from(partes[2] ?? "", "base64url"));
      const claro = Buffer.concat([decifra.update(Buffer.from(partes[3] ?? "", "base64url")), decifra.final()]).toString("utf8");
      const json = JSON.parse(claro) as Partial<Credencial>;
      if (typeof json.accessToken !== "string") {
        return null;
      }
      return {
        accessToken: json.accessToken,
        refreshToken: typeof json.refreshToken === "string" ? json.refreshToken : null,
        expiraEm: typeof json.expiraEm === "number" ? json.expiraEm : null,
      };
    } catch {
      return null;
    }
  }
}
