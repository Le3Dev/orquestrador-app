import { render } from "@testing-library/react";

import type { EstadoDaPerguntaDeLado } from "../../shared/api/btw";
import { PerguntaDeLado } from "./PerguntaDeLado";

const ESTADO: EstadoDaPerguntaDeLado = {
  btwId: "b1",
  pergunta: "qual a diferença?",
  situacao: "pronta",
  texto: "Nenhuma.",
  motivo: null,
  desde: 0,
  turnoAoPerguntar: null,
};

function renderizar() {
  return render(
    <PerguntaDeLado estado={ESTADO} forma="cartao" aoFechar={vi.fn()} aoTentarDeNovo={vi.fn()} aoLevarParaConversa={vi.fn()} />,
  );
}

describe("PerguntaDeLado", () => {
  it("a linha que prende o cartão usa um gradiente em userSpaceOnUse (a linha reta não tem altura)", () => {
    const { container } = renderizar();
    const gradiente = container.querySelector(".ligacao-do-lado linearGradient");
    const linha = container.querySelector(".ligacao-do-lado line");

    expect(gradiente).toHaveAttribute("gradientUnits", "userSpaceOnUse");
    expect(gradiente).toHaveAttribute("x2", linha?.getAttribute("x2") ?? "");
    expect(gradiente).toHaveAttribute("y1", linha?.getAttribute("y1") ?? "");
    expect(linha?.getAttribute("stroke")).toBe(`url(#${gradiente?.id ?? ""})`);
  });

  it("dois cartões não dividem o mesmo id de gradiente", () => {
    const { container } = render(
      <>
        <PerguntaDeLado estado={ESTADO} forma="cartao" aoFechar={vi.fn()} aoTentarDeNovo={vi.fn()} aoLevarParaConversa={vi.fn()} />
        <PerguntaDeLado estado={ESTADO} forma="cartao" aoFechar={vi.fn()} aoTentarDeNovo={vi.fn()} aoLevarParaConversa={vi.fn()} />
      </>,
    );
    const ids = [...container.querySelectorAll("linearGradient")].map((gradiente) => gradiente.id);

    expect(new Set(ids).size).toBe(2);
  });
});
