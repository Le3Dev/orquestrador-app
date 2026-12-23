import { act, fireEvent, render, renderHook, screen, within } from "@testing-library/react";

import { fixarModoDoAppParaTestes } from "../../shared/modoDoApp";
import { MenuNovo, type PropsDoMenuNovo } from "../canvas/MenuNovo";
import { CHAVES_PARA_TESTES } from "./textos";
import { NavegacaoDoModoSimples } from "./NavegacaoDoModoSimples";
import { useEhModoSimples } from "./navegacao";

function propsDoMenu(): PropsDoMenuNovo {
  return {
    aoCriar: vi.fn(),
    aoCriarNota: vi.fn(),
    aoCriarPrevia: vi.fn(),
    aoCriarShell: vi.fn(),
    aoBuscar: vi.fn(),
    aoAbrirConfiguracoes: vi.fn(),
    aoEscolherOrquestrador: vi.fn(),
    aoAbrirSubagentes: vi.fn(),
    aoAbrirRotinas: vi.fn(),
    aoAbrirSkills: vi.fn(),
    aoExplorarMarketplace: vi.fn(),
    orquestradores: [],
    erroDosOrquestradores: null,
    noCanvas: new Set(),
    subagentes: [],
    rotinasAguardandoAprovacao: 0,
    skills: [],
    erroDasSkills: null,
  };
}

function itensDoMenu(): number {
  fireEvent.click(screen.getByRole("button", { name: /Novo/ }));
  return within(screen.getByRole("menu")).getAllByRole("menuitem").length;
}

describe("Modo Simples no canvas", () => {
  afterEach(() => fixarModoDoAppParaTestes(null));

  it("as abas do topo marcam a atual e avisam a escolha", () => {
    const aoEscolher = vi.fn();
    render(<NavegacaoDoModoSimples aba="reunioes" aoEscolher={aoEscolher} />);
    const nav = screen.getByRole("navigation", { name: "Menu do app" });
    const abas = within(nav).getAllByRole("button");
    expect(abas.map((aba) => aba.textContent)).toEqual(["Início", "Automações", "Reuniões", "Telegram", "Ajustes"]);
    expect(within(nav).getByRole("button", { name: "Reuniões" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(within(nav).getByRole("button", { name: "Telegram" }));
    expect(aoEscolher).toHaveBeenCalledWith("telegram");
    fireEvent.keyDown(within(nav).getByRole("button", { name: "Telegram" }), { key: "ArrowRight" });
    expect(within(nav).getByRole("button", { name: "Ajustes" })).toHaveFocus();
  });

  it("useEhModoSimples acompanha o modo", () => {
    fixarModoDoAppParaTestes("avancado");
    const { result } = renderHook(() => useEhModoSimples());
    expect(result.current).toBe(false);
    act(() => fixarModoDoAppParaTestes("simples"));
    expect(result.current).toBe(true);
  });

  it("o + Novo esconde terminal, subagentes, rotinas e skills só no Simples", () => {
    fixarModoDoAppParaTestes("avancado");
    const { unmount } = render(<MenuNovo {...propsDoMenu()} />);
    const noAvancado = itensDoMenu();
    unmount();

    fixarModoDoAppParaTestes("simples");
    render(<MenuNovo {...propsDoMenu()} />);
    expect(itensDoMenu()).toBe(noAvancado - 4);
  });

  it("os textos têm as mesmas chaves em pt e en, sem termos técnicos proibidos no pt", async () => {
    expect(CHAVES_PARA_TESTES.en).toEqual(CHAVES_PARA_TESTES.pt);
    const { ts } = await import("./textos");
    const proibidos = /worktree|commit|push|motor|esforço|plan mode|subagente|orquestrador|terminal|\bMCP\b|hooks|\bACP\b/i;
    for (const chave of CHAVES_PARA_TESTES.pt) {
      expect(ts(chave as Parameters<typeof ts>[0])).not.toMatch(proibidos);
    }
  });
});
