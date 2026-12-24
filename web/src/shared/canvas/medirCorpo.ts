import {
  calcularRetangulo,
  calcularRetanguloSemCorte,
  intersecaoComAVista,
  mesmoRetangulo,
  pontosDeAmostra,
  type RetanguloDaVista,
} from "../previaNativa";

/** Como medir o corpo: `conferirCobertura` (padrão: sim) e `semCorte` (padrão: não). */
export interface OpcoesDaMedida {
  conferirCobertura?: boolean;
  semCorte?: boolean;
}

/** Onde o corpo está na tela e se algo está por cima dele. */
export interface MedidaDoCorpo {
  retangulo: RetanguloDaVista;
  coberta: boolean;
}

/**
 * Quantos quadros seguidos sem nada mexer encerram o acompanhamento por quadro (cerca de 100 ms a 60 Hz): cobre a
 * folga entre dois eventos de um gesto lento e o fim de uma animação de zoom.
 */
export const QUADROS_DE_FOLGA = 6;

/**
 * Em repouso, de quanto em quanto tempo o corpo é conferido (retângulo e cobertura): pega o menu ou painel que abre
 * por cima sem clique nem tecla e a mudança de layout que não avisa ninguém. É o atraso máximo para esconder a vista
 * nesses casos; com clique ou tecla, ela é conferida já no quadro seguinte.
 */
export const INTERVALO_DA_COBERTURA_MS = 250;

/**
 * O que pode ficar por cima de uma janela do canvas e é conferido pela caixa inteira: os painéis do React Flow
 * (chat solto, barra do grupo, desenho, minimapa e controles, todos com `margin: 15px`), as ilhas fixas (a coluna
 * do `+ Novo` com os painéis dela, a ilha da direita, as notificações, a de ferramentas), as Configurações e os
 * menus, diálogos, listas, dicas e fundos de tela cheia do app (os mesmos de `ilhas.css`, que os portais para o
 * `<body>` também usam). Os contêineres que só agrupam (`.ilhas-do-canvas`, a coluna da esquerda e a camada das
 * Configurações, que é `display: contents`) não entram: a caixa deles cobre o vão entre as ilhas.
 */
export const SELETOR_DO_QUE_PODE_COBRIR = [
  ".react-flow__panel",
  ".ilhas-do-canvas > :not(.coluna-da-ilha-esquerda)",
  ".coluna-da-ilha-esquerda > *",
  ".camada-das-configuracoes > *",
  '[role="menu"]',
  '[role="dialog"]',
  '[role="listbox"]',
  '[role="tooltip"]',
  ".fundo-que-esmaece",
  '[data-testid="fundo-da-paleta"]',
  ".popover-do-uso",
  ".menu-da-barra-do-terminal",
  ".cartao-da-atualizacao",
].join(", ");

// A lista do que pode cobrir fica guardada até o DOM mudar (nós entram ou saem, uma classe ou papel muda): no pan e
// no zoom, que só mexem no `transform`, cada quadro custa só as caixas, sem `querySelectorAll`. O observador se
// desliga no primeiro aviso, até a próxima busca: não acumula registros com o DOM mudando sem ninguém medir.
let quePodemCobrir: Element[] | null = null;
let observadorDoDom: MutationObserver | null = null;
const O_QUE_MUDA_A_LISTA: MutationObserverInit = {
  subtree: true,
  childList: true,
  attributes: true,
  attributeFilter: ["class", "role", "data-testid"],
};

function elementosQuePodemCobrir(): readonly Element[] {
  // `takeRecords` pega o que mudou ainda neste quadro (o aviso do observador só sai depois, numa microtarefa).
  if (quePodemCobrir !== null && observadorDoDom !== null && observadorDoDom.takeRecords().length === 0) {
    return quePodemCobrir;
  }
  observadorDoDom?.disconnect();
  quePodemCobrir = Array.from(document.querySelectorAll(SELETOR_DO_QUE_PODE_COBRIR));
  if (typeof MutationObserver === "function") {
    observadorDoDom ??= new MutationObserver(() => {
      quePodemCobrir = null;
      observadorDoDom?.disconnect();
    });
    observadorDoDom.observe(document.documentElement, O_QUE_MUDA_A_LISTA);
  }
  return quePodemCobrir;
}

/** Está à vista? Sem caixa (`display: none`, vazio), `visibility: hidden` ou transparente (ele ou um ancestral) não cobre. */
function estaAVista(elemento: Element): boolean {
  const estilo = getComputedStyle(elemento);
  if (estilo.visibility === "hidden" || estilo.visibility === "collapse") {
    return false;
  }
  for (let atual: Element | null = elemento; atual !== null && atual !== document.body; atual = atual.parentElement) {
    if (parseFloat((atual === elemento ? estilo : getComputedStyle(atual)).opacity) === 0) {
      return false;
    }
  }
  return true;
}

/** O que está no ponto (x, y) da tela não é o corpo nem algo dentro dele? */
function pontoCoberto(corpo: HTMLElement, x: number, y: number): boolean {
  const elemento = document.elementFromPoint(x, y);
  return elemento === null || !corpo.contains(elemento);
}

/**
 * Alguma ilha, painel ou menu (`SELETOR_DO_QUE_PODE_COBRIR`) à vista se sobrepõe ao retângulo, em qualquer ponto
 * dele (inclusive a 15 px da borda, onde estão as ilhas, e entre dois pontos de amostra)? Quem está fora das
 * janelas do canvas (`.react-flow__viewport`: painéis, ilhas, portais no `<body>`) ou dentro da própria janela do
 * corpo (o menu da barra dela) fica sempre por cima: basta a sobreposição. O de outra janela do canvas, ou com o
 * corpo fora do canvas (tela cheia), pode estar por baixo: confirma-se no centro da sobreposição, se o que está lá
 * não é o corpo (sem `elementFromPoint`, não conta).
 */
function cobertoPorIlhaOuMenu(corpo: HTMLElement, retangulo: RetanguloDaVista): boolean {
  const vistaDoCanvas = corpo.closest(".react-flow__viewport");
  const janelaDoCorpo = corpo.closest(".react-flow__node");
  const temTesteDeAcerto = typeof document.elementFromPoint === "function";
  return elementosQuePodemCobrir().some((elemento) => {
    if (elemento.contains(corpo) || corpo.contains(elemento)) {
      return false;
    }
    const sobreposicao = intersecaoComAVista(retangulo, elemento.getBoundingClientRect());
    if (sobreposicao === null || !estaAVista(elemento)) {
      return false;
    }
    const semprePorCima =
      (vistaDoCanvas !== null && !vistaDoCanvas.contains(elemento)) ||
      (janelaDoCorpo !== null && janelaDoCorpo.contains(elemento));
    return (
      semprePorCima ||
      (temTesteDeAcerto &&
        pontoCoberto(corpo, sobreposicao.left + sobreposicao.width / 2, sobreposicao.top + sobreposicao.height / 2))
    );
  });
}

/**
 * Algo da tela está por cima do retângulo? Primeiro as ilhas, painéis e menus conhecidos, pela caixa inteira; depois
 * os nove pontos de amostra, que pegam o resto (outra janela do canvas por cima, o que não está na lista).
 */
function estaCoberto(corpo: HTMLElement, retangulo: RetanguloDaVista): boolean {
  return (
    cobertoPorIlhaOuMenu(corpo, retangulo) ||
    (typeof document.elementFromPoint === "function" &&
      pontosDeAmostra(retangulo).some(({ x, y }) => pontoCoberto(corpo, x, y)))
  );
}

/** A geometria do corpo, antes de saber se algo o cobre. */
interface GeometriaDoCorpo {
  /** O que vai para a vista nativa. */
  retangulo: RetanguloDaVista;
  /** Onde se confere a cobertura: o `retangulo` cortado pela área do canvas (igual a ele sem `semCorte`). */
  paraAmostrar: RetanguloDaVista;
  /** Só com `semCorte`: o corpo passa de uma borda do canvas que não é a da janela (conta como coberto). */
  passaDaAreaDoCanvas: boolean;
}

function medirGeometria(corpo: HTMLElement, semCorte: boolean): GeometriaDoCorpo | null {
  const area = corpo.closest(".react-flow")?.getBoundingClientRect() ?? {
    left: 0,
    top: 0,
    width: window.innerWidth,
    height: window.innerHeight,
  };
  if (semCorte) {
    const medida = calcularRetanguloSemCorte(corpo.getBoundingClientRect(), area, corpo.offsetWidth, {
      largura: window.innerWidth,
      altura: window.innerHeight,
    });
    return medida === null
      ? null
      : { retangulo: medida.retangulo, paraAmostrar: medida.visivel, passaDaAreaDoCanvas: medida.passaDaAreaDoCanvas };
  }
  const cortado = calcularRetangulo(corpo.getBoundingClientRect(), area, corpo.offsetWidth);
  return cortado === null ? null : { retangulo: cortado, paraAmostrar: cortado, passaDaAreaDoCanvas: false };
}

/**
 * Onde o corpo de uma janela com vista nativa (a prévia, o navegador do agente) está agora e se algo está por
 * cima dele: o retângulo e se a vista estaria coberta (uma ilha, painel ou menu se sobrepõe a ele, ou algum dos
 * pontos de amostra cai em outro elemento da tela: cabeçalho, outra janela). Nulo: o corpo não está na tela.
 *
 * Por padrão o retângulo é cortado pela área do canvas (`.react-flow`), como a Prévia usa. Com `semCorte: true` ele
 * vai inteiro, do tamanho do corpo (x e y podem ser negativos, a caixa pode passar da borda da janela, que corta),
 * e então:
 * - nulo também quando a parte visível (a interseção com a área do canvas) é menor que `LADO_MINIMO_DA_VISTA_PX`;
 * - os pontos de amostra ficam só na parte visível;
 * - se o corpo passa de uma borda da área que não é a borda da janela (± 1 px), `coberta` é verdadeiro: a vista,
 *   sempre por cima do DOM, desenharia sobre algo de fora do canvas. Essa conferência é barata e vale mesmo com
 *   `conferirCobertura: false`.
 *
 * Com `conferirCobertura: false`, não há teste de acerto na tela (`coberta` só reflete a borda do `semCorte`).
 */
export function medirCorpo(
  corpo: HTMLElement,
  { conferirCobertura = true, semCorte = false }: OpcoesDaMedida = {},
): MedidaDoCorpo | null {
  const geometria = medirGeometria(corpo, semCorte);
  if (geometria === null) {
    return null;
  }
  const coberta =
    geometria.passaDaAreaDoCanvas || (conferirCobertura && estaCoberto(corpo, geometria.paraAmostrar));
  return { retangulo: geometria.retangulo, coberta };
}

/** O pedaço da loja do React Flow (`useStoreApi()`) que avisa pan, zoom, arraste e redimensionamento. */
export interface LojaDoCanvas {
  getState: () => { transform: readonly number[]; nodes: unknown; width: number; height: number };
  subscribe: (ouvinte: () => void) => () => void;
}

/** Como acompanhar o corpo. */
export interface OpcoesDoAcompanhamento {
  /** Mede o retângulo inteiro, sem o corte da área do canvas (veja `medirCorpo`). */
  semCorte?: boolean;
  /**
   * Chamada na hora, dentro do aviso da loja (antes do quadro seguinte ser desenhado), quando a câmera do canvas
   * muda (pan, zoom). Quem não aguenta a vista nativa um quadro atrás do corpo desce a vista aqui. É a mesma
   * escuta que move o acompanhamento por quadro: não ocupa o `onViewportChangeStart/End` do React Flow, que tem uma
   * vaga só por canvas.
   */
  aoMexerACamera?: () => void;
}

/** Eventos de entrada que podem abrir um menu ou painel por cima: conferem a cobertura logo no quadro seguinte. */
const EVENTOS_QUE_ABREM_MENUS = ["pointerdown", "pointerup", "keydown"] as const;

function mesmaCamera(a: readonly number[], b: readonly number[]): boolean {
  return a === b || (a.length === b.length && a.every((valor, indice) => valor === b[indice]));
}

/**
 * Acompanha o corpo de uma vista nativa e chama `aoMedir` a cada medida (nula: fora da tela). Mede por quadro só
 * enquanto algo se mexe: a câmera do canvas (pan, zoom), os nós (arraste, redimensionar, outro nó por cima), o
 * tamanho do canvas ou da janela, o próprio corpo (ResizeObserver) ou um clique ou tecla (que pode abrir um menu).
 * Depois de `QUADROS_DE_FOLGA` quadros parados, faz uma última medida com a cobertura e para; em repouso, confere a
 * cada `INTERVALO_DA_COBERTURA_MS` (nada com a janela oculta). A cobertura (caixas e nove pontos) só roda quando o
 * retângulo muda, quando algo se mexeu e no repouso; o retângulo sozinho custa dois `getBoundingClientRect`.
 *
 * `aoMedir` recebe a mesma medida repetida; quem chama manda à ponte só o que mudou. Devolve o cancelamento.
 */
export function acompanharCorpo(
  corpo: HTMLElement,
  loja: LojaDoCanvas,
  aoMedir: (medida: MedidaDoCorpo | null) => void,
  { semCorte = false, aoMexerACamera }: OpcoesDoAcompanhamento = {},
): () => void {
  let encerrado = false;
  let quadro = 0;
  let quadrosParados = 0;
  let mexeu = false;
  let conferirCobertura = true;
  let primeira = true;
  let anterior: RetanguloDaVista | null = null;
  // O que a última conferência na tela achou (caixas e nove pontos); a borda do canvas (`semCorte`) é conferida sempre.
  let cobertaPorOutroElemento = false;

  /** Mede o corpo, confere a cobertura se preciso e avisa; devolve se o retângulo mudou. */
  const medir = (): boolean => {
    const geometria = medirGeometria(corpo, semCorte);
    const retangulo = geometria?.retangulo ?? null;
    const mudou = primeira || !mesmoRetangulo(anterior, retangulo);
    primeira = false;
    anterior = retangulo;
    if (geometria === null) {
      cobertaPorOutroElemento = false;
    } else if (mudou || conferirCobertura) {
      cobertaPorOutroElemento = estaCoberto(corpo, geometria.paraAmostrar);
    }
    conferirCobertura = false;
    aoMedir(
      geometria === null
        ? null
        : { retangulo: geometria.retangulo, coberta: geometria.passaDaAreaDoCanvas || cobertaPorOutroElemento },
    );
    return mudou;
  };

  const passo = (): void => {
    quadro = 0;
    if (encerrado) {
      return;
    }
    const mudou = medir();
    quadrosParados = mudou || mexeu ? 0 : quadrosParados + 1;
    mexeu = false;
    if (quadrosParados < QUADROS_DE_FOLGA) {
      quadro = requestAnimationFrame(passo);
      return;
    }
    // Parou: a última medida, exata e com a cobertura (um menu pode ter aberto durante o gesto).
    if (!encerrado && anterior !== null) {
      conferirCobertura = true;
      medir();
    }
  };

  const movimentar = (): void => {
    if (encerrado) {
      return;
    }
    mexeu = true;
    conferirCobertura = true;
    if (quadro === 0) {
      quadrosParados = 0;
      quadro = requestAnimationFrame(passo);
    }
  };

  // A loja avisa qualquer mudança: só conta como movimento a câmera, os nós e o tamanho do canvas.
  let estado = loja.getState();
  const sairDaLoja = loja.subscribe(() => {
    const novo = loja.getState();
    if (aoMexerACamera !== undefined && !mesmaCamera(estado.transform, novo.transform)) {
      aoMexerACamera();
    }
    if (
      novo.transform !== estado.transform ||
      novo.nodes !== estado.nodes ||
      novo.width !== estado.width ||
      novo.height !== estado.height
    ) {
      movimentar();
    }
    estado = novo;
  });

  const observador = typeof ResizeObserver === "function" ? new ResizeObserver(movimentar) : null;
  observador?.observe(corpo);
  window.addEventListener("resize", movimentar);
  for (const tipo of EVENTOS_QUE_ABREM_MENUS) {
    document.addEventListener(tipo, movimentar, { capture: true, passive: true });
  }
  const aoMudarVisibilidade = (): void => {
    if (!document.hidden) {
      movimentar();
    }
  };
  document.addEventListener("visibilitychange", aoMudarVisibilidade);

  // Em repouso: a conferência lenta. Com a janela oculta não há o que conferir (ao voltar, `visibilitychange`).
  const repouso = setInterval(() => {
    if (quadro !== 0 || document.hidden) {
      return;
    }
    conferirCobertura = true;
    if (medir()) {
      movimentar();
    }
  }, INTERVALO_DA_COBERTURA_MS);

  movimentar();

  return () => {
    encerrado = true;
    cancelAnimationFrame(quadro);
    quadro = 0;
    clearInterval(repouso);
    sairDaLoja();
    observador?.disconnect();
    window.removeEventListener("resize", movimentar);
    for (const tipo of EVENTOS_QUE_ABREM_MENUS) {
      document.removeEventListener(tipo, movimentar, { capture: true });
    }
    document.removeEventListener("visibilitychange", aoMudarVisibilidade);
  };
}
