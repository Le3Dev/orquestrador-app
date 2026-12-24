import {
  type ClipboardEvent,
  type KeyboardEvent,
  memo,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  type ComandoDoPrompt,
  type DadosDoPedidoNaFila,
  LIMITE_DA_FILA,
  type ModoDoTurno,
} from "../../shared/api/tipos";
import {
  aceitaArgumento,
  acharComando,
  ATALHO_DE_TEXTO,
  avisoDeComandoDesconhecido,
  comandosDoApp,
  type ComandoDigitado,
  dicaDoComando,
  dicaDePedidoGrande,
  filtrarComandos,
  idDoItemDeComando,
  juntarComandos,
  lerComandoDigitado,
  nomeSendoDigitado,
  pedeArgumento,
  textoCompletado,
} from "../../shared/comandosDoPrompt";
import { useComandosDoPrompt } from "../../shared/hooks/useComandosDoPrompt";
import { useFilaAnimada } from "../../shared/canvas/filaAnimada";
import { juntarDitado } from "../../shared/ditado/texto";
import { formatarBytes } from "../../shared/formatacao";
import { useHistoricoDoPrompt } from "../../shared/hooks/useHistoricoDoPrompt";
import { useMelhorarPrompt } from "../../shared/hooks/useMelhorarPrompt";
import { type AnexoPendente, arquivosColados, TIPOS_ACEITOS_NO_SELETOR } from "../../shared/anexos";
import { BotaoDeDitado } from "../BotaoDeDitado";
import { ChipDeAnexo } from "../ChipDeAnexo";
import { IconeAnexo, IconeEnter, IconeFechar } from "../Icones";
import { AvisoDaMelhoria, BotaoDeMelhorar } from "../MelhoriaDoPrompt";
import { LinhaDeDica } from "./LinhaDeDica";
import { MenuDeComandos } from "./MenuDeComandos";
import "../../theme/animacao-fila.css";
import "../../theme/comandos-de-barra.css";
import { t } from "../../i18n";

const ALTURA_MAXIMA = 140;
const SEM_ENVIADOS: readonly string[] = [];
const AVISO_DA_LISTA_QUE_FALHOU = t("chatETelas.comandosDeBarra.listaFalhou", { atalho: ATALHO_DE_TEXTO });

/** Onde o /model e o /effort abrem o menu de modelo da janela. */
export type VistaDoModelo = "raiz" | "esforco";

/** O que o terminal pode fazer no prompt de fora dele. */
export interface ControleDoPrompt {
  /** Acrescenta o texto ao fim do prompt (numa linha nova, se já houver texto) e foca o campo. Não envia. */
  acrescentarTexto: (texto: string) => void;
}

function acrescentar(atual: string, novo: string): string {
  if (atual.trim() === "") {
    return novo;
  }
  return atual.endsWith("\n") ? `${atual}${novo}` : `${atual}\n${novo}`;
}

/** A primeira linha do pedido, para caber numa linha da fila (o texto inteiro vai no `title`). */
function trechoDoPedido(texto: string): string {
  const linhas = texto.trim().split("\n");
  const primeira = linhas[0] ?? "";
  return linhas.length > 1 ? `${primeira} …` : primeira;
}

interface PropsDaFila {
  fila: readonly DadosDoPedidoNaFila[];
  /** Nenhum pedido rodando e pedidos à espera: a fila só anda com "enviar agora". */
  pausada: boolean;
  /** O pedido anterior acabou de terminar bem e o servidor está mandando o próximo. */
  enviandoProximo: boolean;
  desconectado: boolean;
  aoRemover: (pedidoId: string) => void;
  aoEnviarAgora: (pedidoId: string) => void;
}

/**
 * A fila de pedidos, compacta, acima do prompt: número, trecho do texto, o
 * selo do Plan Mode e o X para tirar da fila. Pausada, o primeiro ganha o
 * "enviar agora".
 */
function FilaDePedidos({ fila, pausada, enviandoProximo, desconectado, aoRemover, aoEnviarAgora }: PropsDaFila) {
  const itens = useFilaAnimada(fila);
  if (itens.length === 0) {
    return null;
  }
  const proximo = itens.find((item) => !item.saindo);
  return (
    <section className="fila-de-pedidos flex flex-col gap-0.5 px-3 pt-2" aria-label={t("canvasNos.prompt.filaAria")}>
      <p className="mono flex items-center gap-1.5 text-muted">
        {pausada ? (
          <span className="text-warning">{t("canvasNos.prompt.filaPausada")}</span>
        ) : (
          <span>{enviandoProximo ? t("canvasNos.prompt.enviandoProximo") : t("canvasNos.prompt.naFila")}</span>
        )}
        <span>
          · {fila.length}/{LIMITE_DA_FILA}
        </span>
        <span className="truncate">
          {pausada
            ? t("canvasNos.prompt.filaSemPedido")
            : enviandoProximo
              ? t("canvasNos.prompt.anteriorOk")
              : t("canvasNos.prompt.saiSozinha")}
        </span>
      </p>
      <ol className="custom-scrollbar flex max-h-24 flex-col overflow-y-auto">
        {itens.map((item) => {
          const { pedido, numero, saindo } = item;
          const primeiro = item === proximo;
          return (
            <li
              key={pedido.id}
              className={`fila-item mono flex min-h-5 items-center gap-2 text-caption ${item.novo ? "fila-item-novo" : ""} ${saindo ? "fila-item-saindo" : ""}`}
              aria-hidden={saindo ? true : undefined}
            >
              <span className="w-4 shrink-0 text-right text-muted">{numero}</span>
              {pedido.modo === "planejamento" && (
                <span className="shrink-0 rounded border border-border px-1 text-[10px] text-info">{t("canvasNos.prompt.planMode")}</span>
              )}
              <span className="min-w-0 flex-1 truncate" title={pedido.texto}>
                {trechoDoPedido(pedido.texto)}
              </span>
              {pedido.anexos !== undefined && pedido.anexos.length > 0 && (
                <span
                  className="shrink-0 text-[10px] text-muted"
                  title={pedido.anexos.map((anexo) => anexo.nome).join(", ")}
                  aria-label={t("canvasNos.prompt.anexosAria", { n: pedido.anexos.length })}
                >
                  {`📎 ${pedido.anexos.length}`}
                </span>
              )}
              {primeiro && !pausada && <span className="fila-selo-proximo shrink-0 text-[10px] uppercase text-active">{t("canvasNos.prompt.proximo")}</span>}
              {pausada && primeiro && (
                <button
                  type="button"
                  className="shrink-0 rounded px-1.5 text-active hover:bg-surface-3 disabled:opacity-50"
                  disabled={desconectado || saindo}
                  title={t("canvasNos.prompt.enviarAgoraTitle")}
                  onClick={() => aoEnviarAgora(pedido.id)}
                >
                  {t("canvasNos.prompt.enviarAgora")}
                </button>
              )}
              <button
                type="button"
                className="grid h-5 w-5 shrink-0 place-items-center rounded text-muted hover:bg-surface-3 hover:text-error disabled:opacity-50"
                disabled={desconectado || saindo}
                aria-label={t("canvasNos.prompt.removerAria", { numero })}
                title={t("canvasNos.prompt.removerTitle")}
                onClick={() => aoRemover(pedido.id)}
              >
                <IconeFechar tamanho={11} />
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

interface Props {
  /** O nome da pasta do projeto do orquestrador: vai junto no "melhorar o pedido" (✨). */
  pasta: string;
  /** Servidor fora do ar: dá para escrever, mas não para enviar nem cancelar. */
  desconectado: boolean;
  trabalhando: boolean;
  cancelando: boolean;
  /** Modo do próximo pedido: "planejamento" é o Plan Mode. */
  modo: ModoDoTurno;
  aoAlternarModo: () => void;
  /** O campo de texto, para quem está fora poder focá-lo (ex.: "Ajustar plano"). */
  campo: RefObject<HTMLTextAreaElement | null>;
  /** Preenchido pelo prompt: o terminal acrescenta texto por ele (ex.: uma nota arrastada). */
  controle?: RefObject<ControleDoPrompt | null>;
  /** Imagens (miniaturas) e documentos (etiquetas) anexados e ainda não enviados. */
  anexos: readonly AnexoPendente[];
  aoAnexar: (arquivos: File[]) => void;
  aoRemoverAnexo: (id: string) => void;
  /** Devolve se a mensagem foi aceita; só então o campo é limpo. */
  aoEnviar: (texto: string) => Promise<boolean>;
  /** Com um pedido rodando, o Enter põe o texto na fila. Devolve se o servidor aceitou; só então o campo é limpo. */
  aoEnfileirar: (texto: string) => Promise<boolean>;
  /** Os pedidos à espera, na ordem em que vão sair; a mesma referência enquanto não mudam. */
  fila: readonly DadosDoPedidoNaFila[];
  /**
   * O último pedido acabou de terminar bem e o servidor está mandando o
   * próximo da fila: ela não está pausada, só a caminho. Padrão: falso.
   */
  proximoDaFilaACaminho?: boolean;
  aoRemoverDaFila: (pedidoId: string) => void;
  aoEnviarDaFila: (pedidoId: string) => void;
  /** "/clear": começa uma conversa nova. Devolve se o servidor aceitou; só então o campo é limpo. */
  aoLimparConversa: () => Promise<boolean>;
  aoCancelar: () => void;
  /**
   * O Orquestrador está pausado (congelado ou à espera da retomada). Enviar
   * volta a valer: tira da pausa e manda a mensagem junto. Padrão: falso.
   */
  pausado?: boolean;
  /** Pausar ou continuar já foi pedido e o servidor ainda não respondeu. Padrão: falso. */
  alternandoPausa?: boolean;
  aoPausar: () => void;
  aoContinuar: () => void;
  /**
   * O texto com que o campo nasce: o que estava escrito quando o terminal
   * entrou ou saiu da tela cheia (o prompt é montado de novo). Só vale na
   * montagem. Padrão: vazio.
   */
  textoInicial?: string;
  /**
   * Chave do ditado (ex.: `orquestrador:<id>`): com ela, a gravação e a
   * transcrição sobrevivem ao prompt ser montado de novo (tela cheia), e o
   * texto chega ao campo novo.
   */
  chaveDoDitado?: string;
  /** O Orquestrador: com ele, a "/" traz também os comandos do motor (`GET /comandos`). Sem ele, só os do app. */
  orquestradorId?: string;
  /** Muda quando a lista de comandos pode ter mudado (o motor, o fim de um pedido): a próxima "/" busca de novo. */
  chaveDosComandos?: string;
  /** Um comando do motor (`turno` ou `protocolo`), com a barra e o argumento. Devolve se o servidor aceitou. */
  aoEnviarComando?: (texto: string) => Promise<boolean>;
  /** /btw: a pergunta de lado, que não entra na conversa. Devolve se o servidor aceitou. */
  aoPerguntarDeLado?: (pergunta: string) => Promise<boolean>;
  /** /model e /effort: abre o menu de modelo da janela na vista pedida. */
  aoAbrirModelo?: (vista: VistaDoModelo) => void;
  /**
   * O que o usuário já enviou nesta conversa, do mais antigo para o mais
   * recente: o ↑ os traz de volta, como no terminal. A mesma referência
   * enquanto não mudam. Padrão: nenhum.
   */
  enviados?: readonly string[];
}

/**
 * Linha de comando do terminal: Enter envia, Shift+Enter quebra linha, Esc
 * cancela o pedido em andamento e Shift+Tab liga/desliga o Plan Mode. Imagens e
 * documentos entram colando (Ctrl+V), pelo botão de anexo ou arrastando para o terminal.
 * Continua editável durante o trabalho: aí o Enter põe o pedido na fila (com
 * o modo, com ou sem anexos), que sai sozinha quando o pedido atual termina
 * bem. A "/" no começo abre o menu de comandos (setas, Enter, Tab e Esc): os do
 * app (/clear, /plan, /model, /effort, /btw) e os do motor, que vão ao servidor.
 * Um texto com cara de comando que não está na lista não é enviado; Alt+Enter o
 * manda como texto comum. Pausado, o Enter envia normalmente (o
 * servidor tira da pausa e manda junto). O microfone dita o pedido por voz. O ✨ reescreve o pedido para ficar mais
 * claro (não envia; "desfazer" volta o texto) e só fica livre sem pedido rodando.
 * Com o menu fechado, ↑ na primeira linha traz os envios anteriores e ↓ na
 * última volta até o rascunho, como no terminal.
 *
 * Memorizado: novidades de outros terminais não o re-renderizam (o terminal
 * passa as funções estáveis).
 */
export const PromptDoTerminal = memo(function PromptDoTerminal({
  pasta,
  desconectado,
  trabalhando,
  cancelando,
  modo,
  aoAlternarModo,
  campo,
  controle,
  anexos,
  aoAnexar,
  aoRemoverAnexo,
  aoEnviar,
  aoEnfileirar,
  fila,
  proximoDaFilaACaminho = false,
  aoRemoverDaFila,
  aoEnviarDaFila,
  aoLimparConversa,
  aoCancelar,
  aoPausar,
  aoContinuar,
  alternandoPausa = false,
  pausado = false,
  textoInicial = "",
  chaveDoDitado,
  orquestradorId,
  chaveDosComandos = "",
  aoEnviarComando,
  aoPerguntarDeLado,
  aoAbrirModelo,
  enviados = SEM_ENVIADOS,
}: Props) {
  const [texto, setTexto] = useState(textoInicial);
  const [enviando, setEnviando] = useState(false);
  // O texto em que o Esc fechou o menu: digitar de novo o reabre.
  const [menuDispensadoEm, setMenuDispensadoEm] = useState<string | null>(null);
  // O item em destaque, valendo para o pedaço do nome em que as setas o escolheram.
  const [destaque, setDestaque] = useState<{ parcial: string; indice: number } | null>(null);
  // Aviso curto (comando desconhecido, indisponível): vale enquanto o texto for o mesmo.
  const [aviso, setAviso] = useState<{ texto: string; para: string } | null>(null);
  const idDoMenu = useId();
  // Pausado, o pedido não roda: o Enter envia em vez de pôr na fila.
  const rodando = trabalhando && !pausado;
  // Pausado ainda há um pedido pela metade: o /clear e o Esc valem como durante o trabalho.
  const comPedido = trabalhando || pausado;
  const seletor = useRef<HTMLInputElement>(null);
  const temConteudo = texto.trim() !== "" || anexos.length > 0;
  const planejando = modo === "planejamento";
  const enviandoProximoDaFila = !trabalhando && fila.length > 0 && proximoDaFilaACaminho;
  const filaPausada = !trabalhando && fila.length > 0 && !enviandoProximoDaFila;

  const comecaComBarra = texto.trimStart().startsWith("/");
  const servidor = useComandosDoPrompt(orquestradorId, chaveDosComandos, comecaComBarra);
  const comModelo = aoAbrirModelo !== undefined;
  const comBtw = aoPerguntarDeLado !== undefined;
  const comandos = useMemo(
    () => juntarComandos(comandosDoApp({ comPedido, comModelo, comBtw }), servidor.comandos),
    [comPedido, comModelo, comBtw, servidor.comandos],
  );
  const parcial = nomeSendoDigitado(texto);
  const filtrados = useMemo(() => (parcial === null ? [] : filtrarComandos(comandos, parcial)), [comandos, parcial]);
  const menuAberto = parcial !== null && menuDispensadoEm !== texto && (filtrados.length > 0 || servidor.carregando);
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
  // "/btw pergunta": o botão vira "perguntar", mesmo com um pedido rodando (não vai para a fila).
  const perguntaDeLado = comandoDigitado?.acao === "btw" && comandoDigitado.disponivel && /^\s*\/\S+\s/.test(texto);
  const avisoAtual = aviso !== null && aviso.para === texto ? aviso.texto : null;
  const dica =
    avisoAtual ??
    (destacado !== undefined
      ? dicaDoComando(destacado, false, destacadoExato)
      : comandoDigitado !== undefined && digitado !== null
        ? dicaDoComando(comandoDigitado, digitado.argumento !== "")
        : digitado !== null && !servidor.carregando && parcial !== null && menuDispensadoEm !== texto
          ? servidor.falhou
            ? AVISO_DA_LISTA_QUE_FALHOU
            : avisoDeComandoDesconhecido(digitado.nome)
          : dicaDePedidoGrande(texto, modo));
  const dicaDeAviso = avisoAtual !== null || (destacado !== undefined && !destacado.disponivel);

  const ajustarAltura = useCallback((): void => {
    const elemento = campo.current;
    if (elemento === null) {
      return;
    }
    if (elemento.value === "") {
      // Vazio: o scrollHeight conta o placeholder quebrado em várias linhas; volta à altura de 1 linha.
      elemento.style.height = "";
      return;
    }
    elemento.style.height = "auto";
    elemento.style.height = `${Math.min(elemento.scrollHeight, ALTURA_MAXIMA)}px`;
  }, [campo]);

  // Toda mudança de texto (enviar, enfileirar, Esc, /clear, ditado, melhoria) reajusta a altura.
  useLayoutEffect(() => {
    ajustarAltura();
  }, [texto, ajustarAltura]);

  // A largura do nó muda a quebra de linha: reajusta ao redimensionar.
  useEffect(() => {
    const elemento = campo.current;
    if (elemento === null || typeof ResizeObserver === "undefined") {
      return undefined;
    }
    let largura = elemento.clientWidth;
    const observador = new ResizeObserver(() => {
      if (elemento.clientWidth !== largura) {
        largura = elemento.clientWidth;
        ajustarAltura();
      }
    });
    observador.observe(elemento);
    return () => observador.disconnect();
  }, [campo, ajustarAltura]);

  useImperativeHandle(
    controle,
    () => ({
      acrescentarTexto: (novo: string) => {
        setTexto((atual) => acrescentar(atual, novo));
        campo.current?.focus();
        // Depois de o React pôr o texto no campo: altura nova e cursor no fim.
        requestAnimationFrame(() => {
          ajustarAltura();
          const elemento = campo.current;
          elemento?.setSelectionRange(elemento.value.length, elemento.value.length);
        });
      },
    }),
    [campo, ajustarAltura],
  );

  /** O ✨ troca o texto do campo (e o "desfazer" o devolve); não envia nada. */
  const trocarTexto = useCallback(
    (novo: string): void => {
      setTexto(novo);
      requestAnimationFrame(ajustarAltura);
    },
    [ajustarAltura],
  );
  const melhoria = useMelhorarPrompt({ texto, aoTrocarTexto: trocarTexto, onde: "orquestrador", pasta });
  const historico = useHistoricoDoPrompt({
    enviados,
    texto,
    campo,
    aoTrocarTexto: (novo) => {
      // Um envio antigo com "/" volta com o menu fechado: as setas seguem no histórico.
      setMenuDispensadoEm(novo);
      trocarTexto(novo);
    },
  });

  async function limparConversa(): Promise<void> {
    // Durante um pedido o servidor recusaria: a dica já avisa, então nada acontece.
    if (comPedido || enviando || desconectado) {
      return;
    }
    setEnviando(true);
    try {
      if (await aoLimparConversa()) {
        historico.registrar(texto);
        setTexto("");
        requestAnimationFrame(ajustarAltura);
      }
    } finally {
      setEnviando(false);
    }
  }

  /** Com um pedido rodando: o texto e/ou os anexos vão para a fila, com o modo; o terminal limpa os anexos. */
  async function enfileirar(): Promise<void> {
    if (!temConteudo) {
      return;
    }
    setEnviando(true);
    try {
      if (await aoEnfileirar(texto)) {
        historico.registrar(texto);
        setTexto("");
        requestAnimationFrame(ajustarAltura);
      }
    } finally {
      setEnviando(false);
    }
  }

  /** O comando rodou: entra no histórico e o campo esvazia. */
  function limparCampo(): void {
    historico.registrar(texto);
    setTexto("");
    requestAnimationFrame(ajustarAltura);
  }

  /** Chama o servidor e, se ele aceitar, esvazia o campo; recusado, o texto fica para corrigir. */
  async function rodarNoServidor(chamada: () => Promise<boolean>): Promise<void> {
    if (enviando || desconectado) {
      return;
    }
    setEnviando(true);
    try {
      if (await chamada()) {
        limparCampo();
      }
    } finally {
      setEnviando(false);
    }
  }

  /** Roda o comando escolhido. Os anexos e o modo ficam para o próximo pedido. */
  async function executar(comando: ComandoDoPrompt, argumento: string): Promise<void> {
    if (comando.acao === "btw") {
      if (aoPerguntarDeLado !== undefined) {
        await rodarNoServidor(() => aoPerguntarDeLado(argumento));
      }
      return;
    }
    if (comando.acao === "turno" || comando.acao === "protocolo") {
      if (aoEnviarComando === undefined) {
        setAviso({ texto: t("chatETelas.comandosDeBarra.naoRodaNestaJanela", { nome: comando.nome }), para: texto });
        return;
      }
      const completo = `/${comando.nome}${argumento === "" ? "" : ` ${argumento}`}`;
      await rodarNoServidor(() => aoEnviarComando(completo));
      return;
    }
    switch (comando.nome.toLowerCase()) {
      case "clear":
        await limparConversa();
        return;
      case "plan":
        aoAlternarModo();
        limparCampo();
        return;
      case "model":
      case "effort":
        if (aoAbrirModelo !== undefined) {
          limparCampo();
          aoAbrirModelo(comando.nome.toLowerCase() === "model" ? "raiz" : "esforco");
          return;
        }
        break;
      default:
        break;
    }
    setAviso({ texto: t("chatETelas.comandosDeBarra.naoRodaNestaJanela", { nome: comando.nome }), para: texto });
  }

  /** O item do menu: indisponível só avisa; o clique e o Tab só completam o comando no campo; o Enter roda. */
  function escolher(comando: ComandoDoPrompt, soCompletar = false): void {
    if (!comando.disponivel) {
      setAviso({ texto: dicaDoComando(comando, false), para: texto });
      return;
    }
    if (pedeArgumento(comando) || soCompletar) {
      setTexto(textoCompletado(comando));
      campo.current?.focus();
      return;
    }
    void executar(comando, "");
  }

  /** Enter num texto com cara de comando: só roda o que está na lista e disponível; o resto vira aviso. */
  async function rodarComandoDigitado({ nome, argumento }: ComandoDigitado): Promise<void> {
    const comando = acharComando(comandos, nome);
    if (comando === undefined) {
      // A lista ainda está chegando: o Enter espera por ela.
      if (!servidor.carregando) {
        setAviso({ texto: servidor.falhou ? AVISO_DA_LISTA_QUE_FALHOU : avisoDeComandoDesconhecido(nome), para: texto });
      }
      return;
    }
    if (!comando.disponivel) {
      setAviso({ texto: dicaDoComando(comando, false), para: texto });
      return;
    }
    if (pedeArgumento(comando) && argumento === "") {
      setTexto(textoCompletado(comando));
      return;
    }
    if (comando.acao === "app" && !aceitaArgumento(comando) && argumento !== "") {
      setAviso({ texto: t("chatETelas.comandosDeBarra.naoRecebeTexto", { nome: comando.nome, atalho: ATALHO_DE_TEXTO }), para: texto });
      return;
    }
    await executar(comando, argumento);
  }

  /** Enter envia; `comoTexto` (Alt+Enter) manda até um texto com cara de comando como pedido comum. */
  async function enviar(comoTexto = false): Promise<void> {
    // Antes da trava do envio: um comando não é um pedido.
    const comando = comoTexto ? null : lerComandoDigitado(texto);
    if (comando !== null) {
      await rodarComandoDigitado(comando);
      return;
    }
    if (!temConteudo || enviando || desconectado || melhoria.melhorando) {
      return;
    }
    if (rodando) {
      await enfileirar();
      return;
    }
    setEnviando(true);
    try {
      if (await aoEnviar(texto)) {
        historico.registrar(texto);
        setTexto("");
        requestAnimationFrame(ajustarAltura);
      }
    } finally {
      setEnviando(false);
    }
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
      // Fecha só o menu; o próximo Esc volta a cancelar o pedido.
      evento.preventDefault();
      setMenuDispensadoEm(texto);
      return true;
    }
    const escolhido = filtrados[ativo];
    if (escolhido !== undefined && ((evento.key === "Enter" && !evento.shiftKey && !evento.altKey) || evento.key === "Tab")) {
      evento.preventDefault();
      // "/context" com o "/context7-mcp" em destaque: o Enter completa, não roda a skill de outro nome.
      escolher(escolhido, evento.key === "Tab" || !destacadoExato);
      return true;
    }
    return false;
  }

  function aoTeclar(evento: KeyboardEvent<HTMLTextAreaElement>): void {
    // Como no Claude Code. Sem o preventDefault, o foco sairia do campo.
    if (evento.key === "Tab" && evento.shiftKey) {
      evento.preventDefault();
      aoAlternarModo();
      return;
    }
    if (aoTeclarNoMenu(evento) || historico.aoTeclar(evento)) {
      return;
    }
    // Tab completa o comando já escolhido pelo nome inteiro ("/btw" vira "/btw ", "/compact" vira "/compact ").
    if (evento.key === "Tab" && comandoDigitado !== undefined && digitado?.argumento === "" && aceitaArgumento(comandoDigitado)) {
      evento.preventDefault();
      setTexto(textoCompletado(comandoDigitado));
      return;
    }
    if (evento.key === "Enter" && evento.altKey && !evento.shiftKey) {
      evento.preventDefault();
      void enviar(true);
      return;
    }
    if (evento.key === "Enter" && !evento.shiftKey) {
      evento.preventDefault();
      void enviar();
    }
    if (evento.key === "Escape" && comPedido && !cancelando && !desconectado) {
      evento.preventDefault();
      aoCancelar();
    }
  }

  function receberDitado(ditado: string): void {
    const elemento = campo.current;
    const selecao =
      elemento === null ? undefined : { inicio: elemento.selectionStart, fim: elemento.selectionEnd };
    setTexto((atual) => {
      const novo = juntarDitado(atual, ditado, selecao);
      if (elemento !== null && selecao !== undefined && selecao.inicio !== atual.length) {
        const posicao = novo.length - (atual.length - selecao.fim);
        requestAnimationFrame(() => {
          elemento.setSelectionRange(posicao, posicao);
          ajustarAltura();
        });
      }
      return novo;
    });
    requestAnimationFrame(ajustarAltura);
    campo.current?.focus();
  }

  function aoColar(evento: ClipboardEvent<HTMLTextAreaElement>): void {
    const arquivos = arquivosColados(evento.clipboardData);
    if (arquivos.length > 0) {
      evento.preventDefault();
      aoAnexar(arquivos);
    }
  }

  return (
    <div className="area-do-prompt nodrag nowheel">
      {menuAberto && (
        <MenuDeComandos
          id={idDoMenu}
          comandos={filtrados}
          ativo={ativo}
          carregando={servidor.carregando}
          aoEscolher={(comando) => escolher(comando, true)}
          aoApontar={(indice) => parcial !== null && setDestaque({ parcial, indice })}
        />
      )}
      <FilaDePedidos
        fila={fila}
        pausada={filaPausada}
        enviandoProximo={enviandoProximoDaFila}
        desconectado={desconectado}
        aoRemover={aoRemoverDaFila}
        aoEnviarAgora={aoEnviarDaFila}
      />
      {anexos.length > 0 && (
        <div className="miniaturas-do-prompt">
          {anexos.map((anexo) =>
            anexo.previa !== null ? (
              <figure key={anexo.id} className="miniatura" title={`${anexo.nome} · ${formatarBytes(anexo.tamanhoEmBytes)}`}>
                <img src={anexo.previa} alt={anexo.nome} />
                <button
                  type="button"
                  className="miniatura-remover"
                  aria-label={t("canvasNos.prompt.removerAnexoAria", { nome: anexo.nome })}
                  onClick={() => aoRemoverAnexo(anexo.id)}
                >
                  <IconeFechar tamanho={11} />
                </button>
              </figure>
            ) : (
              <ChipDeAnexo
                key={anexo.id}
                nome={anexo.nome}
                rotulo={anexo.rotulo}
                legado={anexo.legado}
                tamanhoEmBytes={anexo.tamanhoEmBytes}
                aoRemover={() => aoRemoverAnexo(anexo.id)}
              />
            ),
          )}
        </div>
      )}
      <div className="prompt-do-terminal">
        <span className={planejando ? "text-info" : "text-active"}>❯</span>
        <textarea
          ref={campo}
          rows={1}
          value={texto}
          readOnly={melhoria.melhorando}
          aria-busy={melhoria.melhorando}
          onChange={(evento) => {
            setTexto(evento.target.value);
            ajustarAltura();
          }}
          onKeyDown={aoTeclar}
          onPaste={aoColar}
          placeholder={
            desconectado
              ? t("canvasNos.prompt.phDesconectado")
              : pausado
                ? t("canvasNos.prompt.phPausado")
                : trabalhando
                ? t("canvasNos.prompt.phTrabalhando")
                : planejando
                  ? t("canvasNos.prompt.phPlano")
                  : t("canvasNos.prompt.phPadrao")
          }
          aria-label={t("canvasNos.prompt.mensagemAria")}
          aria-autocomplete="list"
          aria-controls={menuAberto ? idDoMenu : undefined}
          aria-activedescendant={destacado !== undefined ? idDoItemDeComando(idDoMenu, ativo) : undefined}
        />
        <input
          ref={seletor}
          type="file"
          accept={TIPOS_ACEITOS_NO_SELETOR}
          multiple
          hidden
          onChange={(evento) => {
            aoAnexar([...(evento.target.files ?? [])]);
            evento.target.value = "";
          }}
        />
        <BotaoDeMelhorar
          melhoria={melhoria}
          desabilitado={texto.trim() === "" || desconectado || rodando || enviando}
        />
        <BotaoDeDitado destino={t("canvasNos.prompt.destinoDitado")} aoTranscrever={receberDitado} chave={chaveDoDitado} />
        <button
          type="button"
          className="botao-icone"
          title={t("canvasNos.prompt.anexarTitle")}
          aria-label={t("canvasNos.prompt.anexarAria")}
          onClick={() => seletor.current?.click()}
        >
          <IconeAnexo />
        </button>
        {perguntaDeLado ? (
          <button
            type="button"
            className="btn btn-sm btn-cta"
            title={t("chatETelas.comandosDeBarra.perguntarTitle")}
            onClick={() => void enviar()}
            disabled={digitado?.argumento === "" || enviando || desconectado}
          >
            {enviando ? "…" : <>{t("chatETelas.comandosDeBarra.perguntar")}<IconeEnter /></>}
          </button>
        ) : comPedido && (
          <button
            type="button"
            className="btn btn-sm btn-outline"
            onClick={pausado ? aoContinuar : aoPausar}
            disabled={alternandoPausa || cancelando || desconectado}
            aria-label={pausado ? t("chatETelas.pausa.tituloContinuar") : t("chatETelas.pausa.tituloPausar")}
          >
            {pausado ? t("chatETelas.terminal.continuar") : t("chatETelas.terminal.pausar")}
          </button>
        )}
        {comPedido && !perguntaDeLado && (
          <button
            type="button"
            className="btn btn-sm btn-danger"
            onClick={aoCancelar}
            disabled={cancelando || desconectado}
          >
            {cancelando ? t("chatETelas.terminal.cancelando") : t("chatETelas.terminal.cancelar")}
          </button>
        )}
        {!rodando && !perguntaDeLado && (
          <button
            type="button"
            className="btn btn-sm btn-cta"
            onClick={() => void enviar()}
            disabled={!temConteudo || enviando || desconectado || melhoria.melhorando}
          >
            {enviando ? "…" : <>{t("canvasNos.prompt.enviar")}<IconeEnter /></>}
          </button>
        )}
      </div>
      <AvisoDaMelhoria melhoria={melhoria} className="px-[14px] pb-0.5" />
      {dica !== null && (
        <LinhaDeDica texto={dica} className={`mono ${dicaDeAviso ? "hint-warning" : "hint"} px-[14px] pb-0.5`} />
      )}
      <button
        type="button"
        className={`selo-de-modo ${planejando ? "selo-de-modo-ativo" : ""}`}
        aria-pressed={planejando}
        title={t("canvasNos.prompt.modoTitle")}
        onClick={aoAlternarModo}
      >
        {planejando ? t("canvasNos.prompt.planoLigado") : t("canvasNos.prompt.execucao")}
        <span className="text-muted">{t("canvasNos.prompt.shiftTab")}</span>
      </button>
    </div>
  );
});
