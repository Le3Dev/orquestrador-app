import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";

import { ProvedorDoCanvas } from "../../shared/canvas/contexto";
import { SAIDA_DA_LIGACAO_DO_TERMINAL } from "../../shared/canvas/nos";
import { AlcaDoTerminal } from "./AlcaDoTerminal";

const atualizarMedidas = vi.fn();
const propsDoHandle: Record<string, unknown>[] = [];

vi.mock("@xyflow/react", () => ({
  Position: { Right: "right" },
  useNodeId: () => "no-terminal",
  useUpdateNodeInternals: () => atualizarMedidas,
  Handle: ({ children, ...props }: { children?: ReactNode } & Record<string, unknown>) => {
    propsDoHandle.push(props);
    return (
      <div
        role={props.role as string}
        tabIndex={props.tabIndex as number}
        aria-label={props["aria-label"] as string}
        className={props.className as string}
      >
        {children}
      </div>
    );
  },
}));

describe("AlcaDoTerminal · começar a ligação com o mouse", () => {
  beforeEach(() => {
    atualizarMedidas.mockClear();
    propsDoHandle.length = 0;
  });

  it("é o próprio Handle de saída do React Flow, que pode começar ligações, sem outro elemento por cima", () => {
    render(
      <ProvedorDoCanvas valor={{ orquestradores: new Map(), acoes: {} } as never}>
        <AlcaDoTerminal orquestradorId="o1" />
      </ProvedorDoCanvas>,
    );

    const props = propsDoHandle.at(-1);
    expect(props).toMatchObject({ id: SAIDA_DA_LIGACAO_DO_TERMINAL, type: "source", isConnectableEnd: false });
    expect(props?.isConnectable).not.toBe(false);
    expect(props?.isConnectableStart).not.toBe(false);
    // O botão focável é o Handle (o alvo do pointerdown), não um irmão sobreposto.
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("button").className).toContain("alca-de-ligacao");
  });

  it("pede a medida do nó ao nascer: a bolinha surge depois da primeira medida e, sem isso, o arraste não começa", () => {
    render(
      <ProvedorDoCanvas valor={{ orquestradores: new Map(), acoes: {} } as never}>
        <AlcaDoTerminal orquestradorId="o1" />
      </ProvedorDoCanvas>,
    );

    expect(atualizarMedidas).toHaveBeenCalledWith("no-terminal");
  });
});
