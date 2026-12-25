import { fixarIdiomaParaTestes } from "../../i18n";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import { api } from "../../shared/api/cliente";
import type { DadosDasPreferencias, JanelaDaCota, LeituraDeMemoria } from "../../shared/api/tipos";
import type { AjustesDoAplicativo } from "../../shared/hooks/useAjustesDoAplicativo";
import { esquecerAutorrecuperacao } from "../../shared/hooks/useAutorrecuperacao";
import { CHAVE_DAS_PREFERENCIAS_DA_TELA, usePreferenciasDaTela } from "../../shared/hooks/usePreferenciasDaTela";
import { tocarSomDaPergunta, tocarSomDoErro, tocarSomDoTermino } from "../../shared/canvas/somDaPergunta";
import type { EstadoDaAtualizacao } from "../../shared/ponteDoDesktop";
import { type AbaDasConfiguracoes, ConfiguracoesDoApp, type IdAntigoDaAba } from "./ConfiguracoesDoApp";

vi.mock("../../shared/canvas/somDaPergunta", async (original) => ({
  ...(await original<typeof import("../../shared/canvas/somDaPergunta")>()),
  tocarSomDaPergunta: vi.fn(),
  tocarSomDoTermino: vi.fn(),
  tocarSomDoErro: vi.fn(),
}));

/** Lê as preferências pelo hook, como outro componente da tela faria. */
function Leitor() {
  const { preferencias } = usePreferenciasDaTela();
  return <output data-testid="leitor">{JSON.stringify(preferencias)}</output>;
}

function ajustesFalsos(disponivel = true): AjustesDoAplicativo {
  return { disponivel, abrir: vi.fn().mockResolvedValue(undefined), erro: null, descartarErro: vi.fn() };
}

function preferencias(sobrescrever: Partial<DadosDasPreferencias> = {}): DadosDasPreferencias {
  return { instrucoesPadrao: "Responda curto.", subagentesProntos: [], autorrecuperacao: true, ...sobrescrever };
}

interface OpcoesDoRender {
  ajustes?: AjustesDoAplicativo;
  aberto?: boolean;
  abaInicial?: AbaDasConfiguracoes | IdAntigoDaAba;
  pedidosEmAndamento?: number;
  memoria?: LeituraDeMemoria | null;
  cota?: JanelaDaCota[] | null;
}

function renderizar({
  ajustes = ajustesFalsos(),
  aberto = true,
  abaInicial,
  pedidosEmAndamento,
  memoria,
  cota,
}: OpcoesDoRender = {}) {
  const aoFechar = vi.fn();
  const aoSalvarInstrucoes = vi.fn();
  const elemento = (abertoAgora: boolean) => (
    <>
      <button type="button">Quem abriu</button>
      <ConfiguracoesDoApp
        ajustes={ajustes}
        aberto={abertoAgora}
        aoFechar={aoFechar}
        abaInicial={abaInicial}
        pedidosEmAndamento={pedidosEmAndamento}
        memoria={memoria}
        cota={cota}
        aoSalvarInstrucoes={aoSalvarInstrucoes}
        sistema={<div data-testid="status-do-sistema">Memória tranquila</div>}
      />
      <Leitor />
    </>
  );
  const resultado = render(elemento(aberto));
  return {
    ajustes,
    aoFechar,
    aoSalvarInstrucoes,
    reabrir: (abertoAgora: boolean) => resultado.rerender(elemento(abertoAgora)),
  };
}

const aba = (nome: string) => screen.getByRole("tab", { name: nome });
const lerLeitor = () => JSON.parse(screen.getByTestId("leitor").textContent ?? "") as Record<string, unknown>;
const esperar = () => act(async () => undefined);

describe("ConfiguracoesDoApp", () => {
  const janelaComPonte = window as unknown as { electron?: unknown };

  beforeEach(() => {
    esquecerAutorrecuperacao();
    vi.spyOn(api, "lerPreferencias").mockResolvedValue(preferencias());
    vi.spyOn(api, "listarMotores").mockResolvedValue([]);
    vi.spyOn(api, "listarAgentes").mockResolvedValue({ agentes: [], modelosProntos: [] });
  });

  afterEach(() => {
    localStorage.clear();
    delete janelaComPonte.electron;
    vi.restoreAllMocks();
  });

  describe("abertura e abas", () => {
    it("fechado, não renderiza nada", () => {
      renderizar({ aberto: false });
      expect(screen.queryByRole("region", { name: "Configurações" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    });

    it("aberto: painel posicionado à direita, abaixo da ilha, e sete abas", async () => {
      renderizar();
      await esperar();

      const painel = screen.getByRole("region", { name: "Configurações" });
      expect(painel).toHaveClass("configuracoes-do-app");
      expect(painel).toHaveStyle({ top: "74px" });
      const abas = within(screen.getByRole("tablist", { name: "Seções de Configurações" })).getAllByRole("tab");
      expect(abas.map((item) => item.textContent)).toEqual([
        "Orquestradores",
        "Motores",
        "Uso",
        "Conexões",
        "Celular",
        "Aparência",
        "Conta",
      ]);
      expect(aba("Orquestradores")).toHaveAttribute("aria-selected", "true");
      expect(aba("Orquestradores")).toHaveAttribute("tabindex", "0");
      expect(aba("Uso")).toHaveAttribute("tabindex", "-1");
      expect(screen.getByRole("tabpanel", { name: "Orquestradores" })).toBeInTheDocument();
      expect(screen.queryByText("Computador e app")).not.toBeInTheDocument();
    });

    it.each([
      ["padroes", "Orquestradores"],
      ["agentes", "Motores"],
      ["sistema", "Uso"],
      ["integracoes", "Conexões"],
      ["atualizacao", "Conta"],
    ] as const)("id antigo '%s' abre a aba %s", async (antigo, rotulo) => {
      renderizar({ abaInicial: antigo });
      await esperar();
      expect(aba(rotulo)).toHaveAttribute("aria-selected", "true");
      expect(screen.getByRole("tabpanel", { name: rotulo })).toBeInTheDocument();
    });

    it("aceita um topo diferente (notificações empilhadas)", () => {
      render(<ConfiguracoesDoApp ajustes={ajustesFalsos()} aberto aoFechar={() => undefined} topo={180} />);
      expect(screen.getByRole("region", { name: "Configurações" })).toHaveStyle({ top: "180px" });
    });

    it("em inglês, mostra o seletor de idioma em Aparência", async () => {
      fixarIdiomaParaTestes("en");
      try {
        renderizar({ abaInicial: "aparencia" });
        const idiomas = await screen.findByRole("radiogroup", { name: "Language" });
        expect(within(idiomas).getByRole("radio", { name: "Automatic" })).toBeInTheDocument();
        expect(within(idiomas).getByRole("radio", { name: "English" })).toBeInTheDocument();
        expect(within(idiomas).getByRole("radio", { name: "Português" })).toBeInTheDocument();
      } finally {
        fixarIdiomaParaTestes("pt-BR");
      }
    });

    it("abaInicial escolhe a aba", async () => {
      const primeira = renderizar({ abaInicial: "aparencia" });
      expect(aba("Aparência")).toHaveAttribute("aria-selected", "true");
      expect(screen.getByRole("tabpanel", { name: "Aparência" })).toBeInTheDocument();
      expect(aba("Aparência")).toHaveFocus();
      primeira.reabrir(false);
      await esperar();
    });

    it("abaInicial 'conta' abre a aba Conta", async () => {
      renderizar({ abaInicial: "conta" });
      await esperar();
      expect(aba("Conta")).toHaveAttribute("aria-selected", "true");
      expect(screen.getByRole("tabpanel", { name: "Conta" })).toBeInTheDocument();
    });

    it("a aba Motores mostra os motores do servidor e o cadastro de agentes ACP", async () => {
      vi.spyOn(api, "listarMotores").mockResolvedValue([
        {
          motor: "codex",
          rotulo: "Codex",
          nomeCurto: "Codex",
          tipo: "embutido",
          instalado: true,
          versao: "0.6.0",
          caminho: null,
          logado: false,
          mensagem: null,
          comandoDeLogin: "codex login",
          aceitaModelosClaude: false,
        },
      ]);
      renderizar({ abaInicial: "motores" });

      const painel = screen.getByRole("tabpanel", { name: "Motores" });
      expect(await within(painel).findByRole("article", { name: "Codex" })).toBeInTheDocument();
      expect(within(painel).getByRole("button", { name: "Adicionar motor (ACP)" })).toBeInTheDocument();
    });

    it("a aba Celular lê os celulares e, ao trocar de aba, para a consulta do pareamento", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const json = (corpo: unknown) =>
        Promise.resolve(new Response(JSON.stringify(corpo), { status: 200, headers: { "Content-Type": "application/json" } }));
      const fetchFalso = vi.fn<(url: string, opcoes?: RequestInit) => Promise<Response>>((url, opcoes) => {
        if (url === "/api/celular/pareamentos" && opcoes?.method === "POST") {
          return json({ pareamentoId: "p1", qrSvg: "<svg/>", expiraEm: new Date(Date.now() + 300_000).toISOString() });
        }
        if (url === "/api/celular/pareamentos/p1") return json({ situacao: "aguardando" });
        return json({
          disponivel: true,
          conectado: false,
          dispositivos: [],
          preferencias: { acoesRapidas: true, longeAposMinutos: 5, avisarSempre: false },
        });
      });
      vi.stubGlobal("fetch", fetchFalso);
      try {
        renderizar({ abaInicial: "celular" });
        const painel = screen.getByRole("tabpanel", { name: "Celular" });
        fireEvent.click(await within(painel).findByRole("button", { name: "Conectar um celular" }));
        expect(await within(painel).findByRole("img", { name: "QR code para conectar o celular" })).toBeInTheDocument();

        fireEvent.click(aba("Aparência"));
        const consultas = () => fetchFalso.mock.calls.filter(([url]) => url === "/api/celular/pareamentos/p1").length;
        const antes = consultas();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(10_000);
        });
        expect(consultas()).toBe(antes);
      } finally {
        vi.unstubAllGlobals();
        vi.useRealTimers();
      }
    });

    it("abaInicial desconhecida cai em Orquestradores", async () => {
      renderizar({ abaInicial: "nada" as AbaDasConfiguracoes });
      await esperar();
      expect(aba("Orquestradores")).toHaveAttribute("aria-selected", "true");
    });

    it("as setas trocam de aba (com volta), Home e End vão às pontas, e o foco acompanha", async () => {
      renderizar();
      await esperar();
      expect(aba("Orquestradores")).toHaveFocus();

      const ordem = ["Orquestradores", "Motores", "Uso", "Conexões", "Celular", "Aparência", "Conta"];
      for (const [indice, rotulo] of ordem.entries()) {
        fireEvent.keyDown(aba(rotulo), { key: "ArrowRight" });
        const proxima = ordem[(indice + 1) % ordem.length] as string;
        expect(aba(proxima)).toHaveAttribute("aria-selected", "true");
        expect(aba(proxima)).toHaveFocus();
      }
      fireEvent.keyDown(aba("Orquestradores"), { key: "ArrowLeft" });
      expect(aba("Conta")).toHaveAttribute("aria-selected", "true");
      fireEvent.keyDown(aba("Conta"), { key: "Home" });
      expect(aba("Orquestradores")).toHaveFocus();
      fireEvent.keyDown(aba("Orquestradores"), { key: "End" });
      expect(aba("Conta")).toHaveFocus();
    });

    it("clicar numa aba mostra só o painel dela", async () => {
      renderizar();
      await esperar();
      fireEvent.click(aba("Uso"));

      expect(screen.getByRole("tabpanel", { name: "Uso" })).toBeInTheDocument();
      expect(screen.queryByRole("tabpanel", { name: "Orquestradores" })).not.toBeInTheDocument();
      expect(screen.getByRole("tabpanel", { name: "Uso" })).toHaveAttribute("aria-labelledby", aba("Uso").id);
    });

    it("cada aba abre no topo, sem a rolagem da aba anterior", async () => {
      renderizar();
      await esperar();
      const corpo = screen.getByRole("tabpanel", { name: "Orquestradores" }).parentElement as HTMLElement;
      corpo.scrollTop = 480;
      expect(corpo.scrollTop).toBe(480);

      fireEvent.click(aba("Uso"));
      expect(corpo.scrollTop).toBe(0);

      corpo.scrollTop = 200;
      fireEvent.click(aba("Orquestradores"));
      expect(corpo.scrollTop).toBe(0);
    });
  });

  describe("fechar e foco", () => {
    it("o foco vai para a aba ao abrir e volta para quem abriu ao fechar", async () => {
      const { reabrir } = renderizar({ aberto: false });
      screen.getByRole("button", { name: "Quem abriu" }).focus();

      reabrir(true);
      await esperar();
      expect(aba("Orquestradores")).toHaveFocus();

      reabrir(false);
      expect(screen.getByRole("button", { name: "Quem abriu" })).toHaveFocus();
    });

    it("Esc e o botão fechar chamam aoFechar", async () => {
      const { aoFechar } = renderizar();
      await esperar();

      fireEvent.keyDown(aba("Orquestradores"), { key: "Escape" });
      expect(aoFechar).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole("button", { name: "Fechar Configurações" }));
      expect(aoFechar).toHaveBeenCalledTimes(2);
    });

    it("Esc dado em outro lugar da tela (um campo de fora) não fecha", async () => {
      const aoFechar = vi.fn();
      render(
        <>
          <input aria-label="Campo de fora" />
          <ConfiguracoesDoApp ajustes={ajustesFalsos()} aberto aoFechar={aoFechar} />
        </>,
      );
      await esperar();

      fireEvent.keyDown(screen.getByRole("textbox", { name: "Campo de fora" }), { key: "Escape" });
      expect(aoFechar).not.toHaveBeenCalled();
    });
  });

  describe("aba Orquestradores", () => {
    const campo = () => screen.getByRole("textbox", { name: "Instruções gerais" });
    const botoesDeAcao = () => screen.getByRole("button", { name: "Salvar", hidden: true }).parentElement;

    it("carrega as instruções com rótulo ⓘ, contador, ditado, sem a dica das variáveis", async () => {
      renderizar();
      await esperar();

      expect(campo()).toHaveValue("Responda curto.");
      expect(screen.getByRole("button", { name: "O que é Instruções gerais" })).toBeInTheDocument();
      expect(screen.getByText("15 / 4.000")).toBeInTheDocument();
      expect(campo()).not.toHaveAccessibleDescription();
      expect(screen.queryByText(/Use \{\{pasta\}\} e \{\{nome\}\}/)).not.toBeInTheDocument();
      expect(screen.queryByText(/sem copiar/)).not.toBeInTheDocument();
    });

    it("Descartar e Salvar só aparecem com mudança, e Descartar volta ao texto salvo", async () => {
      renderizar();
      await esperar();
      // Sem mudança, os botões ficam no lugar (o layout não se mexe), só invisíveis.
      expect(botoesDeAcao()).toHaveAttribute("data-oculto");

      fireEvent.change(campo(), { target: { value: "Outra coisa." } });
      expect(botoesDeAcao()).not.toHaveAttribute("data-oculto");
      expect(screen.getByRole("button", { name: "Salvar" })).toBeEnabled();
      fireEvent.click(screen.getByRole("button", { name: "Descartar" }));

      expect(campo()).toHaveValue("Responda curto.");
      expect(botoesDeAcao()).toHaveAttribute("data-oculto");
    });

    it("Salvar grava só as instruções, avisa a página, mostra a confirmação e mantém o painel aberto", async () => {
      const alterar = vi
        .spyOn(api, "alterarPreferencias")
        .mockResolvedValue(preferencias({ instrucoesPadrao: "Use pt-BR." }));
      const { aoFechar, aoSalvarInstrucoes } = renderizar();
      await esperar();

      fireEvent.change(campo(), { target: { value: "Use pt-BR." } });
      fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
      await esperar();

      expect(alterar).toHaveBeenCalledWith({ instrucoesPadrao: "Use pt-BR." });
      expect(aoSalvarInstrucoes).toHaveBeenCalledTimes(1);
      expect(aoFechar).not.toHaveBeenCalled();
      expect(screen.getByText("Alterações salvas.")).toBeInTheDocument();
      expect(botoesDeAcao()).toHaveAttribute("data-oculto");
    });

    it("mostra o erro do servidor e mantém a edição", async () => {
      vi.spyOn(api, "alterarPreferencias").mockRejectedValue(new Error("O servidor não respondeu."));
      const { aoSalvarInstrucoes } = renderizar();
      await esperar();

      fireEvent.change(campo(), { target: { value: "x" } });
      fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
      await esperar();

      expect(screen.getByText("O servidor não respondeu.")).toBeInTheDocument();
      expect(campo()).toHaveValue("x");
      expect(aoSalvarInstrucoes).not.toHaveBeenCalled();
    });

    it("o texto em edição sobrevive à troca de aba", async () => {
      renderizar();
      await esperar();
      fireEvent.change(campo(), { target: { value: "Rascunho." } });

      fireEvent.click(aba("Aparência"));
      expect(screen.queryByRole("textbox", { name: "Instruções gerais" })).not.toBeInTheDocument();
      fireEvent.click(aba("Orquestradores"));

      expect(campo()).toHaveValue("Rascunho.");
      expect(screen.getByRole("button", { name: "Salvar" })).toBeEnabled();
    });

    it("perfis de instruções: lista os salvos, exige nome e texto e salva junto", async () => {
      vi.mocked(api.lerPreferencias).mockResolvedValue(
        preferencias({ perfisDeInstrucoes: [{ nome: "Backend", texto: "Use Jest." }] }),
      );
      const alterar = vi.spyOn(api, "alterarPreferencias").mockResolvedValue(
        preferencias({
          perfisDeInstrucoes: [
            { nome: "Backend", texto: "Use Jest." },
            { nome: "Docs", texto: "Escreva curto." },
          ],
        }),
      );
      renderizar();
      await esperar();
      expect(screen.getByRole("textbox", { name: "Nome do perfil" })).toHaveValue("Backend");
      expect(screen.getByText("1 / 20")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "+ Novo perfil" }));
      const nomes = screen.getAllByRole("textbox", { name: "Nome do perfil" });
      expect(nomes[1]).toHaveFocus();
      expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
      expect(screen.getByText(/Para salvar, dê um nome\./)).toBeInTheDocument();

      fireEvent.change(nomes[1] as HTMLElement, { target: { value: "Docs" } });
      fireEvent.change(screen.getAllByRole("textbox", { name: "Texto do perfil" })[1] as HTMLElement, {
        target: { value: "Escreva curto." },
      });
      fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
      await esperar();

      expect(alterar).toHaveBeenCalledWith({
        perfisDeInstrucoes: [
          { nome: "Backend", texto: "Use Jest." },
          { nome: "Docs", texto: "Escreva curto." },
        ],
      });
    });

    it("não oferece modelo nem permissão padrão (não existem como configuração global)", async () => {
      renderizar();
      await esperar();
      expect(screen.queryByText(/Modelo de IA padrão/)).not.toBeInTheDocument();
      expect(screen.queryByText(/Permissão padrão/)).not.toBeInTheDocument();
    });
  });

  describe("aba Orquestradores, Funcionamento", () => {
    it("mostra a Autorrecuperação do servidor, que grava na hora, e o botão dos Ajustes", async () => {
      const alterar = vi
        .spyOn(api, "alterarPreferencias")
        .mockImplementation(async (alteracao) => preferencias({ autorrecuperacao: alteracao.autorrecuperacao }));
      const { ajustes } = renderizar({ abaInicial: "orquestradores" });
      await esperar();

      const chave = screen.getByRole("switch", { name: "Autorrecuperação" });
      expect(chave).toHaveAttribute("aria-checked", "true");
      expect(chave).toHaveAccessibleDescription(/^Retoma sozinho quando o Claude trava\./);

      fireEvent.click(chave);
      await esperar();
      expect(alterar).toHaveBeenCalledWith({ autorrecuperacao: false });
      expect(chave).toHaveAttribute("aria-checked", "false");

      fireEvent.click(screen.getByRole("button", { name: "Alterar a pasta dos projetos e o Claude Code" }));
      expect(ajustes.abrir).toHaveBeenCalledTimes(1);
    });

    it("sem os Ajustes (navegador puro), não há o botão da pasta", async () => {
      renderizar({ abaInicial: "orquestradores", ajustes: ajustesFalsos(false) });
      await esperar();
      expect(screen.queryByRole("button", { name: "Alterar a pasta dos projetos e o Claude Code" })).not.toBeInTheDocument();
    });
  });

  describe("aba Uso", () => {
    it("sem leitura de memória, mostra o status que a ilha passa; sem processos nem ajustes", async () => {
      renderizar({ abaInicial: "uso" });
      await esperar();
      const painel = screen.getByRole("tabpanel", { name: "Uso" });
      expect(within(painel).getByTestId("status-do-sistema")).toHaveTextContent("Memória tranquila");
      expect(within(painel).queryByRole("switch")).not.toBeInTheDocument();
    });

    it("com a leitura de memória, mostra o cartão no lugar do status antigo", async () => {
      renderizar({
        abaInicial: "uso",
        memoria: {
          totalBytes: 16 * 1024 ** 3,
          livreBytes: 6 * 1024 ** 3,
          servidorBytes: 0.2 * 1024 ** 3,
          agentesBytes: 1.4 * 1024 ** 3,
          porOrquestrador: {},
          lidaEm: "2026-11-10T12:00:00Z",
        },
      });
      await esperar();
      expect(screen.getByTestId("cartao-de-memoria")).toBeInTheDocument();
      expect(screen.queryByTestId("status-do-sistema")).not.toBeInTheDocument();
    });

    it("a cota do Claude fica no topo da aba Uso; sem cota, a mensagem curta", async () => {
      const cota: JanelaDaCota[] = [{ nome: "5 horas", utilizacao: 0.42, renovaEm: null, situacao: "allowed" }];
      const { reabrir } = renderizar({ abaInicial: "uso", cota });
      await esperar();
      expect(screen.getByRole("meter", { name: "Cota da sessão" })).toHaveAttribute("aria-valuenow", "42");
      reabrir(false);
    });

    it("sem cota: mensagem curta", async () => {
      renderizar({ abaInicial: "uso" });
      await esperar();
      expect(screen.getByText(/Uso indisponível/)).toBeInTheDocument();
    });
  });

  describe("aba Conta", () => {
    it("fica com a licença e a Versão; a cota não está mais aqui", async () => {
      const cota: JanelaDaCota[] = [{ nome: "5 horas", utilizacao: 0.42, renovaEm: null, situacao: "allowed" }];
      renderizar({ abaInicial: "conta", cota });
      await esperar();
      const painel = screen.getByRole("tabpanel", { name: "Conta" });
      expect(within(painel).getAllByRole("heading", { level: 3 }).map((titulo) => titulo.textContent)).toEqual([
        "Licença",
        "Versão",
      ]);
      expect(within(painel).queryByRole("meter")).not.toBeInTheDocument();
    });
  });

  describe("aba Conta, seção Versão", () => {
    function estado(alteracoes: Partial<EstadoDaAtualizacao> = {}): EstadoDaAtualizacao {
      return {
        situacao: "em-dia",
        versaoAtual: "0.3.0",
        versaoNova: null,
        progresso: null,
        mensagemDeErro: null,
        etapa: null,
        orquestradoresTrabalhando: null,
        ...alteracoes,
      };
    }

    function instalarPonte(inicial: EstadoDaAtualizacao) {
      const atualizacao = {
        obter: vi.fn(async () => inicial),
        verificar: vi.fn(async () => inicial),
        instalarAgora: vi.fn(async () => undefined),
        aoMudar: vi.fn(() => () => undefined),
      };
      janelaComPonte.electron = { desktop: true, atualizacao };
      return atualizacao;
    }

    it("sem a ponte (navegador), explica que só vale no app instalado, logo abaixo da conta", async () => {
      renderizar({ abaInicial: "conta" });
      await esperar();
      const painel = screen.getByRole("tabpanel", { name: "Conta" });
      expect(within(painel).getByRole("heading", { name: "Versão" })).toBeInTheDocument();
      expect(within(painel).getByText("Atualizações automáticas")).toBeInTheDocument();
      expect(within(painel).getByText("Só no app instalado.")).toBeInTheDocument();
    });

    it("em dia: mostra a versão e deixa procurar agora", async () => {
      const ponte = instalarPonte(estado());
      renderizar({ abaInicial: "conta" });
      await esperar();

      expect(screen.getByText("Versão 0.3.0")).toBeInTheDocument();
      expect(screen.getByText("Você está na mais recente.")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Procurar agora" }));
      expect(ponte.verificar).toHaveBeenCalledTimes(1);
    });

    it("baixando: mostra o percentual numa barra de progresso", async () => {
      instalarPonte(estado({ situacao: "baixando", versaoNova: "0.3.1", progresso: 40 }));
      renderizar({ abaInicial: "conta" });
      await esperar();

      expect(screen.getByRole("progressbar", { name: "Download da atualização" })).toHaveAttribute("aria-valuenow", "40");
      expect(screen.getByText("Baixando a 0.3.1 (40%).")).toBeInTheDocument();
    });

    it("pronta: reinicia direto sem pedidos, e com pedidos em andamento pede confirmação", async () => {
      const ponte = instalarPonte(estado({ situacao: "pronta", versaoNova: "v0.3.1" }));
      const { reabrir } = renderizar({ abaInicial: "conta" });
      await esperar();
      fireEvent.click(screen.getByRole("button", { name: "Reiniciar agora" }));
      expect(ponte.instalarAgora).toHaveBeenCalledTimes(1);
      reabrir(false);

      ponte.instalarAgora.mockClear();
      renderizar({ abaInicial: "conta", pedidosEmAndamento: 2 });
      await esperar();
      fireEvent.click(screen.getByRole("button", { name: "Reiniciar agora" }));
      expect(ponte.instalarAgora).not.toHaveBeenCalled();
      expect(screen.getByRole("alert")).toHaveTextContent("Há 2 pedidos em andamento; reiniciar agora vai cancelá-los.");
      fireEvent.click(screen.getByRole("button", { name: "Reiniciar mesmo assim" }));
      expect(ponte.instalarAgora).toHaveBeenCalledTimes(1);
    });

    /** A ponte do Mac: `instalarAgora` responde e há esperar e cancelar. */
    function instalarPonteNova(inicial: EstadoDaAtualizacao, resposta = { iniciou: true, orquestradoresTrabalhando: 0 }) {
      const atualizacao = {
        obter: vi.fn(async () => inicial),
        verificar: vi.fn(async () => inicial),
        instalarAgora: vi.fn<(opcoes?: { forcar?: boolean }) => Promise<typeof resposta>>(async () => resposta),
        instalarQuandoLivre: vi.fn(async () => undefined),
        cancelarEspera: vi.fn(async () => undefined),
        aoMudar: vi.fn(() => () => undefined),
      };
      janelaComPonte.electron = { desktop: true, atualizacao };
      return atualizacao;
    }

    it("Mac baixando: a etapa na descrição e a barra indeterminada sem percentual", async () => {
      instalarPonteNova(estado({ situacao: "baixando", versaoNova: "0.3.1", etapa: "Gerando o app" }));
      renderizar({ abaInicial: "conta" });
      await esperar();

      expect(screen.getByText("Preparando a 0.3.1. Gerando o app…")).toBeInTheDocument();
      const barra = screen.getByRole("progressbar", { name: "Preparo da atualização" });
      expect(barra).toHaveClass("medidor-indeterminado");
      expect(barra).not.toHaveAttribute("aria-valuenow");
    });

    it("Mac pronta: o app recusa com orquestradores trabalhando e a aba oferece esperar ou forçar", async () => {
      const ponte = instalarPonteNova(estado({ situacao: "pronta", versaoNova: "0.3.1" }), {
        iniciou: false,
        orquestradoresTrabalhando: 1,
      });
      renderizar({ abaInicial: "conta" });
      await esperar();

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Reiniciar agora" }));
      });
      expect(ponte.instalarAgora).toHaveBeenLastCalledWith();
      expect(screen.getByRole("alert")).toHaveTextContent(
        "1 orquestrador trabalhando. Reiniciar agora interrompe o trabalho dele.",
      );
      expect(screen.queryByRole("button", { name: "Reiniciar agora" })).not.toBeInTheDocument();

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Reiniciar mesmo assim" }));
      });
      expect(ponte.instalarAgora).toHaveBeenLastCalledWith({ forcar: true });
      fireEvent.click(screen.getByRole("button", { name: "Reiniciar quando terminarem" }));
      expect(ponte.instalarQuandoLivre).toHaveBeenCalledTimes(1);
    });

    it("Mac aguardando: a espera na descrição e \"Cancelar espera\"", async () => {
      const ponte = instalarPonteNova(estado({ situacao: "aguardando", versaoNova: "0.3.1", orquestradoresTrabalhando: 3 }));
      renderizar({ abaInicial: "conta" });
      await esperar();

      expect(screen.getByText("A 0.3.1 está pronta. Reinicia quando 3 orquestradores terminarem.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Procurar agora" })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Cancelar espera" }));
      expect(ponte.cancelarEspera).toHaveBeenCalledTimes(1);
    });

    it("erro longo do Mac: a primeira linha na descrição e o log recolhido em \"Ver detalhes\"", async () => {
      const log = "Falha ao gerar o app (código 1)\n> electron-builder --mac\n  ⨯ cannot find module\n  at Object.<anonymous>";
      instalarPonteNova(estado({ situacao: "erro", mensagemDeErro: log }));
      renderizar({ abaInicial: "conta" });
      await esperar();

      expect(screen.getByText("Não deu para procurar: Falha ao gerar o app (código 1)")).toBeInTheDocument();
      const detalhes = screen.getByText("Ver detalhes").closest("details");
      expect(detalhes).not.toHaveAttribute("open");
      expect(detalhes?.querySelector("pre")).toHaveTextContent("cannot find module");
    });
  });

  describe("aba Aparência", () => {
    const posicao = (nome: string) => screen.getByRole("radio", { name: nome });

    it("Posição do chat: Embaixo, Esquerda e Direita mapeiam para chatFixoNaEsquerda e ladoDoChatFixo", async () => {
      renderizar({ abaInicial: "aparencia" });
      await esperar();
      const grupo = screen.getByRole("radiogroup", { name: "Posição do chat" });
      expect(within(grupo).getAllByRole("radio").map((item) => item.textContent)).toEqual(["Embaixo", "Esquerda", "Direita"]);
      expect(posicao("Embaixo")).toHaveAttribute("aria-checked", "true");
      expect(lerLeitor()).toMatchObject({ chatFixoNaEsquerda: false, ladoDoChatFixo: "esquerda" });

      fireEvent.click(posicao("Direita"));
      expect(posicao("Direita")).toHaveAttribute("aria-checked", "true");
      expect(lerLeitor()).toMatchObject({ chatFixoNaEsquerda: true, ladoDoChatFixo: "direita" });
      expect(JSON.parse(localStorage.getItem(CHAVE_DAS_PREFERENCIAS_DA_TELA) ?? "null")).toMatchObject({
        chatFixoNaEsquerda: true,
        ladoDoChatFixo: "direita",
      });

      fireEvent.click(posicao("Esquerda"));
      expect(lerLeitor()).toMatchObject({ chatFixoNaEsquerda: true, ladoDoChatFixo: "esquerda" });

      // Embaixo solta o chat e guarda o último lado.
      fireEvent.click(posicao("Direita"));
      fireEvent.click(posicao("Embaixo"));
      expect(posicao("Embaixo")).toHaveAttribute("aria-checked", "true");
      expect(lerLeitor()).toMatchObject({ chatFixoNaEsquerda: false, ladoDoChatFixo: "direita" });
    });

    it("preferência antiga (chat fixo na direita) abre com a Direita escolhida", async () => {
      localStorage.setItem(
        CHAVE_DAS_PREFERENCIAS_DA_TELA,
        JSON.stringify({ chatFixoNaEsquerda: true, ladoDoChatFixo: "direita" }),
      );
      renderizar({ abaInicial: "aparencia" });
      await esperar();
      expect(posicao("Direita")).toHaveAttribute("aria-checked", "true");
    });

    it("as setas movem e escolhem a posição, com o foco junto", async () => {
      renderizar({ abaInicial: "aparencia" });
      await esperar();
      posicao("Embaixo").focus();

      fireEvent.keyDown(posicao("Embaixo"), { key: "ArrowRight" });
      expect(posicao("Esquerda")).toHaveFocus();
      expect(posicao("Esquerda")).toHaveAttribute("aria-checked", "true");
      expect(posicao("Esquerda")).toHaveAttribute("tabindex", "0");
      expect(posicao("Direita")).toHaveAttribute("tabindex", "-1");
      fireEvent.keyDown(posicao("Esquerda"), { key: "ArrowLeft" });
      fireEvent.keyDown(posicao("Embaixo"), { key: "ArrowLeft" });
      expect(posicao("Direita")).toHaveFocus();
      expect(lerLeitor()).toMatchObject({ chatFixoNaEsquerda: true, ladoDoChatFixo: "direita" });
    });

    it("seções Tela e Avisos, nessa ordem", async () => {
      renderizar({ abaInicial: "aparencia" });
      await esperar();
      const painel = screen.getByRole("tabpanel", { name: "Aparência" });
      expect(within(painel).getAllByRole("heading").map((item) => item.textContent)).toEqual(["Tela", "Avisos"]);
    });

    it("botão Arquivos e manter bixinhos: desligados por padrão, ligar grava e reflete em outro componente", async () => {
      renderizar({ abaInicial: "aparencia" });
      await esperar();
      const visualizador = screen.getByRole("switch", { name: "Botão Arquivos nos terminais" });
      const bixinhos = screen.getByRole("switch", { name: "Manter bixinhos que terminaram" });
      expect(visualizador).toHaveAttribute("aria-checked", "false");
      expect(bixinhos).toHaveAttribute("aria-checked", "false");
      expect(bixinhos).toHaveAccessibleDescription("Desligado, eles saem sozinhos do canvas.");

      fireEvent.click(visualizador);
      fireEvent.click(bixinhos);

      expect(visualizador).toHaveAttribute("aria-checked", "true");
      expect(lerLeitor()).toMatchObject({ visualizadorDeCodigo: true, manterBixinhosAteLimpar: true });
    });

    it("Sons da pergunta, do término e do erro: ligados por padrão; cada um desliga sozinho e grava só no front (localStorage)", async () => {
      renderizar({ abaInicial: "aparencia" });
      await esperar();
      const pergunta = screen.getByRole("switch", { name: "Som de pergunta" });
      const termino = screen.getByRole("switch", { name: "Som de pedido concluído" });
      const erro = screen.getByRole("switch", { name: "Som de falha" });
      for (const som of [pergunta, termino, erro]) {
        expect(som).toHaveAttribute("aria-checked", "true");
      }

      fireEvent.click(termino);

      expect(termino).toHaveAttribute("aria-checked", "false");
      expect(pergunta).toHaveAttribute("aria-checked", "true");
      expect(lerLeitor()).toMatchObject({ somDaPergunta: true, somDoTermino: false, somDoErro: true });

      fireEvent.click(pergunta);
      fireEvent.click(erro);

      expect(lerLeitor()).toMatchObject({ somDaPergunta: false, somDoTermino: false, somDoErro: false });
    });

    it("Ouvir toca cada som, mesmo com ele desligado, sem mudar a preferência", async () => {
      for (const tocar of [tocarSomDaPergunta, tocarSomDoTermino, tocarSomDoErro]) {
        vi.mocked(tocar).mockClear();
      }
      renderizar({ abaInicial: "aparencia" });
      await esperar();
      fireEvent.click(screen.getByRole("switch", { name: "Som de falha" }));

      fireEvent.click(screen.getByRole("button", { name: "Ouvir o som de pergunta" }));
      fireEvent.click(screen.getByRole("button", { name: "Ouvir o som de pedido concluído" }));
      fireEvent.click(screen.getByRole("button", { name: "Ouvir o som de falha" }));

      expect(tocarSomDaPergunta).toHaveBeenCalledTimes(1);
      expect(tocarSomDoTermino).toHaveBeenCalledTimes(1);
      expect(tocarSomDoErro).toHaveBeenCalledTimes(1);
      expect(lerLeitor()).toMatchObject({ somDaPergunta: true, somDoTermino: true, somDoErro: false });
    });

    it("Notificação no computador: ligada por padrão, independente dos sons; desligar grava", async () => {
      renderizar({ abaInicial: "aparencia" });
      await esperar();
      const notificacao = screen.getByRole("switch", { name: "Notificação no computador" });
      expect(notificacao).toHaveAttribute("aria-checked", "true");
      expect(notificacao).toHaveAccessibleDescription(/^Com o app em segundo plano\./);
      expect(screen.getByRole("button", { name: "O que é Notificação no computador" })).toBeInTheDocument();

      fireEvent.click(notificacao);

      expect(notificacao).toHaveAttribute("aria-checked", "false");
      expect(lerLeitor()).toMatchObject({ notificacaoNoComputador: false, somDaPergunta: true, somDoTermino: true });
    });

    it("Controles das janelas: Automático por padrão; escolher grava e reflete", async () => {
      renderizar({ abaInicial: "aparencia" });
      await esperar();
      const grupo = screen.getByRole("radiogroup", { name: "Controles das janelas" });
      expect(within(grupo).getAllByRole("radio").map((item) => item.textContent)).toEqual([
        "Automático",
        "Mac",
        "Windows",
      ]);
      expect(within(grupo).getByRole("radio", { name: "Automático" })).toHaveAttribute("aria-checked", "true");

      fireEvent.click(within(grupo).getByRole("radio", { name: "Windows" }));
      expect(lerLeitor()).toMatchObject({ controlesDasJanelas: "windows" });
      fireEvent.click(within(grupo).getByRole("radio", { name: "Mac" }));
      expect(lerLeitor()).toMatchObject({ controlesDasJanelas: "mac" });
    });

    it("Tema: Escuro por padrão; escolher grava", async () => {
      renderizar({ abaInicial: "aparencia" });
      await esperar();
      const grupo = screen.getByRole("radiogroup", { name: "Tema" });
      expect(within(grupo).getAllByRole("radio").map((item) => item.textContent)).toEqual([
        "Automático",
        "Escuro",
        "Claro",
      ]);
      expect(within(grupo).getByRole("radio", { name: "Escuro" })).toHaveAttribute("aria-checked", "true");

      fireEvent.click(within(grupo).getByRole("radio", { name: "Claro" }));
      expect(lerLeitor()).toMatchObject({ tema: "claro" });
      fireEvent.click(within(grupo).getByRole("radio", { name: "Automático" }));
      expect(lerLeitor()).toMatchObject({ tema: "automatico" });
    });
  });
});
