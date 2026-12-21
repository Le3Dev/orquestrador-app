import type { LeituraDeMemoria } from "./api/tipos";
import {
  AVISO_DE_MEMORIA_INICIAL,
  avisoDaMemoriaVisivel,
  dispensarAvisoDeMemoria,
  type EstadoDoAvisoDeMemoria,
  nivelDaMemoria,
  registrarLeituraDeMemoria,
} from "./memoria";

const GB = 1024 ** 3;
const BASE = Date.parse("2026-11-10T12:00:00Z");

function leitura(livreGb: number, segundos: number, totalGb = 16): LeituraDeMemoria {
  return {
    totalBytes: totalGb * GB,
    livreBytes: livreGb * GB,
    servidorBytes: 0,
    agentesBytes: 0,
    porOrquestrador: {},
    lidaEm: new Date(BASE + segundos * 1000).toISOString(),
  };
}

/** Passa as leituras em ordem, cada par [livre em GB, segundos]. */
function registrar(
  pares: [number, number][],
  estado: EstadoDoAvisoDeMemoria = AVISO_DE_MEMORIA_INICIAL,
  totalGb = 16,
): EstadoDoAvisoDeMemoria {
  return pares.reduce((atual, [livre, segundos]) => registrarLeituraDeMemoria(atual, leitura(livre, segundos, totalGb)), estado);
}

describe("nivelDaMemoria", () => {
  it("vale o mais grave entre o absoluto e o relativo", () => {
    expect(nivelDaMemoria(leitura(8, 0))).toBe("normal");
    expect(nivelDaMemoria(leitura(1.4, 0))).toBe("baixa");
    expect(nivelDaMemoria(leitura(0.7, 0))).toBe("critica");
    expect(nivelDaMemoria(leitura(5, 0, 64))).toBe("baixa");
  });
});

describe("aviso de memória com histerese", () => {
  it("a mesma leitura (mesmo lidaEm) não conta duas vezes e devolve o mesmo estado", () => {
    const estado = registrar([[1.2, 0]]);

    expect(registrarLeituraDeMemoria(estado, leitura(1.2, 0))).toBe(estado);
  });

  it("aparece só com a queda sustentada por 20 s", () => {
    expect(avisoDaMemoriaVisivel(registrar([[1.2, 0], [1.2, 15]]))).toBeNull();
    expect(avisoDaMemoriaVisivel(registrar([[1.2, 0], [1.2, 20]]))).toBe("baixa");
    expect(avisoDaMemoriaVisivel(registrar([[1.2, 0], [1.6, 15], [1.2, 30]]))).toBeNull();
  });

  it("sobe para o nível mais brando visto durante a queda", () => {
    expect(avisoDaMemoriaVisivel(registrar([[0.4, 0], [1.2, 15], [0.4, 30]]))).toBe("baixa");
    expect(avisoDaMemoriaVisivel(registrar([[0.4, 0], [0.4, 15], [0.4, 30]]))).toBe("critica");
  });

  it("a folga também vale em porcentagem: numa máquina de 64 GB, sai da baixa só acima de 13% livres", () => {
    const baixa = registrar([[5, 0], [5, 30]], AVISO_DE_MEMORIA_INICIAL, 64);
    expect(baixa.nivel).toBe("baixa");

    // 7 GB livres (10,9%) já é normal pelo limite, mas não tem a folga de 13%.
    expect(registrar([[7, 45], [7, 75], [7, 105]], baixa, 64).nivel).toBe("baixa");
    expect(registrar([[9, 45], [9, 75], [9, 105]], baixa, 64).nivel).toBe("normal");
  });

  it("dispensar marca o nível e a hora da última leitura; normal não tem o que dispensar", () => {
    const baixa = registrar([[1.2, 0], [1.2, 30]]);

    expect(dispensarAvisoDeMemoria(baixa).dispensa).toEqual({ nivel: "baixa", em: BASE + 30_000, normalizou: false });
    expect(dispensarAvisoDeMemoria(AVISO_DE_MEMORIA_INICIAL)).toBe(AVISO_DE_MEMORIA_INICIAL);
  });

  it("a dispensa só cai com normal estável e 30 minutos passados", () => {
    const dispensado = dispensarAvisoDeMemoria(registrar([[1.2, 0], [1.2, 30]]));

    const normalCedo = registrar([[8, 45], [8, 105]], dispensado);
    expect(normalCedo.dispensa).toEqual({ nivel: "baixa", em: BASE + 30_000, normalizou: true });
    expect(registrar([[8, 1830]], normalCedo).dispensa).toBeNull();
    expect(registrar([[1.2, 1830]], dispensado).dispensa).not.toBeNull();
  });
});
