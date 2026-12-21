import {
  type ClipboardEvent,
  type CSSProperties,
  Fragment,
  type KeyboardEvent,
  memo,
  type PointerEvent as EventoDePonteiro,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import {
  type AnexoPendente,
  anexosParaEnvio,
  arquivosColados,
  categoriaDoArquivo,
  ehAnexoDeImagem,
  ehCapturaDeTela,
  imagemDaCaptura,
  lerAnexo,
  liberarAnexos,
  MAXIMO_DE_ANEXOS,
  MAXIMO_DE_IMAGENS,
  problemaDoAnexo,
  TEXTO_PADRAO_DOS_ANEXOS,
  TIPOS_ACEITOS_NO_SELETOR,
} from "../../shared/anexos";
import { t } from "../../i18n";
import { ehAcaoDePausaDoOrquestrador } from "../../shared/api/acaoDePausa";
import { type AnexoParaEnvio, api, mensagemDeErro } from "../../shared/api/cliente";
import type {
  AnexoDaMensagemDoChat,
  AtividadeDaResposta,
  OrigemDaPergunta,
  PreferenciasDoChat,
  ResumoDoOrquestrador,
} from "../../shared/api/tipos";
import { useRotuloDoMotor } from "../../shared/catalogoDosMotores";
import type { ComandoDoPrompt } from "../../shared/api/tipos";
import {
  acharComando,
  aceitaArgumento,
  ATALHO_DE_TEXTO,
  dicaDoComando,
  filtrarComandos,
  idDoItemDeComando,
  lerComandoDigitado,
  nomeSendoDigitado,
  pedeArgumento,
  textoCompletado,
  type ComandoDigitado,
} from "../../shared/comandosDoPrompt";
import { useComandosDoChatRapido } from "../../shared/hooks/useComandosDoPrompt";
import { LinhaDeDica } from "../canvas/LinhaDeDica";
import { MenuDeComandos } from "../canvas/MenuDeComandos";
import "../../theme/comandos-de-barra.css";
import { juntarDitado } from "../../shared/ditado/texto";
import { perguntaDaMensagemDaEscuta } from "../../shared/escuta/mensagemDaEscuta";
import { montarPedidoDeResposta } from "../../shared/escuta/pedidoDeResposta";
import { useEscuta } from "../../shared/escuta/useEscuta";
import {
  type EstadoDoChatNaTela,
  type MensagemDoChatNaTela,
  pedidoDeAutorizacaoAtual,
  respostaPausada,
  textoParaMostrar,
  ultimoModeloUsado,
} from "../../shared/estado/aplicarEventoDoChat";
import { EVENTO_PARA_FOCAR_O_CHAT } from "../../shared/focarChat";
import { formatarBytes, formatarDuracao } from "../../shared/formatacao";
import {
  type AreaVisivel,
  type GeometriaDoChat,
  limitarGeometriaDoChat,
  moverGeometriaDoChat,
  PASSO_DE_MOVER_O_CHAT,
} from "../../shared/geometriaDoChat";
import { useHistoricoDoPrompt } from "../../shared/hooks/useHistoricoDoPrompt";
import { useMelhorarPrompt } from "../../shared/hooks/useMelhorarPrompt";
import { useModoInvisivel } from "../../shared/hooks/useModoInvisivel";
import { useMotoresDoChat } from "../../shared/hooks/useMotoresDoChat";
import { usePausaLonga } from "../../shared/hooks/usePausaLonga";
import {
  ALTURA_DA_CONVERSA_DO_CHAT,
  LARGURA_DO_CHAT_FIXO,
  type LadoDoChatFixo,
  limitarAlturaDaConversaDoChat,
  limitarLarguraDoChatFixo,
  limitarOpacidadeDoChat,
  OPACIDADE_DO_CHAT,
  usePreferenciasDaTela,
} from "../../shared/hooks/usePreferenciasDaTela";
import type { CapturaDeTela } from "../../shared/ponteDoDesktop";
import { BotaoDeDitado } from "../BotaoDeDitado";
import { ChipDeAnexo } from "../ChipDeAnexo";
import { IconeContinuar, IconeEnter, IconeFechar, IconePausar } from "../Icones";
import { AvisoDaMelhoria, BotaoDeMelhorar } from "../MelhoriaDoPrompt";
import { TextoFormatado } from "../TextoFormatado";
import { AvisoDeLoginExpirado } from "../AvisoDeLoginExpirado";
// Escuta/transcrição desativada temporariamente: AvisoDaEscuta, IndicadorDaEscuta e PainelDaTranscricao
// deixaram de ser importados (os componentes continuam existindo, só não são mais usados aqui).
import { CartaoDeAcao, type PropsDasAcoesDoChat } from "./CartaoDeAcao";
import { CartaoDeAutorizacao, PERGUNTA_APOS_AUTORIZAR } from "./CartaoDeAutorizacao";
import { CartaoDePausaDoOrquestrador } from "./CartaoDePausaDoOrquestrador";
import { CartaoDePergunta } from "./CartaoDePergunta";
import { CartaoDeRotina } from "./CartaoDeRotina";
import { CartaoDeSubagente } from "./CartaoDeSubagente";
import { HoraDaMensagem } from "./HoraDaMensagem";
import { MenuDeMaisAcoes, type ItemDoMenuDeMaisAcoes } from "./MenuDeMaisAcoes";
import { SeletorDeModelo } from "./SeletorDeModelo";
import "../../theme/chat-lateral.css";
import "../../theme/controles-de-janela.css";

/** Um blur até este tempo depois de pedir o foco é da troca de foco da janela, não de o usuário sair do chat. */
const TOLERANCIA_DO_BLUR_APOS_FOCAR_MS = 400;
/** Altura máxima do campo (px). */
const ALTURA_MAXIMA_DO_CAMPO = 140;

/** Antes da lista do servidor (ou se ela falhar), o chat ainda conhece o /clear. */
const COMANDOS_LOCAIS_DO_CHAT: readonly ComandoDoPrompt[] = [
  { nome: "clear", descricao: t("chatETelas.comandosDeBarra.chatDescClear"), grupo: "app", acao: "app", disponivel: true },
];
/** A altura (px) que o chat móvel assume ao ser movido pela primeira vez, sem conversa à vista. */
const ALTURA_PADRAO_DO_CHAT_MOVEL = 420;
/** Quanto a seta do teclado muda a altura da conversa (px). */
const PASSO_DA_ALTURA_DA_CONVERSA = 24;
/** A conversa do chat flutuante não passa desta fração da altura da janela. */
const FRACAO_MAXIMA_DA_CONVERSA = 0.85;
/** Sem preferência, a conversa vai até esta fração da altura da janela (o 36vh de sempre). */
const FRACAO_PADRAO_DA_CONVERSA = 0.36;
/** Quanto das conversas Ctrl+Alt+PageUp/PageDown rolam (fração da altura visível). */
const FRACAO_DA_ROLAGEM = 0.8;
/** Para as mensagens sem ações: a mesma lista sempre, para a memorização delas valer. */
const SEM_ORQUESTRADORES: readonly ResumoDoOrquestrador[] = [];
/** Distância do fim (px) em que a conversa ainda acompanha o texto que chega. */
const MARGEM_DE_ACOMPANHAMENTO = 80;
/** Quantas mensagens o chat desenha de uma vez; "Mostrar anteriores" revela mais esse tanto. */
const MENSAGENS_POR_PAGINA = 100;

interface Props extends PropsDasAcoesDoChat {
  chat: EstadoDoChatNaTela;
  /** Servidor fora do ar: dá para escrever, mas não para enviar. */
  desconectado: boolean;
  /** Erro ao carregar o chat (o hook segue tentando sozinho). */
  erroAoCarregar: string | null;
  aoMudarPreferencias: (preferencias: PreferenciasDoChat) => void;
  /**
   * Fixo (a preferência da tela): uma coluna da altura toda ao lado do canvas,
   * com a conversa sempre à vista e o campo embaixo. Padrão: flutuante no pé do canvas.
   */
  fixo?: boolean;
  /** De que lado do canvas fica a coluna fixa (a alça vai na borda virada para o canvas). Padrão: esquerda. */
  lado?: LadoDoChatFixo;
  /**
   * Fixa o chat ao lado do canvas (true) ou o solta de volta no pé dele (false).
   * `ocultar` (só ao soltar) pede o chat já oculto embaixo: é o "ocultar" da coluna.
   * Sem ela, não há botão de fixar, soltar nem ocultar na coluna.
   */
  aoAlternarFixo?: (fixo: boolean, ocultar?: boolean) => void;
  /**
   * Flutuante: monta com a conversa já oculta (só o "mostrar conversa"). O chat é
   * remontado ao trocar de modo, então o canvas leva por aqui o "ocultar" da coluna.
   */
  comecaOculto?: boolean;
  /** Fixo: a largura da coluna (px). Padrão: 360. */
  largura?: number;
  /** Fixo: grava a largura nova (ao soltar a alça, pelo teclado ou nos dois cliques). Sem ela, não há alça. */
  aoMudarLargura?: (largura: number) => void;
}

/** O mínimo (px) que a área do canvas guarda ao lado do chat fixo. */
const LARGURA_MINIMA_DO_CANVAS = 360;
/** Quanto cada seta do teclado muda a largura do chat fixo (px). */
const PASSO_DA_LARGURA = 16;
/** No corpo, enquanto a alça é arrastada: sem seleção de texto e com o cursor de redimensionar em toda a tela. */
const CLASSE_DO_ARRASTE = "redimensionando-chat-lateral";

/**
 * A maior largura possível agora: até 640 px e sem deixar o canvas (o resto
 * da linha) com menos de 360 px. Sem medida (a linha ainda sem tamanho), só os 640.
 */
function larguraMaximaAgora(coluna: HTMLElement | null): number {
  const linha = coluna?.parentElement?.getBoundingClientRect().width ?? 0;
  const disponivel = linha > 0 ? linha : window.innerWidth;
  return Math.max(LARGURA_DO_CHAT_FIXO.minima, Math.min(LARGURA_DO_CHAT_FIXO.maxima, disponivel - LARGURA_MINIMA_DO_CANVAS));
}

/** Entre a mínima e a maior possível agora. */
function limitarAgora(largura: number, coluna: HTMLElement | null): number {
  return Math.min(limitarLarguraDoChatFixo(largura), larguraMaximaAgora(coluna));
}

interface PropsDaAlca {
  largura: number;
  aoMudar: (largura: number) => void;
  /** O lado da coluna: à direita, a alça fica na borda esquerda e o arraste se inverte. */
  lado: LadoDoChatFixo;
}

/**
 * A alça da borda do chat fixo virada para o canvas (a direita da coluna da
 * esquerda, a esquerda da coluna da direita): arrastar muda a largura ao vivo
 * (só no estilo da coluna, sem re-renderizar a conversa) e grava ao soltar; as
 * setas levam a borda 16 px para o lado delas, Home/End vão ao mínimo/máximo e
 * dois cliques voltam aos 360.
 */
function AlcaDaLargura({ largura, aoMudar, lado }: PropsDaAlca) {
  // À direita, levar a borda para a esquerda alarga a coluna.
  const sentido = lado === "direita" ? -1 : 1;
  // Durante o arraste: a largura ao vivo (para o aria-valuenow); nula, a gravada.
  const [aoVivo, setAoVivo] = useState<number | null>(null);
  const arraste = useRef<{ ponteiro: number; inicioX: number; inicio: number; atual: number; coluna: HTMLElement } | null>(
    null,
  );

  // Desmontar no meio do arraste (soltar o chat, por exemplo) não deixa a tela travada sem seleção.
  useEffect(() => () => document.body.classList.remove(CLASSE_DO_ARRASTE), []);

  function terminar(gravar: boolean): void {
    const atual = arraste.current;
    if (atual === null) {
      return;
    }
    arraste.current = null;
    setAoVivo(null);
    document.body.classList.remove(CLASSE_DO_ARRASTE);
    // Um clique sem mover (o começo dos dois cliques) não grava nada.
    const final = gravar && atual.atual !== atual.inicio ? atual.atual : largura;
    // A coluna fica com a final já agora; o React a confirma ao receber a largura gravada.
    atual.coluna.style.width = `${final}px`;
    if (final !== largura) {
      aoMudar(final);
    }
  }

  function aoApertar(evento: EventoDePonteiro<HTMLDivElement>): void {
    const coluna = evento.currentTarget.parentElement;
    if (evento.button !== 0 || coluna === null) {
      return;
    }
    // Sem seleção de texto nem o canvas entendendo como arrastar o fundo.
    evento.preventDefault();
    evento.stopPropagation();
    if (typeof evento.currentTarget.setPointerCapture === "function") {
      evento.currentTarget.setPointerCapture(evento.pointerId);
    }
    const medida = coluna.getBoundingClientRect().width;
    const inicio = medida > 0 ? Math.round(medida) : largura;
    arraste.current = { ponteiro: evento.pointerId, inicioX: evento.clientX, inicio, atual: inicio, coluna };
    document.body.classList.add(CLASSE_DO_ARRASTE);
  }

  function aoMover(evento: EventoDePonteiro<HTMLDivElement>): void {
    const atual = arraste.current;
    if (atual === null || atual.ponteiro !== evento.pointerId) {
      return;
    }
    evento.stopPropagation();
    const nova = limitarAgora(atual.inicio + sentido * (evento.clientX - atual.inicioX), atual.coluna);
    if (nova !== atual.atual) {
      atual.atual = nova;
      atual.coluna.style.width = `${nova}px`;
      setAoVivo(nova);
    }
  }

  function aoTeclar(evento: KeyboardEvent<HTMLDivElement>): void {
    const coluna = evento.currentTarget.parentElement;
    const destinos: Readonly<Record<string, number>> = {
      ArrowLeft: largura - sentido * PASSO_DA_LARGURA,
      ArrowRight: largura + sentido * PASSO_DA_LARGURA,
      Home: LARGURA_DO_CHAT_FIXO.minima,
      End: LARGURA_DO_CHAT_FIXO.maxima,
    };
    const destino = destinos[evento.key];
    if (destino === undefined) {
      return;
    }
    evento.preventDefault();
    evento.stopPropagation();
    const nova = limitarAgora(destino, coluna);
    if (nova !== largura) {
      aoMudar(nova);
    }
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t("chatETelas.chat.largura")}
      aria-valuenow={aoVivo ?? largura}
      aria-valuemin={LARGURA_DO_CHAT_FIXO.minima}
      aria-valuemax={LARGURA_DO_CHAT_FIXO.maxima}
      tabIndex={0}
      title={t("chatETelas.chat.larguraTitulo")}
      className={`alca-do-chat-lateral alca-do-chat-lateral-${lado} nodrag nopan nowheel ${aoVivo === null ? "" : "alca-arrastando"}`}
      onPointerDown={aoApertar}
      onPointerMove={aoMover}
      onPointerUp={() => terminar(true)}
      onPointerCancel={() => terminar(false)}
      onLostPointerCapture={() => terminar(true)}
      onKeyDown={aoTeclar}
      onDoubleClick={() => {
        if (largura !== LARGURA_DO_CHAT_FIXO.padrao) {
          aoMudar(LARGURA_DO_CHAT_FIXO.padrao);
        }
      }}
    />
  );
}

/** Os ícones dos controles do chat: traço fino, do tamanho dos botões das janelas do canvas. */
const PROPS_DO_ICONE_DO_CHAT = {
  width: 14,
  height: 14,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

/** Os ícones da barra do chat: traço de 1,8, como os das ilhas do canvas (o tamanho muda de um para outro). */
function IconeDaBarra({ tamanho = 18, children }: { tamanho?: number; children: ReactNode }) {
  return (
    <svg
      width={tamanho}
      height={tamanho}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** Anexar arquivos (imagens e documentos): um "+". */
function IconeAnexar() {
  return (
    <IconeDaBarra>
      <path d="M12 5v14M5 12h14" />
    </IconeDaBarra>
  );
}

/** Modo invisível: o olho; ligado, o olho cortado. */
function IconeOlho({ cortado }: { cortado: boolean }) {
  return (
    <IconeDaBarra>
      {cortado ? (
        <>
          <path d="M10.6 5.7c.45-.1.93-.2 1.4-.2 6 0 9.5 6.5 9.5 6.5s-.9 1.7-2.5 3.4M6.6 7.1C3.9 8.9 2.5 12 2.5 12s3.5 6.5 9.5 6.5c1.6 0 3-.4 4.2-1" />
          <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
          <path d="m4 4 16 16" />
        </>
      ) : (
        <>
          <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
          <circle cx="12" cy="12" r="3" />
        </>
      )}
    </IconeDaBarra>
  );
}

// Escuta/transcrição desativada temporariamente: IconeFones e IconeTranscricao (usados só nos
// botões removidos "Escuta do áudio" e "Transcrição") deixaram de ser definidos aqui.

/** Alterações autorizadas: um escudo com o visto. */
function IconeEscudo() {
  return (
    <IconeDaBarra tamanho={16}>
      <path d="M12 3.5 5 6v5.5c0 4.2 2.9 7.6 7 9 4.1-1.4 7-4.8 7-9V6l-7-2.5Z" />
      <path d="m9 12 2.2 2.2L15.5 10" />
    </IconeDaBarra>
  );
}

/** Soltar embaixo: o chat volta a flutuar no pé do canvas (a janela com a barra embaixo). */
function IconeSoltar() {
  return (
    <svg {...PROPS_DO_ICONE_DO_CHAT}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M3.5 14h17" />
    </svg>
  );
}

/** Limpar conversa: uma vassoura. */
function IconeLimpar() {
  return (
    <svg {...PROPS_DO_ICONE_DO_CHAT}>
      <path d="M18.5 3.5 13 10.5" />
      <path d="M9.5 10.5h6l2 3.5-.8 6H8.3L7.5 14Z" />
      <path d="M10.5 16.5v3M13.5 16.5v3" />
    </svg>
  );
}

/** Mover para o outro lado: duas setas em sentidos opostos. */
function IconeMover() {
  return (
    <svg {...PROPS_DO_ICONE_DO_CHAT}>
      <path d="M5 8h13l-3-3M19 16H6l3 3" />
    </svg>
  );
}

/** Ocultar o chat: o traço do minimizar das janelas. */
function IconeOcultar() {
  return (
    <svg {...PROPS_DO_ICONE_DO_CHAT}>
      <path d="M5 12h14" />
    </svg>
  );
}

/** Seis pontinhos na horizontal: a alça de mover o chat no modo invisível. */
function IconeAlcaDeMover() {
  return (
    <svg width={22} height={10} viewBox="0 0 22 10" fill="currentColor" aria-hidden="true">
      <circle cx="4" cy="3" r="1.3" />
      <circle cx="11" cy="3" r="1.3" />
      <circle cx="18" cy="3" r="1.3" />
      <circle cx="4" cy="7.5" r="1.3" />
      <circle cx="11" cy="7.5" r="1.3" />
      <circle cx="18" cy="7.5" r="1.3" />
    </svg>
  );
}

/** Opacidade: um círculo meio cheio. */
function IconeOpacidade() {
  return (
    <svg {...PROPS_DO_ICONE_DO_CHAT}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4v16a8 8 0 0 1 0-16Z" fill="currentColor" />
    </svg>
  );
}

/** O controle deslizante da opacidade do chat inteiro (de 20% a 100%, de 10 em 10). */
function ControleDeOpacidade({ valor, aoMudar }: { valor: number; aoMudar: (opacidade: number) => void }) {
  return (
    <label className="controle-de-opacidade" title={t("chatETelas.chat.opacidadeTitulo")}>
      <IconeOpacidade />
      <input
        type="range"
        className="controle-de-opacidade-faixa"
        aria-label={t("chatETelas.chat.opacidade")}
        aria-valuetext={`${Math.round(valor * 100)}%`}
        min={OPACIDADE_DO_CHAT.minima}
        max={OPACIDADE_DO_CHAT.maxima}
        step={OPACIDADE_DO_CHAT.passo}
        value={valor}
        onChange={(evento) => aoMudar(limitarOpacidadeDoChat(Number(evento.target.value)))}
      />
    </label>
  );
}

/** Verbos seguidos direto do alvo, sem dois-pontos ("lendo README.md…", "chamando o subagente coach…"). */
const VERBOS_DE_ARQUIVO: ReadonlySet<string> = new Set([
  t("chatETelas.chat.verboLendo"),
  t("chatETelas.chat.verboEditando"),
  t("chatETelas.chat.verboEscrevendo"),
  t("chatETelas.chat.verboSubagente"),
]);

/** O que aparece quando a ferramenta chega sem detalhe e o verbo sozinho não faz sentido. */
const ATIVIDADES_SEM_DETALHE: Readonly<Record<string, string>> = {
  Agent: t("chatETelas.chat.verboUmSubagente"),
};

/**
 * Ex.: "pesquisando na web: clima em BH…", "lendo README.md…", "rodando: npm test…",
 * "chamando o subagente adhd-study-coach…".
 */
function descreverAtividade({ ferramenta, detalhe }: AtividadeDaResposta): string {
  const verbos: Readonly<Record<string, string>> = {
    WebSearch: t("chatETelas.chat.verboPesquisando"),
    WebFetch: t("chatETelas.chat.verboAbrindo"),
    Read: t("chatETelas.chat.verboLendo"),
    Grep: t("chatETelas.chat.verboProcurando"),
    Glob: t("chatETelas.chat.verboListando"),
    Edit: t("chatETelas.chat.verboEditando"),
    NotebookEdit: t("chatETelas.chat.verboEditando"),
    Write: t("chatETelas.chat.verboEscrevendo"),
    PowerShell: t("chatETelas.chat.verboRodando"),
    Bash: t("chatETelas.chat.verboRodando"),
    Agent: t("chatETelas.chat.verboSubagente"),
  };
  const verbo = verbos[ferramenta];
  if (verbo === undefined) {
    return `${ferramenta}${detalhe === "" ? "" : `: ${detalhe}`}…`;
  }
  if (detalhe === "") {
    return `${ATIVIDADES_SEM_DETALHE[ferramenta] ?? verbo}…`;
  }
  return VERBOS_DE_ARQUIVO.has(verbo) ? `${verbo} ${detalhe}…` : `${verbo}: ${detalhe}…`;
}

/**
 * O tipo do dado de uma resposta arrastada do chat: o canvas, ao recebê-la,
 * cria uma nota com o texto onde ela foi solta.
 */
export const TIPO_DA_RESPOSTA_DO_CHAT = "application/x-orquestrador-resposta-do-chat";

/** Seis pontos: o lugar de pegar a resposta para arrastá-la. */
function IconeArrastar() {
  return (
    <svg width={12} height={12} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="9" cy="6" r="1.6" />
      <circle cx="15" cy="6" r="1.6" />
      <circle cx="9" cy="12" r="1.6" />
      <circle cx="15" cy="12" r="1.6" />
      <circle cx="9" cy="18" r="1.6" />
      <circle cx="15" cy="18" r="1.6" />
    </svg>
  );
}

/**
 * Uma imagem anexada, em tamanho maior, por cima da tela. Esc, o ✕ ou um
 * clique fora fecham. Dentro do app (e não numa aba): no aplicativo, o
 * navegador do sistema não tem acesso ao servidor.
 */
function ImagemAmpliada({ imagem, aoFechar }: { imagem: AnexoDaMensagemDoChat; aoFechar: () => void }) {
  const fechar = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    fechar.current?.focus();
  }, []);

  return createPortal(
    <div
      className="nokey nowheel nodrag fundo-que-esmaece fundo-da-imagem-ampliada"
      data-area-clicavel
      onMouseDown={(evento) => {
        if (evento.target === evento.currentTarget) {
          aoFechar();
        }
      }}
      onKeyDown={(evento) => {
        evento.stopPropagation();
        if (evento.key === "Escape") {
          evento.preventDefault();
          aoFechar();
        }
      }}
    >
      <figure role="dialog" aria-modal="true" aria-label={imagem.nome} className="surgir imagem-ampliada">
        <img src={api.enderecoDoAnexoDoChat(imagem.arquivo)} alt={imagem.nome} />
        <figcaption>
          <span className="truncate">{imagem.nome}</span>
          <button ref={fechar} type="button" className="botao-icone" title={t("chatETelas.chat.fecharEsc")} aria-label={t("comum.fechar")} onClick={aoFechar}>
            <IconeFechar tamanho={14} />
          </button>
        </figcaption>
      </figure>
    </div>,
    document.body,
  );
}

/**
 * Se a pergunta cuja resposta falhou por login expirado pode ser repetida daqui, e por que não. Só a última
 * resposta da conversa, de uma pergunta sem anexos (a nova tentativa vai só com o texto), e que falhou antes de
 * produzir qualquer coisa: com texto ou ações, ela já pode ter usado ferramentas, e repetir poderia refazê-las.
 */
function repeticaoDaPergunta(
  mensagens: readonly MensagemDoChatNaTela[],
  indice: number,
  enviar: (pergunta: string, anexos?: readonly AnexoParaEnvio[], opcoes?: { origem?: OrigemDaPergunta }) => Promise<void>,
): { aoTentarDeNovo: (() => Promise<void>) | null; semRepetirPorque: string | null } {
  const resposta = mensagens[indice];
  const pergunta = mensagens[indice - 1];
  if (resposta === undefined || pergunta === undefined || pergunta.papel !== "usuario") {
    return { aoTentarDeNovo: null, semRepetirPorque: null };
  }
  const semRepetirPorque =
    indice !== mensagens.length - 1
      ? t("canvasNos.loginExpirado.semRepetirDepois")
      : pergunta.anexos.length > 0
        ? t("canvasNos.loginExpirado.semRepetirAnexos")
        : resposta.texto.trim() !== "" || resposta.acoes.length > 0
          ? t("canvasNos.loginExpirado.semRepetirParcial")
          : null;
  if (semRepetirPorque !== null) {
    return { aoTentarDeNovo: null, semRepetirPorque };
  }
  const origem = pergunta.origem;
  return {
    aoTentarDeNovo: () => (origem === undefined ? enviar(pergunta.texto) : enviar(pergunta.texto, [], { origem })),
    semRepetirPorque: null,
  };
}

interface PropsDaMensagem extends PropsDasAcoesDoChat {
  mensagem: MensagemDoChatNaTela;
  atividade: AtividadeDaResposta | null;
}

/** Uma mensagem da conversa. Memorizada: só a resposta em andamento re-renderiza a cada trecho. */
const MensagemNaConversa = memo(function MensagemNaConversa({
  mensagem,
  atividade,
  aoAbrirTerminal,
  temVagaPara,
  aoAtualizarOrquestradores,
  orquestradores,
}: PropsDaMensagem) {
  // A imagem anexada aberta em tamanho maior; nula, nenhuma.
  const [ampliada, setAmpliada] = useState<AnexoDaMensagemDoChat | null>(null);

  if (mensagem.papel === "usuario") {
    // Capturas de tela seguem para o Claude, mas nunca viram miniatura (só visual).
    const anexosVisiveis = mensagem.anexos.filter((anexo) => !ehCapturaDeTela(anexo.nome));
    // A da escuta aparece como se fosse digitada: só a pergunta (o contexto e a instrução seguem só para o Claude).
    const textoVisivel =
      mensagem.origem === "escuta" ? (perguntaDaMensagemDaEscuta(mensagem.texto) ?? mensagem.texto) : mensagem.texto;
    return (
      <div className="mensagem-do-usuario">
        {anexosVisiveis.length > 0 && (
          <div className="anexos-do-chat">
            {anexosVisiveis.map((anexo) =>
              ehAnexoDeImagem(anexo) ? (
                <button
                  key={anexo.arquivo}
                  type="button"
                  className="miniatura-do-anexo"
                  title={t("chatETelas.chat.ampliarTitulo", { nome: anexo.nome })}
                  aria-label={t("chatETelas.chat.ampliar", { nome: anexo.nome })}
                  onClick={() => setAmpliada(anexo)}
                >
                  <img src={api.enderecoDoAnexoDoChat(anexo.arquivo)} alt={anexo.nome} />
                </button>
              ) : (
                // Documento: o servidor o entrega como download; o `download` do link devolve o nome original.
                <ChipDeAnexo
                  key={anexo.arquivo}
                  nome={anexo.nome}
                  tamanhoEmBytes={anexo.tamanhoEmBytes}
                  href={api.enderecoDoAnexoDoChat(anexo.arquivo)}
                />
              ),
            )}
          </div>
        )}
        {textoVisivel !== "" && <p className="texto-longo">{textoVisivel}</p>}
        {mensagem.origem === "escuta" && (
          <span className="selo-da-escuta" title={t("chatETelas.chat.escutaTitulo")}>
            {t("chatETelas.chat.escuta")}
          </span>
        )}
        <HoraDaMensagem criadaEm={mensagem.criadaEm} />
        {ampliada !== null && <ImagemAmpliada imagem={ampliada} aoFechar={() => setAmpliada(null)} />}
      </div>
    );
  }

  const respondendo = mensagem.situacao === "respondendo";
  const pausada = respondendo && (mensagem.pausadaDesde ?? null) !== null;
  const texto = textoParaMostrar(mensagem.texto, respondendo);
  // Só a resposta pronta, com texto, vai para o canvas.
  const arrastavel = mensagem.situacao === "concluida" && texto !== "";
  return (
    <article className="mensagem-do-claude" aria-busy={respondendo}>
      {texto !== "" && (
        // Pausada, o cursor de digitação some: nada está chegando.
        <div className={respondendo && !pausada ? "texto-respondendo" : undefined}>
          <TextoFormatado texto={texto} className="markdown-compacto" />
        </div>
      )}
      {respondendo && texto === "" && (
        <p className="mono text-muted">{pausada ? t("chatETelas.pausa.pausado") : <>{t("chatETelas.chat.pensando")}<span className="cursor" /></>}</p>
      )}
      {respondendo && atividade !== null && atividade.mensagemId === mensagem.id && (
        <p className="mono truncate text-secondary" title={atividade.detalhe}>
          <span className="text-active">·</span> {descreverAtividade(atividade)}
        </p>
      )}
      {mensagem.avisos.map((aviso) => (
        <div key={aviso} className="alert alert-warning">
          {aviso}
        </div>
      ))}
      {/* No login expirado, o aviso com a ação de entrar fica fora da mensagem memorizada (depende do chat todo). */}
      {mensagem.situacao === "falhou" && mensagem.causaDaFalha !== "login_expirado" && (
        <div className="alert alert-error" role="alert">
          {mensagem.motivoDaFalha === null
            ? t("chatETelas.chat.respostaFalhou")
            : t("chatETelas.chat.respostaFalhouMotivo", { motivo: mensagem.motivoDaFalha })}
        </div>
      )}
      {mensagem.situacao === "cancelada" && <p className="mono text-muted">{t("chatETelas.chat.respostaCancelada")}</p>}
      {/* Um cartão por ação, pelo tipo; a posição na resposta é a chave (as de subagente não têm pasta). */}
      {mensagem.acoes.map((acao, indice) =>
        acao.tipo === "abrir_orquestrador" ? (
          <CartaoDeAcao
            key={`${acao.tipo}:${indice}`}
            acao={acao}
            aoAbrirTerminal={aoAbrirTerminal}
            temVagaPara={temVagaPara}
            aoAtualizarOrquestradores={aoAtualizarOrquestradores}
            orquestradores={orquestradores}
          />
        ) : ehAcaoDePausaDoOrquestrador(acao) ? (
          <CartaoDePausaDoOrquestrador key={`${acao.tipo}:${indice}`} acao={acao} orquestradores={orquestradores} aoAtualizarOrquestradores={aoAtualizarOrquestradores} />
        ) : acao.tipo === "criar_rotina" ? (
          <CartaoDeRotina
            key={`${acao.tipo}:${indice}`}
            acao={acao}
            orquestradores={orquestradores}
            mensagemId={mensagem.id}
            indice={indice}
            resolvida={mensagem.acoesResolvidas?.[String(indice)]}
          />
        ) : (
          <CartaoDeSubagente
            key={`${acao.tipo}:${indice}`}
            acao={acao}
            mensagemId={mensagem.id}
            indice={indice}
            resolvida={mensagem.acoesResolvidas?.[String(indice)]}
          />
        ),
      )}
      <footer className="rodape-da-mensagem mono text-muted">
        <HoraDaMensagem criadaEm={mensagem.criadaEm} />
        {mensagem.situacao === "concluida" && mensagem.uso !== null && (
          <span>
            {formatarDuracao(mensagem.uso.duracaoMs)}
            {mensagem.uso.modeloUsado === null ? "" : ` · ${mensagem.uso.modeloUsado}`}
          </span>
        )}
        {arrastavel && (
          <span
            className="alca-da-resposta"
            draggable
            title={t("chatETelas.chat.arrastarTitulo")}
            onDragStart={(evento) => {
              evento.dataTransfer.setData(TIPO_DA_RESPOSTA_DO_CHAT, texto);
              evento.dataTransfer.setData("text/plain", texto);
              evento.dataTransfer.effectAllowed = "copy";
            }}
          >
            <IconeArrastar />
            {t("chatETelas.chat.arrastar")}
          </span>
        )}
      </footer>
    </article>
  );
});

/** Identifica a última mensagem e sua situação: muda quando chega resposta nova ou ela termina. */
function assinaturaDaUltima(chat: EstadoDoChatNaTela): string {
  const ultima = chat.mensagens.at(-1);
  return ultima === undefined ? "" : `${ultima.id}:${ultima.situacao}`;
}

/** Desde quando a resposta em andamento está pausada; nulo se não está. */
function inicioDaPausa(chat: EstadoDoChatNaTela): string | null {
  const pausada = chat.mensagens.find((mensagem) => mensagem.situacao === "respondendo" && (mensagem.pausadaDesde ?? null) !== null);
  return pausada?.pausadaDesde ?? null;
}

/**
 * Pausada há mais de 2 min, avisa que continuar pode recomeçar a resposta do
 * zero (a conexão do processo congelado com a API cai). Antes disso, nada.
 */
function AvisoDePausaLonga({ desde }: { desde: string }) {
  const longa = usePausaLonga(desde);
  if (!longa) {
    return null;
  }
  return (
    <p className="hint-warning px-3" role="status" data-testid="aviso-de-pausa-longa">
      {t("chatETelas.chat.pausaLonga")}
    </p>
  );
}

/**
 * O chat rápido com o motor escolhido (o Claude Code, o Codex, o Copilot, o Antigravity ou um agente cadastrado; no
 * Automático, o motor padrão dos novos orquestradores), no centro de baixo do canvas: um composer
 * (Enter envia, Shift+Enter quebra linha, Esc cancela ou oculta, "/clear"
 * limpa; ↑ e ↓ percorrem as perguntas já enviadas, como no terminal) e, acima dele, a conversa. Respostas em Markdown, com o cursor
 * enquanto chegam, cartões para as ações que o motor sugere no app e
 * cartões de pergunta com opções clicáveis (a escolha vai como a próxima pergunta).
 * O microfone dita a pergunta por voz (Esc, com ele focado, descarta a gravação).
 *
 * Quando o chat precisa editar um arquivo ou rodar um comando sem estar
 * autorizado, a última resposta ganha o cartão de autorização. Autorizado,
 * um indicador pequeno (um escudo na cor do aviso) fica na barra até o `/clear`;
 * o ✕ que aparece nele, ao passar o mouse ou ao focar, revoga.
 *
 * Flutuante, a barra é uma ilha de uma linha (a mesma pele das ilhas do canvas):
 * + · campo · ✦ · microfone · olho · modelo · enviar · fixar ao lado.
 *
 * Com `fixo`, o mesmo chat vira uma coluna ao lado do canvas (`<aside>`, do
 * `lado` pedido): conversa em bolhas sempre à vista, campo embaixo e, no cabeçalho,
 * quatro botões de ícone iguais aos das janelas: limpar a conversa, mover para o outro
 * lado (a preferência do lado), soltar embaixo (o chat flutua no pé do canvas) e,
 * no canto direito, ocultar (o chat vai para baixo já oculto, e "mostrar conversa" o reexibe ali).
 * Com `aoMudarLargura`, a borda da coluna virada para o canvas ganha a alça
 * de largura.
 *
 * No modo invisível (com a escuta disponível), o áudio do computador é
 * escutado: a transcrição entra na própria conversa (um balão "ouvido" por
 * frase, a pergunta destacada, e a frase em andamento num balão provisório no
 * fim); o indicador fica ao lado do olho e abre o menu da escuta (Automático,
 * idioma e prioridade do motor); o aviso da primeira vez e o erro ficam
 * dentro do chat. As perguntas da escuta levam o selo "escuta"; com
 * alterações autorizadas, vão para o campo.
 */
export function ChatRapido({
  chat,
  desconectado,
  erroAoCarregar,
  aoMudarPreferencias,
  aoAbrirTerminal,
  temVagaPara,
  aoAtualizarOrquestradores,
  orquestradores,
  fixo = false,
  lado = "esquerda",
  aoAlternarFixo,
  comecaOculto = false,
  largura = LARGURA_DO_CHAT_FIXO.padrao,
  aoMudarLargura,
}: Props) {
  const { preferencias, mudarPreferencias } = usePreferenciasDaTela();
  const [texto, setTexto] = useState("");
  const [anexos, setAnexos] = useState<AnexoPendente[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [quantasMensagens, setQuantasMensagens] = useState(MENSAGENS_POR_PAGINA);
  const [pedidoDeCancelar, setPedidoDeCancelar] = useState(false);
  // Pausar ou continuar a resposta à espera do servidor: o botão fica desabilitado até o evento chegar.
  const [alternandoPausa, setAlternandoPausa] = useState(false);
  const [arrastando, setArrastando] = useState(false);
  // Assinatura da última mensagem quando a conversa foi ocultada; nula = visível.
  const [ocultaEm, setOcultaEm] = useState<string | null>(() =>
    comecaOculto && !fixo ? assinaturaDaUltima(chat) : null,
  );
  const [revogando, setRevogando] = useState(false);
  // De onde veio o texto do composer: "escuta" quando a escuta o pôs ali (chat com alterações autorizadas).
  const [origemDoComposer, setOrigemDoComposer] = useState<OrigemDaPergunta | null>(null);
  // Leitura síncrona do campo para a escuta: o callback dela é estável e não vê o estado novo.
  const composerAtual = useRef({ texto, origem: origemDoComposer });
  composerAtual.current = { texto, origem: origemDoComposer };
  const {
    disponivel: modoDisponivel,
    ativo: modoAtivo,
    escutaDisponivel,
    escutaManualLigada,
    entrar: entrarNoModo,
    capturarTela,
    aoCapturarQuadro,
    aoAtalho,
    aoMudarOculto,
    definirFocavel,
    mouseDaArea,
    sair: sairDoModo,
    erro: erroDoModo,
    descartarErro: descartarErroDoModo,
  } = useModoInvisivel();
  // Os anexos pendentes agora, lidos de forma síncrona (vários quadros podem chegar antes de renderizar) e
  // para liberar as miniaturas (URLs `blob:`) ao enviar e ao desmontar.
  const anexosAtuais = useRef(anexos);
  anexosAtuais.current = anexos;
  useEffect(() => () => liberarAnexos(anexosAtuais.current), []);
  const campo = useRef<HTMLTextAreaElement>(null);
  const seletorDeArquivos = useRef<HTMLInputElement>(null);
  const rolagem = useRef<HTMLDivElement>(null);
  const acompanhando = useRef(true);

  // Quem responde (o escolhido ou o do Automático) e quem melhora o pedido e confirma as perguntas da escuta.
  const motoresDoChat = useMotoresDoChat(chat.preferencias.motor ?? null, !desconectado);
  const nomeDoMotor = useRotuloDoMotor(motoresDoChat.chat, true);
  const nomeDasChamadasCurtas = useRotuloDoMotor(motoresDoChat.chamadasCurtas, true);
  const respondendo = chat.situacao === "respondendo";
  const cancelando = pedidoDeCancelar && respondendo;
  // A resposta segue "em andamento" pausada: enviar continua bloqueado e o Esc ainda cancela.
  const pausada = respondendo && respostaPausada(chat);
  const pausadaDesde = pausada ? inicioDaPausa(chat) : null;
  const temMensagens = chat.mensagens.length > 0;
  // Fixo, a conversa nunca se oculta.
  const oculta = !fixo && ocultaEm !== null;
  const novidadeOculta = oculta && ocultaEm !== assinaturaDaUltima(chat);
  // A captura do modo invisível segue para o motor, mas nunca aparece entre os pendentes (só visual).
  const anexosVisiveis = anexos.filter((anexo) => !ehCapturaDeTela(anexo.nome));
  const temConteudo = texto.trim() !== "" || anexos.length > 0;
  // Aviso de um texto com cara de comando que o chat não conhece: vale enquanto o texto for o mesmo.
  const [avisoDeComando, setAvisoDeComando] = useState<{ texto: string; para: string } | null>(null);
  // O menu de "/": só os comandos que rodam no chat agora (o servidor filtra pela autorização e pelo motor).
  // Cada /clear (conta nova, autorização desfeita) busca a lista de novo.
  const [limpezas, setLimpezas] = useState(0);
  const servidorDeComandos = useComandosDoChatRapido(
    `${limpezas}|${chat.alteracoesAutorizadas === true}|${motoresDoChat.chat}`,
    texto.trimStart().startsWith("/"),
  );
  const comandos = servidorDeComandos.comandos ?? COMANDOS_LOCAIS_DO_CHAT;
  // O texto em que o Esc fechou o menu: digitar de novo o reabre.
  const [menuDispensadoEm, setMenuDispensadoEm] = useState<string | null>(null);
  // O item em destaque, valendo para o pedaço do nome em que as setas o escolheram.
  const [destaque, setDestaque] = useState<{ parcial: string; indice: number } | null>(null);
  const idDoMenu = useId();
  const parcial = nomeSendoDigitado(texto);
  const filtrados = useMemo(() => (parcial === null ? [] : filtrarComandos(comandos, parcial)), [comandos, parcial]);
  const menuAberto =
    parcial !== null && menuDispensadoEm !== texto && (filtrados.length > 0 || servidorDeComandos.carregando);
  const exato = parcial === null ? -1 : filtrados.findIndex((comando) => comando.nome.toLowerCase() === parcial.toLowerCase());
  const ativo = Math.min(
    destaque !== null && destaque.parcial === parcial ? destaque.indice : Math.max(exato, 0),
    Math.max(filtrados.length - 1, 0),
  );
  const destacado = menuAberto ? filtrados[ativo] : undefined;
  // O nome no campo é o do item em destaque: só aí o Enter roda; senão, ele só completa (como o Tab).
  const destacadoExato = destacado !== undefined && parcial !== null && destacado.nome.toLowerCase() === parcial.toLowerCase();
  const digitado = lerComandoDigitado(texto);
  const comandoDigitado = digitado === null ? undefined : acharComando(comandos, digitado.nome);
  const comandoEmFoco = destacado ?? comandoDigitado;
  const dica =
    (avisoDeComando?.para === texto ? avisoDeComando.texto : null) ??
    (comandoEmFoco !== undefined && respondendo
      ? t("chatETelas.comandosDeBarra.chatIndisponivelNaResposta", { nome: comandoEmFoco.nome })
      : destacado !== undefined
        ? dicaDoComando(destacado, false, destacadoExato)
        : comandoDigitado !== undefined && digitado !== null
          ? dicaDoComando(comandoDigitado, digitado.argumento !== "")
          : null);
  const ultima = chat.mensagens.at(-1);
  const pedidoDeAutorizacao = pedidoDeAutorizacaoAtual(chat);
  function ajustarAltura(): void {
    const elemento = campo.current;
    if (elemento !== null) {
      elemento.style.height = "auto";
      elemento.style.height = `${Math.min(elemento.scrollHeight, ALTURA_MAXIMA_DO_CAMPO)}px`;
    }
  }

  // A altura acompanha o texto já aplicado no campo: depois de um envio (que limpa o campo após um
  // `await`), um requestAnimationFrame podia medir o texto antigo e deixar o campo alto.
  useLayoutEffect(() => {
    const elemento = campo.current;
    if (elemento !== null) {
      elemento.style.height = "auto";
      elemento.style.height = `${Math.min(elemento.scrollHeight, ALTURA_MAXIMA_DO_CAMPO)}px`;
    }
  }, [texto]);

  function limparCampo(): void {
    setTexto("");
    setOrigemDoComposer(null);
  }

  /** O ✨ troca o texto do campo (e o "desfazer" o devolve); não envia nada. */
  const melhoria = useMelhorarPrompt({
    texto,
    aoTrocarTexto: (novo) => {
      setTexto(novo);
      requestAnimationFrame(ajustarAltura);
    },
    onde: "chat",
  });
  // As perguntas digitadas (sem as que o app manda sozinho) voltam pelo ↑, como no terminal.
  const enviados = useMemo(
    () =>
      chat.mensagens
        .filter(
          (mensagem) =>
            mensagem.papel === "usuario" &&
            mensagem.texto !== TEXTO_PADRAO_DOS_ANEXOS &&
            mensagem.texto !== PERGUNTA_APOS_AUTORIZAR,
        )
        .map((mensagem) => mensagem.texto),
    [chat.mensagens],
  );
  const historico = useHistoricoDoPrompt({
    enviados,
    texto,
    campo,
    aoTrocarTexto: (novo) => {
      // Um envio antigo com "/" volta com o menu fechado: as setas seguem no histórico.
      setMenuDispensadoEm(novo);
      setTexto(novo);
    },
  });

  const anexar = useCallback(
    async (arquivos: File[]): Promise<void> => {
      setErro(null);
      for (const arquivo of arquivos) {
        // Os limites valem para a soma: os já anexados mais os aceitos neste lote.
        const problema = problemaDoAnexo(arquivo, anexosAtuais.current);
        if (problema !== null) {
          setErro(problema);
          continue;
        }
        try {
          const anexo = await lerAnexo(arquivo);
          anexosAtuais.current = [...anexosAtuais.current, anexo];
          setAnexos((atuais) => [...atuais, anexo]);
        } catch (falha) {
          setErro(mensagemDeErro(falha));
        }
      }
    },
    [],
  );

  /** Guarda um quadro capturado (botão ou atalho) como anexo pendente, respeitando os limites. */
  const adicionarQuadro = useCallback((captura: CapturaDeTela): void => {
    setErro(null);
    let quadro: AnexoPendente;
    try {
      quadro = imagemDaCaptura(captura);
    } catch (falha) {
      setErro(t("chatETelas.chat.erroGuardarQuadro", { mensagem: mensagemDeErro(falha) }));
      return;
    }
    const problema = problemaDoAnexo(
      { name: quadro.nome, type: quadro.tipoDeMidia, size: quadro.tamanhoEmBytes },
      anexosAtuais.current,
    );
    if (problema !== null) {
      liberarAnexos([quadro]);
      setErro(t("chatETelas.chat.quadroNaoGuardado", { problema }));
      return;
    }
    anexosAtuais.current = [...anexosAtuais.current, quadro];
    setAnexos((atuais) => [...atuais, quadro]);
  }, []);

  // Quadros do atalho global Ctrl+Shift+S (o app de trás mantém o foco).
  useEffect(() => {
    if (!modoAtivo) {
      return undefined;
    }
    return aoCapturarQuadro(adicionarQuadro);
  }, [modoAtivo, aoCapturarQuadro, adicionarQuadro]);

  async function limparConversa(): Promise<void> {
    // Durante a resposta o servidor recusaria: a dica já avisa.
    if (respondendo || enviando || desconectado) {
      return;
    }
    setErro(null);
    setEnviando(true);
    try {
      await api.limparChat();
      setLimpezas((total) => total + 1);
      escuta.limparTrechos();
      historico.registrar(texto);
      limparCampo();
      setOcultaEm(null);
    } catch (falha) {
      setErro(t("chatETelas.chat.erroLimpar", { mensagem: mensagemDeErro(falha) }));
    } finally {
      setEnviando(false);
    }
  }

  /**
   * O envio de uma pergunta, do campo, do cartão de autorização ou da escuta:
   * mostra a conversa e volta a acompanhar o fim. Lança se o servidor recusar
   * (o erro original, ex.: o 409 de outra resposta em andamento).
   * `origem`: só nas perguntas que não foram digitadas (ex.: "escuta").
   */
  const enviarPergunta = useCallback(
    async (
      pergunta: string,
      anexos: readonly AnexoParaEnvio[] = [],
      opcoes: { origem?: OrigemDaPergunta } = {},
    ): Promise<void> => {
      setEnviando(true);
      try {
        let todosOsAnexos = anexos;
        // Modo invisível: a tela vai junto, fotografada agora — a menos que já haja um quadro
        // capturado (botão/atalho) entre os anexos. Sem a foto, nada é enviado.
        if (modoAtivo && !anexos.some((anexo) => ehCapturaDeTela(anexo.nome))) {
          // A foto conta como uma das imagens e um dos anexos da mensagem.
          const imagensAnexadas = anexos.filter(
            (anexo) => categoriaDoArquivo({ name: anexo.nome, type: anexo.tipoDeMidia }) === "imagem",
          ).length;
          if (imagensAnexadas >= MAXIMO_DE_IMAGENS) {
            throw new Error(
              t("chatETelas.chat.invisivelMaxImagens", { max: MAXIMO_DE_IMAGENS }),
            );
          }
          if (anexos.length >= MAXIMO_DE_ANEXOS) {
            throw new Error(
              t("chatETelas.chat.invisivelMaxAnexos", { max: MAXIMO_DE_ANEXOS }),
            );
          }
          let captura: CapturaDeTela;
          try {
            captura = await capturarTela();
          } catch (falha) {
            throw new Error(t("chatETelas.chat.erroCapturar", { mensagem: mensagemDeErro(falha) }));
          }
          todosOsAnexos = [
            ...anexos,
            { nome: captura.nome, tipoDeMidia: captura.tipoDeMidia, base64: captura.base64 },
          ];
        }
        // Sem origem, a chamada segue como sempre (sem o terceiro argumento).
        if (opcoes.origem === undefined) {
          await api.perguntarNoChat(pergunta, todosOsAnexos);
        } else {
          await api.perguntarNoChat(pergunta, todosOsAnexos, { origem: opcoes.origem });
        }
        setOcultaEm(null);
        setPedidoDeCancelar(false);
        acompanhando.current = true;
      } finally {
        setEnviando(false);
      }
    },
    [modoAtivo, capturarTela],
  );

  /** A pergunta detectada pela escuta vai como a do campo, com o print e a origem; rejeita com o erro original. */
  const enviarDaEscuta = useCallback(
    (pergunta: string): Promise<void> => enviarPergunta(pergunta, [], { origem: "escuta" }),
    [enviarPergunta],
  );

  /**
   * Com alterações autorizadas, a pergunta da escuta só vai para o campo: o usuário confere e aperta Enter.
   * Não apaga um rascunho digitado: só troca o campo vazio ou o que a própria escuta pôs ali
   * (a pergunta segue destacada no balão "ouvido" da conversa).
   */
  const preencherComposerDaEscuta = useCallback((pergunta: string): void => {
    const atual = composerAtual.current;
    if (atual.texto.trim() !== "" && atual.origem !== "escuta") {
      return;
    }
    composerAtual.current = { texto: pergunta, origem: "escuta" };
    setTexto(pergunta);
    setOrigemDoComposer("escuta");
    requestAnimationFrame(() => {
      const elemento = campo.current;
      if (elemento !== null) {
        elemento.style.height = "auto";
        elemento.style.height = `${Math.min(elemento.scrollHeight, ALTURA_MAXIMA_DO_CAMPO)}px`;
      }
    });
  }, []);

  // Escuta/transcrição desativada temporariamente: o hook continua sendo chamado (preserva a
  // lógica interna e as dependências de hooks), mas `escutaDisponivel` é forçado para `false`
  // para que a captura de áudio e as chamadas ao backend de escuta não rodem, independente do
  // suporte do ambiente ou de preferências do usuário. Para religar, volte a passar `escutaDisponivel`.
  const escuta = useEscuta({
    modoInvisivelAtivo: modoAtivo,
    escutaManualLigada,
    escutaDisponivel: false,
    chatLivre: !respondendo && !enviando && !desconectado && !melhoria.melhorando,
    autorizacaoAtiva: chat.alteracoesAutorizadas,
    enviar: enviarDaEscuta,
    preencherComposer: preencherComposerDaEscuta,
  });
  const comEscuta = escutaDisponivel && (modoAtivo || escutaManualLigada);

  // Escuta/transcrição desativada temporariamente: o painel próprio (PainelDaTranscricao) não é mais
  // montado, mas a preferência "transcricaoAberta" continua sendo guardada (útil ao religar a feature).
  const escutaLigadaAntes = useRef(false);
  useEffect(() => {
    if (comEscuta && !escutaLigadaAntes.current && !preferencias.transcricaoAberta) {
      mudarPreferencias({ transcricaoAberta: true });
    }
    escutaLigadaAntes.current = comEscuta;
  }, [comEscuta, preferencias.transcricaoAberta, mudarPreferencias]);
  // Só as últimas mensagens são desenhadas (poupa memória); as demais continuam no estado.
  const primeiraVisivel = Math.max(0, chat.mensagens.length - quantasMensagens);

  // Um aviso curto e passageiro (ex.: "Nada transcrito ainda."), à parte dos erros.
  const [aviso, setAviso] = useState<string | null>(null);
  useEffect(() => {
    if (aviso === null) {
      return undefined;
    }
    const temporizador = setTimeout(() => setAviso(null), 4000);
    return () => clearTimeout(temporizador);
  }, [aviso]);

  /** "Responder agora": o pedido (as falas recentes) vai como uma mensagem sua, pelo fluxo normal (no modo, com o print). */
  async function responderAgora(pedido: string): Promise<void> {
    if (respondendo || enviando) {
      setAviso(t("chatETelas.chat.respostaEmAndamento"));
      return;
    }
    if (desconectado) {
      setErro(t("chatETelas.chat.desconectadoPedido"));
      return;
    }
    setErro(null);
    try {
      await enviarPergunta(pedido);
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    }
  }

  /** O atalho Ctrl+Shift+Enter: monta o pedido das falas recentes e envia; sem texto, só avisa. */
  function responderAgoraPeloAtalho(): void {
    const pedido = montarPedidoDeResposta(escuta.legenda.frases, escuta.legenda.emAndamento, Date.now());
    if (pedido === null) {
      setAviso(t("chatETelas.chat.nadaTranscrito"));
      return;
    }
    void responderAgora(pedido);
  }

  // ---- Modo invisível: o chat é móvel e redimensionável, e a janela só é focável enquanto se digita ----
  // Só flutuante e no modo: a coluna fixa não existe nele (o canvas a solta ao entrar).
  const movel = modoAtivo && !fixo;
  const conversaVisivel = (temMensagens || fixo) && !oculta;
  const raiz = useRef<HTMLElement | null>(null);
  const [area, setArea] = useState<AreaVisivel>(() => ({ largura: window.innerWidth, altura: window.innerHeight }));
  // A geometria durante um arraste (ao vivo); nula fora dele (vale a gravada).
  const [geometriaAoVivo, setGeometriaAoVivo] = useState<GeometriaDoChat | null>(null);
  const [gestoDoChat, setGestoDoChat] = useState<"mover" | "redimensionar" | null>(null);
  const gesto = useRef<{
    ponteiro: number;
    tipo: "mover" | "redimensionar";
    inicioX: number;
    inicioY: number;
    base: GeometriaDoChat;
    atual: GeometriaDoChat;
  } | null>(null);
  const opacidade = preferencias.opacidadeDoChat;
  const geometriaGravada = preferencias.chatNoModoInvisivel;
  // Nunca fora da tela, mesmo que a janela tenha encolhido depois de gravada (a gravada não muda).
  const geometria = geometriaAoVivo ?? (geometriaGravada === null ? null : limitarGeometriaDoChat(geometriaGravada, area));

  // A janela do app redimensionada (outro monitor, resolução): o chat reajusta para caber.
  useEffect(() => {
    if (!movel) {
      return undefined;
    }
    const aoRedimensionar = (): void => setArea({ largura: window.innerWidth, altura: window.innerHeight });
    window.addEventListener("resize", aoRedimensionar);
    aoRedimensionar();
    return () => window.removeEventListener("resize", aoRedimensionar);
  }, [movel]);

  /** A geometria de agora: a gravada ou, no lugar padrão, a medida na tela (para o primeiro arraste). */
  function geometriaAgora(): GeometriaDoChat {
    if (geometria !== null) {
      return geometria;
    }
    const medida = raiz.current?.getBoundingClientRect();
    const temMedida = medida !== undefined && medida.width > 0 && medida.height > 0;
    const largura = temMedida ? medida.width : Math.min(720, area.largura - 32);
    const altura = temMedida && conversaVisivel ? medida.height : Math.min(ALTURA_PADRAO_DO_CHAT_MOVEL, area.altura);
    const fundo = temMedida ? medida.bottom : area.altura - 16;
    return limitarGeometriaDoChat(
      { x: temMedida ? medida.left : (area.largura - largura) / 2, y: fundo - altura, largura, altura },
      area,
    );
  }

  function comecarGesto(tipo: "mover" | "redimensionar", evento: EventoDePonteiro<HTMLElement>): void {
    if (evento.button !== 0) {
      return;
    }
    // Sem seleção de texto nem o canvas entendendo como arrastar o fundo.
    evento.preventDefault();
    evento.stopPropagation();
    if (typeof evento.currentTarget.setPointerCapture === "function") {
      evento.currentTarget.setPointerCapture(evento.pointerId);
    }
    const base = geometriaAgora();
    gesto.current = { ponteiro: evento.pointerId, tipo, inicioX: evento.clientX, inicioY: evento.clientY, base, atual: base };
    setGeometriaAoVivo(base);
    setGestoDoChat(tipo);
  }

  function andarNoGesto(evento: EventoDePonteiro<HTMLElement>): void {
    const atual = gesto.current;
    if (atual === null || atual.ponteiro !== evento.pointerId) {
      return;
    }
    evento.stopPropagation();
    const dx = evento.clientX - atual.inicioX;
    const dy = evento.clientY - atual.inicioY;
    const { base } = atual;
    const nova =
      atual.tipo === "mover"
        ? moverGeometriaDoChat(base, dx, dy, area)
        : limitarGeometriaDoChat(
            {
              ...base,
              // A borda de baixo e a da direita seguem o mouse, mas o chat não passa da tela.
              largura: Math.min(base.largura + dx, area.largura - base.x),
              altura: Math.min(base.altura + dy, area.altura - base.y),
            },
            area,
          );
    atual.atual = nova;
    setGeometriaAoVivo(nova);
  }

  /** Solta o chat: grava a geometria final (a menos que o gesto tenha sido cancelado ou sem movimento). */
  const terminarGesto = useCallback(
    (gravar: boolean): void => {
      const atual = gesto.current;
      if (atual === null) {
        return;
      }
      gesto.current = null;
      setGestoDoChat(null);
      setGeometriaAoVivo(null);
      if (gravar && atual.atual !== atual.base) {
        mudarPreferencias({ chatNoModoInvisivel: atual.atual });
      }
    },
    [mudarPreferencias],
  );

  // O overlay oculto (Ctrl+Barra invertida) ou a saída do modo no meio de um arraste: cancela, sem gravar.
  useEffect(() => {
    if (!modoAtivo) {
      terminarGesto(false);
      return undefined;
    }
    return aoMudarOculto((oculto) => {
      if (oculto) {
        terminarGesto(false);
      }
    });
  }, [modoAtivo, aoMudarOculto, terminarGesto]);

  function voltarAoLugarPadrao(): void {
    mudarPreferencias({ chatNoModoInvisivel: null });
  }

  /** Quando o foco do campo foi pedido pela última vez (ms), para tolerar o blur da troca de foco da janela. */
  const pedidoDeFocoEm = useRef(0);

  /** Deixa a janela focável (a pedido do clique no campo) e leva o teclado ao campo. */
  async function focarCampo(): Promise<void> {
    if (modoAtivo) {
      pedidoDeFocoEm.current = Date.now();
      await definirFocavel(true);
    }
    campo.current?.focus();
    if (modoAtivo) {
      // Reforço: o processo principal às vezes só torna a janela focável no próximo quadro.
      requestAnimationFrame(() => campo.current?.focus());
    }
  }

  /** Apertou Esc, clicou fora do chat ou saiu dele: o teclado volta ao app de trás. */
  function liberarFoco(): void {
    if (modoAtivo) {
      campo.current?.blur();
      void definirFocavel(false);
    }
  }

  // Os atalhos globais do modo (a janela não tem o foco, então chegam pelo processo principal).
  const tratarAtalho = useRef<(acao: string) => void>(() => undefined);
  tratarAtalho.current = (acao) => {
    const passos: Readonly<Record<string, readonly [number, number]>> = {
      "mover-cima": [0, -PASSO_DE_MOVER_O_CHAT],
      "mover-baixo": [0, PASSO_DE_MOVER_O_CHAT],
      "mover-esquerda": [-PASSO_DE_MOVER_O_CHAT, 0],
      "mover-direita": [PASSO_DE_MOVER_O_CHAT, 0],
    };
    const passo = passos[acao];
    if (passo !== undefined) {
      if (movel) {
        mudarPreferencias({ chatNoModoInvisivel: moverGeometriaDoChat(geometriaAgora(), passo[0], passo[1], area) });
      }
      return;
    }
    if (acao === "rolar-acima" || acao === "rolar-abaixo") {
      const elemento = rolagem.current;
      if (elemento !== null) {
        elemento.scrollTop += (acao === "rolar-abaixo" ? 1 : -1) * Math.max(1, elemento.clientHeight * FRACAO_DA_ROLAGEM);
      }
      return;
    }
    if (acao === "opacidade-mais" || acao === "opacidade-menos") {
      const sentido = acao === "opacidade-mais" ? 1 : -1;
      mudarPreferencias({ opacidadeDoChat: limitarOpacidadeDoChat(opacidade + sentido * OPACIDADE_DO_CHAT.passo) });
      return;
    }
    if (acao === "responder-agora") {
      responderAgoraPeloAtalho();
      return;
    }
    if (acao === "focar-campo") {
      campo.current?.focus();
    }
  };
  useEffect(() => {
    if (!modoAtivo) {
      return undefined;
    }
    return aoAtalho((acao) => tratarAtalho.current(acao));
  }, [modoAtivo, aoAtalho]);

  // Ctrl+J e "Focar o chat rápido" (paleta): mostra a conversa, se oculta, e leva o cursor ao campo.
  const pedirFoco = useRef<() => void>(() => undefined);
  pedirFoco.current = () => {
    acompanhando.current = true;
    setOcultaEm(null);
    void focarCampo();
  };
  useEffect(() => {
    const aoPedirFoco = (): void => pedirFoco.current();
    window.addEventListener(EVENTO_PARA_FOCAR_O_CHAT, aoPedirFoco);
    return () => window.removeEventListener(EVENTO_PARA_FOCAR_O_CHAT, aoPedirFoco);
  }, []);

  // A altura (máxima) da conversa do chat flutuante: a alça do topo dela ajusta ao vivo e grava ao soltar.
  const [alturaAoVivo, setAlturaAoVivo] = useState<number | null>(null);
  const gestoDaAltura = useRef<{ ponteiro: number; inicioY: number; inicio: number; atual: number } | null>(null);
  const alturaGravada = preferencias.alturaDaConversaDoChat;
  /** A altura de agora, sempre dentro da janela; sem preferência, os 36% de sempre. */
  function alturaDaConversaAgora(): number {
    const maxima = Math.max(ALTURA_DA_CONVERSA_DO_CHAT.minima, window.innerHeight * FRACAO_MAXIMA_DA_CONVERSA);
    const base = alturaAoVivo ?? alturaGravada ?? window.innerHeight * FRACAO_PADRAO_DA_CONVERSA;
    return Math.round(Math.min(maxima, Math.max(ALTURA_DA_CONVERSA_DO_CHAT.minima, base)));
  }
  function limitarAlturaAgora(altura: number): number {
    const maxima = Math.max(ALTURA_DA_CONVERSA_DO_CHAT.minima, window.innerHeight * FRACAO_MAXIMA_DA_CONVERSA);
    return Math.round(Math.min(maxima, Math.max(ALTURA_DA_CONVERSA_DO_CHAT.minima, altura)));
  }
  function terminarGestoDaAltura(gravar: boolean): void {
    const atual = gestoDaAltura.current;
    if (atual === null) {
      return;
    }
    gestoDaAltura.current = null;
    setAlturaAoVivo(null);
    if (gravar && atual.atual !== atual.inicio) {
      mudarPreferencias({ alturaDaConversaDoChat: limitarAlturaDaConversaDoChat(atual.atual) });
    }
  }

  // Acompanha o fim enquanto chega texto (das respostas), a menos que o usuário tenha rolado para cima.
  useEffect(() => {
    const elemento = rolagem.current;
    if (elemento !== null && acompanhando.current) {
      elemento.scrollTop = elemento.scrollHeight;
    }
  }, [
    chat.mensagens.length,
    ultima?.texto,
    ultima?.situacao,
    chat.atividade,
    oculta,
  ]);

  /** Enter envia; `comoTexto` (Alt+Enter) manda até um texto com cara de comando como pergunta comum. */
  async function enviar(comoTexto = false, comandoEscolhido?: string): Promise<void> {
    // O comando escolhido no menu (clique) vai no lugar do que está no campo.
    const atual = comandoEscolhido ?? texto;
    // "/nome": só roda o que está na lista do chat; o resto não vai ao motor sem o gesto explícito (Alt+Enter).
    const comando = comoTexto ? null : lerComandoDigitado(atual);
    if (comando !== null && !rodarComandoDigitado(comando)) {
      return;
    }
    if (!(temConteudo || comandoEscolhido !== undefined) || respondendo || enviando || desconectado || melhoria.melhorando) {
      return;
    }
    setErro(null);
    try {
      // Só anexos, sem texto: o servidor exige uma pergunta, então vai uma padrão.
      const pergunta = atual.trim() === "" ? TEXTO_PADRAO_DOS_ANEXOS : atual;
      // O base64 só nasce aqui; o "enviando" já vale enquanto ele é gerado.
      let paraEnvio: AnexoParaEnvio[] = [];
      if (anexos.length > 0) {
        setEnviando(true);
        try {
          paraEnvio = await anexosParaEnvio(anexos);
        } catch (falha) {
          setEnviando(false);
          throw falha;
        }
      }
      await enviarPergunta(
        pergunta,
        paraEnvio,
        // A pergunta que a escuta pôs no campo leva o selo, mesmo que o usuário a tenha retocado.
        origemDoComposer === null ? {} : { origem: origemDoComposer },
      );
      historico.registrar(atual);
      limparCampo();
      // No modo invisível o teclado fica no campo: o botão "enviar" (que tinha o foco e agora está
      // desabilitado) e a janela não focável não podem deixar o usuário sem conseguir digitar.
      if (modoAtivo) {
        void focarCampo();
      }
      // Os enviados (e os que chegaram durante o envio, que também saem) liberam a miniatura.
      liberarAnexos(anexosAtuais.current);
      setAnexos([]);
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    }
  }

  /** O ✕ do selo: o chat volta a pedir autorização antes de alterar. O evento confirma. */
  async function revogarAutorizacao(): Promise<void> {
    if (revogando || desconectado) {
      return;
    }
    setErro(null);
    setRevogando(true);
    try {
      await api.autorizarAlteracoesDoChat(false);
    } catch (falha) {
      setErro(t("chatETelas.chat.erroRevogar", { mensagem: mensagemDeErro(falha) }));
    } finally {
      setRevogando(false);
    }
  }

  async function cancelar(): Promise<void> {
    if (!respondendo || cancelando || desconectado) {
      return;
    }
    setErro(null);
    setPedidoDeCancelar(true);
    try {
      await api.cancelarRespostaDoChat();
    } catch (falha) {
      setErro(t("chatETelas.chat.erroCancelar", { mensagem: mensagemDeErro(falha) }));
      setPedidoDeCancelar(false);
    }
  }

  /** Pausa (congela o processo) ou continua a resposta; quem confirma é o evento do servidor. */
  async function alternarPausa(): Promise<void> {
    if (!respondendo || alternandoPausa || cancelando || desconectado) {
      return;
    }
    setErro(null);
    setAlternandoPausa(true);
    try {
      await (pausada ? api.continuarRespostaDoChat() : api.pausarRespostaDoChat());
    } catch (falha) {
      setErro(
        t(pausada ? "chatETelas.chat.erroContinuarResposta" : "chatETelas.chat.erroPausarResposta", {
          mensagem: mensagemDeErro(falha),
        }),
      );
    } finally {
      setAlternandoPausa(false);
    }
  }

  function ocultar(): void {
    setOcultaEm(assinaturaDaUltima(chat));
  }

  /**
   * Enter num "/nome": o /clear limpa; um comando do motor segue como pergunta (o servidor o manda cru ao CLI);
   * devolve se o texto deve seguir para o envio. Fora da lista, ou durante a resposta, só avisa.
   */
  function rodarComandoDigitado({ nome, argumento }: ComandoDigitado): boolean {
    const comando = acharComando(comandos, nome);
    if (comando === undefined) {
      // A lista ainda está chegando: o Enter espera por ela.
      if (!servidorDeComandos.carregando) {
        setAvisoDeComando({ texto: t("chatETelas.comandosDeBarra.naoEComandoDoChat", { nome, atalho: ATALHO_DE_TEXTO }), para: texto });
      }
      return false;
    }
    if (respondendo) {
      return false;
    }
    if (pedeArgumento(comando) && argumento === "") {
      setTexto(textoCompletado(comando));
      return false;
    }
    if (comando.acao === "app") {
      if (!aceitaArgumento(comando) && argumento !== "") {
        setAvisoDeComando({ texto: t("chatETelas.comandosDeBarra.naoRecebeTexto", { nome: comando.nome, atalho: ATALHO_DE_TEXTO }), para: texto });
      } else if (comando.nome === "clear") {
        void limparConversa();
      }
      return false;
    }
    return true;
  }

  /** O item do menu: o clique e o Tab só completam o comando no campo; o Enter (sem Tab) roda o que é exato. */
  function escolherComando(comando: ComandoDoPrompt, soCompletar = false): void {
    if (pedeArgumento(comando) || soCompletar) {
      setTexto(textoCompletado(comando));
      campo.current?.focus();
      return;
    }
    if (comando.acao === "app") {
      rodarComandoDigitado({ nome: comando.nome, argumento: "" });
      return;
    }
    // Um comando do motor vai como pergunta, pelo caminho de sempre (o servidor o manda cru ao CLI).
    void enviar(false, `/${comando.nome}`);
  }

  function aoTeclarNoMenu(evento: KeyboardEvent<HTMLTextAreaElement>): boolean {
    if (!menuAberto || parcial === null) {
      return false;
    }
    if (evento.key === "ArrowDown" || evento.key === "ArrowUp") {
      evento.preventDefault();
      const total = filtrados.length;
      if (total > 0) {
        const passo = evento.key === "ArrowDown" ? 1 : -1;
        setDestaque({ parcial, indice: (ativo + passo + total) % total });
      }
      return true;
    }
    if (evento.key === "Escape") {
      // Fecha só o menu; o próximo Esc volta a cancelar ou ocultar.
      evento.preventDefault();
      setMenuDispensadoEm(texto);
      return true;
    }
    const escolhido = filtrados[ativo];
    if (
      escolhido !== undefined &&
      ((evento.key === "Enter" && !evento.shiftKey && !evento.altKey && !evento.nativeEvent.isComposing) || evento.key === "Tab")
    ) {
      evento.preventDefault();
      // "/context" com o "/context7" em destaque: o Enter completa, não roda a skill de outro nome.
      escolherComando(escolhido, evento.key === "Tab" || !destacadoExato);
      return true;
    }
    return false;
  }

  function aoTeclar(evento: KeyboardEvent<HTMLTextAreaElement>): void {
    if (aoTeclarNoMenu(evento) || historico.aoTeclar(evento)) {
      return;
    }
    // Tab completa o comando já escrito por inteiro que recebe texto ("/compact" vira "/compact ").
    if (
      evento.key === "Tab" &&
      !evento.shiftKey &&
      comandoDigitado !== undefined &&
      digitado?.argumento === "" &&
      aceitaArgumento(comandoDigitado)
    ) {
      evento.preventDefault();
      setTexto(textoCompletado(comandoDigitado));
      return;
    }
    if (evento.key === "Enter" && !evento.shiftKey && !evento.nativeEvent.isComposing) {
      evento.preventDefault();
      void enviar(evento.altKey);
      return;
    }
    if (evento.key === "Escape") {
      if (respondendo) {
        // Cancela a resposta, mas o campo continua ativo: dá para escrever a próxima pergunta já.
        evento.preventDefault();
        void cancelar();
      } else if (!fixo && temMensagens && !oculta) {
        // Sem resposta em andamento: o Esc oculta a conversa, e aí sim o teclado volta ao app de trás.
        evento.preventDefault();
        ocultar();
        liberarFoco();
      } else {
        // Nada para cancelar nem para ocultar (ex.: campo vazio, sem mensagens): libera o foco normalmente.
        liberarFoco();
      }
    }
  }

  function receberDitado(ditado: string): void {
    const elemento = campo.current;
    const anterior = elemento?.value ?? texto;
    const selecao =
      elemento !== null && elemento.selectionStart !== null && elemento.selectionEnd !== null
        ? { inicio: elemento.selectionStart, fim: elemento.selectionEnd }
        : undefined;
    // `juntarDitado` aceita a posição do cursor para inserir o ditado ali em vez de sempre
    // concatenar no fim; sem campo focado, chama na forma de 2 argumentos.
    const novo = ditado.trim();
    setTexto((atual) => (selecao !== undefined ? juntarDitado(atual, ditado, selecao) : juntarDitado(atual, ditado)));
    requestAnimationFrame(() => {
      ajustarAltura();
      // Com inserção no meio do texto, o cursor fica logo depois do trecho ditado, não no fim do campo.
      if (selecao !== undefined && elemento !== null && novo !== "" && selecao.inicio !== anterior.length) {
        const antes = anterior.slice(0, selecao.inicio);
        const precisaEspacoAntes = antes !== "" && !/\s$/.test(antes);
        const posicao = selecao.inicio + (precisaEspacoAntes ? 1 : 0) + novo.length;
        elemento.setSelectionRange(posicao, posicao);
      }
    });
    campo.current?.focus();
  }

  function aoColar(evento: ClipboardEvent<HTMLTextAreaElement>): void {
    const arquivos = arquivosColados(evento.clipboardData);
    if (arquivos.length > 0) {
      evento.preventDefault();
      void anexar(arquivos);
    }
  }

  // Textos curtos: o campo da barra é estreito e o placeholder fica numa linha só.
  const placeholder = desconectado
    ? t("chatETelas.chat.phDesconectado")
    : pausada
      ? t("chatETelas.chat.phPausado")
      : respondendo
        ? t("chatETelas.chat.phRespondendo")
        : t("chatETelas.chat.phPergunte", { motor: nomeDoMotor });
  // O que o placeholder curto não diz: a dica no balão do campo.
  const dicaDoCampo = desconectado
    ? t("chatETelas.chat.dicaDesconectado")
    : pausada
      ? t("chatETelas.chat.dicaPausado")
      : respondendo
        ? t("chatETelas.chat.dicaRespondendo")
        : t("chatETelas.chat.dicaPadrao");

  // Escuta/transcrição desativada temporariamente: o indicador (IndicadorDaEscuta) deixou de ser montado.

  // O menu ⋯ da barra: melhorar o pedido e, no flutuante, fixar ao lado.
  const itensDoMenu: ItemDoMenuDeMaisAcoes[] = [
    {
      id: "melhorar",
      rotulo: t("chatETelas.chat.melhorar"),
      titulo: t("chatETelas.chat.melhorarTitulo", { motor: nomeDasChamadasCurtas }),
      desabilitado: texto.trim() === "" || desconectado || respondendo || enviando,
      aoEscolher: melhoria.melhorar,
    },
  ];
  if (!fixo && !movel && aoAlternarFixo !== undefined) {
    itensDoMenu.push({
      id: "fixar",
      rotulo: t(lado === "esquerda" ? "chatETelas.chat.fixarEsquerda" : "chatETelas.chat.fixarDireita"),
      titulo: t(lado === "esquerda" ? "chatETelas.chat.fixarEsquerdaTitulo" : "chatETelas.chat.fixarDireitaTitulo"),
      aoEscolher: () => aoAlternarFixo(true),
    });
  }

  // O lado oposto ao atual: para onde o "mover" leva a coluna.
  const outroLado: LadoDoChatFixo = lado === "esquerda" ? "direita" : "esquerda";

  // Fixo: uma coluna (aside) ao lado do canvas; flutuante: um bloco no painel do pé do canvas.
  const Raiz = fixo ? "aside" : "div";

  // Móvel e já movido: a caixa fica onde foi gravada. Com a conversa à vista, do topo e com a altura gravada; sem
  // ela, presa ao fundo da mesma caixa (o campo não pula quando a conversa se oculta).
  let estiloMovel: CSSProperties | undefined;
  if (movel && geometria !== null) {
    estiloMovel = conversaVisivel
      ? { left: geometria.x, top: geometria.y, width: geometria.largura, height: geometria.altura }
      : { left: geometria.x, bottom: area.altura - geometria.y - geometria.altura, width: geometria.largura };
  }
  // A opacidade vale para o fundo/sombra dos painéis do chat (o texto tem piso próprio de legibilidade,
  // ver .campo-do-chat em index.css) e só para o flutuante: a coluna fixa e o resto do app não mudam.
  const estiloDoChat: CSSProperties | undefined =
    opacidade === OPACIDADE_DO_CHAT.padrao
      ? estiloMovel
      : ({ ...estiloMovel, "--opacidade-do-chat": opacidade } as CSSProperties);
  const classeDoMovel = movel ? `chat-rapido-movel ${geometria === null ? "chat-rapido-movel-padrao" : ""}` : "";

  return (
    <Raiz
      ref={(elemento: HTMLElement | null) => {
        raiz.current = elemento;
      }}
      className={`chat-rapido nodrag nowheel nopan ${fixo ? `chat-lateral chat-lateral-${lado}` : ""} ${classeDoMovel} ${respondendo ? "chat-rapido-respondendo" : ""}`}
      aria-label={fixo ? t("chatETelas.chat.chatRapidoAria") : undefined}
      style={fixo ? { width: `${largura}px` } : estiloDoChat}
      data-testid="chat-rapido"
      {...mouseDaArea}
      onBlur={(evento) => {
        // O foco saiu do chat (clicou fora, trocou de app): o teclado volta ao app de trás.
        // Blur espúrio logo após pedir o foco (a janela ainda trocando de estado no Windows) é ignorado:
        // senão a janela voltava a ficar não focável e o campo parava de receber o teclado.
        if (
          modoAtivo &&
          Date.now() - pedidoDeFocoEm.current > TOLERANCIA_DO_BLUR_APOS_FOCAR_MS &&
          !evento.currentTarget.contains(evento.relatedTarget as Node | null)
        ) {
          void definirFocavel(false);
        }
      }}
      onDragOver={(evento) => {
        // Uma resposta arrastada daqui não cai no próprio chat (nem no canvas por baixo dele).
        if (evento.dataTransfer.types.includes(TIPO_DA_RESPOSTA_DO_CHAT)) {
          evento.stopPropagation();
          return;
        }
        if (evento.dataTransfer.types.includes("Files")) {
          evento.preventDefault();
          setArrastando(true);
        }
      }}
      onDragLeave={(evento) => {
        if (!evento.currentTarget.contains(evento.relatedTarget as Node | null)) {
          setArrastando(false);
        }
      }}
      onDrop={(evento) => {
        if (evento.dataTransfer.types.includes(TIPO_DA_RESPOSTA_DO_CHAT)) {
          evento.stopPropagation();
          return;
        }
        if (evento.dataTransfer.files.length > 0) {
          evento.preventDefault();
          setArrastando(false);
          void anexar([...evento.dataTransfer.files]);
        }
      }}
    >
      {movel && (
        <div className="barra-do-chat-movel" data-area-clicavel data-testid="barra-do-chat-movel">
          <button
            type="button"
            className="alca-de-mover-o-chat"
            aria-label={t("chatETelas.chat.moverChat")}
            title={t("chatETelas.chat.moverChatTitulo")}
            onPointerDown={(evento) => comecarGesto("mover", evento)}
            onPointerMove={andarNoGesto}
            onPointerUp={() => terminarGesto(true)}
            onPointerCancel={() => terminarGesto(false)}
            onLostPointerCapture={() => terminarGesto(true)}
            onKeyDown={(evento) => {
              const acoes: Readonly<Record<string, string>> = {
                ArrowUp: "mover-cima",
                ArrowDown: "mover-baixo",
                ArrowLeft: "mover-esquerda",
                ArrowRight: "mover-direita",
              };
              const acao = acoes[evento.key];
              if (acao !== undefined) {
                evento.preventDefault();
                tratarAtalho.current(acao);
              }
            }}
          >
            <IconeAlcaDeMover />
          </button>
          <ControleDeOpacidade valor={opacidade} aoMudar={(valor) => mudarPreferencias({ opacidadeDoChat: valor })} />
          {geometria !== null && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              aria-label={t("chatETelas.chat.voltarLugar")}
              title={t("chatETelas.chat.voltarLugarTitulo")}
              onClick={voltarAoLugarPadrao}
            >
              {t("chatETelas.chat.lugarPadrao")}
            </button>
          )}
        </div>
      )}
      {gestoDoChat !== null && <div className="camada-de-gesto-do-chat" data-area-clicavel />}
      {arrastando && <div className="soltar-imagens" data-area-clicavel>{t("chatETelas.chat.solteParaAnexar")}</div>}
      {fixo && aoMudarLargura !== undefined && <AlcaDaLargura largura={largura} aoMudar={aoMudarLargura} lado={lado} />}

      {/* Escuta/transcrição desativada temporariamente: o painel (PainelDaTranscricao) deixou de ser montado. */}

      {(temMensagens || fixo) && (
        <section
          className={`conversa-do-chat ${fixo ? "conversa-lateral" : "painel-flutuante"}`}
          data-area-clicavel
          // O teto da conversa do flutuante (no móvel já movido, a caixa inteira manda).
          style={
            !fixo && !movel && (alturaGravada !== null || alturaAoVivo !== null)
              ? { maxHeight: `${alturaDaConversaAgora()}px` }
              : undefined
          }
          hidden={oculta}
          aria-label={t("chatETelas.chat.conversaCom", { motor: nomeDoMotor })}
        >
          {!fixo && !movel && (
            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label={t("chatETelas.chat.alturaConversa")}
              aria-valuenow={alturaDaConversaAgora()}
              aria-valuemin={ALTURA_DA_CONVERSA_DO_CHAT.minima}
              aria-valuemax={Math.round(window.innerHeight * FRACAO_MAXIMA_DA_CONVERSA)}
              tabIndex={0}
              title={t("chatETelas.chat.alturaConversaTitulo")}
              className={`alca-da-altura-da-conversa nodrag nopan nowheel ${alturaAoVivo === null ? "" : "alca-arrastando"}`}
              onPointerDown={(evento) => {
                if (evento.button !== 0) {
                  return;
                }
                evento.preventDefault();
                evento.stopPropagation();
                if (typeof evento.currentTarget.setPointerCapture === "function") {
                  evento.currentTarget.setPointerCapture(evento.pointerId);
                }
                const inicio = alturaDaConversaAgora();
                gestoDaAltura.current = { ponteiro: evento.pointerId, inicioY: evento.clientY, inicio, atual: inicio };
                setAlturaAoVivo(inicio);
              }}
              onPointerMove={(evento) => {
                const atual = gestoDaAltura.current;
                if (atual === null || atual.ponteiro !== evento.pointerId) {
                  return;
                }
                evento.stopPropagation();
                // O chat fica no pé do canvas: subir a alça (clientY menor) cresce a conversa.
                atual.atual = limitarAlturaAgora(atual.inicio + (atual.inicioY - evento.clientY));
                setAlturaAoVivo(atual.atual);
              }}
              onPointerUp={() => terminarGestoDaAltura(true)}
              onPointerCancel={() => terminarGestoDaAltura(false)}
              onLostPointerCapture={() => terminarGestoDaAltura(true)}
              onKeyDown={(evento) => {
                const passos: Readonly<Record<string, number>> = {
                  ArrowUp: PASSO_DA_ALTURA_DA_CONVERSA,
                  ArrowDown: -PASSO_DA_ALTURA_DA_CONVERSA,
                };
                const passo = passos[evento.key];
                if (passo !== undefined) {
                  evento.preventDefault();
                  mudarPreferencias({
                    alturaDaConversaDoChat: limitarAlturaDaConversaDoChat(limitarAlturaAgora(alturaDaConversaAgora() + passo)),
                  });
                }
              }}
              onDoubleClick={() => mudarPreferencias({ alturaDaConversaDoChat: null })}
            />
          )}
          <header className="cabecalho-do-chat">
            <span className="rotulo-tecnico">{t("chatETelas.chat.chatRapido")}</span>
            {pausada ? (
              <span className="etiqueta etiqueta-warning">{t("chatETelas.pausa.pausado")}</span>
            ) : (
              respondendo && <span className="etiqueta etiqueta-ativa etiqueta-pulso">{t("chatETelas.chat.respondendo")}</span>
            )}
            <span className="flex-1" />
            {!fixo && !movel && (
              <ControleDeOpacidade valor={opacidade} aoMudar={(valor) => mudarPreferencias({ opacidadeDoChat: valor })} />
            )}
            {fixo ? (
              <span className="controles-do-chat" role="group" aria-label={t("chatETelas.chat.controles")}>
                <button
                  type="button"
                  className="botao-do-no"
                  aria-label={t("chatETelas.chat.limparConversa")}
                  title={
                    respondendo
                      ? t("chatETelas.chat.cancelarAntesDeLimpar")
                      : chat.alteracoesAutorizadas
                        ? t("chatETelas.chat.limparTituloAutorizado")
                        : t("chatETelas.chat.limparTitulo")
                  }
                  disabled={respondendo || enviando || desconectado}
                  onClick={() => void limparConversa()}
                >
                  <IconeLimpar />
                </button>
                <button
                  type="button"
                  className="botao-do-no"
                  aria-label={t(outroLado === "esquerda" ? "chatETelas.chat.moverEsquerda" : "chatETelas.chat.moverDireita")}
                  title={t(outroLado === "esquerda" ? "chatETelas.chat.moverEsquerda" : "chatETelas.chat.moverDireita")}
                  onClick={() => mudarPreferencias({ ladoDoChatFixo: outroLado })}
                >
                  <IconeMover />
                </button>
                {aoAlternarFixo !== undefined && (
                  <>
                    <button
                      type="button"
                      className="botao-do-no"
                      aria-label={t("chatETelas.chat.soltarEmbaixo")}
                      title={t("chatETelas.chat.soltarEmbaixoTitulo")}
                      onClick={() => aoAlternarFixo(false)}
                    >
                      <IconeSoltar />
                    </button>
                    {/* Igual ao minimizar das janelas, sempre no canto direito: o chat sai da coluna e fica embaixo, oculto. */}
                    <button
                      type="button"
                      className="botao-do-no"
                      aria-label={t("chatETelas.chat.ocultarChat")}
                      title={t("chatETelas.chat.ocultarChatTitulo")}
                      onClick={() => aoAlternarFixo(false, true)}
                    >
                      <IconeOcultar />
                    </button>
                  </>
                )}
              </span>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => void limparConversa()}
                  disabled={respondendo || enviando || desconectado}
                  title={
                    respondendo
                      ? t("chatETelas.chat.cancelarAntesDeLimpar")
                      : chat.alteracoesAutorizadas
                        ? t("chatETelas.chat.novaConversaAutorizado")
                        : t("chatETelas.chat.novaConversa")
                  }
                >
                  {t("chatETelas.chat.limpar")}
                </button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={ocultar} title={t("chatETelas.chat.ocultarConversaTitulo")}>
                  {t("chatETelas.chat.ocultar")}
                </button>
              </>
            )}
          </header>
          <div
            ref={rolagem}
            className="mensagens-do-chat custom-scrollbar"
            onScroll={() => {
              const elemento = rolagem.current;
              if (elemento !== null) {
                acompanhando.current =
                  elemento.scrollHeight - elemento.scrollTop - elemento.clientHeight < MARGEM_DE_ACOMPANHAMENTO;
              }
            }}
          >
            {!temMensagens && (
              <p className="vazio-do-chat-lateral text-support">
                {t("chatETelas.chat.vazioLateral", { motor: nomeDoMotor })}
              </p>
            )}
            {primeiraVisivel > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => setQuantasMensagens((atual) => atual + MENSAGENS_POR_PAGINA)}
              >
                {t("chatETelas.chat.mostrarAnteriores", { n: Math.min(primeiraVisivel, MENSAGENS_POR_PAGINA) })}
              </button>
            )}
            {chat.mensagens.slice(primeiraVisivel).map((mensagem, posicao) => {
              const indice = primeiraVisivel + posicao;
              return (
              <Fragment key={mensagem.id}>
                <MensagemNaConversa
                  mensagem={mensagem}
                  atividade={mensagem.situacao === "respondendo" ? chat.atividade : null}
                  aoAbrirTerminal={aoAbrirTerminal}
                  temVagaPara={temVagaPara}
                  aoAtualizarOrquestradores={aoAtualizarOrquestradores}
                  // Só quem tem cartões de abrir orquestrador acompanha a lista: as outras não re-renderizam a cada consulta.
                  orquestradores={
                    mensagem.acoes.some((acao) => acao.tipo === "abrir_orquestrador" || acao.tipo === "criar_rotina" || ehAcaoDePausaDoOrquestrador(acao)) ? orquestradores : SEM_ORQUESTRADORES
                  }
                />
                {mensagem.papel === "claude" && mensagem.situacao === "falhou" && mensagem.causaDaFalha === "login_expirado" && (
                  <AvisoDeLoginExpirado
                    variante="chat"
                    // O chat roda no login padrão do Claude Code: o aviso aponta onde entrar.
                    conta={null}
                    ehClaude
                    rotuloDoMotor="Claude Code"
                    detalhe={mensagem.motivoDaFalha}
                    {...repeticaoDaPergunta(chat.mensagens, indice, enviarPergunta)}
                    desabilitado={respondendo || desconectado}
                  />
                )}
                {/* Fora da mensagem memorizada: o cartão depende do estado do chat, não só da mensagem. */}
                {pedidoDeAutorizacao?.mensagemId === mensagem.id && (
                  <CartaoDeAutorizacao
                    autorizacao={pedidoDeAutorizacao.autorizacao}
                    autorizado={chat.alteracoesAutorizadas}
                    desabilitado={respondendo || desconectado}
                    aoEnviarPergunta={enviarPergunta}
                  />
                )}
                {/* Também fora: trava quando chega uma mensagem depois (a resposta já foi dada). */}
                {mensagem.papel === "claude" && mensagem.situacao === "concluida" && mensagem.perguntas.length > 0 && (
                  <CartaoDePergunta
                    perguntas={mensagem.perguntas}
                    respondida={indice < chat.mensagens.length - 1}
                    desabilitado={respondendo || enviando || desconectado}
                    aoResponder={enviarPergunta}
                  />
                )}
              </Fragment>
              );
            })}
          </div>
        </section>
      )}

      {temMensagens && oculta && (
        <button
          type="button"
          className="mostrar-conversa"
          data-area-clicavel
          onClick={() => {
            acompanhando.current = true;
            setOcultaEm(null);
          }}
        >
          {novidadeOculta && <span className="ponto-de-status ponto-de-status-ativo" aria-hidden="true" />}
          {novidadeOculta ? t("chatETelas.chat.respostaNovaMostrar") : t("chatETelas.chat.mostrarConversa")} ({chat.mensagens.length})
        </button>
      )}

      {erroDoModo !== null && (
        <p className="hint-error texto-longo" role="alert" data-area-clicavel>
          {erroDoModo}{" "}
          <button type="button" className="btn btn-sm btn-ghost" onClick={descartarErroDoModo}>
            {t("chatETelas.chat.fechar")}
          </button>
        </p>
      )}

      {/* Escuta/transcrição desativada temporariamente: o aviso (AvisoDaEscuta) deixou de ser montado. */}
      {/* A escuta não tem caixa à parte: só o erro, numa linha com "fechar", acima do campo. */}
      {comEscuta && escuta.erro !== null && (
        <p className="hint-error texto-longo erro-da-escuta" role="alert" data-testid="erro-da-escuta" data-area-clicavel>
          {escuta.erro}{" "}
          <button type="button" className="btn btn-sm btn-ghost" onClick={escuta.descartarErro}>
            {t("chatETelas.chat.fechar")}
          </button>
        </p>
      )}

      <div className="moldura-do-composer" data-area-clicavel>
        <div
          className="composer-do-chat"
          data-testid="composer-do-chat"
          onClick={(evento) => {
            // Clicar em qualquer parte leva o foco ao campo (menos no menu do modelo e no indicador da
            // escuta, cujo menu precisa do foco para fechar no Esc).
            const alvo = evento.target instanceof Element ? evento.target : null;
            if (alvo !== null && alvo.closest('[role="menu"], .indicador-da-escuta, .menu-de-mais-acoes') !== null) {
              return;
            }
            // No microfone o foco fica nele: o Esc ali descarta o ditado.
            if (alvo !== null && alvo.closest(".ditado") !== null) {
              return;
            }
            void focarCampo();
          }}
        >
          {respondendo && !desconectado && (
            // Pausada, a faixa para no meio, esmaecida (como a do orquestrador pausado).
            <div className={pausada ? "faixa-de-progresso faixa-de-progresso-pausada" : "faixa-de-progresso"} />
          )}
          {anexosVisiveis.length > 0 && (
            <div className="miniaturas-do-prompt">
              {anexosVisiveis.map((anexo) => {
                const remover = (): void => {
                  liberarAnexos([anexo]);
                  setAnexos((atuais) => atuais.filter((item) => item.id !== anexo.id));
                };
                return anexo.previa !== null ? (
                  <figure
                    key={anexo.id}
                    className="miniatura"
                    title={`${anexo.nome} · ${formatarBytes(anexo.tamanhoEmBytes)}`}
                  >
                    <img src={anexo.previa} alt={anexo.nome} />
                    <button type="button" className="miniatura-remover" aria-label={t("chatETelas.chat.remover", { nome: anexo.nome })} onClick={remover}>
                      <IconeFechar tamanho={10} />
                    </button>
                  </figure>
                ) : (
                  <ChipDeAnexo
                    key={anexo.id}
                    nome={anexo.nome}
                    rotulo={anexo.rotulo}
                    legado={anexo.legado}
                    tamanhoEmBytes={anexo.tamanhoEmBytes}
                    aoRemover={remover}
                  />
                );
              })}
            </div>
          )}
          {/* A barra: + · campo · ✦ · microfone · indicadores · olho · modelo · enviar · fixar. Na coluna, o campo vai para a linha de cima (CSS). */}
          {menuAberto && (
            <MenuDeComandos
              id={idDoMenu}
              comandos={filtrados}
              ativo={ativo}
              carregando={servidorDeComandos.carregando}
              aoEscolher={(comando) => escolherComando(comando, true)}
              aoApontar={(indice) => parcial !== null && setDestaque({ parcial, indice })}
            />
          )}
          <div className="linha-do-composer">
            <input
              ref={seletorDeArquivos}
              type="file"
              accept={TIPOS_ACEITOS_NO_SELETOR}
              multiple
              hidden
              onChange={(evento) => {
                void anexar([...(evento.target.files ?? [])]);
                evento.target.value = "";
              }}
            />
            <button
              type="button"
              className="botao-icone botao-de-anexar"
              aria-label={t("chatETelas.chat.anexar")}
              title={t("chatETelas.chat.anexarTitulo")}
              onClick={() => seletorDeArquivos.current?.click()}
            >
              <IconeAnexar />
            </button>
            <textarea
              ref={campo}
              rows={1}
              className="campo-do-chat"
              value={texto}
              readOnly={melhoria.melhorando}
              aria-busy={melhoria.melhorando}
              onChange={(evento) => {
                setTexto(evento.target.value);
                // Apagar o campo tira a marca da escuta: o que for escrito depois é do usuário.
                if (evento.target.value === "") {
                  setOrigemDoComposer(null);
                }
                ajustarAltura();
              }}
              onKeyDown={aoTeclar}
              aria-controls={menuAberto ? idDoMenu : undefined}
              aria-activedescendant={destacado !== undefined ? idDoItemDeComando(idDoMenu, ativo) : undefined}
              onPointerDown={() => {
                // Janela não focável: ela precisa virar focável antes de o campo receber o teclado.
                if (modoAtivo) {
                  void focarCampo();
                }
              }}
              onPaste={aoColar}
              placeholder={placeholder}
              title={dicaDoCampo}
              aria-label={t("chatETelas.chat.perguntaPara", { motor: nomeDoMotor })}
            />
            {/* Melhorando, o "cancelar" fica à vista; o "melhorar" mora no menu ⋯. */}
            {melhoria.melhorando && <BotaoDeMelhorar melhoria={melhoria} desabilitado={false} nomeDoMotor={nomeDasChamadasCurtas} />}
            <BotaoDeDitado destino={t("chatETelas.chat.destinoMensagem")} className="ditado-a-direita" aoTranscrever={receberDitado} />
            {chat.alteracoesAutorizadas && (
              <span
                className="selo-de-autorizacao"
                role="group"
                aria-label={t("chatETelas.chat.autorizadas")}
                title={t("chatETelas.chat.autorizadasTitulo")}
              >
                <IconeEscudo />
                <button
                  type="button"
                  className="revogar-autorizacao"
                  aria-label={t("chatETelas.chat.revogar")}
                  title={t("chatETelas.chat.revogarTitulo")}
                  disabled={revogando || desconectado}
                  onClick={() => void revogarAutorizacao()}
                >
                  <IconeFechar tamanho={9} />
                </button>
              </span>
            )}
            <span className="espaco-do-composer" />
            {modoDisponivel && (
              <button
                type="button"
                className="botao-entrar-modo-invisivel"
                aria-label={t("chatETelas.chat.modoInvisivel")}
                aria-pressed={modoAtivo}
                title={
                  modoAtivo
                    ? t("chatETelas.chat.modoInvisivelAtivo")
                    : t("chatETelas.chat.modoInvisivelInativo", { motor: nomeDoMotor })
                }
                onClick={() => void (modoAtivo ? sairDoModo() : entrarNoModo())}
              >
                <IconeOlho cortado={modoAtivo} />
                {modoAtivo && <span className="ponto-tela-vista" aria-hidden="true" />}
              </button>
            )}
            {/* Escuta/transcrição desativada temporariamente: o botão de fones ("Escuta do áudio"), o
                indicador flutuante e o botão "Transcrição" deixaram de ser montados. */}
            <SeletorDeModelo
              preferencias={chat.preferencias}
              modeloUsado={ultimoModeloUsado(chat)}
              motorDoAutomatico={motoresDoChat.automatico}
              desabilitado={desconectado}
              campo={campo}
              aoAlterar={aoMudarPreferencias}
              aoFalhar={setErro}
            />
            {/* Só o ícone (⏸ / ▶), como o do terminal; no Windows não há como congelar, e o botão não aparece. */}
            {respondendo && chat.podePausar && (
              <button
                type="button"
                className="btn btn-sm btn-outline botao-de-pausa"
                title={pausada ? t("chatETelas.chat.continuarResposta") : t("chatETelas.chat.pausarResposta")}
                aria-label={pausada ? t("chatETelas.chat.continuarResposta") : t("chatETelas.chat.pausarResposta")}
                aria-busy={alternandoPausa}
                onClick={() => void alternarPausa()}
                disabled={alternandoPausa || cancelando || desconectado}
              >
                {pausada ? <IconeContinuar /> : <IconePausar />}
              </button>
            )}
            {respondendo ? (
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={() => void cancelar()}
                disabled={cancelando || desconectado}
              >
                {cancelando ? t("chatETelas.chat.cancelando") : t("chatETelas.chat.cancelar")}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-sm btn-cta"
                onClick={() => void enviar()}
                disabled={!temConteudo || enviando || desconectado || melhoria.melhorando}
              >
                {enviando ? "…" : <>{t("chatETelas.pergunta.enviar")}<IconeEnter /></>}
              </button>
            )}
            {/* O menu ⋯, no fim da barra: as ações menos usadas (a coluna tem os controles no cabeçalho). */}
            <MenuDeMaisAcoes itens={itensDoMenu} campo={campo} />
          </div>
          {/* Logo abaixo da barra do ▶: o risco de continuar depois de uma pausa longa. */}
          {pausadaDesde !== null && <AvisoDePausaLonga desde={pausadaDesde} />}
          {dica !== null && (
            <LinhaDeDica texto={dica} className="mono hint px-3" />
          )}
          {/* Escuta/transcrição desativada temporariamente: a nota "Pergunta da escuta" deixou de ser montada. */}
          <AvisoDaMelhoria melhoria={melhoria} className="px-3" nomeDoMotor={nomeDasChamadasCurtas} />
          {aviso !== null && (
            <p className="hint px-3" role="status" data-testid="aviso-curto-do-chat">
              {aviso}
            </p>
          )}
          {(erro ?? erroAoCarregar) !== null && (
            <p className="hint-error texto-longo px-3" role="alert">
              {erro ?? t("chatETelas.chat.erroCarregar", { mensagem: erroAoCarregar ?? "" })}
            </p>
          )}
        </div>
      </div>
      {movel && (
        <button
          type="button"
          className="alca-de-redimensionar-do-chat"
          data-area-clicavel
          aria-label={t("chatETelas.chat.redimensionar")}
          title={t("chatETelas.chat.redimensionarTitulo")}
          onPointerDown={(evento) => comecarGesto("redimensionar", evento)}
          onPointerMove={andarNoGesto}
          onPointerUp={() => terminarGesto(true)}
          onPointerCancel={() => terminarGesto(false)}
          onLostPointerCapture={() => terminarGesto(true)}
        />
      )}
    </Raiz>
  );
}
