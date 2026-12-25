import { describe, expect, it } from "vitest";

import { EventoRegistrado } from "../../orquestracao/EventoDeOrquestracao";
import { CanalDeEventos } from "./CanalDeEventos";

const evento = { tipo: "orquestrador_renomeado", nome: "Novo", sequencia: 1, em: "2026-12-23T12:00:00.000Z" } as EventoRegistrado;

describe("CanalDeEventos.assinarTodos", () => {
  it("recebe os eventos de qualquer Orquestrador até cancelar, e uma falha não impede os outros", () => {
    const canal = new CanalDeEventos();
    const recebidos: string[] = [];
    canal.assinarTodos(() => {
      throw new Error("falhou");
    });
    const cancelar = canal.assinarTodos((orquestradorId) => recebidos.push(orquestradorId));
    canal.publicar("o1", evento);
    canal.publicar("o2", evento);
    cancelar();
    canal.publicar("o3", evento);
    expect(recebidos).toEqual(["o1", "o2"]);
  });
});
