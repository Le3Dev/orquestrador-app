import { localeAtual, t } from "../../i18n";
import type { Edge, Node, NodeChange } from "@xyflow/react";

import type { ResumoDoArtefato } from "../api/artefatos";
import type { ItemLigadoParaEnvio } from "../api/cliente";
import type { DadosDaNota, SituacaoDoSubagente, VinculoDto } from "../api/tipos";
import type { EstadoDaConversa, SubagenteNaTela } from "../estado/aplicarEvento";
import {
  ALTURA_DA_NOTA_MINIMIZADA,
  type BixinhosLimpos,
  ESCALA_DA_LETRA_PADRAO,
  type EscalaDaLetra,
  type JanelaNoCanvas,
  type LayoutDoCanvas,
  type Ponto,
  posicaoAoLado,
  posicaoLivrePerto,
  posicoesLivresDosBixinhos,
  type Retangulo,
  type RetanguloDaJanela,
  sobrepoe,
  TAMANHO_DA_NOTA,
  TAMANHO_DA_PREVIA,
  TAMANHO_DO_ARTEFATO,
  TAMANHO_DO_BIXINHO,
  TAMANHO_DO_NAVEGADOR,
  TAMANHO_DO_RASCUNHO,
  TAMANHO_DO_SHELL,
  TAMANHO_DO_TERMINAL,
  TAMANHO_MINIMO_DO_TERMINAL,
  tamanhoNaEscalaDaLetra,
} from "./layout";

/**
 * Sem `escalaDaLetra`, o cartão (terminal ou rascunho) mostra a letra normal.
 * Sem `minimizada`, o terminal está aberto; minimizado (a bolinha amarela do
 * Mac), o nó tem só a altura da barra, e restaurar volta a `alturaAberta`,
 * como na nota. `ligados`: os ids dos nós (notas, prévias e artefatos) que o
 * usuário ligou ao terminal por uma linha, na ordem em que ligou; sem o
 * campo, nenhum. Vão como contexto no próximo pedido (`itensLigadosParaEnvio`).
 */
export type DadosDoTerminal = {
  orquestradorId: string;
  escalaDaLetra?: EscalaDaLetra;
  minimizada?: boolean;
  alturaAberta?: number;
  ligados?: readonly string[];
};
export type DadosDoRascunho = { escalaDaLetra?: EscalaDaLetra };
export type DadosDoBixinho = {
  orquestradorId: string;
  subagenteId: string;
  /** Posição na fila de quem nasceu junto (0 = primeiro, sem atraso): escalona a animação de entrada. */
  entrada?: number;
};

/** A fila de entrada para de crescer aqui, para uma delegação grande não demorar a aparecer. */
export const ENTRADA_MAXIMA_DO_BIXINHO = 8;
/**
 * A nota no canvas guarda só o id e o que é de layout: título e texto ficam
 * na loja das notas, para digitar não mexer nos nós.
 */
export type DadosDoNoDaNota = {
  notaId: string;
  minimizada: boolean;
  /** A altura da nota aberta; minimizada, o nó tem só a altura da barra, e restaurar volta a esta. */
  alturaAberta: number;
};

/**
 * A prévia ao vivo (um navegador no canvas). O endereço fica aqui, e não numa
 * loja: só muda quando o usuário navega, e precisa ir para o layout.
 */
export type DadosDaPrevia = {
  previaId: string;
  /** Vazio enquanto o usuário não digita um endereço. */
  url: string;
  /** O Orquestrador de cujo terminal a prévia saiu; nulo quando aberta pela barra do canvas. */
  orquestradorId: string | null;
  minimizada: boolean;
  /** A altura da prévia aberta, como na nota. */
  alturaAberta: number;
  /**
   * Aberta sozinha, porque o agente citou o endereço na resposta. Só essas
   * fecham sozinhas (`fecharPreviasDoAgente`); as abertas pelo usuário (menu,
   * barra do canvas, faixa de servidores) não têm o campo.
   */
  abertaPeloAgente?: boolean;
  /** Quando (`Date.now()`) a prévia foi aberta sozinha: a regra de fim de turno compara com o início dele. */
  abertaEm?: number;
  /**
   * O usuário mexeu nela (clicou no corpo, navegou, digitou na barra, recarregou,
   * redimensionou ou moveu): daí em diante ela é dele e não fecha sozinha.
   */
  tocadaPeloUsuario?: boolean;
};

/** O que `novaPrevia` aceita além do endereço e do terminal: a origem e o uso da prévia. */
export type OrigemDaPrevia = Pick<DadosDaPrevia, "abertaPeloAgente" | "abertaEm" | "tocadaPeloUsuario">;

/**
 * O bloco "Terminal" (um shell de verdade no canvas). Guarda o que vai para o
 * layout: o id do terminal no servidor (troca quando ele é aberto de novo), a
 * pasta e o Orquestrador ligado. A saída fica no xterm do bloco, não aqui.
 */
export type DadosDoNoDoShell = {
  shellId: string;
  terminalId: string;
  pasta: string;
  /** O Orquestrador de que o shell saiu; nulo quando aberto pela barra do canvas. */
  orquestradorId: string | null;
  /** Sem o campo, aberto; minimizado, o nó tem só a barra (o shell segue vivo), e restaurar volta a `alturaAberta`. */
  minimizada?: boolean;
  alturaAberta?: number;
};

/**
 * A janela de um artefato guarda só o id: título, formato e versões ficam na
 * loja dos artefatos, para um evento de um artefato não mexer nos nós.
 */
export type DadosDoNoDoArtefato = {
  artefatoId: string;
  /** Sem o campo, aberta; minimizada, o nó tem só a barra (a página segue carregada), como na prévia. */
  minimizada?: boolean;
  alturaAberta?: number;
};

/**
 * O navegador do agente (um Chromium por Orquestrador, no app desktop): o nó guarda só o id do Orquestrador, que
 * também identifica o navegador na ponte do app. Título, endereço e controle ficam no estado que o app avisa.
 */
export type DadosDoNoDoNavegador = {
  orquestradorId: string;
  /** Sem o campo, aberta; minimizada, o nó tem só a barra e a vista nativa desce (o agente segue usando). */
  minimizada?: boolean;
  alturaAberta?: number;
};

export type NoTerminal = Node<DadosDoTerminal, "terminal">;
export type NoRascunho = Node<DadosDoRascunho, "rascunho">;
export type NoBixinho = Node<DadosDoBixinho, "bixinho">;
export type NoNota = Node<DadosDoNoDaNota, "nota">;
export type NoPrevia = Node<DadosDaPrevia, "previa">;
export type NoArtefato = Node<DadosDoNoDoArtefato, "artefato">;
export type NoShell = Node<DadosDoNoDoShell, "shell">;
export type NoNavegadorDoAgente = Node<DadosDoNoDoNavegador, "navegador">;
export type NoDoCanvas =
  | NoTerminal
  | NoRascunho
  | NoBixinho
  | NoNota
  | NoArtefato
  | NoPrevia
  | NoShell
  | NoNavegadorDoAgente;
/** As janelas ligadas a um terminal por uma linha discreta: a prévia, o shell e o navegador do agente que saíram dele. */
type NoLigadoAoTerminal = NoPrevia | NoShell | NoNavegadorDoAgente;

/**
 * O que a linha do terminal a um bixinho leva: a situação do Subagente, para
 * a linha notar quando ele conclui e entregar o relatório (o envelope), e
 * quando ele encerrou, para não entregar o que veio do histórico reenviado.
 */
export type DadosDaArestaDoBixinho = {
  situacao: SituacaoDoSubagente;
  encerradoEm: string | null;
  /** O bixinho está saindo sozinho do canvas: a linha se recolhe até o terminal. */
  saindo?: boolean;
  /** Lugar do bixinho na fila de entrada (`DadosDoBixinho.entrada`): o pacote da tarefa só parte quando ele já nasceu. */
  entrada?: number;
};
/** A linha do terminal a um bixinho; `animated` já diz se o Subagente trabalha. */
export type ArestaDoBixinho = Edge<DadosDaArestaDoBixinho, "bixinho">;
/**
 * A animação de uma vez de uma linha ligada pelo usuário: ela se desenha da origem (`nascendo`, a origem é a
 * ponta `source`) ou do destino (`nascendo-ao-contrario`), ou se recolhe até a origem antes de sumir (`saindo`).
 */
export type TracoDaLinha = "nascendo" | "nascendo-ao-contrario" | "saindo";
export type DadosDaLinha = { traco?: TracoDaLinha };
/**
 * A linha de um vínculo leva também a comunicação entre os dois (`comunicacao_do_vinculo`): o pulso que corre
 * dela (`pulso`, uma chave nova a cada um) e a luz enquanto o destino trabalha (`luz`). `...AoContrario`: o
 * sentido é do `target` para o `source`.
 */
export type DadosDaLinhaDoVinculo = DadosDaLinha & {
  pulso?: string;
  pulsoAoContrario?: boolean;
  luz?: "acesa" | "apagando";
  luzAoContrario?: boolean;
};
/** A linha discreta (tracejada) do terminal à prévia, ao shell ou ao navegador que saiu dele: flutuante. */
export type ArestaDaPrevia = Edge<DadosDaLinha, "flutuante">;
/** A linha que o usuário puxou entre uma janela e o terminal: flutuante e selecionável, para desligar. */
export type ArestaDaLigacao = Edge<DadosDaLinha, "ligacao">;
/** A linha de um vínculo entre dois terminais (`shared/canvas/vinculos.ts`): o clique abre o painel do vínculo. */
export type ArestaDoVinculo = Edge<DadosDaLinhaDoVinculo, "vinculo">;
export type ArestaDoCanvas = ArestaDoBixinho | ArestaDaPrevia | ArestaDaLigacao | ArestaDoVinculo;

/** O `id` de cada âncora das linhas: o lado do nó, no terminal e no bixinho. */
export type Ancora = "cima" | "baixo" | "esquerda" | "direita";
/** Onde o bixinho está em relação ao terminal dele. */
export type LadoDoBixinho = "abaixo" | "acima" | "direita" | "esquerda";

/** De que âncora a linha sai no terminal e em qual chega no bixinho: os lados voltados um para o outro. */
const ANCORAS_DO_LADO: Readonly<Record<LadoDoBixinho, { terminal: Ancora; bixinho: Ancora }>> = {
  abaixo: { terminal: "baixo", bixinho: "cima" },
  acima: { terminal: "cima", bixinho: "baixo" },
  direita: { terminal: "direita", bixinho: "esquerda" },
  esquerda: { terminal: "esquerda", bixinho: "direita" },
};

/** Só a barra de título arrasta o terminal: no corpo, o mouse seleciona texto e rola. */
export const ALCA_DO_TERMINAL = "alca-do-terminal";
/** Idem para a nota: no corpo, o mouse escreve e seleciona texto. */
export const ALCA_DA_NOTA = "alca-da-nota";
/** Idem para a prévia: no corpo, o mouse é do site aberto. */
export const ALCA_DA_PREVIA = "alca-da-previa";
/** Idem para o artefato: no corpo, a página ou o documento recebem o mouse. */
export const ALCA_DO_ARTEFATO = "alca-do-artefato";
/** Idem para o shell: no corpo, o mouse seleciona o texto do terminal. */
export const ALCA_DO_SHELL = "alca-do-shell";
/** Idem para o navegador do agente: no corpo, o mouse é da página (quando o usuário assume). */
export const ALCA_DO_NAVEGADOR = "alca-do-navegador";
/** A alça de onde se puxa a linha que liga uma nota, prévia ou artefato a um terminal. */
export const ALCA_DE_LIGACAO = "ligacao";
/** A bolinha única do terminal, de onde o usuário puxa a linha até outro orquestrador, nota ou artefato. */
export const SAIDA_DA_LIGACAO_DO_TERMINAL = "ligacao-do-terminal";
/** Onde essa linha chega: uma alça que cobre o terminal inteiro, para soltar em qualquer ponto dele. */
export const CHEGADA_DA_LIGACAO = "chegada";
/**
 * Quantos itens ligados vão num pedido (o servidor recusa mais de 30). Ligar não tem limite: passando disso, só
 * os 30 primeiros vão, e a bolinha do terminal avisa.
 */
export const MAXIMO_DE_ITENS_LIGADOS = 30;
/** Quantas linhas da saída de um shell ligado vão no pedido, e quanto de cada uma. */
const LINHAS_DO_SHELL_LIGADO = 40;
const TAMANHO_MAXIMO_DA_LINHA_DO_SHELL = 300;
/** Quanto do texto de uma nota ligada vai no pedido (o servidor aceita até 4.000 caracteres). */
export const TAMANHO_MAXIMO_DA_NOTA_LIGADA = 4_000;
/** Os limites do servidor para o título e o endereço de cada item ligado. */
const TAMANHO_MAXIMO_DO_TITULO_LIGADO = 200;
const TAMANHO_MAXIMO_DO_ENDERECO_LIGADO = 2_000;

export function ehTerminal(no: NoDoCanvas): no is NoTerminal {
  return no.type === "terminal";
}

export function ehRascunho(no: NoDoCanvas): no is NoRascunho {
  return no.type === "rascunho";
}

export function ehBixinho(no: NoDoCanvas): no is NoBixinho {
  return no.type === "bixinho";
}

export function ehNota(no: NoDoCanvas): no is NoNota {
  return no.type === "nota";
}

export function ehPrevia(no: NoDoCanvas): no is NoPrevia {
  return no.type === "previa";
}

export function ehArtefato(no: NoDoCanvas): no is NoArtefato {
  return no.type === "artefato";
}

export function ehShell(no: NoDoCanvas): no is NoShell {
  return no.type === "shell";
}

export function ehNavegador(no: NoDoCanvas): no is NoNavegadorDoAgente {
  return no.type === "navegador";
}

/** O id do nó do navegador do agente de um Orquestrador; com prefixo, para nunca coincidir com o do terminal. */
export function idDoNoDoNavegador(orquestradorId: string): string {
  return `navegador:${orquestradorId}`;
}

export function novoNavegador(
  orquestradorId: string,
  posicao: Ponto,
  largura: number = TAMANHO_DO_NAVEGADOR.largura,
  altura: number = TAMANHO_DO_NAVEGADOR.altura,
  minimizada = false,
): NoNavegadorDoAgente {
  return {
    id: idDoNoDoNavegador(orquestradorId),
    type: "navegador",
    position: posicao,
    width: largura,
    height: minimizada ? ALTURA_DA_NOTA_MINIMIZADA : altura,
    dragHandle: `.${ALCA_DO_NAVEGADOR}`,
    // Aberta, sem o campo, como nos layouts antigos.
    data: { orquestradorId, ...(minimizada ? { minimizada: true, alturaAberta: altura } : {}) },
  };
}

/** O Orquestrador já tem o nó do navegador no canvas? */
export function navegadorAberto(nos: readonly NoDoCanvas[], orquestradorId: string): boolean {
  return nos.some((no) => ehNavegador(no) && no.data.orquestradorId === orquestradorId);
}

/** Tira do canvas o nó do navegador de um Orquestrador (o app segue com a vista; só fecha a janela). */
export function semNavegador(nos: NoDoCanvas[], orquestradorId: string): NoDoCanvas[] {
  return navegadorAberto(nos, orquestradorId)
    ? nos.filter((no) => !ehNavegador(no) || no.data.orquestradorId !== orquestradorId)
    : nos;
}

/**
 * Abre o navegador do agente de um Orquestrador: ao lado do terminal dele, longe das outras janelas e dos
 * bixinhos; sem o terminal no canvas, onde `posicaoDeReserva` mandar. Com `selecionar`, a janela nova (ou a que
 * já estava aberta) fica selecionada e as outras não. Já aberto e sem `selecionar`, devolve o mesmo array.
 * Os bixinhos que ficaram por baixo da janela nova saem de lá.
 */
export function comNavegadorAberto(
  nos: NoDoCanvas[],
  orquestradorId: string,
  posicaoDeReserva: (atuais: readonly NoDoCanvas[]) => Ponto,
  selecionar: boolean,
): NoDoCanvas[] {
  const seleciona = (no: NoDoCanvas, selecionado: boolean): NoDoCanvas =>
    (no.selected === true) === selecionado ? no : { ...no, selected: selecionado };
  if (navegadorAberto(nos, orquestradorId)) {
    return selecionar ? nos.map((no) => seleciona(no, ehNavegador(no) && no.data.orquestradorId === orquestradorId)) : nos;
  }
  const posicao =
    posicaoDaPreviaDoTerminal(nos, orquestradorId, TAMANHO_DO_NAVEGADOR) ?? posicaoDeReserva(nos);
  const navegador = novoNavegador(orquestradorId, posicao);
  return reacomodarBixinhos(
    selecionar
      ? [...nos.map((no) => seleciona(no, false)), { ...navegador, selected: true }]
      : [...nos, navegador],
  );
}

/** O id do nó de uma nota; com prefixo, para nunca coincidir com o de um terminal. */
export function idDoNoDaNota(notaId: string): string {
  return `nota:${notaId}`;
}

/** O id do nó de uma prévia; com prefixo, como o da nota. */
export function idDoNoDaPrevia(previaId: string): string {
  return `previa:${previaId}`;
}

/** O id do nó de um shell; com prefixo, como o da nota. */
export function idDoNoDoShell(shellId: string): string {
  return `shell:${shellId}`;
}

/** O id do nó de um artefato; com prefixo, como o da nota. */
export function idDoNoDoArtefato(artefatoId: string): string {
  return `artefato:${artefatoId}`;
}

export function novoNoDeArtefato(
  artefatoId: string,
  posicao: Ponto,
  largura: number = TAMANHO_DO_ARTEFATO.largura,
  altura: number = TAMANHO_DO_ARTEFATO.altura,
  minimizada = false,
): NoArtefato {
  return {
    id: idDoNoDoArtefato(artefatoId),
    type: "artefato",
    position: posicao,
    width: largura,
    height: minimizada ? ALTURA_DA_NOTA_MINIMIZADA : altura,
    dragHandle: `.${ALCA_DO_ARTEFATO}`,
    // Aberta, sem o campo, como nos layouts antigos.
    data: { artefatoId, ...(minimizada ? { minimizada: true, alturaAberta: altura } : {}) },
  };
}

export function idDoBixinho(orquestradorId: string, subagenteId: string): string {
  return `${orquestradorId}::${subagenteId}`;
}

export function novoTerminal(
  orquestradorId: string,
  posicao: Ponto,
  largura: number,
  altura: number,
  escalaDaLetra: EscalaDaLetra = ESCALA_DA_LETRA_PADRAO,
  minimizada = false,
  ligados: readonly string[] = [],
): NoTerminal {
  return {
    id: orquestradorId,
    type: "terminal",
    position: posicao,
    width: largura,
    height: minimizada ? ALTURA_DA_NOTA_MINIMIZADA : altura,
    dragHandle: `.${ALCA_DO_TERMINAL}`,
    // A letra normal, o terminal aberto e sem itens ligados ficam sem o campo, como nos layouts antigos.
    data: {
      orquestradorId,
      ...(escalaDaLetra === ESCALA_DA_LETRA_PADRAO ? {} : { escalaDaLetra }),
      ...(minimizada ? { minimizada: true, alturaAberta: altura } : {}),
      ...(ligados.length > 0 ? { ligados: [...ligados] } : {}),
    },
  };
}

/**
 * Troca o tamanho da letra de um terminal ou do rascunho e muda o tamanho do
 * cartão na mesma proporção (`tamanhoNaEscalaDaLetra`). Os outros nós, e o
 * mesmo tamanho de letra, voltam o mesmo objeto.
 */
export function comEscalaDaLetra(no: NoDoCanvas, escalaDaLetra: EscalaDaLetra): NoDoCanvas {
  if (!ehTerminal(no) && !ehRascunho(no)) {
    return no;
  }
  const anterior = no.data.escalaDaLetra ?? ESCALA_DA_LETRA_PADRAO;
  if (anterior === escalaDaLetra) {
    return no;
  }
  const padrao = ehTerminal(no) ? TAMANHO_DO_TERMINAL : TAMANHO_DO_RASCUNHO;
  const { largura, altura } = tamanhoNaEscalaDaLetra(
    tamanhoDoNo(no),
    anterior,
    escalaDaLetra,
    padrao,
    TAMANHO_MINIMO_DO_TERMINAL,
  );
  // Um ramo por tipo de nó: assim os dados de cada um continuam do tipo certo.
  return ehTerminal(no)
    ? { ...no, width: largura, height: altura, data: { ...no.data, escalaDaLetra } }
    : { ...no, width: largura, height: altura, data: { ...no.data, escalaDaLetra } };
}

export function novaNota(
  notaId: string,
  posicao: Ponto,
  largura: number = TAMANHO_DA_NOTA.largura,
  altura: number = TAMANHO_DA_NOTA.altura,
  minimizada = false,
): NoNota {
  return {
    id: idDoNoDaNota(notaId),
    type: "nota",
    position: posicao,
    width: largura,
    height: minimizada ? ALTURA_DA_NOTA_MINIMIZADA : altura,
    dragHandle: `.${ALCA_DA_NOTA}`,
    data: { notaId, minimizada, alturaAberta: altura },
  };
}

export function novaPrevia(
  previaId: string,
  posicao: Ponto,
  { url, orquestradorId, abertaPeloAgente, abertaEm, tocadaPeloUsuario }: { url: string; orquestradorId: string | null } & OrigemDaPrevia,
  largura: number = TAMANHO_DA_PREVIA.largura,
  altura: number = TAMANHO_DA_PREVIA.altura,
  minimizada = false,
): NoPrevia {
  return {
    id: idDoNoDaPrevia(previaId),
    type: "previa",
    position: posicao,
    width: largura,
    height: minimizada ? ALTURA_DA_NOTA_MINIMIZADA : altura,
    dragHandle: `.${ALCA_DA_PREVIA}`,
    data: {
      previaId,
      url,
      orquestradorId,
      minimizada,
      alturaAberta: altura,
      // Os campos de origem só existem quando valem: as prévias do usuário ficam como sempre foram.
      ...(abertaPeloAgente === true ? { abertaPeloAgente } : {}),
      ...(abertaPeloAgente === true && abertaEm !== undefined ? { abertaEm } : {}),
      ...(tocadaPeloUsuario === true ? { tocadaPeloUsuario } : {}),
    },
  };
}

export function novoShell(
  shellId: string,
  posicao: Ponto,
  { terminalId, pasta, orquestradorId }: Pick<DadosDoNoDoShell, "terminalId" | "pasta" | "orquestradorId">,
  largura: number = TAMANHO_DO_SHELL.largura,
  altura: number = TAMANHO_DO_SHELL.altura,
  minimizada = false,
): NoShell {
  return {
    id: idDoNoDoShell(shellId),
    type: "shell",
    position: posicao,
    width: largura,
    height: minimizada ? ALTURA_DA_NOTA_MINIMIZADA : altura,
    dragHandle: `.${ALCA_DO_SHELL}`,
    // Aberto, sem o campo, como nos layouts antigos.
    data: { shellId, terminalId, pasta, orquestradorId, ...(minimizada ? { minimizada: true, alturaAberta: altura } : {}) },
  };
}

/** As janelas que se minimizam à barra de título (cada uma pelo controle dela). */
export type NoMinimizavel = NoNota | NoPrevia | NoTerminal | NoShell | NoArtefato | NoNavegadorDoAgente;
/** As que a barra do grupo minimiza junto. */
type NoMinimizavelEmGrupo = NoNota | NoPrevia | NoTerminal;

/** A altura da janela aberta (nota, prévia, terminal, shell, artefato ou navegador), esteja ela minimizada ou não. */
function alturaAbertaDaNota(no: NoMinimizavel): number {
  const padrao = ehNota(no)
    ? TAMANHO_DA_NOTA.altura
    : ehPrevia(no)
      ? TAMANHO_DA_PREVIA.altura
      : ehShell(no)
        ? TAMANHO_DO_SHELL.altura
        : ehArtefato(no)
          ? TAMANHO_DO_ARTEFATO.altura
          : ehNavegador(no)
            ? TAMANHO_DO_NAVEGADOR.altura
            : TAMANHO_DO_TERMINAL.altura;
  return no.data.minimizada === true
    ? (no.data.alturaAberta ?? padrao)
    : (no.height ?? no.measured?.height ?? padrao);
}

/**
 * Minimiza a janela (fica só a barra de título, no mesmo lugar) ou a restaura
 * ao tamanho de antes.
 */
export function minimizarOuRestaurar<T extends NoMinimizavel>(no: T): T {
  const alturaAberta = Math.round(alturaAbertaDaNota(no));
  const minimizada = !no.data.minimizada;
  return {
    ...no,
    height: minimizada ? ALTURA_DA_NOTA_MINIMIZADA : alturaAberta,
    data: { ...no.data, minimizada, alturaAberta },
  };
}

/**
 * Acerta as notas do canvas com a lista do servidor: as que não existem mais
 * saem (e, com isso, do layout), menos as de `manter` (criadas depois que a
 * lista saiu); as que ainda não têm nó ganham um na posição padrão. Devolve
 * o mesmo array quando nada muda.
 */
export function sincronizarNotas(
  nos: NoDoCanvas[],
  notaIds: readonly string[],
  manter: ReadonlySet<string>,
  posicaoPadrao: (ocupadas: readonly Ponto[]) => Ponto,
): NoDoCanvas[] {
  const existentes = new Set(notaIds);
  const restantes = nos.filter((no) => !ehNota(no) || existentes.has(no.data.notaId) || manter.has(no.data.notaId));
  const noCanvas = new Set(restantes.filter(ehNota).map((no) => no.data.notaId));
  const ocupadas = restantes.filter(ehNota).map((no) => no.position);
  const novas: NoNota[] = [];
  for (const notaId of notaIds) {
    if (!noCanvas.has(notaId)) {
      const nota = novaNota(notaId, posicaoPadrao(ocupadas));
      ocupadas.push(nota.position);
      novas.push(nota);
    }
  }
  return restantes.length === nos.length && novas.length === 0 ? nos : [...restantes, ...novas];
}

export function nosDoLayout(layout: LayoutDoCanvas): NoDoCanvas[] {
  const terminais = Object.entries(layout.terminais).map(([id, retangulo]) =>
    novoTerminal(
      id,
      { x: retangulo.x, y: retangulo.y },
      retangulo.largura,
      retangulo.altura,
      retangulo.escalaDaLetra,
      retangulo.minimizada === true,
      retangulo.ligados,
    ),
  );
  // O conteúdo das notas chega do servidor depois; os nós já nascem aqui para
  // a gravação do layout, logo ao abrir, não apagar a posição delas.
  const notas = Object.entries(layout.notas).map(([notaId, retangulo]) =>
    novaNota(notaId, { x: retangulo.x, y: retangulo.y }, retangulo.largura, retangulo.altura, retangulo.minimizada),
  );
  const previas = Object.entries(layout.previas).map(([previaId, retangulo]) =>
    novaPrevia(
      previaId,
      { x: retangulo.x, y: retangulo.y },
      {
        url: retangulo.url,
        orquestradorId: retangulo.orquestradorId,
        abertaPeloAgente: retangulo.abertaPeloAgente,
        abertaEm: retangulo.abertaEm,
        tocadaPeloUsuario: retangulo.tocadaPeloUsuario,
      },
      retangulo.largura,
      retangulo.altura,
      retangulo.minimizada,
    ),
  );
  // Idem para os artefatos: o conteúdo chega do servidor depois.
  const artefatos = Object.entries(layout.artefatos).map(([artefatoId, retangulo]) =>
    novoNoDeArtefato(artefatoId, { x: retangulo.x, y: retangulo.y }, retangulo.largura, retangulo.altura, retangulo.minimizada === true),
  );
  // Os shells religam ao terminal do servidor quando o bloco monta (ou mostram "encerrado").
  const shells = Object.entries(layout.shells).map(([shellId, retangulo]) =>
    novoShell(
      shellId,
      { x: retangulo.x, y: retangulo.y },
      { terminalId: retangulo.terminalId, pasta: retangulo.pasta, orquestradorId: retangulo.orquestradorId },
      retangulo.largura,
      retangulo.altura,
      retangulo.minimizada === true,
    ),
  );
  // O app desktop reabre o navegador de cada Orquestrador sozinho; o nó só guarda onde fica a janela.
  const navegadores = Object.entries(layout.navegadores ?? {}).map(([orquestradorId, retangulo]) =>
    novoNavegador(orquestradorId, { x: retangulo.x, y: retangulo.y }, retangulo.largura, retangulo.altura, retangulo.minimizada === true),
  );
  return [...terminais, ...notas, ...artefatos, ...previas, ...shells, ...navegadores];
}

export function layoutDosNos(nos: readonly NoDoCanvas[], viewport: LayoutDoCanvas["viewport"]): LayoutDoCanvas {
  const terminais: LayoutDoCanvas["terminais"] = {};
  // Só vão as ligações a itens que ainda estão no canvas.
  const ligaveis = new Set(nos.filter(ehItemLigavel).map((no) => no.id));
  for (const no of nos.filter(ehTerminal)) {
    const { escalaDaLetra, minimizada } = no.data;
    const ligados = (no.data.ligados ?? []).filter((id) => ligaveis.has(id));
    terminais[no.id] = {
      x: Math.round(no.position.x),
      y: Math.round(no.position.y),
      largura: Math.round(no.width ?? no.measured?.width ?? TAMANHO_DO_TERMINAL.largura),
      // Minimizado, vai a altura do terminal aberto, como na nota.
      altura: Math.round(alturaAbertaDaNota(no)),
      // A letra normal e o terminal aberto ficam sem o campo, como nos layouts antigos.
      ...(escalaDaLetra !== undefined && escalaDaLetra !== ESCALA_DA_LETRA_PADRAO ? { escalaDaLetra } : {}),
      ...(minimizada === true ? { minimizada: true } : {}),
      ...(ligados.length > 0 ? { ligados } : {}),
    };
  }
  const notas: LayoutDoCanvas["notas"] = {};
  for (const no of nos.filter(ehNota)) {
    notas[no.data.notaId] = {
      x: Math.round(no.position.x),
      y: Math.round(no.position.y),
      largura: Math.round(no.width ?? no.measured?.width ?? TAMANHO_DA_NOTA.largura),
      altura: Math.round(alturaAbertaDaNota(no)),
      minimizada: no.data.minimizada,
    };
  }
  const artefatos: LayoutDoCanvas["artefatos"] = {};
  for (const no of nos.filter(ehArtefato)) {
    artefatos[no.data.artefatoId] = {
      x: Math.round(no.position.x),
      y: Math.round(no.position.y),
      largura: Math.round(no.width ?? no.measured?.width ?? TAMANHO_DO_ARTEFATO.largura),
      // Minimizada, vai a altura da janela aberta, como na nota; aberta, sem o campo.
      altura: Math.round(alturaAbertaDaNota(no)),
      ...(no.data.minimizada === true ? { minimizada: true } : {}),
    };
  }
  const previas: LayoutDoCanvas["previas"] = {};
  for (const no of nos.filter(ehPrevia)) {
    previas[no.data.previaId] = {
      x: Math.round(no.position.x),
      y: Math.round(no.position.y),
      largura: Math.round(no.width ?? no.measured?.width ?? TAMANHO_DA_PREVIA.largura),
      altura: Math.round(alturaAbertaDaNota(no)),
      minimizada: no.data.minimizada,
      url: no.data.url,
      orquestradorId: no.data.orquestradorId,
      ...(no.data.abertaPeloAgente === true ? { abertaPeloAgente: true, abertaEm: no.data.abertaEm } : {}),
      ...(no.data.tocadaPeloUsuario === true ? { tocadaPeloUsuario: true } : {}),
    };
  }
  const shells: LayoutDoCanvas["shells"] = {};
  for (const no of nos.filter(ehShell)) {
    shells[no.data.shellId] = {
      x: Math.round(no.position.x),
      y: Math.round(no.position.y),
      largura: Math.round(no.width ?? no.measured?.width ?? TAMANHO_DO_SHELL.largura),
      // Minimizado, vai a altura do shell aberto, como na nota; aberto, sem o campo.
      altura: Math.round(alturaAbertaDaNota(no)),
      terminalId: no.data.terminalId,
      pasta: no.data.pasta,
      orquestradorId: no.data.orquestradorId,
      ...(no.data.minimizada === true ? { minimizada: true } : {}),
    };
  }
  const navegadores: Record<string, RetanguloDaJanela> = {};
  for (const no of nos.filter(ehNavegador)) {
    navegadores[no.data.orquestradorId] = {
      x: Math.round(no.position.x),
      y: Math.round(no.position.y),
      largura: Math.round(no.width ?? no.measured?.width ?? TAMANHO_DO_NAVEGADOR.largura),
      altura: Math.round(alturaAbertaDaNota(no)),
      ...(no.data.minimizada === true ? { minimizada: true } : {}),
    };
  }
  // Sem navegadores, sem o campo, como nos layouts antigos.
  return {
    terminais,
    notas,
    artefatos,
    previas,
    shells,
    ...(Object.keys(navegadores).length > 0 ? { navegadores } : {}),
    viewport,
  };
}

/** Remove um terminal e os bixinhos dele (filhos não podem ficar sem o pai no React Flow). */
export function semTerminal(nos: readonly NoDoCanvas[], id: string): NoDoCanvas[] {
  return nos.filter((no) => no.id !== id && no.parentId !== id);
}

/**
 * Os bixinhos que um terminal mostra: os Subagentes do último pedido, menos
 * os que o usuário limpou. Quando um pedido novo começa, os do anterior vão
 * embora — o histórico deles continua no terminal.
 */
export function subagentesVisiveis(
  conversa: EstadoDaConversa | undefined,
  limpos?: BixinhosLimpos,
): SubagenteNaTela[] {
  const turno = conversa?.turnos.at(-1);
  if (turno === undefined) {
    return [];
  }
  // A limpeza de um pedido anterior não vale para o atual.
  if (limpos === undefined || limpos.turnoId !== turno.id) {
    return turno.subagentes;
  }
  return turno.subagentes.filter((subagente) => !limpos.subagentes.includes(subagente.id));
}

/** O que "Limpar bixinhos" tira do canvas: os bixinhos à vista cujo Subagente não está executando. */
export function bixinhosParaLimpar(conversa: EstadoDaConversa | undefined, limpos?: BixinhosLimpos): SubagenteNaTela[] {
  return subagentesVisiveis(conversa, limpos).filter((subagente) => subagente.situacao !== "executando");
}

/**
 * Limpa os bixinhos parados de um terminal, somando-os aos já limpos do mesmo
 * pedido. Quem executa fica, e os Subagentes que nascerem depois aparecem
 * normalmente. Com `somente`, limpa só os parados desses Subagentes (a saída
 * sozinha de quem terminou). Nulo quando não há o que limpar.
 */
export function limparBixinhos(
  conversa: EstadoDaConversa | undefined,
  limpos?: BixinhosLimpos,
  somente?: ReadonlySet<string>,
): BixinhosLimpos | null {
  const turno = conversa?.turnos.at(-1);
  const novos = bixinhosParaLimpar(conversa, limpos).filter(
    (subagente) => somente === undefined || somente.has(subagente.id),
  );
  if (turno === undefined || novos.length === 0) {
    return null;
  }
  const anteriores = limpos?.turnoId === turno.id ? limpos.subagentes : [];
  return { turnoId: turno.id, subagentes: [...anteriores, ...novos.map((subagente) => subagente.id)] };
}

/**
 * O tamanho de um nó: o definido, o medido ou o padrão do tipo dele. O
 * terminal minimizado conta com a altura de aberto: os bixinhos dele (e as
 * janelas novas) ficam fora do lugar que ele volta a ocupar ao restaurar.
 */
function tamanhoDoNo(no: NoDoCanvas): { largura: number; altura: number } {
  if (ehTerminal(no) && no.data.minimizada === true) {
    return {
      largura: no.width ?? no.measured?.width ?? TAMANHO_DO_TERMINAL.largura,
      altura: alturaAbertaDaNota(no),
    };
  }
  const padrao = ehBixinho(no)
    ? TAMANHO_DO_BIXINHO
    : ehNota(no)
      ? TAMANHO_DA_NOTA
      : ehArtefato(no)
        ? TAMANHO_DO_ARTEFATO
        : ehPrevia(no)
          ? TAMANHO_DA_PREVIA
          : ehShell(no)
            ? TAMANHO_DO_SHELL
            : ehNavegador(no)
              ? TAMANHO_DO_NAVEGADOR
              : no.type === "rascunho"
                ? TAMANHO_DO_RASCUNHO
                : TAMANHO_DO_TERMINAL;
  return {
    largura: no.width ?? no.measured?.width ?? padrao.largura,
    altura: no.height ?? no.measured?.height ?? padrao.altura,
  };
}

/**
 * As telas do canvas: tudo menos os bixinhos (terminais, rascunhos, notas,
 * artefatos, prévias e shells). Só elas entram nas ações do grupo.
 */
export function ehTela(no: NoDoCanvas): boolean {
  return !ehBixinho(no);
}

/** As telas que a barra do grupo minimiza (notas, prévias e terminais). */
export function ehMinimizavel(no: NoDoCanvas): no is NoMinimizavelEmGrupo {
  return ehNota(no) || ehPrevia(no) || ehTerminal(no);
}

/**
 * O lugar que a tela ocupa agora, como aparece: diferente de `tamanhoDoNo`, o
 * terminal minimizado conta só com a barra. Se o React Flow mediu a tela
 * desenhada maior que o tamanho definido (o conteúdo a esticou), vale o
 * medido: as ações do grupo não podem achar que ela é menor do que aparece. É
 * o que alinhar, distribuir e pôr lado a lado usam, para as telas do grupo e
 * para as de fora (`outrasTelas`).
 */
export function janelaVisivel(no: NoDoCanvas): JanelaNoCanvas {
  const tamanho =
    ehTerminal(no) && no.data.minimizada === true
      ? { largura: tamanhoDoNo(no).largura, altura: no.height ?? ALTURA_DA_NOTA_MINIMIZADA }
      : tamanhoDoNo(no);
  return {
    id: no.id,
    x: no.position.x,
    y: no.position.y,
    largura: Math.max(tamanho.largura, no.measured?.width ?? 0),
    altura: Math.max(tamanho.altura, no.measured?.height ?? 0),
  };
}

/** As telas selecionadas, na ordem dos nós; os bixinhos ficam de fora. */
export function telasSelecionadas(nos: readonly NoDoCanvas[]): NoDoCanvas[] {
  return nos.filter((no) => no.selected === true && ehTela(no));
}

/**
 * As telas fora da seleção, como aparecem (`janelaVisivel`): o que as ações
 * do grupo não podem cobrir. Os bixinhos ficam de fora: saem sozinhos de
 * baixo das telas (`reacomodarBixinhos`).
 */
export function outrasTelas(nos: readonly NoDoCanvas[]): JanelaNoCanvas[] {
  return nos.filter((no) => no.selected !== true && ehTela(no)).map(janelaVisivel);
}

/** Os nós com as posições novas; os outros (e os que já estão lá) continuam o mesmo objeto, e sem mudança volta o mesmo array. */
export function comPosicoes(nos: NoDoCanvas[], posicoes: Readonly<Record<string, Ponto>>): NoDoCanvas[] {
  let mudou = false;
  const novos = nos.map((no) => {
    const posicao = posicoes[no.id];
    if (posicao === undefined || (posicao.x === no.position.x && posicao.y === no.position.y)) {
      return no;
    }
    mudou = true;
    return { ...no, position: posicao };
  });
  return mudou ? novos : nos;
}

/** Cmd/Ctrl + A: todas as telas selecionadas e nenhum bixinho. Sem mudança, o mesmo array. */
export function selecionarTodasAsTelas(nos: NoDoCanvas[]): NoDoCanvas[] {
  let mudou = false;
  const novos = nos.map((no) => {
    const selecionar = ehTela(no);
    if ((no.selected === true) === selecionar) {
      return no;
    }
    mudou = true;
    return { ...no, selected: selecionar };
  });
  return mudou ? novos : nos;
}

/**
 * Os bixinhos saem da seleção quando há alguma tela nela (o fim do retângulo
 * de seleção): eles seguem o terminal e não entram nas ações do grupo. Sem
 * tela selecionada (o retângulo só pegou bixinhos), fica como está.
 */
export function semBixinhosNaSelecao(nos: NoDoCanvas[]): NoDoCanvas[] {
  if (!nos.some((no) => no.selected === true && ehTela(no)) || !nos.some((no) => no.selected === true && ehBixinho(no))) {
    return nos;
  }
  return nos.map((no) => (ehBixinho(no) && no.selected === true ? { ...no, selected: false } : no));
}

/**
 * "Minimizar" da barra do grupo, entre as telas de `ids` que se minimizam
 * (notas, prévias e terminais): se alguma está aberta, minimiza as abertas;
 * se todas já estão minimizadas, restaura todas. Sem nenhuma, o mesmo array.
 */
export function minimizarOuRestaurarTelas(nos: NoDoCanvas[], ids: ReadonlySet<string>): NoDoCanvas[] {
  const alvos = nos.filter((no): no is NoMinimizavel => ids.has(no.id) && ehMinimizavel(no));
  if (alvos.length === 0) {
    return nos;
  }
  const minimizar = alvos.some((no) => no.data.minimizada !== true);
  const trocar = new Set(alvos.filter((no) => (no.data.minimizada === true) !== minimizar).map((no) => no.id));
  return nos.map((no) => (trocar.has(no.id) && ehMinimizavel(no) ? minimizarOuRestaurar(no) : no));
}

/**
 * As telas que o "Fechar" da barra do grupo tira do canvas, sem apagar dado:
 * terminais (o orquestrador continua salvo e volta pela Doca), artefatos,
 * prévias e shells (este encerra o processo, como o ✕ dele). Notas ficam de
 * fora (o único jeito de tirar uma nota do canvas é apagá-la) e rascunhos
 * também (descartar perderia o que foi preenchido).
 */
export function ehFechavelEmGrupo(no: NoDoCanvas): boolean {
  return ehTerminal(no) || ehArtefato(no) || ehPrevia(no) || ehShell(no) || ehNavegador(no);
}

/** O que a barra do grupo precisa saber da seleção: só muda quando a seleção (ou o minimizar) muda, não ao arrastar. */
export interface ResumoDoGrupo {
  /** As telas selecionadas, na ordem dos nós. */
  ids: readonly string[];
  /** Quantas delas se minimizam (notas, prévias e terminais). */
  minimizaveis: number;
  /** Todas as minimizáveis já estão minimizadas: o botão vira "Restaurar". */
  todasMinimizadas: boolean;
  /** Quantas o "Fechar" tira do canvas (`ehFechavelEmGrupo`). */
  fechaveis: number;
  /** Quantas das fecháveis são shells (fechar encerra o processo). */
  shells: number;
}

export function resumirGrupo(nos: readonly NoDoCanvas[]): ResumoDoGrupo {
  const telas = telasSelecionadas(nos);
  const minimizaveis = telas.filter(ehMinimizavel);
  return {
    ids: telas.map((no) => no.id),
    minimizaveis: minimizaveis.length,
    todasMinimizadas: minimizaveis.length > 0 && minimizaveis.every((no) => no.data.minimizada === true),
    fechaveis: telas.filter(ehFechavelEmGrupo).length,
    shells: telas.filter(ehShell).length,
  };
}

/** Onde o nó fica no canvas, em coordenadas absolutas: o bixinho é relativo ao terminal, cuja posição é `origem`. */
function retanguloNoCanvas(no: NoDoCanvas, origem: Ponto = { x: 0, y: 0 }): Retangulo {
  return { x: origem.x + no.position.x, y: origem.y + no.position.y, ...tamanhoDoNo(no) };
}

/** As janelas do canvas (terminais, rascunhos, notas, artefatos, prévias e shells), com o retângulo de cada uma. */
function janelasNoCanvas(nos: readonly NoDoCanvas[]): { id: string; retangulo: Retangulo }[] {
  return nos.filter((no) => !ehBixinho(no)).map((no) => ({ id: no.id, retangulo: retanguloNoCanvas(no) }));
}

/**
 * Tudo o que ocupa lugar no canvas, em coordenadas absolutas: as janelas
 * (terminais, rascunhos, notas, artefatos e prévias) e os bixinhos. É o que uma
 * janela nova não deve cobrir.
 */
export function areasOcupadas(nos: readonly NoDoCanvas[]): { id: string; retangulo: Retangulo }[] {
  const origens = new Map(nos.filter((no) => !ehBixinho(no)).map((no) => [no.id, no.position]));
  return nos.map((no) => ({
    id: no.id,
    retangulo: ehBixinho(no) ? retanguloNoCanvas(no, origens.get(no.parentId ?? "")) : retanguloNoCanvas(no),
  }));
}

/** As janelas que não são o terminal dado: os bixinhos dele não podem ficar por cima delas. */
function outrasJanelas(janelas: readonly { id: string; retangulo: Retangulo }[], terminalId: string): Retangulo[] {
  return janelas.filter((janela) => janela.id !== terminalId).map((janela) => janela.retangulo);
}

/**
 * Acerta os bixinhos do canvas com o estado das conversas.
 *
 * Quando o grupo de um terminal muda (nasce ou sai alguém), o grupo inteiro
 * é redistribuído ao redor dele — abaixo, se houver lugar; senão, no primeiro
 * lugar livre de outras janelas e bixinhos: os Subagentes nascem um a um, em
 * segundos, e posicionar cada um só com o total daquele instante os deixava
 * amontoados. Grupos que não mudaram ficam onde estão — o usuário pode
 * tê-los arrastado. Os bixinhos limpos ficam de fora já aqui: não viram nó
 * nem linha.
 *
 * Devolve o mesmo array quando nada muda, para não re-renderizar o canvas a
 * cada evento de progresso.
 */
export function sincronizarBixinhos(
  nos: NoDoCanvas[],
  conversas: ReadonlyMap<string, EstadoDaConversa>,
  limpezas: ReadonlyMap<string, BixinhosLimpos> = new Map(),
): NoDoCanvas[] {
  const atuais = new Map(nos.filter(ehBixinho).map((bixinho) => [bixinho.id, bixinho]));
  const grupos = nos.filter(ehTerminal).map((terminal) => ({
    terminal,
    membros: subagentesVisiveis(
      conversas.get(terminal.data.orquestradorId),
      limpezas.get(terminal.data.orquestradorId),
    ).map((subagente) => ({
      id: idDoBixinho(terminal.id, subagente.id),
      subagenteId: subagente.id,
    })),
  }));
  const desejados = new Set(grupos.flatMap((grupo) => grupo.membros.map((membro) => membro.id)));

  const gruposAlterados = grupos.filter(
    ({ terminal, membros }) =>
      membros.some((membro) => !atuais.has(membro.id)) ||
      [...atuais.values()].filter((bixinho) => bixinho.parentId === terminal.id).length !== membros.length,
  );
  const sobrou = [...atuais.keys()].some((id) => !desejados.has(id));
  if (gruposAlterados.length === 0 && !sobrou) {
    return nos;
  }

  const redistribuidos = new Set(gruposAlterados.map((grupo) => grupo.terminal.id));
  const mantidos = nos.filter(
    (no) => !ehBixinho(no) || (desejados.has(no.id) && !redistribuidos.has(no.parentId ?? "")),
  );
  const janelas = janelasNoCanvas(nos);
  const origens = new Map(nos.filter((no) => !ehBixinho(no)).map((no) => [no.id, no.position]));
  // Os bixinhos que ficam onde estão já ocupam o lugar deles; os redistribuídos entram à medida que são posicionados.
  const bixinhosNoLugar = mantidos
    .filter(ehBixinho)
    .map((bixinho) => retanguloNoCanvas(bixinho, origens.get(bixinho.parentId ?? "")));
  const reposicionados: NoBixinho[] = [];
  for (const { terminal, membros } of gruposAlterados) {
    const retangulo = retanguloNoCanvas(terminal);
    const posicoes = posicoesLivresDosBixinhos(membros.length, retangulo, [
      ...outrasJanelas(janelas, terminal.id),
      ...bixinhosNoLugar,
    ]);
    // Quem nasce junto entra em fila (a ordem vira o atraso da animação); quem já estava no canvas mantém a sua.
    let novos = 0;
    for (const [indice, { id, subagenteId }] of membros.entries()) {
      const anterior = atuais.get(id);
      const entrada = anterior === undefined ? Math.min(novos++, ENTRADA_MAXIMA_DO_BIXINHO) : anterior.data.entrada;
      const bixinho: NoBixinho = {
        ...atuais.get(id),
        id,
        type: "bixinho",
        parentId: terminal.id,
        position: posicoes[indice] ?? { x: 0, y: retangulo.altura },
        width: TAMANHO_DO_BIXINHO.largura,
        height: TAMANHO_DO_BIXINHO.altura,
        data: {
          orquestradorId: terminal.data.orquestradorId,
          subagenteId,
          ...(entrada ? { entrada } : {}),
        },
      };
      reposicionados.push(bixinho);
      bixinhosNoLugar.push(retanguloNoCanvas(bixinho, terminal.position));
    }
  }

  // O React Flow exige que o pai venha antes dos filhos no array.
  return [...mantidos, ...reposicionados];
}

/**
 * Tira os bixinhos de cima das outras janelas: o grupo de um terminal em que
 * algum bixinho ficou sobre outro terminal (ou rascunho) ou sobre uma nota vai
 * inteiro para o primeiro lugar livre ao redor do próprio terminal, longe
 * também dos bixinhos dos outros. Grupos sem conflito ficam exatamente onde
 * estão — inclusive os arrastados pelo usuário.
 *
 * Chamada ao soltar um arraste, ao terminar de redimensionar, ao abrir uma
 * janela e ao organizar — nunca a cada quadro do arraste. Devolve o mesmo
 * array quando nada muda.
 */
export function reacomodarBixinhos(nos: NoDoCanvas[]): NoDoCanvas[] {
  const bixinhos = nos.filter(ehBixinho);
  if (bixinhos.length === 0) {
    return nos;
  }
  const janelas = janelasNoCanvas(nos);
  const origens = new Map(nos.filter((no) => !ehBixinho(no)).map((no) => [no.id, no.position]));
  // Onde cada bixinho está agora, em coordenadas absolutas; acompanha os grupos que se movem.
  const ocupados = new Map(
    bixinhos.map((bixinho) => [bixinho.id, retanguloNoCanvas(bixinho, origens.get(bixinho.parentId ?? ""))]),
  );
  const novasPosicoes = new Map<string, Ponto>();

  for (const terminal of nos.filter(ehTerminal)) {
    const membros = bixinhos.filter((bixinho) => bixinho.parentId === terminal.id);
    const outras = outrasJanelas(janelas, terminal.id);
    const emConflito = membros.some((membro) => {
      const lugar = ocupados.get(membro.id);
      return lugar !== undefined && outras.some((janela) => sobrepoe(lugar, janela));
    });
    if (!emConflito) {
      continue;
    }

    const doGrupo = new Set(membros.map((membro) => membro.id));
    const dosOutros = [...ocupados].filter(([id]) => !doGrupo.has(id)).map(([, lugar]) => lugar);
    const posicoes = posicoesLivresDosBixinhos(membros.length, retanguloNoCanvas(terminal), [...outras, ...dosOutros]);
    const mudou = membros.some((membro, indice) => {
      const nova = posicoes[indice];
      return nova !== undefined && (nova.x !== membro.position.x || nova.y !== membro.position.y);
    });
    if (!mudou) {
      continue;
    }
    for (const [indice, membro] of membros.entries()) {
      const nova = posicoes[indice];
      if (nova !== undefined) {
        novasPosicoes.set(membro.id, nova);
        ocupados.set(membro.id, retanguloNoCanvas({ ...membro, position: nova }, terminal.position));
      }
    }
  }

  if (novasPosicoes.size === 0) {
    return nos;
  }
  return nos.map((no) => {
    const nova = novasPosicoes.get(no.id);
    return nova === undefined ? no : { ...no, position: nova };
  });
}

const CLASSE_DA_ARESTA: Readonly<Record<SituacaoDoSubagente, string>> = {
  executando: "aresta-executando",
  concluido: "aresta-concluido",
  falhou: "aresta-falhou",
  cancelado: "aresta-cancelado",
};

/**
 * De que lado do terminal o bixinho está, pela posição dele (relativa ao
 * terminal, de quem é filho) e pelos tamanhos dos dois: acima, se a base do
 * bixinho não passa do topo do terminal; à direita, se ele começa depois da
 * borda direita; à esquerda, se termina antes da borda esquerda; senão,
 * abaixo (o padrão — também quando está por cima do terminal). Encostar
 * conta como estar do lado, como em `sobrepoe`.
 */
export function ladoDoBixinho(bixinho: NoBixinho, terminal: NoTerminal): LadoDoBixinho {
  return ladoEmRelacaoAoTerminal(bixinho.position, tamanhoDoNo(bixinho), tamanhoDoNo(terminal));
}

/** A regra de `ladoDoBixinho`, para um nó na posição `{ x, y }` relativa ao terminal. */
function ladoEmRelacaoAoTerminal(
  { x, y }: Ponto,
  tamanho: { largura: number; altura: number },
  doTerminal: { largura: number; altura: number },
): LadoDoBixinho {
  if (y + tamanho.altura <= 0) {
    return "acima";
  }
  if (x >= doTerminal.largura) {
    return "direita";
  }
  if (x + tamanho.largura <= 0) {
    return "esquerda";
  }
  return "abaixo";
}

/**
 * De que lado do terminal a prévia (ou o shell) está, com a mesma regra dos
 * bixinhos. A prévia não é filha do terminal: a posição dela é absoluta.
 */
export function ladoDaPrevia(previa: NoLigadoAoTerminal, terminal: NoTerminal): LadoDoBixinho {
  const relativa = { x: previa.position.x - terminal.position.x, y: previa.position.y - terminal.position.y };
  return ladoEmRelacaoAoTerminal(relativa, tamanhoDoNo(previa), tamanhoDoNo(terminal));
}

/** O terminal de que a prévia (ou o shell) saiu, se ele estiver no canvas. */
function terminalDaPrevia(previa: NoLigadoAoTerminal, terminais: ReadonlyMap<string, NoTerminal>): NoTerminal | undefined {
  return previa.data.orquestradorId === null ? undefined : terminais.get(previa.data.orquestradorId);
}

/** O lado da prévia em relação ao terminal dela; nulo sem o terminal no canvas (não há linha). */
function ladoDaPreviaNoTerminal(
  previa: NoLigadoAoTerminal,
  terminais: ReadonlyMap<string, NoTerminal>,
): LadoDoBixinho | null {
  const terminal = terminalDaPrevia(previa, terminais);
  return terminal === undefined ? null : ladoDaPrevia(previa, terminal);
}

/**
 * Onde abrir a prévia do terminal dado: ao lado dele, longe das outras
 * janelas e dos bixinhos (`posicaoAoLado`). Nulo sem o terminal no canvas.
 */
export function posicaoDaPreviaDoTerminal(
  nos: readonly NoDoCanvas[],
  terminalId: string,
  tamanho: { largura: number; altura: number },
): Ponto | null {
  const terminal = nos.find((no) => ehTerminal(no) && no.id === terminalId);
  if (terminal === undefined) {
    return null;
  }
  const origens = new Map(nos.filter((no) => !ehBixinho(no)).map((no) => [no.id, no.position]));
  const obstaculos = [
    ...outrasJanelas(janelasNoCanvas(nos), terminalId),
    ...nos.filter(ehBixinho).map((bixinho) => retanguloNoCanvas(bixinho, origens.get(bixinho.parentId ?? ""))),
  ];
  return posicaoAoLado(retanguloNoCanvas(terminal), tamanho, obstaculos);
}

/**
 * Onde abrir o terminal do Orquestrador: nulo se ele já está no canvas (aí só
 * se leva a câmera até ele); senão, a primeira área livre perto de `inicio`,
 * sem cobrir nenhuma janela nem bixinho (`posicaoLivrePerto`).
 */
export function posicaoDoTerminalNovo(
  nos: readonly NoDoCanvas[],
  orquestradorId: string,
  inicio: Ponto,
  tamanho: { largura: number; altura: number },
): Ponto | null {
  if (nos.some((no) => ehTerminal(no) && no.data.orquestradorId === orquestradorId)) {
    return null;
  }
  return posicaoLivrePerto(
    inicio,
    tamanho,
    areasOcupadas(nos).map((area) => area.retangulo),
  );
}

/** O lado do bixinho em relação ao terminal dele; sem o terminal na lista, o padrão (abaixo). */
function ladoNoTerminal(bixinho: NoBixinho, terminais: ReadonlyMap<string, NoTerminal>): LadoDoBixinho {
  const terminal = terminais.get(bixinho.parentId ?? "");
  return terminal === undefined ? "abaixo" : ladoDoBixinho(bixinho, terminal);
}

function terminaisPorId(nos: readonly NoDoCanvas[]): Map<string, NoTerminal> {
  return new Map(nos.filter(ehTerminal).map((terminal) => [terminal.id, terminal]));
}

/**
 * Uma linha do terminal a cada bixinho; animada enquanto ele trabalha e com a
 * situação do Subagente e a hora do fim em `data` (a entrega do relatório). Sai do
 * lado do terminal voltado para o bixinho e chega no lado do bixinho voltado
 * para o terminal (`ladoDoBixinho`), por isso `nos` precisa trazer também os
 * terminais. As dos bixinhos em `saindo` (ids dos nós) ganham a classe que as
 * recolhe até o terminal.
 */
export function arestasDosBixinhos(
  nos: readonly NoDoCanvas[],
  conversas: ReadonlyMap<string, EstadoDaConversa>,
  saindo: ReadonlySet<string> = new Set(),
): ArestaDoBixinho[] {
  const terminais = terminaisPorId(nos);
  return nos.filter(ehBixinho).flatMap((bixinho): ArestaDoBixinho[] => {
    const subagente = subagentesVisiveis(conversas.get(bixinho.data.orquestradorId)).find(
      (candidato) => candidato.id === bixinho.data.subagenteId,
    );
    if (subagente === undefined || bixinho.parentId === undefined) {
      return [];
    }
    const ancoras = ANCORAS_DO_LADO[ladoNoTerminal(bixinho, terminais)];
    return [
      {
        id: `aresta:${bixinho.id}`,
        type: "bixinho",
        source: bixinho.parentId,
        sourceHandle: ancoras.terminal,
        target: bixinho.id,
        targetHandle: ancoras.bixinho,
        animated: subagente.situacao === "executando",
        className: saindo.has(bixinho.id)
          ? `${CLASSE_DA_ARESTA[subagente.situacao]} aresta-bixinho-saindo`
          : CLASSE_DA_ARESTA[subagente.situacao],
        data: {
          situacao: subagente.situacao,
          encerradoEm: subagente.encerradoEm,
          ...(saindo.has(bixinho.id) ? { saindo: true } : {}),
          ...(bixinho.data.entrada ? { entrada: bixinho.data.entrada } : {}),
        },
        selectable: false,
        focusable: false,
      },
    ];
  });
}

/**
 * Uma linha discreta do terminal a cada prévia que saiu dele, do lado voltado
 * para ela (`ladoDaPrevia`). Prévias soltas, ou com o terminal fechado, ficam
 * sem linha. `nos` precisa trazer também os terminais.
 */
export function arestasDasPrevias(nos: readonly NoDoCanvas[]): ArestaDoCanvas[] {
  return arestasAoTerminal(nos.filter(ehPrevia), terminaisPorId(nos), "aresta-previa");
}

/**
 * Uma linha discreta do terminal a cada shell aberto a partir dele, como a da
 * prévia. Shells soltos, ou com o terminal fechado, ficam sem linha.
 */
export function arestasDosShells(nos: readonly NoDoCanvas[]): ArestaDoCanvas[] {
  return arestasAoTerminal(nos.filter(ehShell), terminaisPorId(nos), "aresta-shell");
}

/**
 * Uma linha discreta do terminal ao navegador do agente do Orquestrador dele, como a da prévia. Navegador cujo
 * terminal não está no canvas fica sem linha.
 */
export function arestasDosNavegadores(nos: readonly NoDoCanvas[]): ArestaDoCanvas[] {
  return arestasAoTerminal(nos.filter(ehNavegador), terminaisPorId(nos), "aresta-navegador");
}

function arestasAoTerminal(
  ligados: readonly NoLigadoAoTerminal[],
  terminais: ReadonlyMap<string, NoTerminal>,
  classe: string,
): ArestaDaPrevia[] {
  return ligados.flatMap((ligado): ArestaDaPrevia[] => {
    const terminal = terminalDaPrevia(ligado, terminais);
    if (terminal === undefined) {
      return [];
    }
    // As âncoras do lado: a do "bixinho" é a ponta que chega, aqui na prévia (ou no shell).
    const ancoras = ANCORAS_DO_LADO[ladoDaPrevia(ligado, terminal)];
    return [
      {
        id: `aresta:${ligado.id}`,
        type: "flutuante",
        source: terminal.id,
        sourceHandle: ancoras.terminal,
        target: ligado.id,
        targetHandle: ancoras.bixinho,
        className: classe,
        selectable: false,
        focusable: false,
      },
    ];
  });
}

/**
 * Os nós anteriores (terminais, bixinhos, prévias, shells e navegadores) enquanto as linhas não mudam: nenhum
 * bixinho nasce, some ou troca de terminal, e nenhum passa para outro lado do
 * terminal. Fora isso, a posição e o tamanho não importam — arrastar ou
 * redimensionar sem trocar de lado não recalcula as linhas.
 */
export function mesmasLigacoes<T extends NoDoCanvas>(anteriores: T[], novos: T[]): T[] {
  if (anteriores === novos) {
    return anteriores;
  }
  if (anteriores.length !== novos.length) {
    return novos;
  }
  const terminaisAnteriores = terminaisPorId(anteriores);
  const terminaisNovos = terminaisPorId(novos);
  const iguais = anteriores.every((anterior, indice) => {
    const novo = novos[indice];
    if (novo === undefined || anterior.id !== novo.id || anterior.type !== novo.type || anterior.parentId !== novo.parentId) {
      return false;
    }
    if (
      (ehPrevia(anterior) && ehPrevia(novo)) ||
      (ehShell(anterior) && ehShell(novo)) ||
      (ehNavegador(anterior) && ehNavegador(novo))
    ) {
      return (
        anterior.data.orquestradorId === novo.data.orquestradorId &&
        ladoDaPreviaNoTerminal(anterior, terminaisAnteriores) === ladoDaPreviaNoTerminal(novo, terminaisNovos)
      );
    }
    if (!ehBixinho(anterior) || !ehBixinho(novo)) {
      return true;
    }
    return (
      anterior.data.orquestradorId === novo.data.orquestradorId &&
      anterior.data.subagenteId === novo.data.subagenteId &&
      ladoNoTerminal(anterior, terminaisAnteriores) === ladoNoTerminal(novo, terminaisNovos)
    );
  });
  return iguais ? anteriores : novos;
}

/** O que as linhas ligadas levam além da situação do bixinho: o traço, o pulso e a luz. */
const DADOS_DA_LINHA = ["traco", "pulso", "pulsoAoContrario", "luz", "luzAoContrario"] as const;

function dadoDaAresta(aresta: ArestaDoCanvas, chave: string): unknown {
  return (aresta.data as Readonly<Record<string, unknown>> | undefined)?.[chave];
}

/** Duas linhas que o React Flow desenharia do mesmo jeito. */
function mesmaAresta(anterior: ArestaDoCanvas, nova: ArestaDoCanvas): boolean {
  return (
    DADOS_DA_LINHA.every((chave) => dadoDaAresta(anterior, chave) === dadoDaAresta(nova, chave)) &&
    anterior.id === nova.id &&
    anterior.source === nova.source &&
    anterior.sourceHandle === nova.sourceHandle &&
    anterior.target === nova.target &&
    anterior.targetHandle === nova.targetHandle &&
    anterior.type === nova.type &&
    anterior.animated === nova.animated &&
    anterior.selected === nova.selected &&
    anterior.className === nova.className &&
    dadoDaAresta(anterior, "situacao") === dadoDaAresta(nova, "situacao") &&
    dadoDaAresta(anterior, "encerradoEm") === dadoDaAresta(nova, "encerradoEm") &&
    dadoDaAresta(anterior, "saindo") === dadoDaAresta(nova, "saindo")
  );
}

/**
 * As linhas novas, reaproveitando o objeto anterior de cada uma que não mudou
 * — e o próprio array anterior quando nenhuma mudou. Arrastar um nó sem que
 * um bixinho troque de lado, ou um evento que não mexe na situação dos
 * Subagentes, não troca nada, e o React Flow não redesenha as linhas à toa.
 */
export function reaproveitarArestas(anteriores: ArestaDoCanvas[], novas: ArestaDoCanvas[]): ArestaDoCanvas[] {
  const porId = new Map(anteriores.map((aresta) => [aresta.id, aresta]));
  const resultado = novas.map((nova) => {
    const anterior = porId.get(nova.id);
    return anterior !== undefined && mesmaAresta(anterior, nova) ? anterior : nova;
  });
  const nadaMudou = resultado.length === anteriores.length && resultado.every((aresta, indice) => aresta === anteriores[indice]);
  return nadaMudou ? anteriores : resultado;
}

/* ---------------- Itens ligados ao terminal ----------------
 * O usuário puxa uma linha entre uma janela (nota, prévia, artefato, shell ou
 * navegador do agente) e o terminal de um Orquestrador, de qualquer um dos
 * lados: a janela vai como contexto no próximo pedido dele e, ao arrastar o
 * terminal, vem junto. A ligação fica no terminal (`ligados`). Tudo se liga a
 * um orquestrador: duas janelas que não são orquestrador não se ligam. */

/** As janelas que se ligam a um terminal: notas, prévias, artefatos, shells e navegadores do agente. */
export type NoLigavel = NoNota | NoPrevia | NoArtefato | NoShell | NoNavegadorDoAgente;

export function ehItemLigavel(no: NoDoCanvas): no is NoLigavel {
  return ehNota(no) || ehPrevia(no) || ehArtefato(no) || ehShell(no) || ehNavegador(no);
}

/** O mínimo de uma conexão do React Flow que a validação lê. */
export interface ConexaoProposta {
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
}

/** O que uma conexão proposta vira: um item ligado ao terminal, ou um vínculo entre dois orquestradores. */
export type LigacaoResolvida =
  | { tipo: "item"; conexao: ConexaoProposta }
  | { tipo: "vinculo"; orquestradorAId: string; orquestradorBId: string };

/**
 * Entende a conexão: puxada da bolinha de uma janela ligável (`ALCA_DE_LIGACAO`) até a chegada de um terminal,
 * ou da bolinha do terminal (`SAIDA_DA_LIGACAO_DO_TERMINAL`) até a chegada de outro terminal (vínculo) ou de uma
 * janela ligável (o item é ligado, com origem e destino invertidos: igual a ligar a partir dele). Nada de bixinho
 * nem rascunho, nada entre duas janelas que não são orquestrador; sem o próprio terminal, sem vínculo repetido,
 * sem item já ligado. Inválida: `null`.
 */
export function resolverLigacao(
  conexao: ConexaoProposta,
  nos: readonly NoDoCanvas[],
  vinculos: readonly VinculoDto[] = [],
): LigacaoResolvida | null {
  if (conexao.targetHandle !== CHEGADA_DA_LIGACAO) {
    return null;
  }
  const origem = nos.find((no) => no.id === conexao.source);
  const destino = nos.find((no) => no.id === conexao.target);
  if (origem === undefined || destino === undefined) {
    return null;
  }
  if (conexao.sourceHandle === ALCA_DE_LIGACAO) {
    return ehItemLigavel(origem) && ehTerminal(destino) && !(destino.data.ligados ?? []).includes(origem.id)
      ? { tipo: "item", conexao }
      : null;
  }
  if (conexao.sourceHandle !== SAIDA_DA_LIGACAO_DO_TERMINAL || !ehTerminal(origem) || origem.id === destino.id) {
    return null;
  }
  if (ehTerminal(destino)) {
    const a = origem.data.orquestradorId;
    const b = destino.data.orquestradorId;
    const repetido = vinculos.some(
      (vinculo) =>
        (vinculo.orquestradorAId === a && vinculo.orquestradorBId === b) ||
        (vinculo.orquestradorAId === b && vinculo.orquestradorBId === a),
    );
    return a === b || repetido ? null : { tipo: "vinculo", orquestradorAId: a, orquestradorBId: b };
  }
  if (ehItemLigavel(destino) && !(origem.data.ligados ?? []).includes(destino.id)) {
    return {
      tipo: "item",
      conexao: {
        source: destino.id,
        target: origem.id,
        sourceHandle: ALCA_DE_LIGACAO,
        targetHandle: CHEGADA_DA_LIGACAO,
      },
    };
  }
  return null;
}

export function ehLigacaoValida(
  conexao: ConexaoProposta,
  nos: readonly NoDoCanvas[],
  vinculos: readonly VinculoDto[] = [],
): boolean {
  return resolverLigacao(conexao, nos, vinculos) !== null;
}

/**
 * As janelas que aceitam a linha puxada da bolinha `sourceHandle` do nó `origemId`: as que acendem de leve
 * durante o arraste. Sem a própria origem, sem ligação repetida e nada entre janelas que não são orquestrador.
 */
export function destinosDaLigacao(
  origemId: string,
  sourceHandle: string | null | undefined,
  nos: readonly NoDoCanvas[],
  vinculos: readonly VinculoDto[] = [],
): string[] {
  return nos
    .filter(
      (no) =>
        no.id !== origemId &&
        resolverLigacao({ source: origemId, sourceHandle, target: no.id, targetHandle: CHEGADA_DA_LIGACAO }, nos, vinculos) !==
          null,
    )
    .map((no) => no.id);
}

/** Por que uma linha solta sobre uma janela não ligou: entre duas janelas que não são orquestrador, ou repetida. */
export type RecusaDaLigacao = "entre-janelas" | "repetida";

/** O aviso de cada recusa, no topo do canvas. */
export const AVISO_DA_RECUSA: Readonly<Record<RecusaDaLigacao, string>> = {
  "entre-janelas": t("chatETelas.nos.windowsConnectToAnOrchestrator"),
  repetida: t("chatETelas.nos.theseWindowsAreAlreadyConnected"),
};

/**
 * O motivo de a linha de `origemId` solta em `destinoId` não ligar, para o aviso; nulo quando não há o que avisar
 * (ligação válida, a própria janela, um bixinho ou um rascunho).
 */
export function recusaDaLigacao(
  origemId: string,
  destinoId: string,
  nos: readonly NoDoCanvas[],
  vinculos: readonly VinculoDto[] = [],
): RecusaDaLigacao | null {
  const origem = nos.find((no) => no.id === origemId);
  const destino = nos.find((no) => no.id === destinoId);
  if (origem === undefined || destino === undefined || origem.id === destino.id) {
    return null;
  }
  if (ehItemLigavel(origem) && ehItemLigavel(destino)) {
    return "entre-janelas";
  }
  if (ehTerminal(origem) && ehTerminal(destino)) {
    const a = origem.data.orquestradorId;
    const b = destino.data.orquestradorId;
    const repetido = vinculos.some(
      (vinculo) =>
        (vinculo.orquestradorAId === a && vinculo.orquestradorBId === b) ||
        (vinculo.orquestradorAId === b && vinculo.orquestradorBId === a),
    );
    return repetido ? "repetida" : null;
  }
  const terminal = ehTerminal(origem) ? origem : ehTerminal(destino) ? destino : null;
  const item = terminal === origem ? destino : origem;
  return terminal !== null && ehItemLigavel(item) && (terminal.data.ligados ?? []).includes(item.id) ? "repetida" : null;
}

/** O terminal com a lista nova; vazia, sem o campo (como nos layouts antigos). */
function comLigados(terminal: NoTerminal, ligados: readonly string[]): NoTerminal {
  const dados: DadosDoTerminal = { ...terminal.data };
  delete dados.ligados;
  return { ...terminal, data: ligados.length > 0 ? { ...dados, ligados } : dados };
}

/**
 * Liga o item ao terminal (no fim da lista), sem limite: só os `MAXIMO_DE_ITENS_LIGADOS` primeiros vão no
 * pedido. Ligação repetida ou conexão inválida: o mesmo array.
 */
export function ligarItem(nos: NoDoCanvas[], proposta: ConexaoProposta): NoDoCanvas[] {
  const resolvida = resolverLigacao(proposta, nos);
  if (resolvida === null || resolvida.tipo !== "item") {
    return nos;
  }
  const { conexao } = resolvida;
  const terminal = nos.find((no) => no.id === conexao.target);
  if (terminal === undefined || !ehTerminal(terminal)) {
    return nos;
  }
  const ligados = terminal.data.ligados ?? [];
  if (ligados.includes(conexao.source)) {
    return nos;
  }
  const ligado = comLigados(terminal, [...ligados, conexao.source]);
  return nos.map((no) => (no === terminal ? ligado : no));
}

/** Desliga o item do terminal; sem essa ligação, o mesmo array. */
export function desligarItem(nos: NoDoCanvas[], terminalId: string, itemId: string): NoDoCanvas[] {
  const alvo = nos.find((no) => no.id === terminalId);
  if (alvo === undefined || !ehTerminal(alvo) || !(alvo.data.ligados ?? []).includes(itemId)) {
    return nos;
  }
  return nos.map((no) =>
    no === alvo && ehTerminal(no) ? comLigados(no, (no.data.ligados ?? []).filter((id) => id !== itemId)) : no,
  );
}

/**
 * As ligações a itens que saíram do canvas (nota apagada, prévia ou artefato
 * fechados) somem do terminal; sem nenhuma assim, o mesmo array. Fechar o
 * terminal já leva as ligações dele junto.
 */
export function semLigacoesOrfas(nos: NoDoCanvas[]): NoDoCanvas[] {
  const ligaveis = new Set(nos.filter(ehItemLigavel).map((no) => no.id));
  const orfas = (no: NoDoCanvas): boolean => ehTerminal(no) && (no.data.ligados ?? []).some((id) => !ligaveis.has(id));
  if (!nos.some(orfas)) {
    return nos;
  }
  return nos.map((no) =>
    orfas(no) && ehTerminal(no) ? comLigados(no, (no.data.ligados ?? []).filter((id) => ligaveis.has(id))) : no,
  );
}

/** O id da linha entre o terminal e o item ligado: quem a seleciona e apaga lê os dois daqui. */
export function idDaLigacao(terminalId: string, itemId: string): string {
  return `ligacao:${terminalId}:${itemId}`;
}

/** O terminal e o item de uma linha de ligação; nulo para as outras linhas. */
export function lerIdDaLigacao(
  arestaId: string,
  nos: readonly NoDoCanvas[],
): { terminalId: string; itemId: string } | null {
  for (const terminal of nos.filter(ehTerminal)) {
    for (const itemId of terminal.data.ligados ?? []) {
      if (idDaLigacao(terminal.id, itemId) === arestaId) {
        return { terminalId: terminal.id, itemId };
      }
    }
  }
  return null;
}

/**
 * Uma linha de cada terminal a cada item ligado a ele, do lado voltado para o
 * item (a regra dos bixinhos e das prévias). A selecionada (`selecionada`, o
 * id da linha) vem com `selected`: Delete ou Backspace a desligam. As recém
 * ligadas pelo usuário (`tracos`, pelo id da linha) se desenham uma vez.
 */
export function arestasDasLigacoes(
  nos: readonly NoDoCanvas[],
  selecionada: string | null = null,
  tracos: ReadonlyMap<string, TracoDaLinha> = new Map(),
): ArestaDaLigacao[] {
  const itens = new Map(nos.filter(ehItemLigavel).map((no) => [no.id, no]));
  return nos.filter(ehTerminal).flatMap((terminal) =>
    (terminal.data.ligados ?? []).flatMap((itemId): ArestaDaLigacao[] => {
      const item = itens.get(itemId);
      if (item === undefined) {
        return [];
      }
      const relativa = { x: item.position.x - terminal.position.x, y: item.position.y - terminal.position.y };
      const ancoras = ANCORAS_DO_LADO[ladoEmRelacaoAoTerminal(relativa, tamanhoDoNo(item), tamanhoDoNo(terminal))];
      const id = idDaLigacao(terminal.id, item.id);
      const traco = tracos.get(id);
      return [
        {
          id,
          type: "ligacao",
          source: terminal.id,
          sourceHandle: ancoras.terminal,
          target: item.id,
          targetHandle: ancoras.bixinho,
          className: traco === undefined ? "aresta-ligacao" : `aresta-ligacao aresta-${traco}`,
          ...(traco === undefined ? {} : { data: { traco } }),
          selected: id === selecionada,
          selectable: true,
          focusable: false,
          deletable: false,
        },
      ];
    }),
  );
}

/**
 * Arrastar o terminal leva junto os itens ligados só a ele, com o mesmo
 * deslocamento. Um item ligado a dois ou mais terminais fica onde está (não
 * dá para seguir os dois), e um que já se move no mesmo arraste (selecionado
 * junto) não ganha deslocamento em dobro. `atuais` são os nós antes das
 * mudanças. Sem terminal movido, as mesmas mudanças.
 */
export function comItensLigadosJunto(
  mudancas: NodeChange<NoDoCanvas>[],
  atuais: readonly NoDoCanvas[],
): NodeChange<NoDoCanvas>[] {
  const porId = new Map(atuais.map((no) => [no.id, no]));
  const movidos = new Set(mudancas.flatMap((mudanca) => (mudanca.type === "position" ? [mudanca.id] : [])));
  const terminaisPorItem = new Map<string, number>();
  for (const terminal of atuais.filter(ehTerminal)) {
    for (const itemId of terminal.data.ligados ?? []) {
      terminaisPorItem.set(itemId, (terminaisPorItem.get(itemId) ?? 0) + 1);
    }
  }
  const extras: NodeChange<NoDoCanvas>[] = [];
  for (const mudanca of mudancas) {
    if (mudanca.type !== "position" || mudanca.position === undefined) {
      continue;
    }
    const terminal = porId.get(mudanca.id);
    if (terminal === undefined || !ehTerminal(terminal)) {
      continue;
    }
    const dx = mudanca.position.x - terminal.position.x;
    const dy = mudanca.position.y - terminal.position.y;
    if (dx === 0 && dy === 0) {
      continue;
    }
    for (const itemId of terminal.data.ligados ?? []) {
      const item = porId.get(itemId);
      if (item === undefined || movidos.has(itemId) || terminaisPorItem.get(itemId) !== 1) {
        continue;
      }
      movidos.add(itemId);
      // Sem `dragging`: o item só acompanha, e não fica marcado como arrastado depois de soltar.
      extras.push({ type: "position", id: itemId, position: { x: item.position.x + dx, y: item.position.y + dy } });
    }
  }
  return extras.length === 0 ? mudancas : [...mudancas, ...extras];
}

/**
 * O que o pedido lê das lojas: a nota e o artefato como o servidor os confirmou, as linhas do buffer de um shell
 * (pelo id do shell; nulo com o xterm ainda fechado) e o endereço atual do navegador do agente (pelo id do
 * Orquestrador; nulo fora do app desktop ou antes da primeira página).
 */
export interface LeitoresDosItensLigados {
  lerNota: (notaId: string) => DadosDaNota | undefined;
  lerArtefato: (artefatoId: string) => ResumoDoArtefato | undefined;
  lerSaidaDoShell?: (shellId: string) => readonly string[] | null;
  lerEnderecoDoNavegador?: (orquestradorId: string) => string | null;
}

/**
 * A saída de um shell ligado como vai no pedido: as últimas `LINHAS_DO_SHELL_LIGADO` linhas (sem as em branco do
 * fim), cada uma com até `TAMANHO_MAXIMO_DA_LINHA_DO_SHELL` caracteres, e no máximo
 * `TAMANHO_MAXIMO_DA_NOTA_LIGADA` no total (cortando do começo: o fim é o que acabou de acontecer).
 */
export function saidaDoShellLigado(linhas: readonly string[]): string {
  let fim = linhas.length;
  while (fim > 0 && (linhas[fim - 1] ?? "").trim() === "") {
    fim--;
  }
  const texto = linhas
    .slice(Math.max(0, fim - LINHAS_DO_SHELL_LIGADO), fim)
    .map((linha) => (linha.length > TAMANHO_MAXIMO_DA_LINHA_DO_SHELL ? `${linha.slice(0, TAMANHO_MAXIMO_DA_LINHA_DO_SHELL - 1)}…` : linha))
    .join("\n");
  return texto.length <= TAMANHO_MAXIMO_DA_NOTA_LIGADA ? texto : texto.slice(texto.length - TAMANHO_MAXIMO_DA_NOTA_LIGADA);
}

/** A última parte do caminho da pasta (o título do shell no pedido). */
function nomeDaPasta(caminho: string): string {
  const partes = caminho.split(/[\\/]/).filter((parte) => parte !== "");
  return partes[partes.length - 1] ?? caminho;
}

/** Endereço http ou https dentro do limite do servidor. */
function enderecoQueVai(url: string | null | undefined): url is string {
  return typeof url === "string" && /^https?:\/\//i.test(url) && url.length <= TAMANHO_MAXIMO_DO_ENDERECO_LIGADO;
}

/** O texto da nota no pedido: até `TAMANHO_MAXIMO_DA_NOTA_LIGADA` caracteres, com o aviso do corte. */
export function textoDaNotaLigada(texto: string): string {
  if (texto.length <= TAMANHO_MAXIMO_DA_NOTA_LIGADA) {
    return texto;
  }
  const aviso = `\n[… nota cortada aqui: ela tem ${texto.length.toLocaleString(localeAtual())} caracteres]`;
  return texto.slice(0, TAMANHO_MAXIMO_DA_NOTA_LIGADA - aviso.length) + aviso;
}

/** O host do endereço (o título da prévia no pedido); sem um endereço válido, o próprio texto. */
function hostDoEndereco(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

/**
 * Os itens ligados ao terminal como vão no próximo pedido, na ordem em que
 * foram ligados: a nota com o texto (cortado), a prévia com o endereço (sem
 * endereço, fica de fora), o artefato com o arquivo na pasta de entrada (o
 * servidor troca pelo caminho no disco; o conteúdo não vai), o shell com a
 * pasta e as últimas linhas da saída e o navegador do agente com o endereço
 * atual (sem endereço http ou https, fica de fora). Itens que não estão no
 * canvas, ou ainda não chegaram do servidor, ficam de fora. Só os
 * `MAXIMO_DE_ITENS_LIGADOS` primeiros vão.
 */
export function itensLigadosParaEnvio(
  nos: readonly NoDoCanvas[],
  terminalId: string,
  { lerNota, lerArtefato, lerSaidaDoShell, lerEnderecoDoNavegador }: LeitoresDosItensLigados,
): ItemLigadoParaEnvio[] {
  const terminal = nos.find((no) => no.id === terminalId);
  if (terminal === undefined || !ehTerminal(terminal)) {
    return [];
  }
  const porId = new Map(nos.map((no) => [no.id, no]));
  const itens: ItemLigadoParaEnvio[] = [];
  for (const itemId of terminal.data.ligados ?? []) {
    const item = porId.get(itemId);
    if (item === undefined) {
      continue;
    }
    if (ehNota(item)) {
      const nota = lerNota(item.data.notaId);
      if (nota !== undefined) {
        itens.push({
          tipo: "nota",
          titulo: nota.titulo.slice(0, TAMANHO_MAXIMO_DO_TITULO_LIGADO),
          conteudo: textoDaNotaLigada(nota.texto),
        });
      }
    } else if (ehPrevia(item)) {
      const { url } = item.data;
      if (url !== "" && url.length <= TAMANHO_MAXIMO_DO_ENDERECO_LIGADO) {
        itens.push({ tipo: "previa", titulo: hostDoEndereco(url).slice(0, TAMANHO_MAXIMO_DO_TITULO_LIGADO), url });
      }
    } else if (ehArtefato(item)) {
      const artefato = lerArtefato(item.data.artefatoId);
      if (artefato !== undefined) {
        const pasta = artefato.origem.tipo === "chat" ? "chat" : `orquestradores/${artefato.origem.id ?? ""}`;
        itens.push({
          tipo: "artefato",
          titulo: artefato.titulo.slice(0, TAMANHO_MAXIMO_DO_TITULO_LIGADO),
          caminho: `${pasta}/${artefato.arquivo}`,
        });
      }
    } else if (ehShell(item)) {
      const { pasta, shellId } = item.data;
      itens.push({
        tipo: "shell",
        titulo: t("chatETelas.nos.terminalIn", { 0: nomeDaPasta(pasta) }).slice(0, TAMANHO_MAXIMO_DO_TITULO_LIGADO),
        caminho: pasta,
        conteudo: saidaDoShellLigado(lerSaidaDoShell?.(shellId) ?? []),
      });
    } else if (ehNavegador(item)) {
      const url = lerEnderecoDoNavegador?.(item.data.orquestradorId);
      if (enderecoQueVai(url)) {
        itens.push({ tipo: "navegador", titulo: hostDoEndereco(url).slice(0, TAMANHO_MAXIMO_DO_TITULO_LIGADO), url });
      }
    }
  }
  return itens.slice(0, MAXIMO_DE_ITENS_LIGADOS);
}

/** Quantas prévias abertas vão no pedido (`previasAbertas`): o servidor aceita até 10. */
export const MAXIMO_DE_PREVIAS_ABERTAS = 10;

/**
 * Os endereços das prévias abertas no canvas para este Orquestrador, como vão
 * em cada pedido: o servidor os coloca no prompt, e o agente sabe quais pode
 * pedir para fechar. Sem repetição, sem as vazias e só as que cabem no pedido.
 */
export function previasAbertasDoOrquestrador(nos: readonly NoDoCanvas[], orquestradorId: string): string[] {
  const enderecos = new Set<string>();
  for (const no of nos) {
    if (
      ehPrevia(no) &&
      no.data.orquestradorId === orquestradorId &&
      no.data.url !== "" &&
      no.data.url.length <= TAMANHO_MAXIMO_DO_ENDERECO_LIGADO
    ) {
      enderecos.add(no.data.url);
    }
  }
  return [...enderecos].slice(0, MAXIMO_DE_PREVIAS_ABERTAS);
}

/** Quando uma prévia que o agente abriu pode fechar sozinha. */
export type RegraDeFechamentoDePrevias = {
  /** As prévias com estes endereços fecham (o agente pediu, no bloco `previa-do-app`). */
  enderecos?: readonly string[];
  /**
   * Fim de turno (rede de segurança): fecham as abertas antes de `iniciadoEm`
   * (ms) cujo endereço não está em `citados`. As abertas durante o turno ficam
   * até o fim do próximo.
   */
  doTurno?: { iniciadoEm: number; citados: readonly string[] };
};

/**
 * Tira do canvas as prévias que o agente abriu, deste Orquestrador, que o
 * usuário não tocou e que a regra manda fechar. As do usuário nunca saem
 * daqui, e as do agente que ele tocou passam a ser dele. Devolve o mesmo
 * array quando nada fecha.
 */
export function fecharPreviasDoAgente(
  nos: NoDoCanvas[],
  orquestradorId: string,
  { enderecos = [], doTurno }: RegraDeFechamentoDePrevias,
): NoDoCanvas[] {
  const pedidos = new Set(enderecos);
  const citados = new Set(doTurno?.citados ?? []);
  const fecha = (no: NoDoCanvas): boolean => {
    if (
      !ehPrevia(no) ||
      no.data.orquestradorId !== orquestradorId ||
      no.data.abertaPeloAgente !== true ||
      no.data.tocadaPeloUsuario === true
    ) {
      return false;
    }
    if (pedidos.has(no.data.url)) {
      return true;
    }
    // Sem a hora de abertura (layout antigo), conta como aberta antes do turno.
    return doTurno !== undefined && (no.data.abertaEm ?? 0) < doTurno.iniciadoEm && !citados.has(no.data.url);
  };
  return nos.some(fecha) ? nos.filter((no) => !fecha(no)) : nos;
}

/**
 * Marca como tocadas pelo usuário as prévias que o agente abriu, com estes ids
 * de nó (as do usuário não precisam: elas já não fecham sozinhas). O mesmo
 * array quando nada muda.
 */
export function marcarPreviasTocadas(nos: NoDoCanvas[], idsDosNos: readonly string[]): NoDoCanvas[] {
  const alvo = (no: NoDoCanvas): no is NoPrevia =>
    ehPrevia(no) && no.data.abertaPeloAgente === true && no.data.tocadaPeloUsuario !== true && idsDosNos.includes(no.id);
  return nos.some(alvo) ? nos.map((no) => (alvo(no) ? { ...no, data: { ...no.data, tocadaPeloUsuario: true } } : no)) : nos;
}
