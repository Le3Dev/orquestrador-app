import { describe, expect, it } from "vitest";

import { paraMono, TranscritorDoTelegram, type DependenciasDoTranscritor } from "./TranscritorDoTelegram";

function falsos(sobrescrever: Partial<DependenciasDoTranscritor> = {}) {
  const devolvidos: { id: string; resultado: { texto: string } | { erro: string } }[] = [];
  const dependencias: DependenciasDoTranscritor = {
    listar: async () => [{ id: "a1", tipoDeMidia: "audio/ogg" }],
    baixar: async () => new ArrayBuffer(4),
    decodificar: async () => new Float32Array(16_000),
    transcrever: async () => "me manda a planilha",
    devolver: async (id, resultado) => {
      devolvidos.push({ id, resultado });
    },
    ...sobrescrever,
  };
  return { dependencias, devolvidos };
}

describe("TranscritorDoTelegram", () => {
  it("baixa, decodifica, transcreve e devolve o texto", async () => {
    const { dependencias, devolvidos } = falsos();
    await new TranscritorDoTelegram(dependencias).verificar();
    expect(devolvidos).toEqual([{ id: "a1", resultado: { texto: "me manda a planilha" } }]);
  });

  it("falha na decodificação volta como erro ao servidor", async () => {
    const { dependencias, devolvidos } = falsos({
      decodificar: () => Promise.reject(new Error("formato não suportado")),
    });
    await new TranscritorDoTelegram(dependencias).verificar();
    expect(devolvidos).toEqual([{ id: "a1", resultado: { erro: "formato não suportado" } }]);
  });

  it("não transcreve o mesmo áudio duas vezes ao mesmo tempo", async () => {
    let liberar: (texto: string) => void = () => undefined;
    let chamadas = 0;
    const { dependencias, devolvidos } = falsos({
      transcrever: () => {
        chamadas++;
        return new Promise((resolver) => {
          liberar = resolver;
        });
      },
    });
    const transcritor = new TranscritorDoTelegram(dependencias);
    const primeira = transcritor.verificar();
    await new Promise((resolver) => setTimeout(resolver, 0));
    await transcritor.verificar();
    liberar("ok");
    await primeira;
    expect(chamadas).toBe(1);
    expect(devolvidos).toHaveLength(1);
  });
});

describe("paraMono", () => {
  it("tira a média dos canais e mantém o canal único", () => {
    const um = new Float32Array([0.5, -0.5]);
    expect(paraMono([um])).toBe(um);
    expect(Array.from(paraMono([new Float32Array([1, 0]), new Float32Array([0, 1])]))).toEqual([0.5, 0.5]);
    expect(paraMono([])).toHaveLength(0);
  });
});
