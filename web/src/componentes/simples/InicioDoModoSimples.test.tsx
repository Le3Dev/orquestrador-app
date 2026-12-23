import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { ResumoDoOrquestrador } from "../../shared/api/tipos";
import { type ApiDosAssistentes, assistenteDasAutomacoes, comecarTarefa, configuracaoDaPermissao, nomeLivre } from "./assistentes";
import { InicioDoModoSimples } from "./InicioDoModoSimples";

function resumo(id: string, nome: string, pastaDeTrabalho = "C:\\Users\\Ana\\Documentos"): ResumoDoOrquestrador {
  return { id, nome, pastaDeTrabalho, nomeDaPasta: "Documentos" } as ResumoDoOrquestrador;
}

function apiFalsa(existentes: ResumoDoOrquestrador[] = []): ApiDosAssistentes & { [K in keyof ApiDosAssistentes]: ReturnType<typeof vi.fn> } {
  return {
    listarOrquestradores: vi.fn(async () => existentes),
    criarOrquestrador: vi.fn(async (dados: { nome: string; pastaDeTrabalho: string }) => resumo("novo", dados.nome, dados.pastaDeTrabalho)),
    enviarMensagem: vi.fn(async () => ({ turnoId: "t1" })),
  } as never;
}

describe("Início do Modo Simples", () => {
  it("mostra as 7 tarefas prontas e o campo livre", () => {
    render(<InicioDoModoSimples aoComecar={vi.fn()} pastaPadrao={"C:\\Users\\Ana\\Documentos"} comDitado={false} />);
    expect(screen.getByRole("heading", { name: "O que você quer fazer?" })).toBeInTheDocument();
    const lista = screen.getByRole("list");
    expect(within(lista).getAllByRole("button")).toHaveLength(7);
    expect(screen.getByRole("button", { name: /Controlar os gastos do mês/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Organizar fotos e downloads/ })).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Ou descreva com suas palavras…")).toBeInTheDocument();
  });

  it("tarefa pronta → Nova tarefa com o pedido-modelo → Começar cria e envia", async () => {
    const comecar = vi.fn(async () => resumo("a1", "Planejar a viagem"));
    const aoComecar = vi.fn();
    render(<InicioDoModoSimples aoComecar={aoComecar} comecar={comecar} pastaPadrao={"C:\\Users\\Ana\\Documentos"} comDitado={false} />);

    fireEvent.click(screen.getByRole("button", { name: /Planejar uma viagem/ }));

    const pedido = screen.getByRole("textbox", { name: /O que você quer/ });
    expect((pedido as HTMLTextAreaElement).value).toMatch(/roteiro de 5 dias/);
    expect(screen.getByRole("radio", { name: /Pode criar e alterar arquivos/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("switch", { name: /Pedir minha aprovação/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("C:\\Users\\Ana\\Documentos")).toBeInTheDocument();

    fireEvent.change(pedido, { target: { value: "Roteiro de 3 dias em Paraty" } });
    fireEvent.click(screen.getByRole("radio", { name: /Só olhar/ }));
    fireEvent.click(screen.getByRole("switch", { name: /Pedir minha aprovação/ }));
    fireEvent.click(screen.getByRole("button", { name: "Começar" }));

    await waitFor(() => expect(aoComecar).toHaveBeenCalledWith(expect.objectContaining({ id: "a1" })));
    expect(comecar).toHaveBeenCalledWith({
      nome: "Planejar a viagem",
      pedido: "Roteiro de 3 dias em Paraty",
      pasta: "C:\\Users\\Ana\\Documentos",
      permissao: "olhar",
      pedirAprovacao: false,
    });
    // Depois de começar, volta para as tarefas.
    expect(screen.getByRole("heading", { name: "O que você quer fazer?" })).toBeInTheDocument();
  });

  it("o campo livre leva o texto para a Nova tarefa; sem vaga, avisa e não cria", async () => {
    const comecar = vi.fn(async () => resumo("a1", "x"));
    render(
      <InicioDoModoSimples aoComecar={vi.fn()} comecar={comecar} temVaga={() => false} pastaPadrao={"C:\\docs"} comDitado={false} />,
    );
    const campo = screen.getByPlaceholderText("Ou descreva com suas palavras…");
    fireEvent.change(campo, { target: { value: "Resumir as notas fiscais de novembro" } });
    fireEvent.keyDown(campo, { key: "Enter" });

    expect(screen.getByRole("heading", { name: "Sua tarefa" })).toBeInTheDocument();
    expect((screen.getByRole("textbox", { name: /O que você quer/ }) as HTMLTextAreaElement).value).toBe("Resumir as notas fiscais de novembro");

    fireEvent.click(screen.getByRole("button", { name: "Começar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/muitas conversas abertas/);
    expect(comecar).not.toHaveBeenCalled();
  });

  it("o campo livre vazio pede um texto", () => {
    render(<InicioDoModoSimples aoComecar={vi.fn()} pastaPadrao={"C:\\docs"} comDitado={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Começar" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/Escreva \(ou dite\)/);
  });
});

describe("assistentes do Modo Simples", () => {
  it("comecarTarefa cria sem motor, com a permissão escolhida, e envia em planejamento quando pede aprovação", async () => {
    const api = apiFalsa([resumo("x", "Planejar a viagem")]);
    await comecarTarefa(
      { nome: "Planejar a viagem", pedido: "  Roteiro  ", pasta: "C:\\docs", permissao: "computador", pedirAprovacao: true },
      api,
    );
    const criado = api.criarOrquestrador.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(criado).toMatchObject({ nome: "Planejar a viagem (2)", pastaDeTrabalho: "C:\\docs", nivelDePermissao: "edicao", controleDoComputador: true });
    expect(criado).not.toHaveProperty("motorDoOrquestrador");
    expect(api.enviarMensagem).toHaveBeenCalledWith("novo", "Roteiro", [], "planejamento");
  });

  it("as permissões viram leitura, edição e edição com o computador", () => {
    expect(configuracaoDaPermissao("olhar")).toMatchObject({ nivelDePermissao: "leitura", controleDoComputador: false });
    expect(configuracaoDaPermissao("arquivos")).toMatchObject({ nivelDePermissao: "edicao", controleDoComputador: false });
    expect(configuracaoDaPermissao("computador")).toMatchObject({ nivelDePermissao: "edicao", controleDoComputador: true });
  });

  it("o Assistente das automações é reaproveitado na mesma pasta e criado em outra", async () => {
    const api = apiFalsa([resumo("auto1", "Assistente das automações", "C:\\docs")]);
    expect(await assistenteDasAutomacoes("C:\\docs", api)).toBe("auto1");
    expect(api.criarOrquestrador).not.toHaveBeenCalled();
    expect(await assistenteDasAutomacoes("D:\\outra", api)).toBe("novo");
    expect(api.criarOrquestrador.mock.calls[0]?.[0]).toMatchObject({ pastaDeTrabalho: "D:\\outra", nivelDePermissao: "edicao" });
  });

  it("nomeLivre numera nomes repetidos", () => {
    expect(nomeLivre("Viagem", [])).toBe("Viagem");
    expect(nomeLivre("Viagem", ["viagem", "Viagem (2)"])).toBe("Viagem (3)");
  });
});
