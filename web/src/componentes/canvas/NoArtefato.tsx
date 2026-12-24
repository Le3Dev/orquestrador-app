import { type NodeProps, NodeResizer } from "@xyflow/react";
import {
  type CSSProperties,
  type KeyboardEvent as EventoDeTecladoDoReact,
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  apiDosArtefatos,
  type FormatoDoArtefato,
  type ResumoDoArtefato,
  type VersaoDoArtefato,
} from "../../shared/api/artefatos";
import { ErroDaApi, mensagemDeErro } from "../../shared/api/cliente";
import {
  useAcoesDosArtefatos,
  useArtefato,
  useErroAoCarregarArtefatos,
  useListaDeArtefatosCarregada,
} from "../../shared/canvas/artefatos";
import { type CorDoDesenho, TAMANHO_MINIMO_DO_ARTEFATO } from "../../shared/canvas/layout";
import { ALCA_DO_ARTEFATO, type NoArtefato as TipoDoNo } from "../../shared/canvas/nos";
import { useDesenhoDoArtefato } from "../../shared/desenhoDoArtefato";
import {
  escalaDaPagina,
  type EstadoDoDesenho,
  type FerramentaNaPagina,
  lerAparenciaDoDesenho,
  MARCA_DO_DESENHO,
  type MensagemDoDesenho,
  TAG_DO_SCRIPT_DO_DESENHO,
  useDesenhoNoDocumento,
  useDesenhoNoQuadro,
} from "../../shared/desenhoNaPagina";
import { BASE_DA_PAGINA, TAG_DO_SCRIPT_DE_COMPATIBILIDADE } from "../../shared/compatibilidadeDoArtefato";
import { TAG_DO_SCRIPT_DE_NAVEGACAO, useNavegacaoDoQuadro } from "../../shared/navegacaoDoArtefato";
import { IconeCaneta, IconeFalha } from "../Icones";
import { TextoFormatado } from "../TextoFormatado";
import { BolinhaDeLigacao } from "./BolinhaDeLigacao";
import { BotoesDeNavegacao } from "./BotoesDeNavegacao";
import { ControlesDoNo } from "./ControlesDoNo";
import { DesenhoDaTelaCheia, ESPESSURA_DA_TELA_CHEIA } from "./DesenhoDaTelaCheia";
import { JanelaEmTelaCheia } from "./JanelaEmTelaCheia";
import { QuadroAtivavel } from "./NoPrevia";
import { formatarNumero, localeAtual, t } from "../../i18n";

export const CONFIRMACAO_PARA_APAGAR_O_ARTEFATO = t("canvasNos.artefato.confirmarApagar");
/**
 * A política de segurança injetada em toda página HTML: nada sai para a rede
 * (nem imagens, fontes ou scripts externos); só o que está no próprio arquivo
 * roda. Somada ao `sandbox` sem `allow-same-origin`, a página não lê nada do
 * app (cookies, armazenamento, a API) nem navega a janela principal.
 *
 * Dentro do arquivo vale tudo o que não usa a rede: `eval` e WebAssembly (o
 * script inline já roda, então não abrem nada novo), áudio e vídeo em `data:`
 * e `blob:`, worker em `blob:` e `fetch` de `data:` e `blob:`. `form-action 'none'`
 * impede que um formulário (o iframe tem `allow-forms`) envie para fora.
 */
export const POLITICA_DO_ARTEFATO =
  "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; " +
  "img-src data: blob:; font-src data:; media-src data: blob:; worker-src blob:; connect-src data: blob:; form-action 'none'";
/** Quanto tempo o selo "v2 nova" fica na barra depois que chega uma versão. */
export const DURACAO_DO_DESTAQUE_MS = 4_000;

const META_DA_POLITICA = `<meta http-equiv="Content-Security-Policy" content="${POLITICA_DO_ARTEFATO}">`;
const ROTULO_DO_FORMATO: Readonly<Record<FormatoDoArtefato, string>> = {
  html: t("canvasNos.artefato.formatoHtml"),
  markdown: t("canvasNos.artefato.formatoMarkdown"),
};
const TIPO_DO_ARQUIVO: Readonly<Record<FormatoDoArtefato, string>> = {
  html: "text/html;charset=utf-8",
  markdown: "text/markdown;charset=utf-8",
};
const EXTENSAO: Readonly<Record<FormatoDoArtefato, string>> = { html: "html", markdown: "md" };
const ESPERA_PARA_LIBERAR_O_DOWNLOAD_MS = 1_000;

/**
 * A página com a política de segurança, a base dos endereços e o script de
 * compatibilidade (`compatibilidadeDoArtefato.ts`), o de voltar e avançar
 * (`navegacaoDoArtefato.ts`) e o da camada de desenho (`desenhoNaPagina.ts`)
 * no começo do `<head>`; sem `<head>`,
 * no começo do documento (depois do `<!DOCTYPE>`, para não cair no modo de
 * compatibilidade) — o navegador cria o `<head>` em volta dela.
 */
function comPoliticaDeSeguranca(html: string): string {
  const head = /<head(?:\s[^>]*)?>/i.exec(html);
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
  const ponto = head !== null ? head.index + head[0].length : (doctype?.[0].length ?? 0);
  return `${html.slice(0, ponto)}${META_DA_POLITICA}${BASE_DA_PAGINA}${TAG_DO_SCRIPT_DE_COMPATIBILIDADE}${TAG_DO_SCRIPT_DE_NAVEGACAO}${TAG_DO_SCRIPT_DO_DESENHO}${html.slice(ponto)}`;
}

/** O nome do arquivo baixado: o do artefato; numa versão antiga, com "-v2" antes da extensão. */
function nomeParaSalvar(artefato: ResumoDoArtefato, numero: number): string {
  const doArquivo = artefato.arquivo.split(/[\\/]/).at(-1)?.trim() ?? "";
  const base = doArquivo === "" ? `artefato.${EXTENSAO[artefato.formato]}` : doArquivo;
  if (numero === artefato.versaoAtual) {
    return base;
  }
  const ponto = base.lastIndexOf(".");
  return ponto > 0 ? `${base.slice(0, ponto)}-v${numero}${base.slice(ponto)}` : `${base}-v${numero}`;
}

/** Baixa o texto como arquivo (o app desktop pergunta onde salvar). */
function baixar(texto: string, nome: string, tipo: string): void {
  const endereco = URL.createObjectURL(new Blob([texto], { type: tipo }));
  const link = document.createElement("a");
  link.href = endereco;
  link.download = nome;
  link.rel = "noopener";
  link.style.display = "none";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(endereco), ESPERA_PARA_LIBERAR_O_DOWNLOAD_MS);
}

const dataDaVersao = new Intl.DateTimeFormat(localeAtual(), {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function formatarDataDaVersao(iso: string): string {
  const data = new Date(iso);
  return Number.isNaN(data.getTime()) ? "" : dataDaVersao.format(data);
}

/** Ex.: "830 B", "2,1 kB", "1,4 MB". */
function formatarTamanho(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const quilo = bytes / 1024;
  if (quilo < 1024) {
    return `${formatarNumero(quilo, { maximumFractionDigits: 1 })} kB`;
  }
  return `${formatarNumero(quilo / 1024, { maximumFractionDigits: 1 })} MB`;
}

// ---------------- Ícones ----------------

function IconeSalvar() {
  return (
    <svg width={13} height={13} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function IconeLixeira() {
  return (
    <svg width={13} height={13} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4.5 7h15M9.5 7V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2M6.5 7l.8 12a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4l.8-12M10 11v6M14 11v6"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function IconeDoFormato({ formato }: { formato: FormatoDoArtefato }) {
  const rotulo = ROTULO_DO_FORMATO[formato];
  return (
    <span role="img" aria-label={rotulo} title={rotulo} className={`icone-do-artefato icone-do-artefato-${formato}`}>
      {formato === "html" ? "</>" : "M↓"}
    </span>
  );
}

const DICA_DE_FECHAR_O_ARTEFATO = t("canvasNos.artefato.fecharDica");

// ---------------- Conteúdo de uma versão ----------------

type ConteudoDaVersao =
  | { situacao: "carregando" }
  | { situacao: "pronto"; texto: string }
  | { situacao: "erro"; mensagem: string }
  | { situacao: "inexistente" };

const CARREGANDO: ConteudoDaVersao = { situacao: "carregando" };
const INEXISTENTE: ConteudoDaVersao = { situacao: "inexistente" };

/**
 * O conteúdo bruto da versão pedida, lido do servidor. As versões não mudam
 * depois de criadas: só busca de novo ao trocar de versão ou ao tentar de novo.
 */
function useConteudoDaVersao(
  artefatoId: string,
  numero: number,
  existe: boolean,
): { conteudo: ConteudoDaVersao; tentarDeNovo: () => void } {
  const [tentativa, setTentativa] = useState(0);
  const chave = `${artefatoId}\n${numero}\n${tentativa}`;
  const [lido, setLido] = useState<{ chave: string; conteudo: ConteudoDaVersao } | null>(null);

  useEffect(() => {
    if (!existe) {
      return;
    }
    let ativo = true;
    apiDosArtefatos.lerVersao(artefatoId, numero).then(
      (texto) => {
        if (ativo) {
          setLido({ chave, conteudo: { situacao: "pronto", texto } });
        }
      },
      (falha: unknown) => {
        if (ativo) {
          setLido({
            chave,
            conteudo:
              falha instanceof ErroDaApi && falha.status === 404
                ? INEXISTENTE
                : { situacao: "erro", mensagem: mensagemDeErro(falha) },
          });
        }
      },
    );
    return () => {
      ativo = false;
    };
  }, [artefatoId, numero, existe, chave]);

  const tentarDeNovo = useCallback(() => setTentativa((anterior) => anterior + 1), []);
  const conteudo = !existe ? INEXISTENTE : lido?.chave === chave ? lido.conteudo : CARREGANDO;
  return { conteudo, tentarDeNovo };
}

/**
 * Com desenho, a página é montada sempre na largura dele e escalada para caber:
 * na janela do canvas fica uma miniatura fiel (não reflui, e o desenho bate);
 * na tela cheia, ocupa a largura toda. Sem largura, ela flui como sempre.
 *
 * O contêiner mede a área disponível (em px do layout: o zoom do canvas compõe
 * por fora); a moldura tem o tamanho que a página ocupa depois da escala (é ela
 * que dá a rolagem lateral abaixo da escala mínima); a página (`children`) leva a
 * largura do desenho, a altura que, escalada, enche a área e o `transform`.
 * A estrutura não muda com ou sem escala: o iframe não é recriado (a página não
 * recarrega) quando o primeiro traço chega ou o último sai.
 */
function PaginaNaLarguraDoDesenho({
  largura,
  children,
}: {
  largura: number | null;
  children: (estilo: CSSProperties | undefined) => ReactNode;
}) {
  const [conteiner, setConteiner] = useState<HTMLDivElement | null>(null);
  const [area, setArea] = useState({ largura: 0, altura: 0 });

  useLayoutEffect(() => {
    if (conteiner === null) {
      return;
    }
    const medir = () => {
      const nova = { largura: conteiner.clientWidth, altura: conteiner.clientHeight };
      setArea((atual) => (atual.largura === nova.largura && atual.altura === nova.altura ? atual : nova));
    };
    medir();
    const observador = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(medir);
    observador?.observe(conteiner);
    return () => observador?.disconnect();
  }, [conteiner]);

  const escala = escalaDaPagina(largura, area.largura);
  const reduzida = escala !== null && largura !== null;
  return (
    <div
      ref={setConteiner}
      className={`pagina-na-largura-do-desenho nodrag nowheel ${reduzida ? "pagina-na-largura-do-desenho-escalada" : ""}`}
      data-testid="pagina-na-largura-do-desenho"
      data-largura-do-desenho={reduzida ? largura : undefined}
      data-escala={reduzida ? Math.round(escala * 1000) / 1000 : undefined}
    >
      <div
        className="moldura-da-pagina-escalada"
        // Arredondada e nunca menor que a área: a sobra da conta em ponto flutuante não abre rolagem lateral.
        style={reduzida ? { width: Math.max(area.largura, Math.round(largura * escala)), height: area.altura } : undefined}
      >
        {children(
          reduzida
            ? {
                width: largura,
                height: area.altura / escala,
                flex: "none",
                transform: `scale(${escala})`,
                transformOrigin: "0 0",
              }
            : undefined,
        )}
      </div>
    </div>
  );
}

/**
 * A página (num iframe isolado) ou o documento (Markdown formatado), na largura
 * do desenho quando há (`PaginaNaLarguraDoDesenho`).
 * Memorizado: o mesmo texto não recria o iframe nem re-analisa o Markdown.
 *
 * No canvas, a página fica atrás da camada de ativar (`QuadroAtivavel`): a roda
 * e a pinça em cima dela movem o canvas até um clique. Em tela cheia, não.
 *
 * O desenho mora dentro do documento: na página HTML, pelo script injetado; no
 * Markdown, num hospedeiro vazio no fim da div que rola (`ligarHospedeiro`).
 */
const CorpoPronto = memo(function CorpoPronto({
  formato,
  titulo,
  texto,
  noCanvas,
  largura,
  ligarQuadro,
  aoCarregarQuadro,
  ligarDocumento,
  ligarHospedeiro,
}: {
  formato: FormatoDoArtefato;
  titulo: string;
  texto: string;
  noCanvas: boolean;
  /** A largura do desenho da versão: com ela, a página é montada nessa largura e escalada. */
  largura: number | null;
  /** `ref` e `onLoad` do iframe: o histórico da página (voltar e avançar) e o desenho vêm dele. */
  ligarQuadro: (quadro: HTMLIFrameElement | null) => void;
  aoCarregarQuadro: () => void;
  /** `ref` da div do Markdown (a raiz do desenho) e do hospedeiro da camada dentro dela. */
  ligarDocumento: (documento: HTMLDivElement | null) => void;
  ligarHospedeiro: (hospedeiro: HTMLDivElement | null) => void;
}) {
  const pagina = useMemo(() => (formato === "html" ? comPoliticaDeSeguranca(texto) : ""), [formato, texto]);
  if (formato === "html") {
    const quadro = (estilo?: CSSProperties) => (
      <PaginaNaLarguraDoDesenho largura={largura}>
        {(naLargura) => (
          <iframe
            ref={ligarQuadro}
            onLoad={aoCarregarQuadro}
            title={t("canvasNos.artefato.conteudoTitle", { titulo })}
            className="corpo-do-artefato-html nodrag nowheel"
            style={estilo === undefined && naLargura === undefined ? undefined : { ...naLargura, ...estilo }}
            // Sem `allow-same-origin`: a página roda numa origem opaca, sem acesso ao app.
            // `allow-forms` só para o `onsubmit` da página rodar (o envio é cancelado dentro dela).
            sandbox="allow-scripts allow-forms"
            // Botões de "copiar" da página: só escrever na área de transferência, com clique.
            allow="clipboard-write"
            referrerPolicy="no-referrer"
            srcDoc={pagina}
          />
        )}
      </PaginaNaLarguraDoDesenho>
    );
    // Em tela cheia, a página pega o mouse sempre: com o desenho ligado, quem segura o traço é a própria página.
    return noCanvas ? <QuadroAtivavel>{quadro}</QuadroAtivavel> : quadro();
  }
  return (
    <PaginaNaLarguraDoDesenho largura={largura}>
      {(naLargura) => (
        <div
          ref={ligarDocumento}
          className="corpo-do-artefato-markdown custom-scrollbar nodrag nowheel"
          data-testid="documento-do-artefato"
          style={naLargura}
        >
          <TextoFormatado texto={texto} />
          <div ref={ligarHospedeiro} {...{ [MARCA_DO_DESENHO]: "" }} aria-hidden="true" />
        </div>
      )}
    </PaginaNaLarguraDoDesenho>
  );
});

function CorpoDoArtefato({
  artefato,
  numero,
  conteudo,
  aoTentarDeNovo,
  aoVerAtual,
  noCanvas,
  largura,
  ligarQuadro,
  aoCarregarQuadro,
  ligarDocumento,
  ligarHospedeiro,
}: {
  artefato: ResumoDoArtefato;
  numero: number;
  conteudo: ConteudoDaVersao;
  aoTentarDeNovo: () => void;
  aoVerAtual: () => void;
  /** Na janela do canvas (e não em tela cheia): a página só pega o mouse depois de ativada. */
  noCanvas: boolean;
  largura: number | null;
  ligarQuadro: (quadro: HTMLIFrameElement | null) => void;
  aoCarregarQuadro: () => void;
  ligarDocumento: (documento: HTMLDivElement | null) => void;
  ligarHospedeiro: (hospedeiro: HTMLDivElement | null) => void;
}) {
  switch (conteudo.situacao) {
    case "carregando":
      return <p className="estado-do-artefato text-muted">{t("canvasNos.artefato.carregandoVersao", { numero })}</p>;
    case "erro":
      return (
        <div className="estado-do-artefato text-error" role="alert">
          <span>
            <IconeFalha className="mr-1.5" />
            {t("canvasNos.artefato.versaoFalhou", { numero })} {conteudo.mensagem}
          </span>
          <button type="button" className="botao-de-texto nodrag" onClick={aoTentarDeNovo}>
            {t("canvasNos.artefato.tentarDeNovo")}
          </button>
        </div>
      );
    case "inexistente":
      return (
        <div className="estado-do-artefato text-warning" role="alert">
          <span>{t("canvasNos.artefato.versaoInexistente", { numero })}</span>
          {numero !== artefato.versaoAtual && (
            <button type="button" className="botao-de-texto nodrag" onClick={aoVerAtual}>
              {t("canvasNos.artefato.verAtual", { numero: artefato.versaoAtual })}
            </button>
          )}
        </div>
      );
    case "pronto":
      return (
        <CorpoPronto
          formato={artefato.formato}
          titulo={artefato.titulo}
          texto={conteudo.texto}
          noCanvas={noCanvas}
          largura={largura}
          ligarQuadro={ligarQuadro}
          aoCarregarQuadro={aoCarregarQuadro}
          ligarDocumento={ligarDocumento}
          ligarHospedeiro={ligarHospedeiro}
        />
      );
  }
}

// ---------------- Barra ----------------

/** Campo do título, aberto no clique duplo. Enter confirma; Esc desiste. */
function CampoDoTitulo({ titulo, aoConcluir }: { titulo: string; aoConcluir: (novo: string | null) => void }) {
  const campo = useRef<HTMLInputElement>(null);
  const desistiu = useRef(false);

  useEffect(() => {
    // Sem rolar: o foco num elemento do canvas faria o navegador deslocá-lo.
    campo.current?.focus({ preventScroll: true });
    campo.current?.select();
  }, []);

  return (
    <input
      ref={campo}
      className="campo-do-titulo-do-artefato nodrag"
      aria-label={t("canvasNos.artefato.tituloAria")}
      defaultValue={titulo}
      placeholder={t("canvasNos.artefato.semTitulo")}
      onKeyDown={(evento) => {
        if (evento.key === "Enter") {
          evento.currentTarget.blur();
        } else if (evento.key === "Escape") {
          desistiu.current = true;
          evento.currentTarget.blur();
        }
      }}
      onBlur={(evento) => aoConcluir(desistiu.current ? null : evento.currentTarget.value)}
    />
  );
}

/** "v3 ▾": abre a lista das versões, da mais nova para a mais antiga, com a data e o tamanho de cada uma. */
function SeletorDeVersao({
  versoes,
  escolhida,
  atual,
  aoEscolher,
}: {
  versoes: readonly VersaoDoArtefato[];
  escolhida: number;
  atual: number;
  aoEscolher: (numero: number) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const idDoMenu = useId();
  const ordenadas = useMemo(() => [...versoes].sort((a, b) => b.numero - a.numero), [versoes]);

  // Clique fora fecha.
  useEffect(() => {
    if (!aberto) {
      return;
    }
    const aoPressionar = (evento: MouseEvent) => {
      if (raiz.current !== null && evento.target instanceof Node && !raiz.current.contains(evento.target)) {
        setAberto(false);
      }
    };
    document.addEventListener("mousedown", aoPressionar, true);
    return () => document.removeEventListener("mousedown", aoPressionar, true);
  }, [aberto]);

  const aoTeclar = (evento: EventoDeTecladoDoReact<HTMLDivElement>) => {
    if (evento.key === "Escape") {
      evento.preventDefault();
      evento.stopPropagation();
      setAberto(false);
    }
  };

  const antiga = escolhida !== atual;
  return (
    <div ref={raiz} className="seletor-de-versao nodrag" onKeyDown={aoTeclar}>
      <button
        type="button"
        className={`botao-da-versao nodrag ${antiga ? "botao-da-versao-antiga" : ""}`}
        aria-haspopup="menu"
        aria-expanded={aberto}
        aria-controls={aberto ? idDoMenu : undefined}
        aria-label={t("canvasNos.artefato.versaoAria", { escolhida, atual })}
        title={antiga ? t("canvasNos.artefato.versaoAntigaTitle", { escolhida, atual }) : t("canvasNos.artefato.trocarVersao")}
        onClick={() => setAberto((anterior) => !anterior)}
      >
        v{escolhida} ▾
      </button>
      {aberto && (
        <div id={idDoMenu} role="menu" aria-label={t("canvasNos.artefato.versoesAria")} className="menu-de-versoes painel-flutuante custom-scrollbar nowheel">
          {ordenadas.map((versao) => (
            <button
              key={versao.numero}
              type="button"
              role="menuitemradio"
              aria-checked={versao.numero === escolhida}
              className="item-do-menu item-de-versao nodrag"
              onClick={() => {
                aoEscolher(versao.numero);
                setAberto(false);
              }}
            >
              <span className="font-medium text-primary">
                v{versao.numero}
                {versao.numero === atual ? t("canvasNos.artefato.atualSufixo") : ""}
              </span>
              <span className="mono text-muted">
                {formatarDataDaVersao(versao.criadaEm)} · {formatarTamanho(versao.tamanho)}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------- Janela ----------------

/** As alças de redimensionar. Memorizadas: o arraste não as re-renderiza a cada quadro. */
const RedimensionadorDoArtefato = memo(function RedimensionadorDoArtefato({
  visivel,
  aoComecar,
  aoTerminar,
}: {
  visivel: boolean;
  aoComecar: () => void;
  aoTerminar: () => void;
}) {
  return (
    <NodeResizer
      isVisible={visivel}
      minWidth={TAMANHO_MINIMO_DO_ARTEFATO.largura}
      minHeight={TAMANHO_MINIMO_DO_ARTEFATO.altura}
      lineClassName="redimensionador-linha"
      handleClassName="redimensionador-alca"
      onResizeStart={aoComecar}
      onResizeEnd={aoTerminar}
    />
  );
});

/**
 * A janela de um artefato no canvas: arrasta pela barra, redimensiona pelas
 * bordas quando selecionada e se minimiza à barra (a página segue carregada,
 * só escondida, como na prévia). Como no terminal e na nota, aqui fica só a
 * moldura (o React Flow re-renderiza o nó a cada quadro do arraste); o
 * conteúdo está na `JanelaDoArtefato`, memorizada, que lê o artefato da loja
 * — um evento de outro artefato não a re-renderiza (ADR-11).
 *
 * Enquanto redimensiona, a página não recebe o mouse: senão, passar por cima
 * do iframe perderia o arraste da alça.
 */
export const NoArtefato = memo(function NoArtefato({ id, data, selected }: NodeProps<TipoDoNo>) {
  const [redimensionando, setRedimensionando] = useState(false);
  const aoComecar = useCallback(() => setRedimensionando(true), []);
  const aoTerminar = useCallback(() => setRedimensionando(false), []);
  const minimizada = data.minimizada === true;
  return (
    <div className={`moldura-do-artefato ${redimensionando ? "moldura-do-artefato-redimensionando" : ""}`}>
      <RedimensionadorDoArtefato visivel={selected && !minimizada} aoComecar={aoComecar} aoTerminar={aoTerminar} />
      {/* No meio da borda direita: os cantos ficam com as alças de redimensionar. */}
      <BolinhaDeLigacao noId={id} tipoDoNo="artefato" />
      <JanelaDoArtefato artefatoId={data.artefatoId} minimizada={minimizada} />
    </div>
  );
});

/** Espera o resumo do artefato chegar do servidor; se ele não existir mais, avisa. */
const JanelaDoArtefato = memo(function JanelaDoArtefato({ artefatoId, minimizada }: { artefatoId: string; minimizada: boolean }) {
  const artefato = useArtefato(artefatoId);
  const carregada = useListaDeArtefatosCarregada();
  const erroAoCarregar = useErroAoCarregarArtefatos();
  const acoes = useAcoesDosArtefatos();
  // Sem conteúdo ainda, não há o que pôr em tela cheia: o controle aparece, desabilitado.
  const controlesSemConteudo = {
    objeto: t("canvasNos.objeto.artefato"),
    aoFechar: () => acoes.fechar(artefatoId),
    dicaDoFechar: DICA_DE_FECHAR_O_ARTEFATO,
    aoMinimizar: () => acoes.minimizarOuRestaurar(artefatoId),
    minimizada,
    aoAmpliar: () => undefined,
    ampliarDesabilitado: true,
  };

  if (artefato === undefined) {
    const mensagem =
      erroAoCarregar !== null ? (
        <span>
          <IconeFalha className="mr-1.5" />
          {t("canvasNos.artefato.carregarFalhou", { erro: erroAoCarregar })}
        </span>
      ) : carregada ? (
        t("canvasNos.artefato.naoExiste")
      ) : (
        t("canvasNos.artefato.carregando")
      );
    return (
      <div className={`janela-artefato ${minimizada ? "janela-artefato-minimizada" : ""}`}>
        <div className={`barra-do-artefato ${ALCA_DO_ARTEFATO}`}>
          <ControlesDoNo lado="inicio" {...controlesSemConteudo} />
          <span className="titulo-do-artefato text-muted">{t("canvasNos.artefato.rotulo")}</span>
          <span className="flex-1" />
          <ControlesDoNo lado="fim" {...controlesSemConteudo} />
        </div>
        <p className={`estado-do-artefato ${erroAoCarregar === null ? "text-muted" : "text-error"}`} hidden={minimizada}>
          {mensagem}
        </p>
      </div>
    );
  }

  return <ConteudoDaJanela artefato={artefato} minimizada={minimizada} />;
});

function ConteudoDaJanela({ artefato, minimizada }: { artefato: ResumoDoArtefato; minimizada: boolean }) {
  const acoes = useAcoesDosArtefatos();
  // A versão vista: começa na atual e passa sozinha para cada versão nova.
  const [conhecida, setConhecida] = useState(artefato.versaoAtual);
  const [escolhida, setEscolhida] = useState(artefato.versaoAtual);
  const [destaque, setDestaque] = useState<number | null>(null);
  const [editandoTitulo, setEditandoTitulo] = useState(false);
  const [tituloPendente, setTituloPendente] = useState<string | null>(null);
  const [ampliado, setAmpliado] = useState(false);
  // O modo de desenho da tela cheia: vale por abertura (fechar a tela cheia o desliga; os traços ficam salvos).
  const [desenhando, setDesenhando] = useState(false);
  const [ferramenta, setFerramenta] = useState<FerramentaNaPagina>("caneta");
  const [cor, setCor] = useState<CorDoDesenho>("laranja");
  const [aparencia] = useState(lerAparenciaDoDesenho);
  // Onde o desenho mora: o iframe da página HTML, ou a div do Markdown e o hospedeiro dentro dela.
  const [quadro, setQuadro] = useState<HTMLIFrameElement | null>(null);
  const [documento, setDocumento] = useState<HTMLDivElement | null>(null);
  const [hospedeiro, setHospedeiro] = useState<HTMLDivElement | null>(null);
  const botaoDaCaneta = useRef<HTMLButtonElement>(null);
  const [apagando, setApagando] = useState(false);
  const [problema, setProblema] = useState<string | null>(null);

  if (artefato.versaoAtual !== conhecida) {
    // Ajuste durante o render (padrão do React para estado derivado de props).
    setConhecida(artefato.versaoAtual);
    if (artefato.versaoAtual > conhecida) {
      setEscolhida(artefato.versaoAtual);
      setDestaque(artefato.versaoAtual);
    }
  }

  // O selo "vN nova" some sozinho.
  useEffect(() => {
    if (destaque === null) {
      return;
    }
    const espera = setTimeout(() => setDestaque(null), DURACAO_DO_DESTAQUE_MS);
    return () => clearTimeout(espera);
  }, [destaque]);

  const existe = artefato.versoes.some((versao) => versao.numero === escolhida);
  const { conteudo, tentarDeNovo } = useConteudoDaVersao(artefato.id, escolhida, existe);
  const desenho = useDesenhoDoArtefato(artefato.id, escolhida, { existe, ehAtual: escolhida === artefato.versaoAtual });
  const titulo = tituloPendente ?? artefato.titulo;
  const pronto = conteudo.situacao === "pronto";
  const historico = useNavegacaoDoQuadro();
  // Só a página HTML pronta tem histórico (o Markdown não navega) e só depois que o script dela avisou.
  const navegacao =
    pronto && artefato.formato === "html" && historico.estado.suportado ? (
      <BotoesDeNavegacao
        podeVoltar={historico.estado.podeVoltar}
        podeAvancar={historico.estado.podeAvancar}
        aoVoltar={historico.voltar}
        aoAvancar={historico.avancar}
      />
    ) : null;
  const { acrescentar, apagar: apagarTracos, desfazer, gravarJa } = desenho;
  const fecharAmpliado = useCallback(() => {
    setAmpliado(false);
    setDesenhando(false);
    gravarJa();
  }, [gravarJa]);
  const desligarODesenho = useCallback(() => setDesenhando(false), []);
  // Só com o desenho da versão já lido dá para mexer nele (senão a gravação apagaria o do servidor).
  const desenhoPronto = desenho.situacao === "pronto";
  const ligadoNaPagina = ampliado && desenhando && desenhoPronto;
  const estadoDoDesenho = useMemo<EstadoDoDesenho>(
    () => ({ tracos: desenho.tracos, ligado: ligadoNaPagina, ferramenta, cor, espessura: ESPESSURA_DA_TELA_CHEIA, ...aparencia }),
    [desenho.tracos, ligadoNaPagina, ferramenta, cor, aparencia],
  );
  // O que vem da página só vale com o modo ligado (os scripts dela falam no mesmo canal).
  const aoMensagemDoDesenho = useCallback(
    (mensagem: MensagemDoDesenho) => {
      if (!ligadoNaPagina) {
        return;
      }
      switch (mensagem.tipo) {
        case "traco":
          acrescentar(mensagem.traco, mensagem.largura);
          return;
        case "apagar":
          apagarTracos(mensagem.ids);
          return;
        case "tecla":
          if (mensagem.tecla === "desfazer") {
            desfazer();
          } else {
            // O Esc dentro da página desliga o modo; o foco volta ao app, e o próximo Esc fecha.
            setDesenhando(false);
            botaoDaCaneta.current?.focus({ preventScroll: true });
          }
          return;
        case "pronto":
          return;
      }
    },
    [ligadoNaPagina, acrescentar, apagarTracos, desfazer],
  );
  const ligarQuadroDoHistorico = historico.ligarQuadro;
  const ligarQuadro = useCallback(
    (novo: HTMLIFrameElement | null) => {
      ligarQuadroDoHistorico(novo);
      setQuadro(novo);
    },
    [ligarQuadroDoHistorico],
  );
  useDesenhoNoQuadro(quadro, estadoDoDesenho, aoMensagemDoDesenho);
  useDesenhoNoDocumento(documento, hospedeiro, estadoDoDesenho, aoMensagemDoDesenho);
  // Esc com o desenho ligado só o desliga; desligado, fecha a tela cheia.
  const aoApertarEscNaTelaCheia = useCallback(() => {
    if (!desenhando) {
      return false;
    }
    setDesenhando(false);
    return true;
  }, [desenhando]);
  const verAtual = useCallback(() => setEscolhida(artefato.versaoAtual), [artefato.versaoAtual]);

  async function concluirTitulo(novo: string | null): Promise<void> {
    setEditandoTitulo(false);
    const aparado = novo?.trim() ?? "";
    // Esc ou em branco: fica o título de antes.
    if (aparado === "" || aparado === artefato.titulo) {
      return;
    }
    setProblema(null);
    setTituloPendente(aparado);
    try {
      await acoes.renomear(artefato.id, aparado);
    } catch (falha) {
      setProblema(t("canvasNos.terminal.renomearFalhou", { erro: mensagemDeErro(falha) }));
    } finally {
      setTituloPendente(null);
    }
  }

  async function apagar(): Promise<void> {
    if (!window.confirm(CONFIRMACAO_PARA_APAGAR_O_ARTEFATO)) {
      return;
    }
    setProblema(null);
    setApagando(true);
    try {
      // Deu certo: o artefato sai da lista e o canvas tira esta janela.
      await acoes.apagar(artefato.id);
    } catch (falha) {
      setProblema(t("canvasNos.artefato.apagarFalhou", { erro: mensagemDeErro(falha) }));
      setApagando(false);
    }
  }

  function salvarComo(): void {
    if (conteudo.situacao !== "pronto") {
      return;
    }
    try {
      baixar(conteudo.texto, nomeParaSalvar(artefato, escolhida), TIPO_DO_ARQUIVO[artefato.formato]);
    } catch (falha) {
      setProblema(t("canvasNos.artefato.salvarFalhou", { erro: mensagemDeErro(falha) }));
    }
  }

  const controlesDaJanela = {
    objeto: t("canvasNos.objeto.artefato"),
    aoFechar: () => acoes.fechar(artefato.id),
    dicaDoFechar: DICA_DE_FECHAR_O_ARTEFATO,
    // Em tela cheia, sai dela antes de minimizar, como o terminal.
    aoMinimizar: () => {
      if (ampliado) {
        fecharAmpliado();
      }
      acoes.minimizarOuRestaurar(artefato.id);
    },
    minimizada,
    aoAmpliar: () => setAmpliado(true),
    ampliarDesabilitado: !pronto,
  };

  const dicaDaCaneta =
    desenho.situacao === "carregando"
      ? t("canvasNos.artefato.desenhoCarregando")
      : desenho.situacao === "erro"
        ? t("canvasNos.artefato.desenhoFalhou")
        : desenhando
          ? t("canvasNos.artefato.desenhoDesligar")
          : t("canvasNos.artefato.desenhoLigar");
  // O desenho que não carregou ou não gravou: o aviso fica no pé (da janela ou da tela cheia).
  const avisoDoDesenho =
    desenho.problema !== null && pronto ? (
      <div className="rodape-do-artefato text-error" role="alert" data-testid="aviso-do-desenho">
        <span>{desenho.problema}</span>
        {desenho.situacao === "erro" && (
          <button type="button" className="botao-de-texto nodrag" onClick={desenho.tentarDeNovo}>
            {t("canvasNos.artefato.tentarDeNovo")}
          </button>
        )}
      </div>
    ) : null;

  const corpo = (noCanvas: boolean) => (
    <CorpoDoArtefato
      artefato={artefato}
      numero={escolhida}
      conteudo={conteudo}
      aoTentarDeNovo={tentarDeNovo}
      aoVerAtual={verAtual}
      noCanvas={noCanvas}
      largura={desenho.largura}
      ligarQuadro={ligarQuadro}
      aoCarregarQuadro={historico.aoCarregarQuadro}
      ligarDocumento={setDocumento}
      ligarHospedeiro={setHospedeiro}
    />
  );

  return (
    <div className={`janela-artefato ${minimizada ? "janela-artefato-minimizada" : ""}`}>
      <div className={`barra-do-artefato ${ALCA_DO_ARTEFATO}`}>
        <ControlesDoNo lado="inicio" {...controlesDaJanela} />
        <IconeDoFormato formato={artefato.formato} />
        {editandoTitulo ? (
          <CampoDoTitulo titulo={titulo} aoConcluir={(novo) => void concluirTitulo(novo)} />
        ) : (
          <strong className="titulo-do-artefato" title={t("canvasNos.artefato.tituloTitle", { titulo })} onDoubleClick={() => setEditandoTitulo(true)}>
            {titulo || t("canvasNos.artefato.semTitulo")}
          </strong>
        )}
        {destaque !== null && (
          <span className="destaque-de-versao-nova" role="status">
            {t("canvasNos.artefato.versaoAtualDestaque", { n: destaque })}
          </span>
        )}
        <span className="flex-1" />
        {navegacao}
        <SeletorDeVersao versoes={artefato.versoes} escolhida={escolhida} atual={artefato.versaoAtual} aoEscolher={setEscolhida} />
        <button
          type="button"
          className="botao-icone nodrag"
          title={t("canvasNos.artefato.salvarComo")}
          aria-label={t("canvasNos.artefato.salvarComoAria")}
          disabled={!pronto}
          onClick={salvarComo}
        >
          <IconeSalvar />
        </button>
        <button
          type="button"
          className="botao-icone botao-icone-perigo nodrag"
          title={t("canvasNos.artefato.apagar")}
          aria-label={t("canvasNos.artefato.apagar")}
          disabled={apagando}
          onClick={() => void apagar()}
        >
          <IconeLixeira />
        </button>
        <ControlesDoNo lado="fim" {...controlesDaJanela} />
      </div>

      {/* Em tela cheia, a página roda só no modal: duas cópias rodariam os scripts dela duas vezes.
          Minimizada, o corpo só fica escondido: restaurar não recarrega a página. */}
      <div className="corpo-do-artefato" hidden={minimizada}>
        {ampliado ? <p className="estado-do-artefato text-muted">{t("canvasNos.artefato.emTelaCheia")}</p> : corpo(true)}
      </div>

      {problema !== null && !minimizada && (
        <div className="rodape-do-artefato text-error" role="alert">
          {problema}
        </div>
      )}
      {!ampliado && !minimizada && avisoDoDesenho}

      {ampliado && (
        <JanelaEmTelaCheia
          titulo={artefato.titulo || t("canvasNos.artefato.semTitulo")}
          icone={<IconeDoFormato formato={artefato.formato} />}
          selo={<span className="chip">v{escolhida}</span>}
          navegacao={navegacao}
          acoes={
            <button
              ref={botaoDaCaneta}
              type="button"
              className="botao-icone"
              title={dicaDaCaneta}
              aria-label={t("canvasNos.artefato.desenhoLigar")}
              aria-pressed={desenhando}
              data-testid="botao-desenhar-na-tela-cheia"
              disabled={!desenhoPronto}
              onClick={() => {
                // Ligar deixa a caneta na mão.
                if (!desenhando) {
                  setFerramenta("caneta");
                }
                setDesenhando(!desenhando);
              }}
            >
              <IconeCaneta />
            </button>
          }
          aoApertarEsc={aoApertarEscNaTelaCheia}
          aoFechar={fecharAmpliado}
        >
          {corpo(false)}
          {ligadoNaPagina && (
            <DesenhoDaTelaCheia
              ferramenta={ferramenta}
              cor={cor}
              podeDesfazer={desenho.podeDesfazer}
              podeLimpar={desenho.tracos.length > 0}
              aoEscolherFerramenta={setFerramenta}
              aoEscolherCor={setCor}
              aoDesfazer={desfazer}
              aoLimpar={desenho.limpar}
              aoDesligar={desligarODesenho}
            />
          )}
          {avisoDoDesenho}
        </JanelaEmTelaCheia>
      )}
    </div>
  );
}
