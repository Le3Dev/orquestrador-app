/**
 * Onde cada coisa fica no canvas. Guardado no navegador (localStorage): é
 * preferência de quem está olhando, não dado do sistema — o histórico dos
 * Orquestradores continua no servidor.
 */

export interface Ponto {
  x: number;
  y: number;
}

/** Um retângulo no canvas: o canto superior esquerdo e o tamanho. */
export interface Retangulo extends Ponto {
  largura: number;
  altura: number;
}

/**
 * O tamanho da letra de um terminal (e do rascunho): o zoom do conteúdo do
 * cartão. A barra de título e as alças de redimensionar ficam no tamanho normal.
 */
export const ESCALAS_DA_LETRA = [1, 1.15, 1.3] as const;
export type EscalaDaLetra = (typeof ESCALAS_DA_LETRA)[number];
export const ESCALA_DA_LETRA_PADRAO: EscalaDaLetra = 1;
/** As opções do campo "Tamanho da letra", na criação e no ⚙ do terminal. */
export const OPCOES_DA_ESCALA_DA_LETRA: readonly { valor: EscalaDaLetra; titulo: string }[] = [
  { valor: 1, titulo: "Normal" },
  { valor: 1.15, titulo: "Grande" },
  { valor: 1.3, titulo: "Maior" },
];

export function ehEscalaDaLetra(valor: unknown): valor is EscalaDaLetra {
  return ESCALAS_DA_LETRA.some((escala) => escala === valor);
}

/**
 * Onde fica um terminal. Sem `escalaDaLetra` (layouts antigos), a letra é a
 * normal. Sem `minimizada`, o terminal está aberto; minimizado (as bolinhas
 * do Mac), mostra só a barra de título, e `altura` continua a do terminal aberto.
 * `ligados`: os ids dos nós (notas, prévias e artefatos) que o usuário ligou
 * ao terminal, na ordem em que ligou; sem o campo, nenhum.
 */
export interface RetanguloDoTerminal extends Retangulo {
  escalaDaLetra?: EscalaDaLetra;
  minimizada?: boolean;
  ligados?: string[];
}

export interface Viewport extends Ponto {
  zoom: number;
}

/**
 * Onde fica uma nota. `altura` é sempre a da nota aberta: minimizada, ela
 * mostra só a barra de título, e restaurar volta a esta altura.
 */
export interface RetanguloDaNota extends Retangulo {
  minimizada: boolean;
}

/**
 * Uma prévia ao vivo (um navegador dentro do canvas): onde fica, o endereço
 * aberto (vazio enquanto o usuário não digita um) e o Orquestrador de cujo
 * terminal ela saiu (nulo quando foi aberta pela barra do canvas). Os três
 * últimos campos só existem nas prévias que o agente abriu sozinho, ou que o
 * usuário tocou depois (layouts salvos antes deles não os têm).
 */
export interface RetanguloDaPrevia extends RetanguloDaNota {
  url: string;
  orquestradorId: string | null;
  abertaPeloAgente?: boolean;
  abertaEm?: number;
  tocadaPeloUsuario?: boolean;
}

/**
 * Um terminal de shell no canvas (o bloco "Terminal"): onde fica, o id do
 * terminal no servidor (para religar ao recarregar a página), a pasta em que
 * ele abriu e o Orquestrador a que está ligado (nulo quando aberto pela barra
 * do canvas).
 */
export interface RetanguloDoShell extends Retangulo {
  terminalId: string;
  pasta: string;
  orquestradorId: string | null;
  /** Só existe minimizado (layouts antigos não o têm): `altura` continua a do shell aberto. */
  minimizada?: boolean;
}

/**
 * Onde fica a janela de um artefato ou do navegador do agente. `minimizada` só existe com a janela minimizada
 * (layouts antigos não a têm): `altura` continua a da janela aberta.
 */
export interface RetanguloDaJanela extends Retangulo {
  minimizada?: boolean;
}

/** O que cada traço do desenho é: mão livre (caneta, marca-texto), forma de dois pontos ou texto solto. */
export const TIPOS_DE_TRACO = ["caneta", "marca-texto", "linha", "seta", "retangulo", "texto"] as const;
export type TipoDoTraco = (typeof TIPOS_DE_TRACO)[number];
/** As cores do desenho, pelo nome: o CSS (`.traco-cor-*`) liga cada uma a um token do tema. */
export const CORES_DO_DESENHO = ["laranja", "claro", "azul", "verde", "kraft", "vermelho"] as const;
export type CorDoDesenho = (typeof CORES_DO_DESENHO)[number];
/** As espessuras do traço, em pontos do canvas (crescem com o zoom, como as janelas). */
export const ESPESSURAS_DO_DESENHO = [2, 3, 6] as const;
export type EspessuraDoDesenho = (typeof ESPESSURAS_DO_DESENHO)[number];
/** Mais pontos que isso num traço de mão livre não vem de um rabisco: o traço salvo é descartado. */
export const MAXIMO_DE_PONTOS_NO_TRACO = 5000;
/** O texto solto mais longo que o desenho guarda. */
export const MAXIMO_DE_CARACTERES_NO_TEXTO = 500;

/**
 * Um traço do desenho sobre o canvas, em coordenadas do canvas (acompanha o
 * zoom e o arraste). `pontos`: na mão livre, o caminho já simplificado; na
 * linha, na seta e no retângulo, o começo e o fim (cantos opostos, no
 * retângulo); no texto, o canto superior esquerdo, com o `texto`.
 */
export interface TracoDoDesenho {
  id: string;
  tipo: TipoDoTraco;
  cor: CorDoDesenho;
  espessura: EspessuraDoDesenho;
  pontos: Ponto[];
  texto?: string;
}

export interface LayoutDoCanvas {
  /** Terminais abertos no canvas, por id do Orquestrador. */
  terminais: Record<string, RetanguloDoTerminal>;
  /** Notas no canvas, por id da Nota. Layouts gravados antes das notas não têm o campo: valem como sem notas. */
  notas: Record<string, RetanguloDaNota>;
  /**
   * Janelas de artefatos abertas no canvas, por id do Artefato. Fechar só tira
   * daqui; layouts gravados antes dos artefatos não têm o campo: valem como
   * nenhum aberto.
   */
  artefatos: Record<string, RetanguloDaJanela>;
  /** Prévias no canvas, pelo id criado na tela. Layouts gravados antes delas não têm o campo: valem como sem prévias. */
  previas: Record<string, RetanguloDaPrevia>;
  /** Terminais de shell no canvas, pelo id criado na tela. Layouts gravados antes deles não têm o campo: valem como nenhum. */
  shells: Record<string, RetanguloDoShell>;
  /**
   * Os navegadores do agente abertos no canvas, por id do Orquestrador (há um por Orquestrador). Só guarda onde
   * a janela fica e o tamanho dela: a página vive no app desktop. Sem o campo ao ler, nenhum (layouts antigos); ao
   * gravar sem navegadores, o campo nem vai.
   */
  navegadores?: Record<string, RetanguloDaJanela>;
  viewport: Viewport | null;
  /**
   * Os traços do desenho, na ordem em que foram feitos. Sem o campo ao ler,
   * nenhum (layouts antigos). Ao gravar sem o campo (o layout das janelas,
   * `layoutDosNos`), o desenho já salvo fica como está: quem grava o desenho
   * é `salvarDesenho`.
   */
  desenho?: TracoDoDesenho[];
}

/**
 * Os bixinhos que o usuário limpou do canvas num Orquestrador. Só o último
 * pedido tem bixinhos na tela, então basta guardar os daquele pedido: um
 * pedido novo torna a lista inútil, e a próxima limpeza a substitui — ela
 * não cresce sem limite.
 */
export interface BixinhosLimpos {
  turnoId: string;
  subagentes: readonly string[];
}

export const TAMANHO_DO_TERMINAL = { largura: 600, altura: 520 } as const;
export const TAMANHO_MINIMO_DO_TERMINAL = { largura: 420, altura: 300 } as const;
// A criação mostra tudo de uma vez: no tamanho padrão, o formulário cabe sem rolar.
export const TAMANHO_DO_RASCUNHO = { largura: 760, altura: 720 } as const;
export const TAMANHO_DO_BIXINHO = { largura: 150, altura: 170 } as const;
export const TAMANHO_DA_NOTA = { largura: 320, altura: 280 } as const;
export const TAMANHO_MINIMO_DA_NOTA = { largura: 220, altura: 140 } as const;
/** Altura da nota minimizada: só a barra de título (38px) e a borda. */
export const ALTURA_DA_NOTA_MINIMIZADA = 40;
export const TAMANHO_DA_PREVIA = { largura: 720, altura: 520 } as const;
export const TAMANHO_MINIMO_DA_PREVIA = { largura: 360, altura: 240 } as const;
/** A prévia minimizada também fica só com a barra de título, da mesma altura da nota. */
export const ALTURA_DA_PREVIA_MINIMIZADA = ALTURA_DA_NOTA_MINIMIZADA;
export const TAMANHO_DO_SHELL = { largura: 640, altura: 400 } as const;
export const TAMANHO_MINIMO_DO_SHELL = { largura: 320, altura: 180 } as const;
/** O navegador do agente: a barra, a faixa de controle, a página e a última ação (as faixas ficam fora do corpo). */
export const TAMANHO_DO_NAVEGADOR = { largura: 760, altura: 560 } as const;
export const TAMANHO_MINIMO_DO_NAVEGADOR = { largura: 380, altura: 300 } as const;
export const TAMANHO_DO_ARTEFATO = { largura: 640, altura: 480 } as const;
export const TAMANHO_MINIMO_DO_ARTEFATO = { largura: 320, altura: 200 } as const;

const ESPACO_ENTRE_BIXINHOS = 18;
const BIXINHOS_POR_FILEIRA = 5;
/** Distância entre a base do terminal e a primeira fileira de bixinhos. */
const DISTANCIA_DO_TERMINAL = 80;
const DESLOCAMENTO_EM_CASCATA = 36;
const ESPACO_ENTRE_TERMINAIS = 120;
const ESPACO_ENTRE_NOTAS = 24;
/** Distância entre o terminal e a prévia que abre ao lado dele. */
const ESPACO_ATE_A_PREVIA = 60;
const NOTAS_POR_COLUNA = 4;
/** Folga mínima entre o grupo de bixinhos e as outras janelas (e bixinhos) do canvas. */
export const MARGEM_DOS_BIXINHOS = 24;

/** De quanto em quanto o grupo de bixinhos desliza ao procurar um lugar perto do terminal. */
const PASSO_DE_BUSCA = 40;
/** Quantas vezes, no máximo, o grupo desce procurando um lugar livre abaixo do terminal. */
const TENTATIVAS_DESCENDO = 50;
/** Folga entre uma janela aberta numa área livre e o que já está no canvas (`posicaoLivrePerto`). */
const MARGEM_DA_AREA_LIVRE = 40;
/** Colunas (à direita) e fileiras (abaixo) que `posicaoLivrePerto` testa antes de abrir abaixo de tudo. */
const PASSOS_DA_VARREDURA = 6;

const CHAVE = "orquestrador-agentes:canvas:v1";
/** Os nós que se ligam a um terminal (`ligados`), pelo prefixo do id: notas, prévias e artefatos. */
const PREFIXOS_DOS_ITENS_LIGAVEIS = ["nota:", "previa:", "artefato:"] as const;
const CHAVE_DOS_BIXINHOS_LIMPOS = `${CHAVE}:bixinhos-limpos`;
/**
 * O desenho antigo sobre a página de cada artefato em tela cheia, por id do artefato (em px do corpo da
 * tela cheia). Hoje o desenho fica no servidor, por versão; isto só é lido para levar o antigo para lá
 * uma vez (`useDesenhoDoArtefato`), que então tira a entrada daqui.
 */
const CHAVE_DO_DESENHO_DA_TELA_CHEIA = `${CHAVE}:desenho-da-tela-cheia`;

function ehNumero(valor: unknown): valor is number {
  return typeof valor === "number" && Number.isFinite(valor);
}

function ehRetangulo(valor: unknown): valor is Retangulo {
  if (typeof valor !== "object" || valor === null) {
    return false;
  }
  const { x, y, largura, altura } = valor as Record<string, unknown>;
  return ehNumero(x) && ehNumero(y) && ehNumero(largura) && ehNumero(altura);
}

function ehViewport(valor: unknown): valor is Viewport {
  if (typeof valor !== "object" || valor === null) {
    return false;
  }
  const { x, y, zoom } = valor as Record<string, unknown>;
  return ehNumero(x) && ehNumero(y) && ehNumero(zoom) && zoom > 0;
}

/** As notas válidas do layout salvo; sem `minimizada`, a nota fica aberta. */
function interpretarNotas(notas: unknown): Record<string, RetanguloDaNota> {
  const validas: Record<string, RetanguloDaNota> = {};
  if (typeof notas !== "object" || notas === null) {
    return validas;
  }
  for (const [id, retangulo] of Object.entries(notas)) {
    if (ehRetangulo(retangulo)) {
      const { x, y, largura, altura } = retangulo;
      validas[id] = { x, y, largura, altura, minimizada: (retangulo as { minimizada?: unknown }).minimizada === true };
    }
  }
  return validas;
}

/**
 * As prévias válidas do layout salvo, validadas como as notas. Um endereço
 * que não é http(s) vira vazio (a prévia abre pedindo outro); sem
 * Orquestrador, a prévia fica solta.
 */
function interpretarPrevias(previas: unknown): Record<string, RetanguloDaPrevia> {
  const validas: Record<string, RetanguloDaPrevia> = {};
  if (typeof previas !== "object" || previas === null) {
    return validas;
  }
  for (const [id, retangulo] of Object.entries(previas)) {
    if (ehRetangulo(retangulo)) {
      const { x, y, largura, altura } = retangulo;
      const { minimizada, url, orquestradorId, abertaPeloAgente, abertaEm, tocadaPeloUsuario } = retangulo as {
        minimizada?: unknown;
        url?: unknown;
        orquestradorId?: unknown;
        abertaPeloAgente?: unknown;
        abertaEm?: unknown;
        tocadaPeloUsuario?: unknown;
      };
      validas[id] = {
        x,
        y,
        largura,
        altura,
        minimizada: minimizada === true,
        url: typeof url === "string" && /^https?:\/\//i.test(url) ? url : "",
        orquestradorId: typeof orquestradorId === "string" ? orquestradorId : null,
        ...(abertaPeloAgente === true ? { abertaPeloAgente: true } : {}),
        ...(abertaPeloAgente === true && typeof abertaEm === "number" && Number.isFinite(abertaEm) ? { abertaEm } : {}),
        ...(tocadaPeloUsuario === true ? { tocadaPeloUsuario: true } : {}),
      };
    }
  }
  return validas;
}

/**
 * Os terminais de shell válidos do layout salvo: sem o id do terminal no
 * servidor ou sem a pasta, o bloco não teria a que religar nem onde abrir de
 * novo, e sai. Sem Orquestrador, o bloco fica solto.
 */
function interpretarShells(shells: unknown): Record<string, RetanguloDoShell> {
  const validos: Record<string, RetanguloDoShell> = {};
  if (typeof shells !== "object" || shells === null) {
    return validos;
  }
  for (const [id, retangulo] of Object.entries(shells)) {
    if (!ehRetangulo(retangulo)) {
      continue;
    }
    const { x, y, largura, altura } = retangulo;
    const { terminalId, pasta, orquestradorId, minimizada } = retangulo as {
      terminalId?: unknown;
      pasta?: unknown;
      orquestradorId?: unknown;
      minimizada?: unknown;
    };
    if (typeof terminalId === "string" && terminalId !== "" && typeof pasta === "string" && pasta !== "") {
      validos[id] = {
        x,
        y,
        largura,
        altura,
        terminalId,
        pasta,
        orquestradorId: typeof orquestradorId === "string" ? orquestradorId : null,
        ...(minimizada === true ? { minimizada: true } : {}),
      };
    }
  }
  return validos;
}

/**
 * As janelas válidas de um grupo do layout salvo (os artefatos e os navegadores): só os campos do retângulo e,
 * minimizada, `minimizada: true` (sem ele, aberta).
 */
function interpretarRetangulos(grupo: unknown): Record<string, RetanguloDaJanela> {
  const validos: Record<string, RetanguloDaJanela> = {};
  if (typeof grupo !== "object" || grupo === null) {
    return validos;
  }
  for (const [id, retangulo] of Object.entries(grupo)) {
    if (ehRetangulo(retangulo)) {
      const { x, y, largura, altura } = retangulo;
      const minimizada = (retangulo as { minimizada?: unknown }).minimizada === true;
      validos[id] = { x, y, largura, altura, ...(minimizada ? { minimizada: true } : {}) };
    }
  }
  return validos;
}

/** Os itens ligados válidos de um terminal salvo: ids de nota, prévia ou artefato, sem repetição. */
function interpretarLigados(ligados: unknown): string[] {
  if (!Array.isArray(ligados)) {
    return [];
  }
  const validos = ligados.filter(
    (id): id is string =>
      typeof id === "string" && PREFIXOS_DOS_ITENS_LIGAVEIS.some((prefixo) => id.startsWith(prefixo) && id.length > prefixo.length),
  );
  return [...new Set(validos)];
}

/**
 * Os terminais válidos do layout salvo; um tamanho da letra fora das opções
 * vale como o normal, e sem `minimizada: true` o terminal fica aberto (os dois
 * sem o campo, como nos layouts antigos). Sem `ligados` (ou só com ids
 * inválidos), o terminal fica sem itens ligados, e o campo nem aparece.
 */
function interpretarTerminais(terminais: unknown): Record<string, RetanguloDoTerminal> {
  const validos: Record<string, RetanguloDoTerminal> = {};
  if (typeof terminais !== "object" || terminais === null) {
    return validos;
  }
  for (const [id, retangulo] of Object.entries(terminais)) {
    if (ehRetangulo(retangulo)) {
      const { x, y, largura, altura } = retangulo;
      const { escalaDaLetra, minimizada } = retangulo as { escalaDaLetra?: unknown; minimizada?: unknown };
      const ligados = interpretarLigados((retangulo as { ligados?: unknown }).ligados);
      validos[id] = {
        x,
        y,
        largura,
        altura,
        ...(ehEscalaDaLetra(escalaDaLetra) && escalaDaLetra !== ESCALA_DA_LETRA_PADRAO ? { escalaDaLetra } : {}),
        ...(minimizada === true ? { minimizada: true } : {}),
        ...(ligados.length > 0 ? { ligados } : {}),
      };
    }
  }
  return validos;
}

function ehPonto(valor: unknown): valor is Ponto {
  if (typeof valor !== "object" || valor === null) {
    return false;
  }
  const { x, y } = valor as Record<string, unknown>;
  return ehNumero(x) && ehNumero(y);
}

/** Quantos pontos cada tipo de traço precisa: a mão livre, de um ao máximo; as formas, dois; o texto, um. */
function quantidadeDePontosValida(tipo: TipoDoTraco, quantidade: number): boolean {
  switch (tipo) {
    case "caneta":
    case "marca-texto":
      return quantidade >= 1 && quantidade <= MAXIMO_DE_PONTOS_NO_TRACO;
    case "linha":
    case "seta":
    case "retangulo":
      return quantidade === 2;
    case "texto":
      return quantidade === 1;
  }
}

/** Um traço salvo, só com os campos dele; nulo se algo estiver fora do esperado. */
export function interpretarTraco(valor: unknown): TracoDoDesenho | null {
  if (typeof valor !== "object" || valor === null) {
    return null;
  }
  const { id, tipo, cor, espessura, pontos, texto } = valor as Record<string, unknown>;
  const tipoValido = TIPOS_DE_TRACO.find((candidato) => candidato === tipo);
  const corValida = CORES_DO_DESENHO.find((candidata) => candidata === cor);
  const espessuraValida = ESPESSURAS_DO_DESENHO.find((candidata) => candidata === espessura);
  if (
    typeof id !== "string" ||
    id === "" ||
    tipoValido === undefined ||
    corValida === undefined ||
    espessuraValida === undefined ||
    !Array.isArray(pontos) ||
    !pontos.every(ehPonto) ||
    !quantidadeDePontosValida(tipoValido, pontos.length)
  ) {
    return null;
  }
  const traco: TracoDoDesenho = {
    id,
    tipo: tipoValido,
    cor: corValida,
    espessura: espessuraValida,
    pontos: pontos.map(({ x, y }) => ({ x, y })),
  };
  if (tipoValido !== "texto") {
    return traco;
  }
  return typeof texto === "string" && texto.trim() !== "" && texto.length <= MAXIMO_DE_CARACTERES_NO_TEXTO
    ? { ...traco, texto }
    : null;
}

/** Os traços válidos do desenho salvo, na ordem; o traço corrompido sai, os outros ficam. */
function interpretarDesenho(desenho: unknown): TracoDoDesenho[] {
  if (!Array.isArray(desenho)) {
    return [];
  }
  return desenho.map(interpretarTraco).filter((traco): traco is TracoDoDesenho => traco !== null);
}

function layoutVazio(): LayoutDoCanvas {
  return { terminais: {}, notas: {}, artefatos: {}, previas: {}, shells: {}, viewport: null };
}

/** Lê o layout salvo, descartando o que estiver corrompido em vez de quebrar a tela. */
export function interpretarLayout(texto: string | null): LayoutDoCanvas {
  if (texto === null) {
    return layoutVazio();
  }
  try {
    const salvo: unknown = JSON.parse(texto);
    if (typeof salvo !== "object" || salvo === null) {
      return layoutVazio();
    }
    const { terminais, notas, artefatos, previas, shells, navegadores, viewport, desenho } = salvo as Record<string, unknown>;
    const tracos = interpretarDesenho(desenho);
    const navegadoresValidos = interpretarRetangulos(navegadores);
    return {
      terminais: interpretarTerminais(terminais),
      notas: interpretarNotas(notas),
      artefatos: interpretarRetangulos(artefatos),
      previas: interpretarPrevias(previas),
      shells: interpretarShells(shells),
      // Sem navegadores, sem o campo, como nos layouts antigos.
      ...(Object.keys(navegadoresValidos).length > 0 ? { navegadores: navegadoresValidos } : {}),
      viewport: ehViewport(viewport) ? viewport : null,
      // Sem traços, sem o campo, como nos layouts antigos.
      ...(tracos.length > 0 ? { desenho: tracos } : {}),
    };
  } catch {
    return layoutVazio();
  }
}

/**
 * O último layout lido ou gravado por esta janela: o texto que está no
 * armazenamento e os traços dele (com o JSON dos traços, feito uma vez só).
 * Assim gravar as janelas (todo fim de pan) não relê nem revalida o layout
 * inteiro para achar o desenho, e não regrava o mesmo texto. Nulo: não se
 * sabe (nada lido ainda, ou outra janela mexeu no layout).
 */
interface LayoutGuardado {
  texto: string | null;
  desenho: TracoDoDesenho[];
  desenhoEmJson: string | null;
}
let guardado: LayoutGuardado | null = null;

// Outra janela ou aba (mesma origem) gravou ou limpou o layout: o guardado vale menos que o armazenamento.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (evento) => {
    if (evento.key === CHAVE || evento.key === null) {
      guardado = null;
    }
  });
}

/** O layout guardado; sem ele, lê o armazenamento uma vez. */
function layoutGuardado(): LayoutGuardado {
  if (guardado === null) {
    const texto = localStorage.getItem(CHAVE);
    guardado = { texto, desenho: interpretarLayout(texto).desenho ?? [], desenhoEmJson: null };
  }
  return guardado;
}

export function lerLayout(): LayoutDoCanvas {
  try {
    const texto = localStorage.getItem(CHAVE);
    const layout = interpretarLayout(texto);
    guardado = { texto, desenho: layout.desenho ?? [], desenhoEmJson: null };
    return layout;
  } catch {
    guardado = null;
    return layoutVazio();
  }
}

/**
 * Grava o layout. Sem o campo `desenho` (o layout das janelas, gravado a cada
 * arraste), mantém os traços que já estavam salvos; sem traços, o campo nem vai.
 * O mesmo texto já gravado não é gravado de novo.
 */
export function salvarLayout(layout: LayoutDoCanvas): void {
  try {
    const { terminais, notas, artefatos, previas, shells, navegadores, viewport } = layout;
    const anterior = layout.desenho === undefined ? layoutGuardado() : null;
    const desenho = layout.desenho ?? anterior?.desenho ?? [];
    const janelas = JSON.stringify({
      terminais,
      notas,
      artefatos,
      previas,
      shells,
      ...(navegadores !== undefined && Object.keys(navegadores).length > 0 ? { navegadores } : {}),
      viewport,
    });
    // O desenho vai por último, como `desenho` no fim do objeto: o mesmo texto do JSON.stringify do layout todo.
    const desenhoEmJson =
      desenho.length === 0 ? null : (anterior?.desenhoEmJson ?? JSON.stringify(desenho));
    if (anterior !== null) {
      anterior.desenhoEmJson = desenhoEmJson;
    }
    const texto = desenhoEmJson === null ? janelas : `${janelas.slice(0, -1)},"desenho":${desenhoEmJson}}`;
    if (guardado !== null && guardado.texto === texto) {
      return;
    }
    localStorage.setItem(CHAVE, texto);
    guardado = { texto, desenho, desenhoEmJson };
  } catch {
    // Sem armazenamento: o canvas só não é lembrado no próximo acesso.
  }
}

/** Grava os traços do desenho junto do layout salvo, sem mexer nas janelas nem na câmera. */
export function salvarDesenho(desenho: readonly TracoDoDesenho[]): void {
  try {
    salvarLayout({ ...interpretarLayout(localStorage.getItem(CHAVE)), desenho: [...desenho] });
  } catch {
    // Sem armazenamento: o desenho só não é lembrado no próximo acesso.
  }
}

/**
 * Lê o desenho da tela cheia, por id do artefato: o traço corrompido sai e o
 * artefato sem traço nenhum válido some do resultado. Texto ilegível vira vazio.
 */
export function interpretarDesenhosDasTelasCheias(texto: string | null): Map<string, TracoDoDesenho[]> {
  const validos = new Map<string, TracoDoDesenho[]>();
  if (texto === null) {
    return validos;
  }
  try {
    const salvo: unknown = JSON.parse(texto);
    if (typeof salvo !== "object" || salvo === null || Array.isArray(salvo)) {
      return validos;
    }
    for (const [artefatoId, desenho] of Object.entries(salvo)) {
      const tracos = interpretarDesenho(desenho);
      if (tracos.length > 0) {
        validos.set(artefatoId, tracos);
      }
    }
    return validos;
  } catch {
    return new Map();
  }
}

/** Os traços antigos que o artefato tem na tela cheia (vazio se não há ou se o salvo estiver ilegível). Só para a migração. */
export function lerDesenhoDaTelaCheia(artefatoId: string): TracoDoDesenho[] {
  try {
    return interpretarDesenhosDasTelasCheias(localStorage.getItem(CHAVE_DO_DESENHO_DA_TELA_CHEIA)).get(artefatoId) ?? [];
  } catch {
    return [];
  }
}

/**
 * Grava os traços do artefato na tela cheia, sem mexer no desenho dos outros; sem traço, o artefato sai
 * do salvo. A migração chama com `[]` depois de levar o desenho para o servidor.
 */
export function salvarDesenhoDaTelaCheia(artefatoId: string, desenho: readonly TracoDoDesenho[]): void {
  try {
    const todos = interpretarDesenhosDasTelasCheias(localStorage.getItem(CHAVE_DO_DESENHO_DA_TELA_CHEIA));
    if (desenho.length === 0) {
      todos.delete(artefatoId);
    } else {
      todos.set(artefatoId, [...desenho]);
    }
    localStorage.setItem(CHAVE_DO_DESENHO_DA_TELA_CHEIA, JSON.stringify(Object.fromEntries(todos)));
  } catch {
    // Sem armazenamento: o desenho só não é lembrado na próxima vez que a tela cheia abrir.
  }
}

function ehBixinhosLimpos(valor: unknown): valor is BixinhosLimpos {
  if (typeof valor !== "object" || valor === null) {
    return false;
  }
  const { turnoId, subagentes } = valor as Record<string, unknown>;
  return (
    typeof turnoId === "string" &&
    Array.isArray(subagentes) &&
    subagentes.every((subagente) => typeof subagente === "string")
  );
}

/** Lê os bixinhos limpos, por id do Orquestrador, descartando o que estiver corrompido. */
export function interpretarBixinhosLimpos(texto: string | null): Map<string, BixinhosLimpos> {
  const validos = new Map<string, BixinhosLimpos>();
  if (texto === null) {
    return validos;
  }
  try {
    const salvo: unknown = JSON.parse(texto);
    if (typeof salvo !== "object" || salvo === null || Array.isArray(salvo)) {
      return validos;
    }
    for (const [orquestradorId, limpos] of Object.entries(salvo)) {
      if (ehBixinhosLimpos(limpos)) {
        validos.set(orquestradorId, { turnoId: limpos.turnoId, subagentes: [...limpos.subagentes] });
      }
    }
    return validos;
  } catch {
    return new Map();
  }
}

export function lerBixinhosLimpos(): ReadonlyMap<string, BixinhosLimpos> {
  try {
    return interpretarBixinhosLimpos(localStorage.getItem(CHAVE_DOS_BIXINHOS_LIMPOS));
  } catch {
    return new Map();
  }
}

export function salvarBixinhosLimpos(limpezas: ReadonlyMap<string, BixinhosLimpos>): void {
  try {
    localStorage.setItem(CHAVE_DOS_BIXINHOS_LIMPOS, JSON.stringify(Object.fromEntries(limpezas)));
  } catch {
    // Sem armazenamento: os bixinhos limpos só voltam no próximo acesso.
  }
}

/**
 * Os servidores que o usuário tirou da faixa de servidores, por Orquestrador:
 * o endereço e a sequência do último anúncio dele no momento em que foi tirado.
 * Um anúncio com sequência maior (o agente subiu o servidor de novo) o traz de
 * volta. Fica numa chave própria, como os bixinhos limpos: o layout das janelas
 * é regravado inteiro a cada arraste, e isto não é posição de nada.
 */
export type ServidoresTirados = Readonly<Record<string, number>>;

const CHAVE_DOS_SERVIDORES_TIRADOS = `${CHAVE}:servidores-tirados`;
/** Quantos endereços tirados cada Orquestrador guarda (os mais recentes): a lista não cresce sem limite. */
const LIMITE_DOS_SERVIDORES_TIRADOS = 50;

/** Lê os servidores tirados de todos os Orquestradores, descartando o que estiver corrompido. */
export function interpretarServidoresTirados(texto: string | null): Map<string, ServidoresTirados> {
  const validos = new Map<string, ServidoresTirados>();
  if (texto === null) {
    return validos;
  }
  try {
    const salvo: unknown = JSON.parse(texto);
    if (typeof salvo !== "object" || salvo === null || Array.isArray(salvo)) {
      return validos;
    }
    for (const [orquestradorId, tirados] of Object.entries(salvo)) {
      if (typeof tirados !== "object" || tirados === null || Array.isArray(tirados)) {
        continue;
      }
      const enderecos = Object.entries(tirados).filter(
        (entrada): entrada is [string, number] => ehNumero(entrada[1]) && entrada[1] >= 0,
      );
      if (enderecos.length > 0) {
        validos.set(orquestradorId, Object.fromEntries(enderecos));
      }
    }
    return validos;
  } catch {
    return new Map();
  }
}

/** Os servidores que o usuário tirou da faixa deste Orquestrador (nenhum se não há nada salvo). */
export function lerServidoresTirados(orquestradorId: string): ServidoresTirados {
  try {
    return interpretarServidoresTirados(localStorage.getItem(CHAVE_DOS_SERVIDORES_TIRADOS)).get(orquestradorId) ?? {};
  } catch {
    return {};
  }
}

/** Grava os servidores tirados deste Orquestrador, sem mexer nos dos outros; guarda só os `LIMITE_DOS_SERVIDORES_TIRADOS` de anúncio mais recente. */
export function salvarServidoresTirados(orquestradorId: string, tirados: ServidoresTirados): void {
  try {
    const todos = interpretarServidoresTirados(localStorage.getItem(CHAVE_DOS_SERVIDORES_TIRADOS));
    const recentes = Object.entries(tirados)
      .sort((a, b) => a[1] - b[1])
      .slice(-LIMITE_DOS_SERVIDORES_TIRADOS);
    if (recentes.length === 0) {
      todos.delete(orquestradorId);
    } else {
      todos.set(orquestradorId, Object.fromEntries(recentes));
    }
    localStorage.setItem(CHAVE_DOS_SERVIDORES_TIRADOS, JSON.stringify(Object.fromEntries(todos)));
  } catch {
    // Sem armazenamento: os servidores tirados só voltam no próximo acesso.
  }
}

/**
 * Posições dos bixinhos em relação ao terminal: fileiras centralizadas logo
 * abaixo dele, de até cinco por fileira, para as linhas descerem em leque.
 */
export function posicoesDosBixinhos(quantidade: number, larguraDoTerminal: number, alturaDoTerminal: number): Ponto[] {
  const posicoes: Ponto[] = [];
  for (let indice = 0; indice < quantidade; indice++) {
    const fileira = Math.floor(indice / BIXINHOS_POR_FILEIRA);
    const naFileira = Math.min(BIXINHOS_POR_FILEIRA, quantidade - fileira * BIXINHOS_POR_FILEIRA);
    const posicaoNaFileira = indice % BIXINHOS_POR_FILEIRA;
    const larguraDaFileira = naFileira * TAMANHO_DO_BIXINHO.largura + (naFileira - 1) * ESPACO_ENTRE_BIXINHOS;
    posicoes.push({
      x: larguraDoTerminal / 2 - larguraDaFileira / 2 + posicaoNaFileira * (TAMANHO_DO_BIXINHO.largura + ESPACO_ENTRE_BIXINHOS),
      y: alturaDoTerminal + DISTANCIA_DO_TERMINAL + fileira * (TAMANHO_DO_BIXINHO.altura + ESPACO_ENTRE_BIXINHOS),
    });
  }
  return posicoes;
}

/** Se dois retângulos se sobrepõem; só encostar não conta. */
export function sobrepoe(a: Retangulo, b: Retangulo): boolean {
  return a.x < b.x + b.largura && b.x < a.x + a.largura && a.y < b.y + b.altura && b.y < a.y + a.altura;
}

/** O retângulo que envolve os bixinhos nas posições dadas. */
function contornoDosBixinhos(posicoes: readonly Ponto[]): Retangulo {
  const xs = posicoes.map((posicao) => posicao.x);
  const ys = posicoes.map((posicao) => posicao.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return {
    x,
    y,
    largura: Math.max(...xs) + TAMANHO_DO_BIXINHO.largura - x,
    altura: Math.max(...ys) + TAMANHO_DO_BIXINHO.altura - y,
  };
}

/**
 * As posições dos bixinhos em relação ao terminal, no mesmo arranjo em
 * fileiras de `posicoesDosBixinhos`, mas num lugar em que o grupo (com a
 * folga de `MARGEM_DOS_BIXINHOS`) não fique por cima de nenhum obstáculo
 * (`terminal` e `obstaculos` em coordenadas absolutas). Tenta, nesta ordem:
 * abaixo e centralizado (o padrão, que vence sempre que estiver livre);
 * depois, perto do terminal: à direita e à esquerda (alinhado ao topo e
 * deslizando para baixo, até a base e um pouco além) e abaixo e acima
 * (deslizando na horizontal, até a largura do terminal), escolhendo o livre
 * mais próximo do terminal; por último, abaixo, descendo em passos até passar
 * dos obstáculos. Se nada servir, fica o padrão.
 */
export function posicoesLivresDosBixinhos(
  quantidade: number,
  terminal: Retangulo,
  obstaculos: readonly Retangulo[],
): Ponto[] {
  const padrao = posicoesDosBixinhos(quantidade, terminal.largura, terminal.altura);
  if (padrao.length === 0 || obstaculos.length === 0) {
    return padrao;
  }
  const bloco = contornoDosBixinhos(padrao);
  // O lugar que o grupo ocupa, com a folga ao redor, deslocado do padrão.
  const ocupado = (deslocamento: Ponto): Retangulo => ({
    x: terminal.x + bloco.x + deslocamento.x - MARGEM_DOS_BIXINHOS,
    y: terminal.y + bloco.y + deslocamento.y - MARGEM_DOS_BIXINHOS,
    largura: bloco.largura + 2 * MARGEM_DOS_BIXINHOS,
    altura: bloco.altura + 2 * MARGEM_DOS_BIXINHOS,
  });
  const noCaminho = (deslocamento: Ponto): Retangulo[] =>
    obstaculos.filter((obstaculo) => sobrepoe(ocupado(deslocamento), obstaculo));

  const preferidos: Ponto[] = [
    // Abaixo, centralizado: o padrão.
    { x: 0, y: 0 },
    // À direita, com o topo do grupo alinhado ao do terminal.
    { x: terminal.largura + DISTANCIA_DO_TERMINAL - bloco.x, y: -bloco.y },
    // À esquerda, idem.
    { x: -DISTANCIA_DO_TERMINAL - bloco.largura - bloco.x, y: -bloco.y },
    // Acima, centralizado.
    { x: 0, y: -DISTANCIA_DO_TERMINAL - bloco.altura - bloco.y },
  ];
  // Os quatro preferidos valem na ordem; só se todos estiverem ocupados entra a busca pelo livre mais próximo.
  const preferido = preferidos.find((candidato) => noCaminho(candidato).length === 0);
  if (preferido !== undefined) {
    return padrao.map((posicao) => ({ x: posicao.x + preferido.x, y: posicao.y + preferido.y }));
  }
  const candidatos: Ponto[] = [];
  // Perto do terminal: nos lados, deslizando o grupo na vertical (do topo à base do terminal, e um pouco além);
  // abaixo e acima, deslizando na horizontal (até a largura do terminal para cada lado).
  const aDireita = terminal.largura + DISTANCIA_DO_TERMINAL - bloco.x;
  const aEsquerda = -DISTANCIA_DO_TERMINAL - bloco.largura - bloco.x;
  const embaixo = 0;
  const emCima = -DISTANCIA_DO_TERMINAL - bloco.altura - bloco.y;
  const alturaDoDeslize = terminal.altura + bloco.altura / 2;
  for (let passo = PASSO_DE_BUSCA; passo <= alturaDoDeslize; passo += PASSO_DE_BUSCA) {
    candidatos.push({ x: aDireita, y: -bloco.y + passo }, { x: aEsquerda, y: -bloco.y + passo });
  }
  for (let passo = PASSO_DE_BUSCA; passo <= terminal.largura; passo += PASSO_DE_BUSCA) {
    candidatos.push(
      { x: passo, y: embaixo },
      { x: -passo, y: embaixo },
      { x: passo, y: emCima },
      { x: -passo, y: emCima },
    );
  }
  // O livre mais próximo do terminal (centro a centro); a ordem acima desempata.
  const centroX = terminal.x + terminal.largura / 2;
  const centroY = terminal.y + terminal.altura / 2;
  const distancia = (d: Ponto): number =>
    Math.hypot(terminal.x + bloco.x + d.x + bloco.largura / 2 - centroX, terminal.y + bloco.y + d.y + bloco.altura / 2 - centroY);
  let escolhido: Ponto | undefined;
  for (const candidato of candidatos) {
    if (noCaminho(candidato).length === 0 && (escolhido === undefined || distancia(candidato) < distancia(escolhido) - 0.001)) {
      escolhido = candidato;
    }
  }

  // Abaixo, descendo: cada passo leva o grupo até logo abaixo do obstáculo mais baixo no caminho.
  let descendo: Ponto = { x: 0, y: 0 };
  for (let tentativa = 0; escolhido === undefined && tentativa < TENTATIVAS_DESCENDO; tentativa++) {
    const bloqueios = noCaminho(descendo);
    if (bloqueios.length === 0) {
      escolhido = descendo;
    } else {
      const base = Math.max(...bloqueios.map((obstaculo) => obstaculo.y + obstaculo.altura));
      descendo = { x: 0, y: descendo.y + base - ocupado(descendo).y };
    }
  }

  if (escolhido === undefined || (escolhido.x === 0 && escolhido.y === 0)) {
    return padrao;
  }
  const { x, y } = escolhido;
  return padrao.map((posicao) => ({ x: posicao.x + x, y: posicao.y + y }));
}

/**
 * Onde abrir um terminal novo: centralizado no ponto pedido, deslocado em
 * cascata se já houver um terminal exatamente ali — abrir vários seguidos
 * não os empilha um sobre o outro.
 */
export function posicaoParaNovoTerminal(
  centro: Ponto,
  tamanho: { largura: number; altura: number },
  ocupados: readonly Ponto[],
): Ponto {
  let posicao = { x: Math.round(centro.x - tamanho.largura / 2), y: Math.round(centro.y - tamanho.altura / 2) };
  const muitoPerto = (outro: Ponto): boolean =>
    Math.abs(outro.x - posicao.x) < DESLOCAMENTO_EM_CASCATA / 2 && Math.abs(outro.y - posicao.y) < DESLOCAMENTO_EM_CASCATA / 2;

  for (let tentativa = 0; tentativa < 20 && ocupados.some(muitoPerto); tentativa++) {
    posicao = { x: posicao.x + DESLOCAMENTO_EM_CASCATA, y: posicao.y + DESLOCAMENTO_EM_CASCATA };
  }
  return posicao;
}

/**
 * A primeira área livre para uma janela do tamanho dado, perto de `inicio`
 * (onde ela abriria, ex.: centralizada na vista): o próprio `inicio` se nada
 * estiver no caminho (com a folga de `MARGEM_DA_AREA_LIVRE`); senão, varre à
 * direita e depois as fileiras abaixo, em passos do tamanho da janela mais a
 * folga. Sem lugar na varredura, abre logo abaixo de tudo, alinhada a
 * `inicio`. `obstaculos` em coordenadas absolutas (janelas e bixinhos).
 */
export function posicaoLivrePerto(
  inicio: Ponto,
  tamanho: { largura: number; altura: number },
  obstaculos: readonly Retangulo[],
): Ponto {
  const comFolga = (ponto: Ponto): Retangulo => ({
    x: ponto.x - MARGEM_DA_AREA_LIVRE,
    y: ponto.y - MARGEM_DA_AREA_LIVRE,
    largura: tamanho.largura + 2 * MARGEM_DA_AREA_LIVRE,
    altura: tamanho.altura + 2 * MARGEM_DA_AREA_LIVRE,
  });
  const livre = (ponto: Ponto): boolean => !obstaculos.some((obstaculo) => sobrepoe(comFolga(ponto), obstaculo));
  const arredondar = ({ x, y }: Ponto): Ponto => ({ x: Math.round(x), y: Math.round(y) });

  for (let fileira = 0; fileira < PASSOS_DA_VARREDURA; fileira++) {
    for (let coluna = 0; coluna < PASSOS_DA_VARREDURA; coluna++) {
      const candidato = {
        x: inicio.x + coluna * (tamanho.largura + MARGEM_DA_AREA_LIVRE),
        y: inicio.y + fileira * (tamanho.altura + MARGEM_DA_AREA_LIVRE),
      };
      if (livre(candidato)) {
        return arredondar(candidato);
      }
    }
  }
  const base = Math.max(...obstaculos.map((obstaculo) => obstaculo.y + obstaculo.altura));
  return arredondar({ x: inicio.x, y: base + MARGEM_DA_AREA_LIVRE });
}

/**
 * Onde abrir a prévia de um terminal: à direita dele, com o topo alinhado; se
 * algo estiver no caminho, à esquerda, abaixo ou acima; e, sem nenhum lugar
 * livre, à direita mesmo. `terminal` e `obstaculos` em coordenadas absolutas.
 */
export function posicaoAoLado(
  terminal: Retangulo,
  tamanho: { largura: number; altura: number },
  obstaculos: readonly Retangulo[],
): Ponto {
  const candidatos: Ponto[] = [
    { x: terminal.x + terminal.largura + ESPACO_ATE_A_PREVIA, y: terminal.y },
    { x: terminal.x - ESPACO_ATE_A_PREVIA - tamanho.largura, y: terminal.y },
    { x: terminal.x, y: terminal.y + terminal.altura + ESPACO_ATE_A_PREVIA },
    { x: terminal.x, y: terminal.y - ESPACO_ATE_A_PREVIA - tamanho.altura },
  ];
  const livre = candidatos.find(
    (candidato) => !obstaculos.some((obstaculo) => sobrepoe({ ...candidato, ...tamanho }, obstaculo)),
  );
  const { x, y } = livre ?? candidatos[0] ?? terminal;
  return { x: Math.round(x), y: Math.round(y) };
}

/**
 * O tamanho do cartão ao trocar o tamanho da letra (de `anterior` para
 * `nova`): largura e altura mudam na mesma proporção. Ao crescer, não passa do
 * padrão do cartão na maior letra (nem encolhe um cartão que já é maior que
 * isso); ao diminuir, não fica menor que o mínimo.
 */
export function tamanhoNaEscalaDaLetra(
  atual: { largura: number; altura: number },
  anterior: EscalaDaLetra,
  nova: EscalaDaLetra,
  padrao: { largura: number; altura: number },
  minimo: { largura: number; altura: number },
): { largura: number; altura: number } {
  const fator = nova / anterior;
  const maior = Math.max(...ESCALAS_DA_LETRA);
  const ajustar = (medida: number, padraoDaMedida: number, minimoDaMedida: number): number =>
    Math.round(
      fator >= 1
        ? Math.max(medida, Math.min(medida * fator, padraoDaMedida * maior))
        : Math.max(medida * fator, minimoDaMedida),
    );
  return {
    largura: ajustar(atual.largura, padrao.largura, minimo.largura),
    altura: ajustar(atual.altura, padrao.altura, minimo.altura),
  };
}

/** Uma janela do canvas (terminal, rascunho ou nota) a organizar. */
export interface JanelaParaOrganizar {
  id: string;
  largura: number;
  altura: number;
}

/** A largura que um terminal ocupa na grade: a dele ou a de uma fileira de bixinhos, a maior. */
function larguraNaGrade(largura: number): number {
  return Math.max(largura, BIXINHOS_POR_FILEIRA * (TAMANHO_DO_BIXINHO.largura + ESPACO_ENTRE_BIXINHOS));
}

/**
 * "Organizar": terminais lado a lado, em colunas, com espaço abaixo de cada
 * um para os bixinhos.
 */
export function organizarEmGrade(terminais: readonly JanelaParaOrganizar[], colunas = 3): Record<string, Ponto> {
  const espacoParaBixinhos = DISTANCIA_DO_TERMINAL + 2 * (TAMANHO_DO_BIXINHO.altura + ESPACO_ENTRE_BIXINHOS) + 40;
  const posicoes: Record<string, Ponto> = {};
  let y = 0;

  for (let inicio = 0; inicio < terminais.length; inicio += colunas) {
    const fileira = terminais.slice(inicio, inicio + colunas);
    let x = 0;
    for (const terminal of fileira) {
      posicoes[terminal.id] = { x, y };
      x += larguraNaGrade(terminal.largura) + ESPACO_ENTRE_TERMINAIS;
    }
    y += Math.max(...fileira.map((terminal) => terminal.altura)) + espacoParaBixinhos;
  }
  return posicoes;
}

/**
 * "Organizar" com notas: os terminais na grade de sempre e as notas em
 * colunas de até quatro, à direita dela. A grade não muda por causa das
 * notas — elas não têm bixinhos nem precisam do espaço reservado a eles.
 *
 * Os artefatos seguem nas mesmas colunas, depois das notas, começando numa
 * coluna própria: uma página larga não alarga a coluna das notas.
 */
export function organizarComNotas(
  terminais: readonly JanelaParaOrganizar[],
  notas: readonly JanelaParaOrganizar[],
  artefatos: readonly JanelaParaOrganizar[] = [],
): Record<string, Ponto> {
  const posicoes = organizarEmGrade(terminais);
  let x = terminais.reduce(
    (direita, terminal) =>
      Math.max(direita, (posicoes[terminal.id]?.x ?? 0) + larguraNaGrade(terminal.largura) + ESPACO_ENTRE_TERMINAIS),
    0,
  );

  for (const grupo of [notas, artefatos]) {
    for (let inicio = 0; inicio < grupo.length; inicio += NOTAS_POR_COLUNA) {
      const coluna = grupo.slice(inicio, inicio + NOTAS_POR_COLUNA);
      let y = 0;
      for (const janela of coluna) {
        posicoes[janela.id] = { x, y };
        y += janela.altura + ESPACO_ENTRE_NOTAS;
      }
      x += Math.max(...coluna.map((janela) => janela.largura)) + ESPACO_ENTRE_NOTAS;
    }
  }
  return posicoes;
}

/** Uma janela do canvas com o lugar que ocupa: o que as ações do grupo (alinhar, distribuir, lado a lado) recebem. */
export interface JanelaNoCanvas extends Retangulo {
  id: string;
}

/** Os lados e os centros pelos quais `alinharJanelas` alinha o grupo. */
export type Alinhamento = "esquerda" | "centro" | "direita" | "topo" | "meio" | "base";
/** O eixo em que `distribuirJanelas` reparte o espaço. */
export type EixoDaDistribuicao = "horizontal" | "vertical";

/**
 * Folga entre as janelas que a barra do grupo organiza: lado a lado, o vão
 * mínimo do distribuir e o desvio do alinhar quando duas cairiam uma sobre a outra.
 */
export const MARGEM_DO_LADO_A_LADO = 40;

/** O retângulo que envolve todas as janelas (nulo sem nenhuma). */
function contornoDasJanelas(janelas: readonly Retangulo[]): Retangulo | null {
  if (janelas.length === 0) {
    return null;
  }
  const x = Math.min(...janelas.map((janela) => janela.x));
  const y = Math.min(...janelas.map((janela) => janela.y));
  return {
    x,
    y,
    largura: Math.max(...janelas.map((janela) => janela.x + janela.largura)) - x,
    altura: Math.max(...janelas.map((janela) => janela.y + janela.altura)) - y,
  };
}

/** As janelas nas posições dadas (as sem posição ficam onde estão). */
function nasPosicoes(janelas: readonly JanelaNoCanvas[], posicoes: Readonly<Record<string, Ponto>>): JanelaNoCanvas[] {
  return janelas.map((janela) => ({ ...janela, ...posicoes[janela.id] }));
}

/**
 * Tira as janelas de cima umas das outras andando só no eixo dado (`y` desce,
 * `x` vai para a direita): na ordem em que estavam nesse eixo (empate: a
 * ordem no outro eixo), cada uma que
 * cairia sobre uma já acomodada passa para logo depois dela, com `margem`. As
 * que não colidem ficam exatamente onde estão.
 */
function semSobreporNoEixo(
  janelas: readonly JanelaNoCanvas[],
  posicoes: Readonly<Record<string, Ponto>>,
  eixo: "x" | "y",
  margem: number,
): Record<string, Ponto> {
  const outroEixo = eixo === "x" ? "y" : "x";
  // Empatadas no eixo (ex.: a mesma coluna), vai antes a que vinha antes no outro.
  const ordenadas = [...janelas].sort(
    (a, b) => a[eixo] - b[eixo] || a[outroEixo] - b[outroEixo] || a.id.localeCompare(b.id),
  );
  const acomodadas: Retangulo[] = [];
  const resultado: Record<string, Ponto> = { ...posicoes };
  const medida = eixo === "x" ? "largura" : "altura";
  for (const janela of ordenadas) {
    const lugar: JanelaNoCanvas = { ...janela, ...posicoes[janela.id] };
    // Cada passo leva a janela para depois da mais distante que ela cobre; só avança, então termina.
    let cobertas = acomodadas.filter((outra) => sobrepoe(lugar, outra));
    while (cobertas.length > 0) {
      lugar[eixo] = Math.max(...cobertas.map((outra) => outra[eixo] + outra[medida])) + margem;
      cobertas = acomodadas.filter((outra) => sobrepoe(lugar, outra));
    }
    acomodadas.push(lugar);
    resultado[janela.id] = { x: Math.round(lugar.x), y: Math.round(lugar.y) };
  }
  return resultado;
}

/**
 * Se alguma janela do grupo, nas posições novas, cair sobre uma das `outras`
 * (as telas fora da seleção), o grupo inteiro vai para a área livre mais
 * perto (`posicaoLivrePerto`, a partir do canto do grupo), sem mudar o
 * arranjo entre elas. Sem colisão, as posições ficam como estão.
 */
function foraDasOutras(
  janelas: readonly JanelaNoCanvas[],
  posicoes: Record<string, Ponto>,
  outras: readonly Retangulo[],
): Record<string, Ponto> {
  const movidas = nasPosicoes(janelas, posicoes);
  const contorno = contornoDasJanelas(movidas);
  if (contorno === null || !movidas.some((janela) => outras.some((outra) => sobrepoe(janela, outra)))) {
    return posicoes;
  }
  const destino = posicaoLivrePerto(contorno, contorno, outras);
  const dx = destino.x - contorno.x;
  const dy = destino.y - contorno.y;
  return Object.fromEntries(
    movidas.map((janela) => [janela.id, { x: Math.round(janela.x + dx), y: Math.round(janela.y + dy) }]),
  );
}

/**
 * Alinha as janelas pelo contorno do grupo, como num editor de design: à
 * esquerda, ao centro ou à direita (só muda o x); ao topo, ao meio ou à base
 * (só muda o y). Duas que cairiam uma sobre a outra (ex.: alinhar ao topo
 * janelas empilhadas na mesma coluna) se afastam o mínimo no outro eixo, com
 * `MARGEM_DO_LADO_A_LADO`; e, se o grupo cair sobre uma das `outras` (as telas
 * fora da seleção), vai inteiro para a área livre mais perto. Devolve a
 * posição nova de cada uma, arredondada.
 */
export function alinharJanelas(
  janelas: readonly JanelaNoCanvas[],
  como: Alinhamento,
  outras: readonly Retangulo[] = [],
): Record<string, Ponto> {
  const contorno = contornoDasJanelas(janelas);
  const posicoes: Record<string, Ponto> = {};
  if (contorno === null) {
    return posicoes;
  }
  const direita = contorno.x + contorno.largura;
  const base = contorno.y + contorno.altura;
  for (const janela of janelas) {
    const x =
      como === "esquerda"
        ? contorno.x
        : como === "direita"
          ? direita - janela.largura
          : como === "centro"
            ? contorno.x + (contorno.largura - janela.largura) / 2
            : janela.x;
    const y =
      como === "topo"
        ? contorno.y
        : como === "base"
          ? base - janela.altura
          : como === "meio"
            ? contorno.y + (contorno.altura - janela.altura) / 2
            : janela.y;
    posicoes[janela.id] = { x: Math.round(x), y: Math.round(y) };
  }
  // Alinhar na horizontal (muda o x) desvia no y; na vertical, no x.
  const desvio = como === "esquerda" || como === "centro" || como === "direita" ? "y" : "x";
  return foraDasOutras(janelas, semSobreporNoEixo(janelas, posicoes, desvio, MARGEM_DO_LADO_A_LADO), outras);
}

/**
 * Reparte o espaço do grupo num eixo: a primeira e a última janela (na ordem
 * do eixo) ficam nas pontas do contorno e as do meio ganham o mesmo vão entre
 * vizinhas. Se o vão ficaria menor que `MARGEM_DO_LADO_A_LADO` (ou negativo,
 * quando as medidas somam mais que o contorno), vale a margem, e o grupo
 * cresce a partir da primeira. O outro eixo não muda; se o grupo cair sobre
 * uma das `outras`, vai inteiro para a área livre mais perto. Com menos de
 * três janelas, nada se move.
 */
export function distribuirJanelas(
  janelas: readonly JanelaNoCanvas[],
  eixo: EixoDaDistribuicao,
  outras: readonly Retangulo[] = [],
): Record<string, Ponto> {
  const posicoes: Record<string, Ponto> = Object.fromEntries(
    janelas.map((janela) => [janela.id, { x: janela.x, y: janela.y }]),
  );
  const contorno = contornoDasJanelas(janelas);
  if (contorno === null || janelas.length < 3) {
    return posicoes;
  }
  const horizontal = eixo === "horizontal";
  const inicio = (janela: Retangulo): number => (horizontal ? janela.x : janela.y);
  const medida = (janela: Retangulo): number => (horizontal ? janela.largura : janela.altura);
  const ordenadas = [...janelas].sort((a, b) => inicio(a) - inicio(b) || a.id.localeCompare(b.id));
  const total = horizontal ? contorno.largura : contorno.altura;
  const vao = Math.max(
    MARGEM_DO_LADO_A_LADO,
    (total - ordenadas.reduce((soma, janela) => soma + medida(janela), 0)) / (ordenadas.length - 1),
  );
  let cursor = horizontal ? contorno.x : contorno.y;
  for (const janela of ordenadas) {
    const lugar = Math.round(cursor);
    posicoes[janela.id] = horizontal ? { x: lugar, y: janela.y } : { x: janela.x, y: lugar };
    cursor += medida(janela) + vao;
  }
  return foraDasOutras(janelas, posicoes, outras);
}

/**
 * As janelas na ordem de leitura: em faixas de cima para baixo (uma janela
 * que começa antes da metade da primeira da faixa ainda é da mesma faixa) e,
 * em cada faixa, da esquerda para a direita.
 */
function emOrdemDeLeitura(janelas: readonly JanelaNoCanvas[]): JanelaNoCanvas[] {
  const porTopo = [...janelas].sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id));
  const faixas: JanelaNoCanvas[][] = [];
  for (const janela of porTopo) {
    const faixa = faixas.at(-1);
    const primeira = faixa?.[0];
    if (faixa !== undefined && primeira !== undefined && janela.y < primeira.y + primeira.altura / 2) {
      faixa.push(janela);
    } else {
      faixas.push([janela]);
    }
  }
  return faixas.flatMap((faixa) => faixa.sort((a, b) => a.x - b.x || a.id.localeCompare(b.id)));
}

/**
 * "Lado a lado" da barra do grupo: as janelas numa grade simples a partir do
 * canto superior esquerdo do grupo, na ordem de leitura atual, com
 * `MARGEM_DO_LADO_A_LADO` entre elas. Até três ficam numa fileira só; mais
 * que isso, a grade é quase quadrada (4 viram 2 × 2; 5 a 9, três por
 * fileira). Cada fileira tem a altura da janela mais alta dela. Se a grade
 * cair sobre uma das `outras` (as telas fora da seleção), vai inteira para a
 * área livre mais perto.
 */
export function janelasLadoALado(
  janelas: readonly JanelaNoCanvas[],
  margem: number = MARGEM_DO_LADO_A_LADO,
  outras: readonly Retangulo[] = [],
): Record<string, Ponto> {
  const posicoes: Record<string, Ponto> = {};
  const contorno = contornoDasJanelas(janelas);
  if (contorno === null) {
    return posicoes;
  }
  const colunas = janelas.length <= 3 ? janelas.length : Math.ceil(Math.sqrt(janelas.length));
  const ordenadas = emOrdemDeLeitura(janelas);
  let y = contorno.y;
  for (let inicio = 0; inicio < ordenadas.length; inicio += colunas) {
    const fileira = ordenadas.slice(inicio, inicio + colunas);
    let x = contorno.x;
    for (const janela of fileira) {
      posicoes[janela.id] = { x: Math.round(x), y: Math.round(y) };
      x += janela.largura + margem;
    }
    y += Math.max(...fileira.map((janela) => janela.altura)) + margem;
  }
  return foraDasOutras(janelas, posicoes, outras);
}
