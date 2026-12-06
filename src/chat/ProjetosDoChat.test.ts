import { describe, expect, it } from "vitest";

import { projetoDaPergunta } from "./ProjetosDoChat";

const projetos = [
  { nome: "app-web", caminho: "/p/app-web" },
  { nome: "api", caminho: "/p/api" },
];

describe("projetoDaPergunta", () => {
  it("acha o único projeto citado pelo nome inteiro, sem diferenciar maiúsculas", () => {
    expect(projetoDaPergunta("Veja o erro no App-Web, por favor", projetos)?.caminho).toBe("/p/app-web");
    expect(projetoDaPergunta("rode os testes da api", projetos)?.caminho).toBe("/p/api");
  });

  it("sem projeto citado, com mais de um ou com o nome dentro de outra palavra, é nulo", () => {
    expect(projetoDaPergunta("que horas são?", projetos)).toBeNull();
    expect(projetoDaPergunta("compare o api e o app-web", projetos)).toBeNull();
    expect(projetoDaPergunta("a capital da Bulgária", projetos)).toBeNull();
  });
});
