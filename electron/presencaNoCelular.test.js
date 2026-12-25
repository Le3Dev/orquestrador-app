"use strict";

const { criarInformanteDePresenca } = require("./presencaNoCelular");
// O vitest não pode ser carregado por require(); o resto do arquivo segue em CommonJS.
import { describe, expect, it } from "vitest";

function montar({ falhar = false } = {}) {
  const estado = { foco: true, ocioso: 12.7 };
  const enviados = [];
  const registros = [];
  const intervalos = [];
  const informante = criarInformanteDePresenca({
    emFoco: () => estado.foco,
    ociosoHaSegundos: () => estado.ocioso,
    enviar: async (corpo) => {
      enviados.push(corpo);
      if (falhar) throw new Error("ECONNREFUSED");
    },
    registrar: (texto) => registros.push(texto),
    agendarIntervalo: (acao, ms) => {
      intervalos.push({ acao, ms });
      return intervalos.length;
    },
    cancelarIntervalo: () => undefined,
  });
  return { informante, estado, enviados, registros, intervalos };
}

describe("presença para o controle pelo celular", () => {
  it("informa ao iniciar e a cada 30 s, com o ocioso em segundos inteiros", async () => {
    const { informante, enviados, intervalos, estado } = montar();
    await informante.iniciar();
    expect(enviados).toEqual([{ emFoco: true, ociosoHaSegundos: 12 }]);
    expect(intervalos.map((i) => i.ms)).toEqual([30_000]);
    estado.ocioso = 300;
    intervalos[0].acao();
    await new Promise((resolver) => setImmediate(resolver));
    expect(enviados.at(-1)).toEqual({ emFoco: true, ociosoHaSegundos: 300 });
  });

  it("informa quando o foco muda, e não repete sem mudança", async () => {
    const { informante, enviados, estado } = montar();
    await informante.iniciar();
    await informante.aoMudarFoco();
    expect(enviados).toHaveLength(1);
    estado.foco = false;
    await informante.aoMudarFoco();
    expect(enviados.at(-1)).toEqual({ emFoco: false, ociosoHaSegundos: 12 });
  });

  it("não rejeita se o servidor está fora, e registra uma vez por sequência de falhas", async () => {
    const { informante, registros } = montar({ falhar: true });
    await informante.iniciar();
    await informante.informar();
    expect(registros).toHaveLength(1);
  });
});
