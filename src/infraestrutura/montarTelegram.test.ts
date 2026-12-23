import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { pastaDoAssistente } from "./montarTelegram";

describe("pastaDoAssistente", () => {
  const criadas: string[] = [];
  const pastaTemporaria = (): string => {
    const pasta = mkdtempSync(path.join(os.tmpdir(), "assistente-"));
    criadas.push(pasta);
    return pasta;
  };
  afterEach(() => {
    for (const pasta of criadas.splice(0)) {
      rmSync(pasta, { recursive: true, force: true });
    }
  });

  it("prefere a pasta Documentos informada pelo app, se existir", () => {
    const documentos = pastaTemporaria();
    expect(pastaDoAssistente("C:\\projetos", pastaTemporaria(), documentos)).toBe(documentos);
  });

  it("sem a pasta informada (ou se ela não existe), usa a Documents do usuário e, sem ela, a raiz dos projetos", () => {
    const inicio = pastaTemporaria();
    expect(pastaDoAssistente("C:\\projetos", inicio, path.join(inicio, "nao-existe"))).toBe("C:\\projetos");
    mkdirSync(path.join(inicio, "Documents"));
    expect(pastaDoAssistente("C:\\projetos", inicio)).toBe(path.join(inicio, "Documents"));
  });
});
