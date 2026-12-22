import { MotoresDaCota, motoresComCota } from "../../shared/hooks/useGruposDaCota";
import { act, render, screen, within } from "@testing-library/react";

import type { JanelaDaCota, LeituraDeMemoria } from "../../shared/api/tipos";
import { AbaDoSistema } from "./AbaDoSistema";
import { formatarGb, formatarMb, nomeLegivelDaCota, ordenarOrquestradores } from "./usoDoSistema";

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const agora = new Date(2026, 10, 10, 12, 0, 0);
const emHoras = (horas: number) => new Date(agora.getTime() + horas * 3_600_000).toISOString();

function leitura(livreGb: number, extras: Partial<LeituraDeMemoria> = {}): LeituraDeMemoria {
  return {
    totalBytes: 16 * GB,
    livreBytes: livreGb * GB,
    servidorBytes: 0.2 * GB,
    agentesBytes: 3.1 * GB,
    porOrquestrador: {},
    lidaEm: "2026-11-10T12:00:00Z",
    ...extras,
  };
}

const esperar = () => act(async () => undefined);

describe("AbaDoSistema (aba Uso)", () => {
  it("formata GB e MB em pt-BR", () => {
    expect(formatarGb(1.9 * GB)).toBe("1,9 GB");
    expect(formatarGb(16 * GB)).toBe("16 GB");
    expect(formatarMb(820 * MB)).toBe("820 MB");
    expect(formatarMb(0)).toBe("0 MB");
    expect(formatarMb(1230 * MB)).toBe("1.230 MB");
  });

  describe.each([
    { nome: "tranquila", livre: 6.1, titulo: "Memória tranquila", frase: "Dá para abrir mais orquestradores.", pct: 62 },
    { nome: "baixa", livre: 1.4, titulo: "Memória baixa", frase: "Pedidos novos podem deixar o computador lento.", pct: 91 },
    { nome: "crítica", livre: 0.6, titulo: "Memória crítica", frase: "Espere os pedidos terminarem", pct: 96 },
  ])("nível $nome", ({ livre, titulo, frase, pct }) => {
    it("mostra o anel, o título, os GB livres e a frase do nível", async () => {
      render(<AbaDoSistema memoria={leitura(livre)} orquestradores={[]} />);
      await esperar();

      expect(screen.getByRole("heading", { name: titulo })).toBeInTheDocument();
      expect(screen.getByRole("img", { name: `${pct}% da memória em uso. ${titulo}.` })).toBeInTheDocument();
      const cartao = screen.getByTestId("cartao-de-memoria");
      expect(cartao).toHaveTextContent(`${pct}%em uso`);
      expect(cartao).toHaveTextContent(`${formatarGb(livre * GB)} livres de 16 GB.`);
      expect(cartao).toHaveTextContent(frase);
    });
  });

  it("só a crítica pinta a borda do cartão e o título de vermelho", async () => {
    const { rerender } = render(<AbaDoSistema memoria={leitura(1.4)} orquestradores={[]} />);
    await esperar();
    expect(screen.getByTestId("cartao-de-memoria")).not.toHaveClass("cfgapp-critico");
    rerender(<AbaDoSistema memoria={leitura(0.6)} orquestradores={[]} />);
    expect(screen.getByTestId("cartao-de-memoria")).toHaveClass("cfgapp-critico");
    expect(screen.getByRole("heading", { name: "Memória crítica" })).toHaveClass("cfgapp-critico-titulo");
  });

  it("a barra empilhada e a legenda separam agentes, app e o resto usado", async () => {
    render(<AbaDoSistema memoria={leitura(1.9)} orquestradores={[]} />);
    await esperar();

    const cartao = screen.getByTestId("cartao-de-memoria");
    // usado = 14,1; agentes 3,1; app 0,2; outros = 10,8
    expect(cartao).toHaveTextContent("Agentes 3,1 GB");
    expect(cartao).toHaveTextContent("App 0,2 GB");
    expect(cartao).toHaveTextContent("Outros 10,8 GB");
    expect(
      screen.getByRole("img", { name: "Agentes 3,1 GB, app 0,2 GB, outros programas 10,8 GB, livre 1,9 GB" }),
    ).toBeInTheDocument();
  });

  it("sem leitura de memória, vale o status antigo (sistema)", async () => {
    render(<AbaDoSistema sistema={<div data-testid="status-antigo">RAM 4,5 GB livres</div>} />);
    await esperar();
    expect(screen.getByTestId("status-antigo")).toBeInTheDocument();
    expect(screen.queryByTestId("cartao-de-memoria")).not.toBeInTheDocument();
    expect(screen.queryByText("Por orquestrador")).not.toBeInTheDocument();
  });

  it("ordena a tabela: trabalhando primeiro, depois mais memória, depois o nome", () => {
    const lista = ordenarOrquestradores(
      [
        { id: "a", nome: "Zeta", situacao: "ocioso" },
        { id: "b", nome: "Beta", situacao: "ocioso" },
        { id: "c", nome: "Cronograma", situacao: "trabalhando" },
        { id: "d", nome: "Alfa", situacao: "ocioso" },
      ],
      { a: 900 * MB, c: 100 * MB, b: 0 },
    );
    expect(lista.map((linha) => linha.nome)).toEqual(["Cronograma", "Zeta", "Alfa", "Beta"]);
  });

  it("a tabela tem cabeçalhos, situação e memória em MB (0 MB quando ausente)", async () => {
    render(
      <AbaDoSistema
        memoria={leitura(1.9, { porOrquestrador: { c: 820 * MB } })}
        orquestradores={[
          { id: "p", nome: "Site da padaria", situacao: "ocioso" },
          { id: "c", nome: "Cronograma Q1", situacao: "trabalhando" },
        ]}
      />,
    );
    await esperar();

    const tabela = screen.getByRole("table", { name: "Memória usada por orquestrador" });
    expect(within(tabela).getAllByRole("columnheader").map((celula) => celula.textContent)).toEqual([
      "Orquestrador",
      "Situação",
      "Memória",
    ]);
    const linhas = within(tabela).getAllByRole("row").slice(1);
    expect(linhas.map((linha) => within(linha).getAllByRole("cell").map((celula) => celula.textContent))).toEqual([
      ["Cronograma Q1", "trabalhando", "820 MB"],
      ["Site da padaria", "parado", "0 MB"],
    ]);
  });

  it("sem orquestradores, a tabela diz que não há nenhum", async () => {
    render(<AbaDoSistema memoria={leitura(6.1)} orquestradores={[]} />);
    await esperar();
    expect(screen.getByText("Nenhum orquestrador ainda.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("ordem da aba: Cota do Claude, Memória do computador e Por orquestrador", async () => {
    render(<AbaDoSistema memoria={leitura(6.1)} orquestradores={[]} />);
    await esperar();
    expect(screen.getAllByRole("heading", { level: 3 }).map((titulo) => titulo.textContent)).toEqual([
      "Cota do Claude",
      "Memória do computador",
      "Por orquestrador",
    ]);
  });

  it("a tabela rola numa região focável, com o resumo no título e o nome inteiro no title", async () => {
    render(
      <AbaDoSistema
        memoria={leitura(1.9)}
        orquestradores={[
          { id: "a", nome: "Integração com o censo escolar", situacao: "trabalhando" },
          { id: "b", nome: "Site da escola", situacao: "ocioso" },
          { id: "c", nome: "API de matrículas", situacao: "ocioso" },
        ]}
      />,
    );
    await esperar();
    const regiao = screen.getByRole("region", { name: "Por orquestrador" });
    expect(regiao).toHaveAttribute("tabindex", "0");
    expect(within(regiao).getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: /Por orquestrador/ })).toHaveTextContent("3 · 1 trabalhando");
    expect(screen.getByRole("cell", { name: "Integração com o censo escolar" })).toHaveAttribute(
      "title",
      "Integração com o censo escolar",
    );
  });

  it("o limite de abertos vira o rodapé da tabela; no limite, fica em aviso", async () => {
    const { rerender } = render(<AbaDoSistema memoria={leitura(6.1)} orquestradores={[]} />);
    await esperar();
    expect(screen.getByText("Até 20 abertos ao mesmo tempo")).toBeInTheDocument();

    rerender(<AbaDoSistema memoria={leitura(6.1)} orquestradores={[]} abertos={2} />);
    expect(screen.getByText("2 abertos de 20")).not.toHaveClass("cfgapp-uso-rodape-cheio");

    rerender(<AbaDoSistema memoria={leitura(6.1)} orquestradores={[]} abertos={20} />);
    expect(screen.getByText("20 abertos de 20. Feche um para abrir outro.")).toHaveClass("cfgapp-uso-rodape-cheio");
  });

  it("não tem mais Autorrecuperação nem os Ajustes (foram para a aba Orquestradores)", async () => {
    render(<AbaDoSistema memoria={leitura(6.1)} orquestradores={[]} />);
    await esperar();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("exibe login confirmado sem leitura e exclui desconectados mesmo com leitura antiga", () => {
    const cota = [{ nome: "7 dias", utilizacao: .4, situacao: "allowed", renovaEm: null }];
    const motores = motoresComCota([
      { motor: "claude-code", instalado: true, logado: false },
      { motor: "codex", instalado: true, logado: true },
      { motor: "antigravity", instalado: true, logado: null },
    ], cota);
    render(<MotoresDaCota.Provider value={motores}><AbaDoSistema cota={cota} /></MotoresDaCota.Provider>);
    expect(screen.getByText("Cota do Codex")).toBeVisible();
    expect(screen.getByText(/Uso indisponível/)).toBeVisible();
    expect(screen.queryByText("Cota do Claude")).toBeNull();
    expect(screen.queryByText("Cota do Antigravity")).toBeNull();
  });

  describe("Cota do Claude", () => {
    it("dá nomes legíveis às janelas que o Claude manda", () => {
      expect(nomeLegivelDaCota("5 horas")).toBe("Cota da sessão");
      expect(nomeLegivelDaCota("7 dias")).toBe("Cota da semana");
      expect(nomeLegivelDaCota("7 dias (Opus)")).toBe("Cota da semana (Opus)");
      expect(nomeLegivelDaCota("Créditos extras")).toBe("Cota de Créditos extras");
    });

    it("lista cada janela com barra, percentual usado e quando renova", () => {
      const cota: JanelaDaCota[] = [
        { nome: "5 horas", utilizacao: 0.42, renovaEm: emHoras(3), situacao: "allowed" },
        { nome: "7 dias", utilizacao: 0.61, renovaEm: emHoras(1.5), situacao: "allowed" },
      ];
      render(<AbaDoSistema cota={cota} agora={agora} />);

      const sessao = screen.getByRole("meter", { name: "Cota da sessão" });
      expect(sessao).toHaveAttribute("aria-valuenow", "42");
      expect(sessao).toHaveAttribute("aria-valuetext", "42% usada");
      expect(screen.getByText("42% usada · renova em 3 h")).toBeInTheDocument();
      expect(screen.getByRole("meter", { name: "Cota da semana" })).toHaveAttribute("aria-valuenow", "61");
      expect(screen.getByText("61% usada · renova em 1 h 30 min")).toBeInTheDocument();
    });

    it("janela alta fica vermelha e a rejeitada avisa que está no limite", () => {
      const cota: JanelaDaCota[] = [{ nome: "7 dias", utilizacao: 1, renovaEm: null, situacao: "rejected" }];
      render(<AbaDoSistema cota={cota} agora={agora} />);
      expect(screen.getByRole("meter", { name: "Cota da semana" })).toHaveClass("cfgapp-barra-alta");
      expect(screen.getByText("no limite ·")).toBeInTheDocument();
      expect(screen.getByText(/sem horário de renovação/)).toBeInTheDocument();
    });

    it("janela vencida mostra uso desconhecido, sem barra preenchida nem alerta", () => {
      const cota: JanelaDaCota[] = [
        { nome: "5 horas", utilizacao: 0, renovaEm: emHoras(-1), situacao: "ok", vencida: true },
      ];
      render(<AbaDoSistema cota={cota} agora={agora} />);
      const sessao = screen.getByRole("meter", { name: "Cota da sessão" });
      expect(sessao).not.toHaveAttribute("aria-valuenow");
      expect(sessao).toHaveAttribute("aria-valuetext", "uso desconhecido");
      expect(sessao).not.toHaveClass("cfgapp-barra-alta");
      expect(screen.getByText(/já renovou: o uso atualiza no próximo pedido/)).toBeInTheDocument();
      expect(screen.queryByText(/% usada/)).not.toBeInTheDocument();
    });

    it("sem cota (nula ou vazia), indica uso indisponível", () => {
      const { rerender } = render(<AbaDoSistema cota={null} />);
      expect(screen.getByText(/Uso indisponível/)).toBeInTheDocument();
      rerender(<AbaDoSistema cota={[]} />);
      expect(screen.getByText(/Uso indisponível/)).toBeInTheDocument();
      expect(screen.queryByRole("meter")).not.toBeInTheDocument();
    });
  });
});
