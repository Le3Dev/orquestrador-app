import { useSyncExternalStore } from "react";

import { type GeometriaDoChat, interpretarGeometriaDoChat } from "../geometriaDoChat";

/** De que lado do canvas fica o chat fixo. */
export type LadoDoChatFixo = "esquerda" | "direita";

/** O estilo dos controles das janelas do canvas: o do sistema, as bolinhas do Mac ou os botões do Windows. */
export type EstiloDosControlesDasJanelas = "automatico" | "mac" | "windows";

/** Preferências de exibição da tela, guardadas neste computador (localStorage). */
export type PreferenciasDaTela = {
  /**
   * O chat rápido vira uma coluna fixa ao lado do canvas (o lado vem de
   * `ladoDoChatFixo`), em vez de flutuar no pé dele. O nome ficou do tempo em
   * que só havia a esquerda: trocá-lo apagaria a escolha já guardada.
   */
  chatFixoNaEsquerda: boolean;
  /** O lado do chat fixo; preferências antigas, sem o campo, valem a esquerda. */
  ladoDoChatFixo: LadoDoChatFixo;
  /** Mostra o botão Arquivos nos terminais (o visualizador de código). */
  visualizadorDeCodigo: boolean;
  /** Largura (px) do chat fixo, ajustada pela alça da borda dele. */
  larguraDoChatFixo: number;
  /**
   * Os bixinhos dos Subagentes que terminam ficam no canvas até o "limpar" do
   * terminal. Desligada (o padrão), os concluídos e cancelados saem sozinhos.
   */
  manterBixinhosAteLimpar: boolean;
  /**
   * O minimapa do canto inferior direito aparece. Desligada (o padrão, e o
   * valor das preferências antigas, sem o campo), só o botão que o mostra fica.
   */
  minimapaVisivel: boolean;
  /**
   * Os controles (fechar, minimizar, ampliar) das janelas do canvas. "automatico"
   * (o padrão, e o valor das preferências antigas, sem o campo) segue o sistema;
   * "mac" põe as bolinhas à esquerda e "windows" os botões à direita. A barra de
   * título do app não entra: ela segue sempre o sistema.
   */
  controlesDasJanelas: EstiloDosControlesDasJanelas;
  /**
   * Onde o chat rápido fica (e o tamanho dele) no modo invisível, depois de movido e
   * redimensionado. Nulo (o padrão): centralizado no rodapé, como sempre.
   */
  chatNoModoInvisivel: GeometriaDoChat | null;
  /**
   * A opacidade do chat rápido flutuante (e do modo invisível), de 0,2 a 1 em passos de 0,1: o chat
   * inteiro, fundo e texto, e só ele. Padrão (e preferências antigas, sem o campo): 1.
   */
  opacidadeDoChat: number;
  /**
   * A altura máxima (px) da conversa do chat flutuante, ajustada pela alça do topo dela. Nulo (o padrão, e o
   * valor das preferências antigas): 36% da altura da janela, como sempre.
   */
  alturaDaConversaDoChat: number | null;
  /** O painel da transcrição (o que o áudio do computador diz, com "Responder agora") está aberto no chat. Padrão: fechado. */
  transcricaoAberta: boolean;
  /**
   * Toca um aviso curto e baixo quando o Claude faz uma pergunta e espera resposta.
   * Ligado (o padrão, e o valor das preferências antigas, sem o campo). Quem já
   * gravou `false` (até quando era o padrão) segue com o valor gravado.
   */
  somDaPergunta: boolean;
  /** Toca um acorde suave quando um pedido termina sem perguntas. Ligado (o padrão, e sem o campo). */
  somDoTermino: boolean;
  /** Toca dois tons descendo quando um pedido falha ou é interrompido. Ligado (o padrão, e sem o campo). */
  somDoErro: boolean;
  /**
   * Notificação do sistema quando um pedido termina, pergunta ou falha com o app em segundo
   * plano (só no app desktop). Ligada (o padrão, e sem o campo).
   */
  notificacaoNoComputador: boolean;
  /**
   * O tema do app: "automatico" segue o sistema; "escuro" (o padrão, e o valor das preferências
   * antigas, sem o campo) e "claro" fixam um. O modo invisível é sempre escuro.
   */
  tema: PreferenciaDeTema;
};

/** As escolhas de tema do app. */
export type PreferenciaDeTema = "automatico" | "escuro" | "claro";

export const CHAVE_DAS_PREFERENCIAS_DA_TELA = "orquestrador.preferenciasDaTela";

/** A largura do chat fixo: padrão, mínima e máxima (px). */
export const LARGURA_DO_CHAT_FIXO = { padrao: 360, minima: 280, maxima: 640 } as const;

const PADRAO: PreferenciasDaTela = {
  chatFixoNaEsquerda: false,
  ladoDoChatFixo: "esquerda",
  visualizadorDeCodigo: false,
  larguraDoChatFixo: LARGURA_DO_CHAT_FIXO.padrao,
  manterBixinhosAteLimpar: false,
  minimapaVisivel: false,
  controlesDasJanelas: "automatico",
  chatNoModoInvisivel: null,
  opacidadeDoChat: 1,
  alturaDaConversaDoChat: null,
  transcricaoAberta: false,
  somDaPergunta: true,
  somDoTermino: true,
  somDoErro: true,
  notificacaoNoComputador: true,
  tema: "escuro",
};

/** A opacidade do chat: mínima, máxima, passo e padrão. */
export const OPACIDADE_DO_CHAT = { minima: 0.2, maxima: 1, passo: 0.1, padrao: 1 } as const;

/** Uma opacidade entre 0,2 e 1, num múltiplo de 0,1; número inválido (NaN, infinito) vale o padrão. */
export function limitarOpacidadeDoChat(opacidade: number): number {
  if (!Number.isFinite(opacidade)) {
    return OPACIDADE_DO_CHAT.padrao;
  }
  const passos = Math.round(opacidade / OPACIDADE_DO_CHAT.passo);
  const arredondada = Math.round(passos * OPACIDADE_DO_CHAT.passo * 10) / 10;
  return Math.min(OPACIDADE_DO_CHAT.maxima, Math.max(OPACIDADE_DO_CHAT.minima, arredondada));
}

/** A altura da conversa do chat flutuante: a mínima e a máxima (px). */
export const ALTURA_DA_CONVERSA_DO_CHAT = { minima: 120, maxima: 1200 } as const;

/** Uma altura inteira entre a mínima e a máxima; número inválido (NaN, infinito) vale o padrão (nulo). */
export function limitarAlturaDaConversaDoChat(altura: number | null): number | null {
  if (altura === null || !Number.isFinite(altura)) {
    return null;
  }
  return Math.min(ALTURA_DA_CONVERSA_DO_CHAT.maxima, Math.max(ALTURA_DA_CONVERSA_DO_CHAT.minima, Math.round(altura)));
}

/** Uma largura inteira entre a mínima e a máxima; número inválido (NaN, infinito) vale o padrão. */
export function limitarLarguraDoChatFixo(largura: number): number {
  if (!Number.isFinite(largura)) {
    return LARGURA_DO_CHAT_FIXO.padrao;
  }
  return Math.min(LARGURA_DO_CHAT_FIXO.maxima, Math.max(LARGURA_DO_CHAT_FIXO.minima, Math.round(largura)));
}

/** Quem usa o hook nesta aba: avisados a cada mudança (o evento `storage` só chega às outras abas). */
const ouvintes = new Set<() => void>();

/**
 * A última leitura, pelo texto guardado: o mesmo objeto enquanto o texto não
 * muda (o `useSyncExternalStore` exige um retrato estável). Sem localStorage
 * gravável, o valor mudado fica só aqui, na memória desta aba.
 */
let ultimaLeitura: { bruto: string | null; valor: PreferenciasDaTela } | null = null;

/** O texto guardado; sem localStorage (bloqueado), nulo. */
function lerBruto(): string | null {
  try {
    return localStorage.getItem(CHAVE_DAS_PREFERENCIAS_DA_TELA);
  } catch {
    return null;
  }
}

/** Tolerante: JSON inválido, outro formato ou campo de outro tipo valem o padrão. */
function interpretar(bruto: string | null): PreferenciasDaTela {
  if (bruto === null) {
    return PADRAO;
  }
  let lido: unknown;
  try {
    lido = JSON.parse(bruto);
  } catch {
    return PADRAO;
  }
  if (typeof lido !== "object" || lido === null || Array.isArray(lido)) {
    return PADRAO;
  }
  const registro = lido as Record<string, unknown>;
  const booleano = (
    campo:
      | "chatFixoNaEsquerda"
      | "visualizadorDeCodigo"
      | "manterBixinhosAteLimpar"
      | "minimapaVisivel"
      | "transcricaoAberta"
      | "somDaPergunta"
      | "somDoTermino"
      | "somDoErro"
      | "notificacaoNoComputador",
  ): boolean =>
    typeof registro[campo] === "boolean" ? (registro[campo] as boolean) : PADRAO[campo];
  const largura = registro.larguraDoChatFixo;
  return {
    chatFixoNaEsquerda: booleano("chatFixoNaEsquerda"),
    // Só "direita" muda o lado: ausente (preferência antiga) ou outro valor vale a esquerda.
    ladoDoChatFixo: registro.ladoDoChatFixo === "direita" ? "direita" : PADRAO.ladoDoChatFixo,
    visualizadorDeCodigo: booleano("visualizadorDeCodigo"),
    // Número fora do intervalo é limitado a ele; outro tipo vale o padrão.
    larguraDoChatFixo: typeof largura === "number" ? limitarLarguraDoChatFixo(largura) : PADRAO.larguraDoChatFixo,
    manterBixinhosAteLimpar: booleano("manterBixinhosAteLimpar"),
    minimapaVisivel: booleano("minimapaVisivel"),
    // Só "mac" e "windows" mudam o estilo: ausente ou outro valor segue o sistema.
    controlesDasJanelas:
      registro.controlesDasJanelas === "mac" || registro.controlesDasJanelas === "windows"
        ? registro.controlesDasJanelas
        : PADRAO.controlesDasJanelas,
    // Geometria inválida (campo ausente, outro tipo, número quebrado) vale o padrão.
    chatNoModoInvisivel: interpretarGeometriaDoChat(registro.chatNoModoInvisivel),
    // Fora do intervalo é limitada a ele; outro tipo vale o padrão.
    opacidadeDoChat:
      typeof registro.opacidadeDoChat === "number"
        ? limitarOpacidadeDoChat(registro.opacidadeDoChat)
        : PADRAO.opacidadeDoChat,
    transcricaoAberta: booleano("transcricaoAberta"),
    somDaPergunta: booleano("somDaPergunta"),
    somDoTermino: booleano("somDoTermino"),
    somDoErro: booleano("somDoErro"),
    notificacaoNoComputador: booleano("notificacaoNoComputador"),
    // Só os 3 valores valem; ausente ou outro valor vale o padrão (escuro).
    tema:
      registro.tema === "automatico" || registro.tema === "claro" || registro.tema === "escuro"
        ? registro.tema
        : PADRAO.tema,
    alturaDaConversaDoChat:
      typeof registro.alturaDaConversaDoChat === "number"
        ? limitarAlturaDaConversaDoChat(registro.alturaDaConversaDoChat)
        : PADRAO.alturaDaConversaDoChat,
  };
}

/**
 * Marcador da migração que liga o som da pergunta uma única vez: o app gravava todas as
 * preferências juntas, então quase todo registro antigo tem `somDaPergunta: false` sem que a
 * pessoa tenha escolhido. Guardado numa chave à parte, para não entrar no registro das preferências.
 */
const CHAVE_DA_MIGRACAO_DO_SOM_DA_PERGUNTA = "orquestrador.preferenciasDaTela.somDaPerguntaLigadoUmaVez";

/**
 * Sem o marcador, liga o som da pergunta no registro guardado e grava o marcador; com ele, não
 * mexe em nada (quem desligar depois continua desligado). Devolve o texto guardado já migrado.
 */
function migrarSomDaPergunta(bruto: string | null): string | null {
  try {
    if (localStorage.getItem(CHAVE_DA_MIGRACAO_DO_SOM_DA_PERGUNTA) !== null) {
      return bruto;
    }
    let migrado = bruto;
    if (bruto !== null) {
      let lido: unknown = null;
      try {
        lido = JSON.parse(bruto);
      } catch {
        // JSON inválido: nada a migrar (vale o padrão, ligado); o marcador entra do mesmo jeito.
      }
      if (typeof lido === "object" && lido !== null && !Array.isArray(lido) && (lido as Record<string, unknown>).somDaPergunta === false) {
        migrado = JSON.stringify({ ...lido, somDaPergunta: true });
        localStorage.setItem(CHAVE_DAS_PREFERENCIAS_DA_TELA, migrado);
      }
    }
    localStorage.setItem(CHAVE_DA_MIGRACAO_DO_SOM_DA_PERGUNTA, "1");
    return migrado;
  } catch {
    // JSON inválido ou localStorage bloqueado: segue sem migrar (o padrão já é ligado).
    return bruto;
  }
}

export function lerPreferencias(): PreferenciasDaTela {
  let bruto = lerBruto();
  if (ultimaLeitura !== null && ultimaLeitura.bruto === bruto) {
    return ultimaLeitura.valor;
  }
  bruto = migrarSomDaPergunta(bruto);
  const valor = interpretar(bruto);
  ultimaLeitura = { bruto, valor };
  return valor;
}

function avisar(): void {
  for (const ouvinte of ouvintes) {
    ouvinte();
  }
}

/** Outra aba gravou (ou limpou tudo): relê. */
function aoMudarEmOutraAba(evento: StorageEvent): void {
  if (evento.key === null || evento.key === CHAVE_DAS_PREFERENCIAS_DA_TELA) {
    avisar();
  }
}

export function assinar(ouvinte: () => void): () => void {
  if (ouvintes.size === 0) {
    window.addEventListener("storage", aoMudarEmOutraAba);
  }
  ouvintes.add(ouvinte);
  return () => {
    ouvintes.delete(ouvinte);
    if (ouvintes.size === 0) {
      window.removeEventListener("storage", aoMudarEmOutraAba);
    }
  };
}

function mesmaGeometria(a: GeometriaDoChat | null, b: GeometriaDoChat | null): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  return a.x === b.x && a.y === b.y && a.largura === b.largura && a.altura === b.altura;
}

function mudar(parcial: Partial<PreferenciasDaTela>): void {
  const atuais = lerPreferencias();
  const novas: PreferenciasDaTela = { ...atuais, ...parcial };
  novas.larguraDoChatFixo = limitarLarguraDoChatFixo(novas.larguraDoChatFixo);
  novas.opacidadeDoChat = limitarOpacidadeDoChat(novas.opacidadeDoChat);
  novas.alturaDaConversaDoChat = limitarAlturaDaConversaDoChat(novas.alturaDaConversaDoChat);
  if (
    novas.chatFixoNaEsquerda === atuais.chatFixoNaEsquerda &&
    novas.ladoDoChatFixo === atuais.ladoDoChatFixo &&
    novas.visualizadorDeCodigo === atuais.visualizadorDeCodigo &&
    novas.larguraDoChatFixo === atuais.larguraDoChatFixo &&
    novas.manterBixinhosAteLimpar === atuais.manterBixinhosAteLimpar &&
    novas.minimapaVisivel === atuais.minimapaVisivel &&
    novas.controlesDasJanelas === atuais.controlesDasJanelas &&
    mesmaGeometria(novas.chatNoModoInvisivel, atuais.chatNoModoInvisivel) &&
    novas.opacidadeDoChat === atuais.opacidadeDoChat &&
    novas.alturaDaConversaDoChat === atuais.alturaDaConversaDoChat &&
    novas.transcricaoAberta === atuais.transcricaoAberta &&
    novas.somDaPergunta === atuais.somDaPergunta &&
    novas.somDoTermino === atuais.somDoTermino &&
    novas.somDoErro === atuais.somDoErro &&
    novas.notificacaoNoComputador === atuais.notificacaoNoComputador &&
    novas.tema === atuais.tema
  ) {
    return;
  }
  const bruto = JSON.stringify(novas);
  try {
    localStorage.setItem(CHAVE_DAS_PREFERENCIAS_DA_TELA, bruto);
    ultimaLeitura = { bruto, valor: novas };
  } catch {
    // Sem gravar: vale nesta aba até recarregar.
    ultimaLeitura = { bruto: lerBruto(), valor: novas };
  }
  avisar();
}

/**
 * As preferências da tela (chat fixo, o lado e a largura dele, visualizador de
 * código, manter os bixinhos até limpar, o minimapa visível, o estilo dos
 * controles das janelas, a posição do chat no modo invisível, a opacidade do chat, a altura da conversa do chat, o painel da transcrição aberto, os sons do fim do pedido):
 * mudar num lugar reflete em todos os componentes que usam o hook e nas
 * outras abas abertas.
 */
export function usePreferenciasDaTela(): {
  preferencias: PreferenciasDaTela;
  mudarPreferencias: (parcial: Partial<PreferenciasDaTela>) => void;
} {
  const preferencias = useSyncExternalStore(assinar, lerPreferencias, () => PADRAO);
  // Função do módulo: a mesma em todo render (estável como um setState).
  return { preferencias, mudarPreferencias: mudar };
}
