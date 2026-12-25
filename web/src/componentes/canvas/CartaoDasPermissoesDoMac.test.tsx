import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { DadosDaConfiguracao, EventoDeOrquestracao, EventoRegistrado } from "../../shared/api/tipos";
import { aplicarEvento, ESTADO_INICIAL, type EstadoDaConversa } from "../../shared/estado/aplicarEvento";
import type { AcoesDoPlano } from "./CartaoDoPlano";
import { CartaoDasPermissoesDoMac } from "./CartaoDasPermissoesDoMac";
import { TranscricaoDoTerminal } from "./TranscricaoDoTerminal";

type Estado = { acessibilidade: boolean; gravacaoDeTela: boolean };

/** Simula a ponte do app do Mac: cada consulta devolve o próximo estado (o último se repete). */
function ponteDoMac(estados: Estado[], plataforma = "darwin") {
  let consulta = 0;
  const permissoesDoComputador = vi.fn(async () => {
    const estado = estados[Math.min(consulta, estados.length - 1)] as Estado;
    consulta += 1;
    return { plataforma: plataforma === "darwin" ? "mac" : "windows", ...estado };
  });
  const abrirAjustesDaPermissao = vi.fn(async () => undefined);
  (window as unknown as { electron?: unknown }).electron = {
    desktop: true,
    plataforma,
    janela: {},
    permissoesDoComputador,
    abrirAjustesDaPermissao,
  };
  return { permissoesDoComputador, abrirAjustesDaPermissao };
}

afterEach(() => {
  delete (window as unknown as { electron?: unknown }).electron;
});

describe("CartaoDasPermissoesDoMac", () => {
  it("mostra a Gravação de Tela que falta, abre o painel certo e vira Liberada ao voltar o foco", async () => {
    const { abrirAjustesDaPermissao, permissoesDoComputador } = ponteDoMac([
      { acessibilidade: true, gravacaoDeTela: false },
      { acessibilidade: true, gravacaoDeTela: true },
    ]);
    const aoContinuar = vi.fn(async () => undefined);
    render(<CartaoDasPermissoesDoMac faltando={["gravacaoDeTela"]} aoContinuar={aoContinuar} />);

    expect(await screen.findByText("Falta uma permissão do macOS")).toBeInTheDocument();
    expect(
      screen.getByText("Para ver a tela, o macOS precisa que você libere a Gravação de Tela para o Go subagents."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Acessibilidade para o Go subagents/)).not.toBeInTheDocument();
    expect(screen.getByText(/costuma só valer depois de reabrir o app/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Continuar" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Abrir Ajustes da Gravação de Tela" }));
    expect(abrirAjustesDaPermissao).toHaveBeenCalledWith("gravacaoDeTela");

    fireEvent.focus(window);
    expect(await screen.findByText("Gravação de Tela: liberada.")).toBeInTheDocument();
    expect(permissoesDoComputador).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Permissões do macOS · liberadas")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Abrir Ajustes/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(aoContinuar).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Pedido retomado.")).toBeInTheDocument();
  });

  it("faltando as duas, mostra as duas linhas no mesmo cartão", async () => {
    const { abrirAjustesDaPermissao } = ponteDoMac([{ acessibilidade: false, gravacaoDeTela: false }]);
    render(<CartaoDasPermissoesDoMac faltando={["acessibilidade"]} />);

    expect(await screen.findByText("Faltam duas permissões do macOS")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Abrir Ajustes da Acessibilidade" }));
    expect(abrirAjustesDaPermissao).toHaveBeenCalledWith("acessibilidade");
    expect(screen.getByRole("button", { name: "Abrir Ajustes da Gravação de Tela" })).toBeInTheDocument();
  });

  it("proativo: nada aparece com tudo liberado", async () => {
    const { permissoesDoComputador } = ponteDoMac([{ acessibilidade: true, gravacaoDeTela: true }]);
    const { container } = render(<CartaoDasPermissoesDoMac faltando={[]} proativo />);
    await waitFor(() => expect(permissoesDoComputador).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("fora do Mac (Windows ou navegador) não mostra nada nem consulta a ponte", () => {
    const { permissoesDoComputador } = ponteDoMac([{ acessibilidade: false, gravacaoDeTela: false }], "win32");
    const { container } = render(<CartaoDasPermissoesDoMac faltando={["gravacaoDeTela"]} />);
    expect(permissoesDoComputador).not.toHaveBeenCalled();
    expect(container).toBeEmptyDOMElement();

    delete (window as unknown as { electron?: unknown }).electron;
    const noNavegador = render(<CartaoDasPermissoesDoMac faltando={["gravacaoDeTela"]} />);
    expect(noNavegador.container).toBeEmptyDOMElement();
  });
});

describe("cartão das permissões do macOS na conversa", () => {
  const configuracao: DadosDaConfiguracao = {
    modeloDoOrquestrador: "opus",
    esforcoDoOrquestrador: "padrao",
    modeloDosSubagentes: "sonnet",
    esforcoDosSubagentes: "padrao",
    quantidadeDeSubagentes: { modo: "automatica", limite: 3 },
    nivelDePermissao: "edicao_e_comandos",
    permitirCommitEPush: false,
    permitirArtefatosOnline: false,
    instrucoesPersonalizadas: "",
  };
  const acoesDoPlano: AcoesDoPlano = { aoAprovar: async () => undefined, aoAjustar: () => undefined, aoDescartar: async () => undefined };
  const USO = { duracaoMs: 1000, tokensDeEntrada: 1, tokensDeSaida: 1, subagentesLancados: 0 };

  function aplicar(...eventos: EventoDeOrquestracao[]): EstadoDaConversa {
    return eventos
      .map((evento, indice): EventoRegistrado => ({ ...evento, sequencia: indice + 1, em: "2026-12-21T12:00:00Z" }))
      .reduce(aplicarEvento, ESTADO_INICIAL);
  }

  function Transcricao({
    conversa,
    config = configuracao,
    aoResponderPergunta = async () => undefined,
  }: {
    conversa: EstadoDaConversa;
    config?: DadosDaConfiguracao;
    aoResponderPergunta?: (texto: string) => Promise<void>;
  }) {
    return (
      <TranscricaoDoTerminal
        orquestradorId="o1"
        nome="Painel"
        pastaDeTrabalho="/projetos/painel"
        configuracao={config}
        turnos={conversa.turnos}
        conversaIniciadaEm={null}
        sinal={undefined}
        desconectado={false}
        acoesDoPlano={acoesDoPlano}
        aoResponderPergunta={aoResponderPergunta}
      />
    );
  }

  it("o evento entra no pedido sem repetir a mesma permissão", () => {
    const conversa = aplicar(
      { tipo: "turno_iniciado", turnoId: "t1", texto: "veja a tela", configuracao },
      { tipo: "permissao_do_computador_faltando", turnoId: "t1", permissao: "gravacaoDeTela" },
      { tipo: "permissao_do_computador_faltando", turnoId: "t1", permissao: "gravacaoDeTela" },
      { tipo: "permissao_do_computador_faltando", turnoId: "t1", permissao: "acessibilidade" },
    );
    expect(conversa.turnos[0]?.permissoesDoComputadorFaltando).toEqual(["gravacaoDeTela", "acessibilidade"]);
  });

  it("o evento mostra o cartão no pedido e Continuar reenvia um pedido curto", async () => {
    ponteDoMac([{ acessibilidade: true, gravacaoDeTela: true }]);
    const aoResponderPergunta = vi.fn(async () => undefined);
    const conversa = aplicar(
      { tipo: "turno_iniciado", turnoId: "t1", texto: "veja a tela", configuracao },
      { tipo: "permissao_do_computador_faltando", turnoId: "t1", permissao: "gravacaoDeTela" },
      { tipo: "turno_concluido", turnoId: "t1", resposta: "Libere a Gravação de Tela pelo cartão.", uso: USO },
    );
    render(<Transcricao conversa={conversa} aoResponderPergunta={aoResponderPergunta} />);

    fireEvent.click(await screen.findByRole("button", { name: "Continuar" }));
    expect(aoResponderPergunta).toHaveBeenCalledWith("Liberei a permissão do macOS. Continue o pedido.");
    expect(await screen.findByText("Pedido retomado.")).toBeInTheDocument();
  });

  it("ligar o controle do computador mostra o cartão proativo com o que falta", async () => {
    ponteDoMac([{ acessibilidade: false, gravacaoDeTela: true }]);
    const conversa = aplicar();
    const { rerender } = render(<Transcricao conversa={conversa} />);
    expect(screen.queryByRole("group", { name: "Permissões do macOS para o controle do computador" })).not.toBeInTheDocument();

    rerender(<Transcricao conversa={conversa} config={{ ...configuracao, controleDoComputador: true }} />);
    expect(await screen.findByText("O controle do computador está ligado, mas o macOS ainda não liberou o Go subagents.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Abrir Ajustes da Acessibilidade" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Continuar" })).not.toBeInTheDocument();

    rerender(<Transcricao conversa={conversa} config={{ ...configuracao, controleDoComputador: false }} />);
    expect(screen.queryByRole("button", { name: "Abrir Ajustes da Acessibilidade" })).not.toBeInTheDocument();
  });
});
