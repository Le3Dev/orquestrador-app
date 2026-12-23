import { describe, expect, it } from "vitest";

import { EventoExterno } from "../../rotinas/EventoExterno";
import { DisparoPorEvento } from "../../rotinas/ServicoDeRotinas";
import { criarDisparoPeloTelegram } from "./DisparoPeloTelegram";

function servicoQueDevolve(disparos: DisparoPorEvento[]) {
  const recebidos: EventoExterno[] = [];
  return {
    recebidos,
    servico: {
      async receberEvento(evento: EventoExterno): Promise<DisparoPorEvento[]> {
        recebidos.push(evento);
        return disparos;
      },
    },
  };
}

const MENSAGEM = { id: "42/7", texto: "boletos de hoje", autor: "Ana" };

describe("criarDisparoPeloTelegram", () => {
  it("casa a palavra: a automação começa e a resposta consome a mensagem", async () => {
    const { servico, recebidos } = servicoQueDevolve([{ rotinaId: "r", rotinaNome: "Boletos", comecou: true, motivo: null }]);

    const resposta = await criarDisparoPeloTelegram({ servico })(MENSAGEM);

    expect(resposta).toBe("Começando a automação 'Boletos'…");
    expect(recebidos[0]?.paraDados()).toMatchObject({ fonte: "telegram", tipo: "mensagem", id: "42/7", texto: "boletos de hoje", autor: "Ana" });
  });

  it("casa, mas não começa (a anterior roda): avisa o motivo e consome", async () => {
    const { servico } = servicoQueDevolve([{ rotinaId: "r", rotinaNome: "Boletos", comecou: false, motivo: "A execução anterior ainda está em andamento." }]);
    await expect(criarDisparoPeloTelegram({ servico })(MENSAGEM)).resolves.toBe(
      "A automação 'Boletos' não começou agora: A execução anterior ainda está em andamento.",
    );
  });

  it("não casa: devolve null e a mensagem segue como pedido ao Assistente", async () => {
    const { servico } = servicoQueDevolve([]);
    await expect(criarDisparoPeloTelegram({ servico })(MENSAGEM)).resolves.toBeNull();
  });
});
