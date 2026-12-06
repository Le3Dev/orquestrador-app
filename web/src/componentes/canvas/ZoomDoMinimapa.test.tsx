import { act, render, screen } from "@testing-library/react";
import { ReactFlowProvider, useStoreApi } from "@xyflow/react";
import { Profiler } from "react";

import { ZoomDoMinimapa } from "./ZoomDoMinimapa";

type Loja = ReturnType<typeof useStoreApi>;

/** Entrega a loja do React Flow ao teste, para mover a câmera como o pan e o zoom movem. */
function PegarLoja({ aoPegar }: { aoPegar: (loja: Loja) => void }) {
  aoPegar(useStoreApi());
  return null;
}

describe("ZoomDoMinimapa", () => {
  function montar() {
    let loja: Loja | undefined;
    const aoDesenhar = vi.fn();
    render(
      <ReactFlowProvider>
        <PegarLoja aoPegar={(atual) => (loja = atual)} />
        <Profiler id="zoom" onRender={aoDesenhar}>
          <ZoomDoMinimapa />
        </Profiler>
      </ReactFlowProvider>,
    );
    if (loja === undefined) {
      throw new Error("a loja do React Flow não foi entregue");
    }
    return { loja, aoDesenhar };
  }

  it("mostra 100% com a câmera inicial e acompanha o zoom", () => {
    const { loja } = montar();
    expect(screen.getByTestId("zoom-do-minimapa").textContent).toBe("100%");

    act(() => loja.setState({ transform: [0, 0, 0.75] }));
    expect(screen.getByTestId("zoom-do-minimapa").textContent).toBe("75%");

    act(() => loja.setState({ transform: [40, -20, 1.5] }));
    expect(screen.getByTestId("zoom-do-minimapa").textContent).toBe("150%");

    // Arredonda para a porcentagem inteira.
    act(() => loja.setState({ transform: [0, 0, 1.996] }));
    expect(screen.getByTestId("zoom-do-minimapa").textContent).toBe("200%");
    act(() => loja.setState({ transform: [0, 0, 0.1] }));
    expect(screen.getByTestId("zoom-do-minimapa").textContent).toBe("10%");
  });

  it("não redesenha com o pan nem com um zoom que não muda o número", () => {
    const { loja, aoDesenhar } = montar();
    const desenhos = aoDesenhar.mock.calls.length;

    act(() => loja.setState({ transform: [300, 120, 1] }));
    act(() => loja.setState({ transform: [300, 120, 1.004] }));

    expect(aoDesenhar.mock.calls.length).toBe(desenhos);
    expect(screen.getByTestId("zoom-do-minimapa").textContent).toBe("100%");
  });
});
