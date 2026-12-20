import type { FitAddon } from "@xterm/addon-fit";
import type { ITheme, Terminal } from "@xterm/xterm";
import { Handle, type NodeProps, NodeResizer, Position } from "@xyflow/react";
import { memo, useCallback, useEffect, useRef, useState } from "react";

import { api } from "../../shared/api/cliente";
import type { MensagemParaOShell } from "../../shared/api/tipos";
import { useAcoesDoCanvas } from "../../shared/canvas/contexto";
import { TAMANHO_MINIMO_DO_SHELL } from "../../shared/canvas/layout";
import { ALCA_DO_SHELL, type Ancora, type NoShell as TipoDoNo } from "../../shared/canvas/nos";
import { escreverNoPromptDoTerminal } from "../../shared/canvas/promptsDosTerminais";
import { EVENTO_DE_TEMA } from "../../shared/tema";
import {
  enderecoDoWebSocket,
  lerMensagemDoShell,
  LINHAS_PARA_O_ORQUESTRADOR,
  nomeCurtoDaPasta,
  registrarSaidaDoShell,
  textoParaOOrquestrador,
  tirarComandoInicial,
  useAcoesDosShells,
} from "../../shared/canvas/shells";
import { IconeOrquestrador, IconePasta, IconeShell } from "../Icones";
import { BolinhaDeLigacao } from "./BolinhaDeLigacao";
import { ControlesDoNo } from "./ControlesDoNo";
import { JanelaEmTelaCheia } from "./JanelaEmTelaCheia";
import { t } from "../../i18n";

/**
 * Quanto esperar antes de conferir se o terminal ainda existe e religar,
 * depois que a conexão cai: a primeira vez na hora, depois cada vez mais
 * devagar (o último valor se repete enquanto o servidor estiver fora).
 */
const ESPERAS_PARA_RELIGAR_MS = [0, 1_000, 2_000, 5_000] as const;

/** As alças de redimensionar. Memorizadas: o arraste não as re-renderiza a cada quadro. */
const RedimensionadorDoShell = memo(function RedimensionadorDoShell({ visivel }: { visivel: boolean }) {
  return (
    <NodeResizer
      isVisible={visivel}
      minWidth={TAMANHO_MINIMO_DO_SHELL.largura}
      minHeight={TAMANHO_MINIMO_DO_SHELL.altura}
      lineClassName="redimensionador-linha"
      handleClassName="redimensionador-alca"
    />
  );
});

/** Onde chega a linha do Orquestrador de que o shell saiu: o meio de cada lado, como na prévia. */
const ANCORAS_DO_SHELL: readonly { id: Ancora; posicao: Position }[] = [
  { id: "cima", posicao: Position.Top },
  { id: "baixo", posicao: Position.Bottom },
  { id: "esquerda", posicao: Position.Left },
  { id: "direita", posicao: Position.Right },
];

const AncorasDoShell = memo(function AncorasDoShell() {
  return (
    <>
      {ANCORAS_DO_SHELL.map(({ id, posicao }) => (
        <Handle key={id} id={id} type="target" position={posicao} className="ancora" isConnectable={false} />
      ))}
    </>
  );
});

/**
 * O bloco "Terminal": um shell de verdade (o do computador) no canvas, numa
 * pasta escolhida ou na de um Orquestrador. Arrasta pela barra de título e
 * redimensiona pelas bordas quando selecionado; o terminal se ajusta ao
 * tamanho do bloco. Tem os controles das outras janelas: fechar (encerra o
 * shell), minimizar à barra (o shell segue vivo) e tela cheia.
 *
 * Aqui fica só a moldura (o React Flow re-renderiza o nó a cada quadro do
 * arraste); a janela é memorizada, e o terminal não reconecta ao mover.
 */
export const NoShell = memo(function NoShell({ id, data, selected }: NodeProps<TipoDoNo>) {
  const minimizada = data.minimizada === true;
  return (
    <>
      <RedimensionadorDoShell visivel={selected && !minimizada} />
      <AncorasDoShell />
      <BolinhaDeLigacao noId={id} tipoDoNo="shell" />
      <JanelaDoShell
        shellId={data.shellId}
        terminalId={data.terminalId}
        pasta={data.pasta}
        orquestradorId={data.orquestradorId}
        minimizada={minimizada}
      />
    </>
  );
});

type SituacaoDoShell =
  | { tipo: "conectando" }
  | { tipo: "conectado" }
  | { tipo: "reconectando" }
  | { tipo: "encerrado"; codigo: number | null };

const CONECTANDO: SituacaoDoShell = { tipo: "conectando" };

interface ModulosDoXterm {
  Terminal: typeof Terminal;
  FitAddon: typeof FitAddon;
}

let carregamentoDoXterm: Promise<ModulosDoXterm> | null = null;

/**
 * O xterm, o ajuste ao tamanho e o CSS dele chegam só quando o primeiro shell
 * abre: ficam fora do pacote principal. Os seguintes reaproveitam a mesma
 * carga; se ela falhar, o próximo bloco tenta de novo.
 */
function carregarXterm(): Promise<ModulosDoXterm> {
  carregamentoDoXterm ??= import("./xtermDoShell").then(
    ({ Terminal: ClasseDoTerminal, FitAddon: ClasseDoAjuste }) => ({ Terminal: ClasseDoTerminal, FitAddon: ClasseDoAjuste }),
    (erro: unknown) => {
      carregamentoDoXterm = null;
      throw erro;
    },
  );
  return carregamentoDoXterm;
}

/** A fonte mono e as cores do app, lidas das variáveis do tema (com o valor delas como reserva). */
function aparenciaDoApp(): { fonte: string; tema: ITheme } {
  const estilo = getComputedStyle(document.documentElement);
  const ler = (variavel: string, reserva: string): string => estilo.getPropertyValue(variavel).trim() || reserva;
  const fundo = ler("--surface", "#1c1c1a");
  const laranja = ler("--claude-laranja", "#ff7a1a");
  return {
    fonte: ler("--fonte-mono", '"JetBrains Mono", Consolas, "Courier New", monospace'),
    tema: {
      background: fundo,
      foreground: ler("--primary", "#faf9f5"),
      cursor: laranja,
      cursorAccent: fundo,
      selectionBackground: ler("--border-forte", "rgba(106, 155, 204, 0.4)"),
      black: fundo,
      white: ler("--secondary", "#b0aea5"),
      brightBlack: ler("--muted", "#8a877d"),
      red: ler("--claude-vermelho", "#d9534f"),
      green: ler("--claude-verde", "#788c5d"),
      yellow: ler("--ambar", "#e0a030"),
      blue: ler("--claude-azul", "#6a9bcc"),
      brightRed: ler("--claude-vermelho", "#d9534f"),
      brightGreen: ler("--claude-verde", "#788c5d"),
      brightYellow: ler("--ambar", "#e0a030"),
      brightBlue: ler("--claude-azul", "#6a9bcc"),
      brightWhite: ler("--primary", "#faf9f5"),
      magenta: laranja,
      brightMagenta: laranja,
    },
  };
}

/**
 * O quadro onde o xterm se abre. Fica fora do React: o mesmo elemento muda de lugar (o corpo do bloco no
 * canvas ou o da tela cheia) sem desmontar o terminal nem perder a tela. `nowheel`: a roda do mouse rola o
 * terminal, não o canvas; `nodrag`: o mouse seleciona texto.
 */
function criarQuadroDoShell(): HTMLDivElement {
  const quadro = document.createElement("div");
  quadro.className = "quadro-do-shell nodrag nowheel";
  return quadro;
}

/** As linhas do buffer do terminal, com as quebradas pela largura juntadas de volta. */
function linhasDoBuffer(terminal: Terminal): string[] {
  const buffer = terminal.buffer.active;
  const linhas: string[] = [];
  for (let indice = 0; indice < buffer.length; indice++) {
    const linha = buffer.getLine(indice);
    if (linha === undefined) {
      continue;
    }
    const texto = linha.translateToString(true);
    if (linha.isWrapped && linhas.length > 0) {
      linhas.push(`${linhas.pop() ?? ""}${texto}`);
    } else {
      linhas.push(texto);
    }
  }
  return linhas;
}

interface PropsDaJanela {
  shellId: string;
  terminalId: string;
  pasta: string;
  orquestradorId: string | null;
  /** Só a barra no canvas; o xterm continua montado (escondido) e o shell, vivo. */
  minimizada: boolean;
}

const JanelaDoShell = memo(function JanelaDoShell({ shellId, terminalId, pasta, orquestradorId, minimizada }: PropsDaJanela) {
  const acoesDoCanvas = useAcoesDoCanvas();
  const acoes = useAcoesDosShells();
  const [quadro] = useState(criarQuadroDoShell);
  // Põe o quadro no corpo que estiver na tela: o do bloco ou o da tela cheia.
  const encaixarQuadro = useCallback(
    (lugar: HTMLDivElement | null) => {
      lugar?.prepend(quadro);
    },
    [quadro],
  );
  const terminal = useRef<Terminal | null>(null);
  // O ajuste ao tamanho do quadro, de fora do efeito (entrar e sair da tela cheia, restaurar).
  const reajustar = useRef<() => void>(() => undefined);
  const [ampliado, setAmpliado] = useState(false);
  const [situacao, setSituacao] = useState<SituacaoDoShell>(CONECTANDO);
  const [terminalAnterior, setTerminalAnterior] = useState(terminalId);

  // Aberto de novo (outro terminal no servidor, no mesmo bloco): começa conectando.
  if (terminalId !== terminalAnterior) {
    setTerminalAnterior(terminalId);
    setSituacao(CONECTANDO);
  }

  useEffect(() => {
    const elemento = quadro;
    // O xterm chega depois (import sob demanda) e a conexão abre já: até ele
    // montar, o quadro fica vazio no fundo do bloco e a saída espera aqui.
    let xterm: Terminal | null = null;
    let ajuste: FitAddon | null = null;
    let saidaPendente: string[] = [];
    let socket: WebSocket | null = null;
    let encerrado = false;
    let desmontado = false;
    let jaConectou = false;
    let tentativas = 0;
    let relogio: ReturnType<typeof setTimeout> | undefined;
    let quadroPendente: number | undefined;
    let observador: ResizeObserver | null = null;
    const assinaturas: { dispose(): void }[] = [];

    const enviar = (mensagem: MensagemParaOShell): void => {
      if (socket !== null && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(mensagem));
      }
    };

    const ajustar = (): void => {
      try {
        ajuste?.fit();
      } catch {
        // Ainda sem tamanho (o bloco acabou de entrar na página): o próximo ajuste resolve.
      }
    };

    /** O tamanho do terminal vai ao shell; sem o xterm ainda, vai quando ele montar. */
    const enviarTamanho = (): void => {
      if (xterm !== null) {
        ajustar();
        enviar({ tipo: "tamanho", colunas: xterm.cols, linhas: xterm.rows });
      }
    };

    const encerrar = (codigo: number | null): void => {
      encerrado = true;
      setSituacao({ tipo: "encerrado", codigo });
    };

    function conectar(): void {
      const conexao = new WebSocket(enderecoDoWebSocket(api.enderecoDaConexaoDoShell(terminalId), window.location));
      socket = conexao;
      conexao.onopen = () => {
        tentativas = 0;
        // Religando: o servidor reenvia o histórico recente, que já estava na tela.
        if (jaConectou) {
          xterm?.reset();
          saidaPendente = [];
        }
        jaConectou = true;
        setSituacao({ tipo: "conectado" });
        enviarTamanho();
        // Aberto para rodar um comando (o Entrar dos Agentes de IA): digita e dá Enter, só na primeira conexão.
        const comando = tirarComandoInicial(terminalId);
        if (comando !== null) {
          enviar({ tipo: "entrada", dados: `${comando}\r` });
        }
      };
      conexao.onmessage = (evento: MessageEvent) => {
        const mensagem = lerMensagemDoShell(evento.data);
        if (mensagem?.tipo === "saida") {
          if (xterm === null) {
            saidaPendente.push(mensagem.dados);
          } else {
            xterm.write(mensagem.dados);
          }
        } else if (mensagem?.tipo === "fim") {
          encerrar(mensagem.codigo);
        }
      };
      conexao.onclose = () => {
        if (socket !== conexao) {
          return;
        }
        socket = null;
        if (encerrado || desmontado) {
          return;
        }
        setSituacao({ tipo: "reconectando" });
        agendarVerificacao();
      };
    }

    /** A conexão caiu: se o terminal ainda está no servidor, religa; se não, ele encerrou. */
    function agendarVerificacao(): void {
      const espera = ESPERAS_PARA_RELIGAR_MS[Math.min(tentativas, ESPERAS_PARA_RELIGAR_MS.length - 1)] ?? 0;
      tentativas++;
      relogio = setTimeout(() => {
        api
          .listarShells()
          .then((vivos) => {
            if (desmontado || encerrado) {
              return;
            }
            if (vivos.some((vivo) => vivo.id === terminalId)) {
              conectar();
            } else {
              encerrar(null);
            }
          })
          .catch(() => {
            // Servidor fora: tenta de novo, mais devagar.
            if (!desmontado && !encerrado) {
              agendarVerificacao();
            }
          });
      }, espera);
    }

    /** Monta o xterm no quadro, escreve a saída que chegou antes e passa a acompanhar o tamanho do bloco. */
    function montar({ Terminal: ClasseDoTerminal, FitAddon: ClasseDoAjuste }: ModulosDoXterm, quadroDoShell: HTMLElement): void {
      const { fonte, tema } = aparenciaDoApp();
      const novo = new ClasseDoTerminal({
        fontFamily: fonte,
        fontSize: 12,
        lineHeight: 1.15,
        cursorBlink: true,
        scrollback: 5_000,
        theme: tema,
      });
      ajuste = new ClasseDoAjuste();
      novo.loadAddon(ajuste);
      novo.open(quadroDoShell);
      xterm = novo;
      terminal.current = novo;
      // Um Orquestrador ligado a este bloco lê as últimas linhas daqui, na hora do pedido.
      assinaturas.push({ dispose: registrarSaidaDoShell(shellId, () => linhasDoBuffer(novo)) });
      reajustar.current = ajustar;

      // O tema do app mudou (claro, escuro, Automático, modo invisível): o terminal relê as cores.
      const aoMudarOTema = () => {
        novo.options.theme = aparenciaDoApp().tema;
      };
      window.addEventListener(EVENTO_DE_TEMA, aoMudarOTema);
      assinaturas.push({ dispose: () => window.removeEventListener(EVENTO_DE_TEMA, aoMudarOTema) });

      // Uma tecla, um colar: vai para o shell. O tamanho novo (o bloco mudou) também.
      assinaturas.push(
        novo.onData((dados) => enviar({ tipo: "entrada", dados })),
        novo.onResize(({ cols, rows }) => enviar({ tipo: "tamanho", colunas: cols, linhas: rows })),
      );

      // O bloco mudou de tamanho (redimensionar, restaurar, entrar ou sair da tela cheia): o terminal acompanha.
      // No zoom do canvas só a escala muda; a medida em pixels CSS fica igual e não reajusta.
      let tamanhoAjustado = "";
      observador =
        typeof ResizeObserver === "undefined"
          ? null
          : new ResizeObserver((entradas) => {
              const caixa = entradas.at(-1)?.contentRect;
              const tamanho = caixa === undefined ? "" : `${caixa.width}x${caixa.height}`;
              if (tamanho !== "" && tamanho === tamanhoAjustado) {
                return;
              }
              tamanhoAjustado = tamanho;
              if (quadroPendente !== undefined) {
                cancelAnimationFrame(quadroPendente);
              }
              quadroPendente = requestAnimationFrame(() => {
                quadroPendente = undefined;
                ajustar();
              });
            });
      observador?.observe(quadroDoShell);
      // A fonte mono pode chegar depois: com ela, a medida das letras muda.
      void document.fonts?.ready.then(() => {
        if (!desmontado) {
          ajustar();
        }
      });

      ajustar();
      for (const dados of saidaPendente) {
        novo.write(dados);
      }
      saidaPendente = [];
      // A conexão abriu antes do xterm: o tamanho dele só vai agora.
      if (socket?.readyState === WebSocket.OPEN) {
        enviarTamanho();
      }
    }

    conectar();
    carregarXterm()
      .then((modulos) => {
        if (!desmontado) {
          montar(modulos, elemento);
        }
      })
      .catch(() => {
        // Sem o xterm (pacote não carregou): o quadro fica vazio; reabrir o bloco tenta de novo.
      });

    return () => {
      desmontado = true;
      clearTimeout(relogio);
      if (quadroPendente !== undefined) {
        cancelAnimationFrame(quadroPendente);
      }
      observador?.disconnect();
      for (const assinatura of assinaturas) {
        assinatura.dispose();
      }
      const aberta = socket;
      socket = null;
      aberta?.close();
      xterm?.dispose();
      terminal.current = null;
      reajustar.current = () => undefined;
    };
  }, [terminalId, shellId, quadro]);

  // Entrar e sair da tela cheia e restaurar mudam o tamanho do quadro: o terminal se ajusta (o observador
  // também o faria, mas só no quadro seguinte). Na tela cheia, o teclado já vai para o shell.
  useEffect(() => {
    if (minimizada && !ampliado) {
      return undefined;
    }
    const quadroDoAjuste = requestAnimationFrame(() => {
      reajustar.current();
      if (ampliado) {
        terminal.current?.focus();
      }
    });
    return () => cancelAnimationFrame(quadroDoAjuste);
  }, [ampliado, minimizada]);

  /**
   * Leva ao prompt do Orquestrador ligado a seleção do terminal (ou, sem ela,
   * as últimas linhas), num bloco de código. Só escreve: quem envia é o
   * usuário. Com o terminal do Orquestrador fechado, ele abre com o texto.
   */
  const enviarAoOrquestrador = useCallback(() => {
    const xterm = terminal.current;
    if (xterm === null || orquestradorId === null) {
      return;
    }
    const texto = textoParaOOrquestrador(xterm.hasSelection() ? xterm.getSelection() : "", linhasDoBuffer(xterm));
    if (texto === null) {
      return;
    }
    if (!escreverNoPromptDoTerminal(orquestradorId, texto)) {
      acoesDoCanvas.abrirTerminal(orquestradorId);
    }
  }, [acoesDoCanvas, orquestradorId]);

  const encerrado = situacao.tipo === "encerrado";
  const nomeDaPasta = nomeCurtoDaPasta(pasta);

  /** O minimizar da barra; em tela cheia, sai dela antes de minimizar, como o terminal do orquestrador. */
  function minimizarOuRestaurar(): void {
    setAmpliado(false);
    acoes.minimizarOuRestaurarShell(shellId);
  }
  const sairDaTelaCheia = useCallback(() => setAmpliado(false), []);

  const controlesDaJanela = {
    objeto: t("canvasNos.objeto.terminal"),
    aoFechar: () => acoes.fecharShell(shellId),
    dicaDoFechar: t("canvasNos.shell.fecharDica"),
    aoMinimizar: minimizarOuRestaurar,
    minimizada,
    aoAmpliar: () => setAmpliado(!ampliado),
    ampliada: ampliado,
  };

  const situacaoNaBarra = (
    <>
      {situacao.tipo === "conectando" && <span className="mono shrink-0 text-muted">{t("canvasNos.shell.conectando")}</span>}
      {situacao.tipo === "reconectando" && <span className="mono shrink-0 text-error">{t("canvasNos.shell.reconectando")}</span>}
      {encerrado && <span className="chip shrink-0">{t("canvasNos.shell.encerrado")}</span>}
    </>
  );
  const botaoDeEnviar =
    orquestradorId !== null ? (
      <button
        type="button"
        className="botao-icone nodrag"
        title={t("canvasNos.shell.enviarTitle", { linhas: LINHAS_PARA_O_ORQUESTRADOR })}
        aria-label={t("canvasNos.shell.enviarAria")}
        onClick={enviarAoOrquestrador}
      >
        <IconeOrquestrador tamanho={15} />
      </button>
    ) : null;
  const avisoDeEncerrado = encerrado && (
    <div className="aviso-do-shell nodrag" role="status">
      <span className="mono">
        {situacao.codigo === null ? t("canvasNos.shell.encerrou") : t("canvasNos.shell.encerrouCodigo", { codigo: situacao.codigo })}
      </span>
      <button type="button" className="btn btn-sm btn-outline" onClick={() => acoes.reabrirShell(shellId)}>
        {t("canvasNos.shell.abrirDeNovo")}
      </button>
    </div>
  );

  return (
    <div className={`janela-shell ${minimizada ? "janela-shell-minimizada" : ""}`}>
      <div className={`barra-do-shell ${ALCA_DO_SHELL}`}>
        <ControlesDoNo lado="inicio" {...controlesDaJanela} />
        <IconeShell className="shrink-0 text-success" />
        <strong className="font-titulo text-[12.5px] font-semibold">{t("canvasNos.shell.terminal")}</strong>
        <span className="flex min-w-0 items-center gap-1 mono text-muted" title={pasta}>
          <IconePasta className="shrink-0" />
          <span className="truncate">{nomeDaPasta}</span>
        </span>
        <span className="flex-1" />
        {situacaoNaBarra}
        {botaoDeEnviar}
        <ControlesDoNo lado="fim" {...controlesDaJanela} />
      </div>
      {/* Minimizado, o corpo só fica escondido: o xterm e a conexão seguem, e restaurar mostra a tela inteira. */}
      {ampliado ? (
        <div key="em-tela-cheia" className="corpo-do-shell" hidden={minimizada}>
          <p className="grid h-full place-items-center mono text-muted">{t("canvasNos.shell.telaCheia")}</p>
        </div>
      ) : (
        <div key="quadro" ref={encaixarQuadro} className="corpo-do-shell" hidden={minimizada}>
          {avisoDeEncerrado}
        </div>
      )}
      {ampliado && (
        <JanelaEmTelaCheia
          titulo={t("canvasNos.shell.tituloTelaCheia", { pasta: nomeDaPasta })}
          icone={<IconeShell className="shrink-0 text-success" />}
          selo={situacaoNaBarra}
          acoes={botaoDeEnviar}
          escDoConteudo=".quadro-do-shell"
          aoFechar={sairDaTelaCheia}
        >
          {/* O mesmo quadro do xterm vem para cá (`encaixarQuadro`): o shell não reconecta nem perde a tela. */}
          <div ref={encaixarQuadro} className="corpo-do-shell">
            {avisoDeEncerrado}
          </div>
        </JanelaEmTelaCheia>
      )}
    </div>
  );
});
