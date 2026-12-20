import { fireEvent, render, screen } from "@testing-library/react";
import { useRef, useState } from "react";

import { cursorNaPrimeiraLinha, cursorNaUltimaLinha, montarHistorico, useHistoricoDoPrompt } from "./useHistoricoDoPrompt";

describe("montarHistorico", () => {
  it("vem do mais recente para o mais antigo, sem vazios nem repetições seguidas", () => {
    expect(montarHistorico(["a", "b", "b", "  ", "", "c", "b"])).toEqual(["b", "c", "b", "a"]);
  });

  it("junta os envios desta tela que a conversa ainda não trouxe, sem duplicar os que já chegaram", () => {
    expect(montarHistorico(["a"], [{ texto: "b", baseEm: 1 }])).toEqual(["b", "a"]);
    expect(montarHistorico(["a", "b"], [{ texto: "b", baseEm: 1 }])).toEqual(["b", "a"]);
    // O mesmo texto enviado antes do registro não conta como chegada.
    expect(montarHistorico(["b", "a"], [{ texto: "b", baseEm: 2 }])).toEqual(["b", "a", "b"]);
  });
});

describe("posição do cursor", () => {
  it("primeira e última linha do texto", () => {
    expect(cursorNaPrimeiraLinha("um\ndois", 2)).toBe(true);
    expect(cursorNaPrimeiraLinha("um\ndois", 4)).toBe(false);
    expect(cursorNaUltimaLinha("um\ndois", 4)).toBe(true);
    expect(cursorNaUltimaLinha("um\ndois", 1)).toBe(false);
  });
});

/** O hook junto de um campo de verdade. */
function Campo({ enviados }: { enviados: readonly string[] }) {
  const [texto, setTexto] = useState("");
  const campo = useRef<HTMLTextAreaElement>(null);
  const historico = useHistoricoDoPrompt({ enviados, texto, campo, aoTrocarTexto: setTexto });
  return (
    <>
      <textarea
        ref={campo}
        aria-label="campo"
        value={texto}
        onChange={(evento) => setTexto(evento.target.value)}
        onKeyDown={(evento) => {
          historico.aoTeclar(evento);
        }}
      />
      <button
        type="button"
        onClick={() => {
          historico.registrar(texto);
          setTexto("");
        }}
      >
        enviar
      </button>
    </>
  );
}

function campo(): HTMLTextAreaElement {
  return screen.getByRole<HTMLTextAreaElement>("textbox", { name: "campo" });
}

function digitar(texto: string): void {
  fireEvent.change(campo(), { target: { value: texto } });
  campo().setSelectionRange(texto.length, texto.length);
}

describe("useHistoricoDoPrompt", () => {
  it("↑ traz o último envio e os anteriores; ↓ volta e devolve o rascunho", () => {
    render(<Campo enviados={["primeiro", "segundo"]} />);
    digitar("rascunho");
    fireEvent.keyDown(campo(), { key: "ArrowUp" });
    expect(campo().value).toBe("segundo");
    expect(campo().selectionStart).toBe("segundo".length);
    fireEvent.keyDown(campo(), { key: "ArrowUp" });
    expect(campo().value).toBe("primeiro");
    // No mais antigo, o ↑ não tem para onde ir.
    fireEvent.keyDown(campo(), { key: "ArrowUp" });
    expect(campo().value).toBe("primeiro");
    fireEvent.keyDown(campo(), { key: "ArrowDown" });
    expect(campo().value).toBe("segundo");
    fireEvent.keyDown(campo(), { key: "ArrowDown" });
    expect(campo().value).toBe("rascunho");
    // No rascunho, o ↓ é só do campo.
    fireEvent.keyDown(campo(), { key: "ArrowDown" });
    expect(campo().value).toBe("rascunho");
  });

  it("com modificador, o ↑ é do campo", () => {
    render(<Campo enviados={["antigo"]} />);
    fireEvent.keyDown(campo(), { key: "ArrowUp", shiftKey: true });
    fireEvent.keyDown(campo(), { key: "ArrowUp", metaKey: true });
    expect(campo().value).toBe("");
  });

  it("num texto de várias linhas, as setas só navegam da primeira (↑) ou da última linha (↓)", () => {
    render(<Campo enviados={["antigo"]} />);
    digitar("linha 1\nlinha 2");
    fireEvent.keyDown(campo(), { key: "ArrowUp" });
    expect(campo().value).toBe("linha 1\nlinha 2");
    campo().setSelectionRange(3, 3);
    fireEvent.keyDown(campo(), { key: "ArrowUp" });
    expect(campo().value).toBe("antigo");
    fireEvent.keyDown(campo(), { key: "ArrowDown" });
    expect(campo().value).toBe("linha 1\nlinha 2");
  });

  it("enviar acrescenta ao histórico e zera a navegação; editar um item trazido não o muda", () => {
    render(<Campo enviados={["antigo"]} />);
    fireEvent.keyDown(campo(), { key: "ArrowUp" });
    digitar("antigo editado");
    fireEvent.click(screen.getByRole("button", { name: "enviar" }));
    fireEvent.keyDown(campo(), { key: "ArrowUp" });
    expect(campo().value).toBe("antigo editado");
    fireEvent.keyDown(campo(), { key: "ArrowUp" });
    expect(campo().value).toBe("antigo");
  });

  it("sem envios, as setas são do campo", () => {
    render(<Campo enviados={[]} />);
    digitar("oi");
    fireEvent.keyDown(campo(), { key: "ArrowUp" });
    expect(campo().value).toBe("oi");
  });
});
