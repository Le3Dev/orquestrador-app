import { avisarFimDoPedido, ponteDasNotificacoes, trechoDaNotificacao } from "./notificacaoDoPedido";

const TURNO = { resposta: null, motivoDaFalha: null, textosDoOrquestrador: [] as string[] };
const AVISO = { chave: "t1", orquestradorId: "o1", tipo: "termino" as const, nome: "Marca", trecho: "Feito." };

describe("trechoDaNotificacao", () => {
  it("o começo da resposta numa linha, sem os blocos do app nem marcas de Markdown", () => {
    const resposta = [
      "## Pronto",
      "",
      "Revisei os **ícones** e o `logo`.",
      "```pergunta-do-app",
      '{"perguntas":[]}',
      "```",
      "- Item um",
    ].join("\n");
    expect(trechoDaNotificacao({ ...TURNO, resposta }, "pergunta")).toBe("Pronto Revisei os ícones e o logo. Item um");
  });

  it("corta em 100 caracteres com reticências", () => {
    const trecho = trechoDaNotificacao({ ...TURNO, resposta: "palavra ".repeat(40) }, "termino");
    expect(trecho.length).toBeLessThanOrEqual(100);
    expect(trecho.endsWith("…")).toBe(true);
  });

  it("na falha, o motivo vem antes da resposta; sem resposta, a última fala; sem nada, vazio", () => {
    expect(trechoDaNotificacao({ ...TURNO, resposta: "parcial", motivoDaFalha: "Limite de uso" }, "erro")).toBe("Limite de uso");
    expect(trechoDaNotificacao({ ...TURNO, resposta: "Feito", motivoDaFalha: "x" }, "termino")).toBe("Feito");
    expect(trechoDaNotificacao({ ...TURNO, textosDoOrquestrador: ["primeira", "última"] }, "termino")).toBe("última");
    expect(trechoDaNotificacao(TURNO, "erro")).toBe("");
  });
});

describe("ponte das notificações", () => {
  afterEach(() => {
    delete (window as unknown as { electron?: unknown }).electron;
  });

  it("fora do app desktop não existe e avisar não faz nada", () => {
    expect(ponteDasNotificacoes()).toBeNull();
    expect(() => avisarFimDoPedido(AVISO)).not.toThrow();
  });

  it("no app desktop, manda o aviso; falha do app não escapa", async () => {
    const avisar = vi.fn().mockRejectedValue(new Error("sem app"));
    const erro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    (window as unknown as { electron: unknown }).electron = {
      desktop: true,
      notificacoes: { avisarFimDoPedido: avisar, aoAbrirOrquestrador: () => () => undefined },
    };

    avisarFimDoPedido(AVISO);
    await Promise.resolve();
    await Promise.resolve();

    expect(avisar).toHaveBeenCalledWith(AVISO);
    expect(erro).toHaveBeenCalled();
    erro.mockRestore();
  });
});
