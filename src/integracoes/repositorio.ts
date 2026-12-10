import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import { ehIdDeIntegracao, IdDaIntegracao } from "./tipos";

export interface RegistroDaIntegracao {
  id: IdDaIntegracao;
  /** Conta conectada (e-mail, login, workspace). */
  conta: string | null;
  conectadaEm: string;
  /** Credencial cifrada pelo cofre. */
  credencialCifrada: string;
  /** Orquestradores que usam esta integração. */
  orquestradores: string[];
}

/** As conexões e as ligações por Orquestrador, em `integracoes.json` na pasta de dados (coleção em memória, gravação em fila). */
export class RepositorioDeIntegracoes {
  private readonly registros = new Map<IdDaIntegracao, RegistroDaIntegracao>();
  private fila: Promise<void> = Promise.resolve();

  private constructor(private readonly caminho: string) {}

  static async abrir(pastaDeDados: string): Promise<RepositorioDeIntegracoes> {
    const repositorio = new RepositorioDeIntegracoes(path.join(pastaDeDados, "integracoes.json"));
    try {
      const lido = JSON.parse(await readFile(repositorio.caminho, "utf8")) as unknown;
      if (Array.isArray(lido)) {
        for (const item of lido as Partial<RegistroDaIntegracao>[]) {
          if (ehIdDeIntegracao(item.id) && typeof item.credencialCifrada === "string") {
            repositorio.registros.set(item.id, {
              id: item.id,
              conta: typeof item.conta === "string" ? item.conta : null,
              conectadaEm: typeof item.conectadaEm === "string" ? item.conectadaEm : new Date(0).toISOString(),
              credencialCifrada: item.credencialCifrada,
              orquestradores: Array.isArray(item.orquestradores) ? item.orquestradores.filter((x) => typeof x === "string") : [],
            });
          }
        }
      }
    } catch {
      // Sem arquivo (ou ilegível): começa vazio.
    }
    return repositorio;
  }

  todos(): readonly RegistroDaIntegracao[] {
    return [...this.registros.values()].map((r) => ({ ...r, orquestradores: [...r.orquestradores] }));
  }

  buscar(id: IdDaIntegracao): RegistroDaIntegracao | null {
    const r = this.registros.get(id);
    return r === undefined ? null : { ...r, orquestradores: [...r.orquestradores] };
  }

  salvar(registro: RegistroDaIntegracao): Promise<void> {
    this.registros.set(registro.id, { ...registro, orquestradores: [...registro.orquestradores] });
    return this.gravar();
  }

  remover(id: IdDaIntegracao): Promise<void> {
    this.registros.delete(id);
    return this.gravar();
  }

  private gravar(): Promise<void> {
    const conteudo = JSON.stringify([...this.registros.values()], null, 2);
    this.fila = this.fila
      .catch(() => undefined)
      .then(async () => {
        await mkdir(path.dirname(this.caminho), { recursive: true });
        const temporario = `${this.caminho}.tmp`;
        await writeFile(temporario, conteudo, { encoding: "utf8", mode: 0o600 });
        await rename(temporario, this.caminho);
      });
    return this.fila;
  }
}
