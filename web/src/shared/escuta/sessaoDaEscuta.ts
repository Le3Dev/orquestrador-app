import { api, ErroDaApi } from "../api/cliente";
import type { ClassificacaoDaEscuta, PedidoDeClassificacaoDaEscuta } from "../api/tipos";
import {
  type DescricaoDoMotor,
  type MotorDeTranscricao,
  motorDeTranscricao,
  type ProgressoDoDownload,
  type ResultadoDaTranscricao,
  TranscricaoDescartada,
} from "../ditado/motor";
import { BufferDaFala } from "./BufferDaFala";
import { type CapturaDoAudio, iniciarCapturaDoAudio, type OuvintesDaCaptura } from "./capturaDoAudio";
import { ConfirmadorDeTranscricao, fimDoUltimoSegmentoConfirmado } from "./ConfirmadorDeTranscricao";
import { ControleDeDisparos } from "./ControleDeDisparos";
import { CortadorDeFala, type EventoDeFala, SILENCIO_PARA_FIM_MS } from "./CortadorDeFala";
import { DetectorDePergunta } from "./DetectorDePergunta";
import { marcarEtapaDaEscuta } from "./diagnosticoDaEscuta";
import {
  DURACAO_DA_JANELA_DO_VAD_MS,
  type DetectorDeVoz,
  type JanelasAnalisadas,
  TAXA_DE_AMOSTRAGEM,
} from "./DetectorDeVoz";
import { DetectorDeVozSilero } from "./DetectorDeVozSilero";
import { DURACAO_DO_CONTEXTO_MS, JanelaDeTranscricao } from "./JanelaDeTranscricao";
import {
  type FalaDaLegenda,
  type FraseDaLegenda,
  LegendaDaEscuta,
  type MudancaNaLegenda,
  PAUSA_DO_ENUNCIADO_MS,
} from "./LegendaDaEscuta";
import { mensagemDaEscuta } from "./mensagemDaEscuta";
import { PerguntaDetectada } from "./PerguntaDetectada";
import {
  type AparenciaDaEscuta,
  aparenciaValida,
  type ArmazenamentoDasPreferencias,
  type IdiomaDaEscuta,
  type PreferenciasDaEscuta,
  preferenciasNoNavegador,
  type PrioridadeDoMotor,
} from "./preferenciasDaEscuta";
import { TrechoTranscrito } from "./TrechoTranscrito";
import type { OpcoesDaEscuta, SituacaoDaEscuta, TrechoNaTela } from "./useEscuta";

export type { FraseDaLegenda } from "./LegendaDaEscuta";

/** Quantas linhas da transcrição a tela mostra. */
export const LINHAS_NA_TELA = 6;

/** Quantos trechos finais a sessão guarda para a conversa; passando disto, os mais antigos saem. */
export const MAXIMO_DE_TRECHOS_NA_TELA = 200;

/**
 * Durante a fala, uma passada parcial (descartável) sai quando há ao menos
 * isto de áudio novo desde a anterior e nenhuma passada está em andamento:
 * a cadência se adapta à velocidade do motor. Era 1.000 ms; 700 ms faz o texto
 * provisório aparecer mais cedo, e como a passada só entra com o motor livre
 * (`passadasEmVoo === 0`) um motor lento apenas fica no ritmo dele, sem fila.
 */
export const AUDIO_NOVO_PARA_PASSADA_MS = 500;

/**
 * Passada parcial descartada (o motor estava ocupado, ex.: com o ditado): em
 * vez de esperar outro `AUDIO_NOVO_PARA_PASSADA_MS` de áudio, tenta de novo
 * com só isto de áudio novo. Sem isso, cada descarte atrasava o texto
 * provisório em quase um segundo.
 */
export const REPETIR_PASSADA_DESCARTADA_MS = 200;

/**
 * Ao sair do modo invisível, a captura espera isto antes de ser desligada (o
 * áudio que chega nesse meio-tempo é ignorado). Cobre a remontagem do chat
 * rápido, em que o modo aparece desligado por um instante até a consulta ao
 * processo principal responder: sem a espera, a captura cairia e precisaria
 * de um novo clique para voltar.
 */
export const ESPERA_PARA_DESLIGAR_MS = 1_000;

/**
 * Depois de um 409 (o servidor diz que o chat está ocupado, mas a tela ainda o
 * via livre), a pendente espera o chat ficar livre; se a tela não perceber a
 * mudança, tenta de novo após este tempo.
 */
export const ESPERA_APOS_CONFLITO_MS = 5_000;

/**
 * O silêncio que o cortador conta, em janelas inteiras do VAD, antes de
 * encerrar a fala (512 ms), mais duas janelas de folga (a passada vai até a
 * última janela inteira analisada; nenhuma palavra cabe em 64 ms): uma passada
 * que vai até o fim da fala menos isto cobriu toda a voz dela.
 */
const SILENCIO_QUE_ENCERRA_A_FALA_MS =
  (Math.ceil(SILENCIO_PARA_FIM_MS / DURACAO_DA_JANELA_DO_VAD_MS) + 2) * DURACAO_DA_JANELA_DO_VAD_MS;

/** Um retrato da escuta para a tela. Imutável: cada mudança gera um novo. */
export interface EstadoDaEscuta {
  readonly situacao: SituacaoDaEscuta;
  readonly progressoDoDownload: number | null;
  readonly linhas: readonly string[];
  /** O enunciado em andamento: o confirmado dele mais o parcial; null quando não há fala em andamento. */
  readonly linhaProvisoria: string | null;
  /** As falas confirmadas. */
  readonly trechos: readonly TrechoNaTela[];
  readonly automatico: boolean;
  readonly erro: string | null;
  readonly ultimaPergunta: string | null;
  /**
   * A legenda em enunciados: cada item de `frases` é um enunciado inteiro (uma
   * fala completa entre pausas de `PAUSA_DO_ENUNCIADO_MS`, até
   * `DURACAO_MAXIMA_DO_ENUNCIADO_MS`), não mais uma fatia de 5 s da fala. O
   * nome `frases` ficou para não mexer na tela.
   */
  readonly legenda: {
    /** Enunciados já fechados (uma fala completa entre pausas cada), da mais antiga à mais nova, no máximo 200. */
    readonly frases: readonly FraseDaLegenda[];
    /** O enunciado aberto: id estável (o mesmo que ele terá ao fechar), o confirmado, a cauda parcial e o início; null sem fala em andamento. */
    readonly emAndamento: { readonly id: string; readonly confirmado: string; readonly parcial: string; readonly inicioMs: number } | null;
  };
  readonly motor: { readonly dispositivo: "webgpu" | "dml" | "cpu" | "wasm"; readonly modelo: string; readonly precisao: string; readonly nativo: boolean } | null;
  readonly download: { readonly progresso: number; readonly totalMb: number | null } | null;
  readonly ultimaPerguntaEnviada: { readonly pergunta: string; readonly enviadaEmMs: number } | null;
  readonly preferenciasDaTela: { readonly idioma: "portuguese" | "automatico"; readonly prioridadeDoMotor: "velocidade" | "precisao"; readonly aparencia: { readonly tamanhoDaFonte: number; readonly opacidade: number; readonly compacto: boolean } };
}

/** O que a sessão usa de fora; os testes trocam por falsos. */
export interface DependenciasDaSessao {
  iniciarCaptura(ouvintes: OuvintesDaCaptura): Promise<CapturaDoAudio>;
  /** O VAD (Silero), que dá a probabilidade de voz de cada janela do áudio. */
  detectorDeVoz: DetectorDeVoz;
  motor: MotorDeTranscricao;
  classificar(pedido: PedidoDeClassificacaoDaEscuta, sinal?: AbortSignal): Promise<ClassificacaoDaEscuta>;
  /** Relógio em ms (o mesmo para os trechos e para o controle de disparos). */
  agora(): number;
  /** Agenda `acao` daqui a `ms`; devolve o cancelamento. */
  agendar(acao: () => void, ms: number): () => void;
  preferencias: ArmazenamentoDasPreferencias;
  /** Pede ao servidor que deixe o motor do chat pronto (idempotente). 409 e falhas não são graves. */
  prepararResposta(): Promise<void>;
  /** Diz ao servidor que a escuta não precisa mais do motor pronto (idempotente). */
  liberarResposta(): Promise<void>;
}

/**
 * Mínimo entre o fim de um `prepararResposta` e o começo do próximo: evita
 * rajada quando o chat fica livre várias vezes seguidas.
 */
export const INTERVALO_MINIMO_ENTRE_PREPAROS_MS = 2_000;

function dependenciasPadrao(): DependenciasDaSessao {
  return {
    prepararResposta: () => api.prepararRespostaDaEscuta(),
    liberarResposta: () => api.liberarRespostaDaEscuta(),
    iniciarCaptura: (ouvintes) => iniciarCapturaDoAudio(ouvintes),
    detectorDeVoz: new DetectorDeVozSilero(),
    motor: motorDeTranscricao,
    classificar: (pedido, sinal) => api.classificarNaEscuta(pedido, sinal),
    agora: () => Date.now(),
    agendar: (acao, ms) => {
      const id = setTimeout(acao, ms);
      return () => clearTimeout(id);
    },
    preferencias: preferenciasNoNavegador,
  };
}

/** Em que pé está a captura (o modo invisível e a disponibilidade vêm das opções). */
type Fase = "parada" | "aguardando-aviso" | "iniciando" | "escutando" | "pausada" | "erro";

/** Um enunciado que pode ser pedido, esperando a vez de ir ao servidor. */
interface Candidata {
  readonly trecho: string;
  /** A transcrição dos 60 s antes do enunciado (o servidor a usa para dar sentido a ele). */
  readonly contexto: string;
  /** O enunciado da legenda (aberto ou fechado), para marcá-lo se for pergunta. */
  readonly idDaFrase: string;
}

/**
 * A fala que o cortador anunciou e ainda não fechou. Os tempos são no relógio
 * do cortador (ms de áudio desde o começo da captura).
 */
interface FalaEmAndamento {
  /** Sobe a cada fala: resultados de uma fala que já fechou são ignorados. */
  readonly epoca: number;
  readonly inicioMs: number;
  /** O áudio da fala que ainda vai para o motor (o começo confirmado é aparado). */
  readonly buffer: BufferDaFala;
  confirmador: ConfirmadorDeTranscricao;
  /** O idioma que a primeira passada detectou (com o idioma automático); null antes dela. */
  idioma: string | null;
  /** Até onde ia o áudio da última passada pedida. */
  fimDaUltimaPassadaMs: number;
  /** O fim do áudio da fala no evento "fim" do cortador; null enquanto ela não terminou. */
  fimMs: number | null;
}

const LEGENDA_VAZIA: EstadoDaEscuta["legenda"] = Object.freeze({ frases: Object.freeze([]), emAndamento: null });

const msParaAmostras = (ms: number): number => Math.max(0, Math.round((ms * TAXA_DE_AMOSTRAGEM) / 1000));

const limparTexto = (texto: string): string => texto.replace(/\s+/g, " ").trim();

function mensagemDe(erro: unknown): string {
  return erro instanceof Error ? erro.message : String(erro);
}

function mensagemDoErroDeTranscricao(erro: unknown, prefixo = "A transcrição da escuta falhou"): string {
  const mensagem = mensagemDe(erro);
  if (/fetch|network|Failed to load|download/i.test(mensagem)) {
    return "Não foi possível baixar o modelo de voz da escuta. Confira a internet; a escuta tenta de novo na próxima fala.";
  }
  return `${prefixo}: ${mensagem}`;
}

/** O download como a tela mostra: null quando acabou (100%) ou não há. */
function downloadNaTela(progresso: ProgressoDoDownload | null): EstadoDaEscuta["download"] {
  if (progresso === null || !(progresso.progresso < 100)) return null;
  return Object.freeze({ progresso: Math.max(0, progresso.progresso), totalMb: progresso.totalMb });
}

function preferenciasDaTelaDe(preferencias: PreferenciasDaEscuta): EstadoDaEscuta["preferenciasDaTela"] {
  return Object.freeze({
    idioma: preferencias.idioma,
    prioridadeDoMotor: preferencias.prioridadeDoMotor,
    aparencia: preferencias.aparencia,
  });
}

/**
 * O mesmo controle sem a pendente (e, se pedido, sem uma pergunta registrada
 * como enviada). O `ControleDeDisparos` não oferece isso; aqui ele é refeito
 * só pela API pública, reavaliando as recentes na ordem e no instante em que
 * foram enviadas. Como duas recentes sempre distam ao menos o intervalo
 * mínimo, todas voltam como envios, e o último envio fica o mesmo.
 */
export function controleSemPendente(
  controle: ControleDeDisparos,
  excluir?: { readonly normalizada: string; readonly enviadaEmMs: number },
): ControleDeDisparos {
  let refeito = ControleDeDisparos.inicial();
  for (const recente of controle.recentes) {
    if (excluir !== undefined && recente.normalizada === excluir.normalizada && recente.enviadaEmMs === excluir.enviadaEmMs) {
      continue;
    }
    try {
      const pergunta = PerguntaDetectada.criar({ pergunta: recente.normalizada, contexto: "", detectadaEmMs: recente.enviadaEmMs });
      refeito = refeito.avaliar(pergunta, recente.enviadaEmMs, true).controle;
    } catch {
      // Uma recente que não vira pergunta (vazia) não serve para achar repetidas: fica de fora.
    }
  }
  return refeito;
}

/**
 * A escuta do áudio do computador em tempo real: captura (pedaços de 100 ms)
 * → VAD Silero → cortador de fala → buffer da fala → motor de transcrição
 * (passadas parciais a cada ~1 s de áudio novo e uma final no fim da fala) →
 * confirmador por concordância → legenda em enunciados (as falas curtas
 * seguidas, até a pausa de `PAUSA_DO_ENUNCIADO_MS` ou a duração máxima, e o
 * enunciado em andamento), janela de transcrição e trechos da conversa → (com
 * o automático) detector de pergunta no texto inteiro do enunciado, quando ele
 * fecha (ou antes, quando o confirmado passa a terminar em "?") → atalho do
 * sinal forte ou classificação no servidor → controle de disparos → chat rápido.
 *
 * Vive fora do React (há uma instância do módulo, `sessaoDaEscuta`), para
 * sobreviver à remontagem do chat rápido; a tela a observa por `assinar` e
 * `instantaneo` (compatíveis com `useSyncExternalStore`) e lhe passa as opções
 * mais recentes por `atualizarOpcoes`. Nenhum áudio vai para o disco; da
 * transcrição, ficam na memória a janela dos últimos 2 min, os últimos 200
 * enunciados da legenda e os trechos da conversa.
 */
export class SessaoDaEscuta {
  private readonly dependencias: DependenciasDaSessao;
  private readonly ouvintes = new Set<() => void>();
  private estado: EstadoDaEscuta;

  private opcoes: OpcoesDaEscuta | null = null;
  private fase: Fase = "parada";
  private preferencias: PreferenciasDaEscuta;
  private preferenciasDaTela: EstadoDaEscuta["preferenciasDaTela"];
  private erro: string | null = null;
  private ultimaPergunta: string | null = null;
  private ultimaPerguntaEnviada: EstadoDaEscuta["ultimaPerguntaEnviada"] = null;
  private motor: DescricaoDoMotor | null = null;
  private download: EstadoDaEscuta["download"] = null;
  /** Sobe a cada `preparar`: a resposta de um preparo antigo não sobrescreve a do mais novo. */
  private preparo = 0;

  private janela = JanelaDeTranscricao.vazia();
  private linhas: readonly string[] = Object.freeze([]);
  private trechosNaTela: readonly TrechoNaTela[] = Object.freeze([]);
  private proximoIdDoTrecho = 1;
  private legenda = LegendaDaEscuta.vazia();
  private legendaNaTela: EstadoDaEscuta["legenda"] = LEGENDA_VAZIA;
  private controle = ControleDeDisparos.inicial();

  private readonly cortador = new CortadorDeFala();
  private fala: FalaEmAndamento | null = null;
  private proximaEpoca = 1;
  /** Passadas da geração atual ainda no motor; a parcial só sai com zero. */
  private passadasEmVoo = 0;
  /** As passadas finais terminam na ordem das falas: cada uma espera a anterior. */
  private ultimaFinal: Promise<void> = Promise.resolve();
  /**
   * Fala cortada por duração máxima: a seguinte começa no mesmo ms, mas o
   * áudio até aqui (relógio do cortador) já foi confirmado na anterior.
   */
  private continuacaoMs: number | null = null;

  /** Cancela o temporizador da pausa que fecha o enunciado; null sem temporizador. */
  private cancelarPausaDoEnunciado: (() => void) | null = null;
  /** A época da última fala que terminou (evento "fim"). */
  private ultimaFalaEncerrada = 0;
  /** A época da última fala cuja passada final já chegou (ou falhou). */
  private ultimaFalaConcluida = 0;
  /** A pausa venceu antes da passada final desta fala: o enunciado fecha assim que ela chegar. */
  private fecharEnunciadoAposFala: number | null = null;
  /** O enunciado aberto já avaliado como pergunta, e com qual texto (para não avaliar o mesmo de novo). */
  private avaliacaoDoEnunciado: { readonly id: string; readonly texto: string } | null = null;
  /**
   * As perguntas com sinal forte vistas no texto provisório (confirmado +
   * parcial) do enunciado na última passada (`vistas`, frases normalizadas): na
   * passada seguinte, a mesma frase confirma que ela é estável e ela sai, sem
   * esperar o confirmador nem a pausa. `avaliadas`: as que já saíram.
   */
  private provisorio: {
    readonly idDaFrase: string;
    readonly vistas: readonly string[];
    readonly avaliadas: readonly string[];
  } | null = null;

  /** Muda a cada parada: respostas atrasadas de uma captura anterior são ignoradas. */
  private geracao = 0;
  private captura: CapturaDoAudio | null = null;
  /** Momento (no relógio) em que a captura atual começou; os tempos do cortador contam a partir dele. */
  private inicioDaCapturaMs = 0;
  private classificacao: AbortController | null = null;
  /** O enunciado da classificação em andamento (null sem nenhuma). */
  private idDaClassificacao: string | null = null;
  private candidataEsperando: Candidata | null = null;
  private cancelarTimerDaPendente: (() => void) | null = null;
  private cancelarDesligamento: (() => void) | null = null;
  /** O servidor respondeu 409: o chat conta como ocupado até a tela ver a mudança (ou até a espera vencer). */
  private ocupadoPorConflito = false;
  /** O motor do chat foi pedido pronto e ainda não foi liberado. */
  private respostaPedida = false;
  private preparandoResposta = false;
  private fimDoUltimoPreparoMs = Number.NEGATIVE_INFINITY;
  private cancelarNovoPreparo: (() => void) | null = null;

  constructor(dependencias: Partial<DependenciasDaSessao> = {}) {
    this.dependencias = { ...dependenciasPadrao(), ...dependencias };
    this.preferencias = this.dependencias.preferencias.ler();
    this.preferenciasDaTela = preferenciasDaTelaDe(this.preferencias);
    try {
      this.motor = this.dependencias.motor.motorAtual("escuta");
      this.dependencias.motor.aoMudarMotor((origem, motor) => {
        if (origem !== "escuta") return;
        this.motor = motor;
        this.emitir();
      });
      this.dependencias.motor.aoBaixar((origem, progresso) => {
        if (origem !== "escuta") return;
        this.download = downloadNaTela(progresso);
        this.emitir();
      });
    } catch {
      // Sem os avisos do motor, a tela só não mostra qual motor está em uso nem o download.
    }
    this.estado = this.montarEstado();
  }

  // ---- Para o useSyncExternalStore ----

  readonly assinar = (ouvinte: () => void): (() => void) => {
    this.ouvintes.add(ouvinte);
    return () => {
      this.ouvintes.delete(ouvinte);
    };
  };

  readonly instantaneo = (): EstadoDaEscuta => this.estado;

  // ---- O que a tela informa ----

  /** Recebe o estado mais recente da tela; entra, sai, ou retoma a pendente conforme a mudança. */
  readonly atualizarOpcoes = (novas: OpcoesDaEscuta): void => {
    const anteriores = this.opcoes;
    this.opcoes = novas;
    const estavaAtivo = anteriores !== null && modoAtivo(anteriores);
    const estaAtivo = modoAtivo(novas);
    if (estaAtivo && !estavaAtivo) this.aoEntrarNoModo();
    else if (!estaAtivo && estavaAtivo) this.aoSairDoModo();

    // A tela viu o chat ocupado: a trava do 409 já não é necessária, basta esperar ele ficar livre.
    if (anteriores?.chatLivre === true && !novas.chatLivre) this.ocupadoPorConflito = false;
    if (novas.chatLivre && anteriores?.chatLivre !== true) {
      this.tentarPendente();
      // O servidor descarta o motor pronto quando a pergunta foi digitada, ao trocar preferências e no /clear.
      this.manterRespostaPronta();
    }
    this.emitir();
  };

  // ---- Ações da tela ----

  readonly alternarAutomatico = (): void => {
    // Atua na preferência do contexto atual: modo invisível ou escuta manual.
    const automatico = !this.automaticoAtual();
    this.guardarPreferencias(
      this.contextoInvisivel()
        ? { ...this.preferencias, automatico }
        : { ...this.preferencias, automaticoManual: automatico },
    );
    if (!automatico) {
      // Desligado, nada é classificado nem enviado: o que estava a caminho para aqui.
      this.cancelarClassificacao();
      this.cancelarTimer();
      this.controle = controleSemPendente(this.controle);
    }
    this.emitir();
  };

  /** Português fixo ou idioma detectado a cada fala; vale a partir da próxima passada. */
  readonly mudarIdioma = (idioma: IdiomaDaEscuta): void => {
    if (idioma === this.preferencias.idioma) return;
    this.guardarPreferencias({ ...this.preferencias, idioma });
    this.emitir();
  };

  /** Velocidade ou precisão; escutando, o motor é preparado de novo com a nova prioridade. */
  readonly mudarPrioridadeDoMotor = (prioridadeDoMotor: PrioridadeDoMotor): void => {
    if (prioridadeDoMotor === this.preferencias.prioridadeDoMotor) return;
    this.guardarPreferencias({ ...this.preferencias, prioridadeDoMotor });
    if (this.fase === "escutando" || this.fase === "iniciando") this.prepararMotor();
    this.emitir();
  };

  /** Muda parte da aparência da legenda; valores fora dos limites vão para a borda. */
  readonly mudarAparencia = (aparencia: Partial<AparenciaDaEscuta>): void => {
    const nova = aparenciaValida({ ...this.preferencias.aparencia, ...aparencia });
    const atual = this.preferencias.aparencia;
    if (nova.tamanhoDaFonte === atual.tamanhoDaFonte && nova.opacidade === atual.opacidade && nova.compacto === atual.compacto) {
      return;
    }
    this.guardarPreferencias({ ...this.preferencias, aparencia: nova });
    this.emitir();
  };

  readonly pausar = (): void => {
    if (this.fase !== "escutando" && this.fase !== "iniciando") return;
    this.pararCaptura();
    this.fase = "pausada";
    this.emitir();
  };

  /** Recomeça a captura (o clique é o gesto que o `getDisplayMedia` exige). */
  readonly retomar = (): void => {
    if (this.opcoes === null || !modoAtivo(this.opcoes)) return;
    if (this.fase !== "pausada" && this.fase !== "erro") return;
    this.erro = null;
    if (!this.preferencias.avisoVisto) {
      this.fase = "aguardando-aviso";
      this.emitir();
      return;
    }
    void this.iniciarCaptura();
  };

  readonly descartarErro = (): void => {
    this.erro = null;
    // Sem a mensagem, a captura que falhou fica como pausada: retomar tenta de novo.
    if (this.fase === "erro") this.fase = "pausada";
    this.emitir();
  };

  readonly confirmarAviso = (): void => {
    if (this.fase !== "aguardando-aviso") return;
    this.guardarPreferencias({ ...this.preferencias, avisoVisto: true });
    void this.iniciarCaptura();
  };

  /** Não escuta nesta entrada no modo invisível (fica pausada; retomar mostra o aviso de novo). */
  readonly recusarAviso = (): void => {
    if (this.fase !== "aguardando-aviso") return;
    this.fase = "pausada";
    this.emitir();
  };

  /**
   * Esquece os trechos da conversa e os enunciados fechados da legenda (a
   * tela chama no /clear). A janela de 2 min e o enunciado em andamento não
   * mudam.
   */
  readonly limparTrechos = (): void => {
    const legenda = this.legenda.semFrases();
    if (this.trechosNaTela.length === 0 && legenda === this.legenda) return;
    if (this.trechosNaTela.length > 0) this.trechosNaTela = Object.freeze([]);
    this.trocarLegenda(legenda);
    this.emitir();
  };

  // ---- Ciclo de vida ----

  private aoEntrarNoModo(): void {
    if (this.cancelarDesligamento !== null) {
      // Voltou antes da espera vencer (remontagem): segue de onde estava.
      this.cancelarDesligamento();
      this.cancelarDesligamento = null;
      this.tentarPendente();
      return;
    }
    this.erro = null;
    if (!this.preferencias.avisoVisto) {
      this.fase = "aguardando-aviso";
      return;
    }
    void this.iniciarCaptura();
  }

  private aoSairDoModo(): void {
    this.cancelarDesligamento?.();
    this.cancelarDesligamento = this.dependencias.agendar(() => {
      this.cancelarDesligamento = null;
      this.desligarTudo();
      this.emitir();
    }, ESPERA_PARA_DESLIGAR_MS);
  }

  /**
   * Com a escuta desligada: para tudo, libera o VAD e esquece a janela de
   * 2 min e a legenda (os trechos da conversa ficam até `limparTrechos`).
   */
  private desligarTudo(): void {
    this.pararCaptura();
    try {
      this.dependencias.detectorDeVoz.encerrar();
    } catch {
      // Já estava encerrado.
    }
    this.fase = "parada";
    this.trocarJanela(JanelaDeTranscricao.vazia());
    this.trocarLegenda(LegendaDaEscuta.vazia());
    this.erro = null;
    this.ultimaPergunta = null;
    this.ultimaPerguntaEnviada = null;
    this.ocupadoPorConflito = false;
    this.liberarResposta();
  }

  /**
   * Com a escuta de fato ligada, mantém o motor do chat pronto: no máximo um
   * pedido em andamento e ao menos `INTERVALO_MINIMO_ENTRE_PREPAROS_MS` entre
   * eles (um pedido adiado sai sozinho). Falhas e 409 são silenciosas: as
   * perguntas seguem pelo caminho normal.
   */
  private manterRespostaPronta(): void {
    if (this.fase !== "escutando" || !this.modoEstaAtivo()) return;
    if (this.preparandoResposta || this.cancelarNovoPreparo !== null) return;
    const espera = this.fimDoUltimoPreparoMs + INTERVALO_MINIMO_ENTRE_PREPAROS_MS - this.dependencias.agora();
    if (espera > 0) {
      this.cancelarNovoPreparo = this.dependencias.agendar(() => {
        this.cancelarNovoPreparo = null;
        this.manterRespostaPronta();
      }, espera);
      return;
    }
    this.preparandoResposta = true;
    this.respostaPedida = true;
    let pedido: Promise<void>;
    try {
      pedido = this.dependencias.prepararResposta();
    } catch (erro) {
      pedido = Promise.reject(erro instanceof Error ? erro : new Error(String(erro)));
    }
    pedido
      .catch((erro: unknown) => {
        marcarEtapaDaEscuta("preparar-resposta-falhou", { erro: mensagemDe(erro) });
      })
      .finally(() => {
        this.preparandoResposta = false;
        this.fimDoUltimoPreparoMs = this.dependencias.agora();
      });
  }

  /** A escuta desligou: o servidor pode descartar o motor pronto. Só se algum preparo foi pedido. */
  private liberarResposta(): void {
    this.cancelarNovoPreparo?.();
    this.cancelarNovoPreparo = null;
    if (!this.respostaPedida) return;
    this.respostaPedida = false;
    let pedido: Promise<void>;
    try {
      pedido = this.dependencias.liberarResposta();
    } catch (erro) {
      pedido = Promise.reject(erro instanceof Error ? erro : new Error(String(erro)));
    }
    pedido.catch((erro: unknown) => {
      marcarEtapaDaEscuta("liberar-resposta-falhou", { erro: mensagemDe(erro) });
    });
  }

  private async iniciarCaptura(): Promise<void> {
    this.pararCaptura();
    const geracao = this.geracao;
    this.fase = "iniciando";
    this.erro = null;
    this.emitir();
    // O motor carrega e aquece enquanto a captura sobe.
    this.prepararMotor();
    try {
      const captura = await this.dependencias.iniciarCaptura({
        aoReceberAmostras: (amostras) => this.receberAmostras(amostras, geracao),
        aoEncerrar: (motivo) => this.aoEncerrarCaptura(motivo, geracao),
      });
      if (geracao !== this.geracao) {
        // Pausou ou saiu enquanto a captura subia.
        captura.parar();
        return;
      }
      this.captura = captura;
      this.cortador.reiniciar();
      this.inicioDaCapturaMs = this.dependencias.agora();
      this.fase = "escutando";
      this.manterRespostaPronta();
    } catch (erro) {
      if (geracao !== this.geracao) return;
      this.fase = "erro";
      this.erro = mensagemDe(erro);
    }
    this.emitir();
  }

  /** Pede ao motor que carregue o modelo da escuta com a prioridade escolhida. */
  private prepararMotor(): void {
    const preparo = ++this.preparo;
    let preparando: Promise<DescricaoDoMotor>;
    try {
      preparando = this.dependencias.motor.preparar("escuta", this.preferencias.prioridadeDoMotor);
    } catch (erro) {
      preparando = Promise.reject(erro instanceof Error ? erro : new Error(String(erro)));
    }
    preparando.then(
      (motor) => {
        if (preparo !== this.preparo) return;
        this.motor = motor;
        this.emitir();
      },
      (erro: unknown) => {
        // Parada, pausada ou já com erro (ex.: a captura falhou), a mensagem do motor não substitui a da tela.
        if (preparo !== this.preparo || (this.fase !== "iniciando" && this.fase !== "escutando")) return;
        this.erro = mensagemDoErroDeTranscricao(erro, "O motor de transcrição da escuta não pôde ser preparado");
        this.emitir();
      },
    );
  }

  private aoEncerrarCaptura(motivo: string, geracao: number): void {
    if (geracao !== this.geracao) return;
    this.pararCaptura();
    this.fase = "erro";
    this.erro = motivo;
    this.emitir();
  }

  /**
   * Desliga a captura e tudo o que dependia dela: VAD, cortador, fala em
   * andamento, pausa do enunciado, classificação, timer e pendente. Passadas
   * já no motor terminam, mas são ignoradas. O enunciado aberto fecha como
   * está (o que já tinha confirmado fica na legenda e na janela), sem ser
   * avaliado: com a escuta parada, nada vai ao chat.
   */
  private pararCaptura(): void {
    this.geracao++;
    const captura = this.captura;
    this.captura = null;
    try {
      captura?.parar();
    } catch {
      // Já estava parada.
    }
    try {
      this.dependencias.detectorDeVoz.reiniciar();
    } catch {
      // Sem o VAD de pé, não há o que zerar.
    }
    this.cortador.reiniciar();
    this.fala = null;
    this.passadasEmVoo = 0;
    this.ultimaFinal = Promise.resolve();
    this.continuacaoMs = null;
    this.cancelarPausa();
    this.fecharEnunciadoAposFala = null;
    const mudanca = this.legenda.semEnunciadoAberto();
    this.trocarLegenda(mudanca.legenda);
    for (const frase of mudanca.fechadasAgora) this.registrarNaJanela(frase);
    this.avaliacaoDoEnunciado = null;
    this.cancelarClassificacao();
    this.cancelarTimer();
    this.controle = controleSemPendente(this.controle);
  }

  // ---- Áudio → falas ----

  /** A captura (ou o VAD) é desta geração e a escuta está de fato ouvindo. */
  private ouvindo(geracao: number): boolean {
    // Na espera para desligar (modo já desligado), o áudio não é ouvido.
    return geracao === this.geracao && this.fase === "escutando" && this.modoEstaAtivo();
  }

  private receberAmostras(amostras: Float32Array, geracao: number): void {
    if (!this.ouvindo(geracao)) return;
    let analise: Promise<JanelasAnalisadas>;
    try {
      analise = this.dependencias.detectorDeVoz.analisar(amostras);
    } catch (erro) {
      this.falhaNoDetector(erro, geracao);
      return;
    }
    // O VAD responde na ordem dos pedidos: as janelas chegam ao cortador em sequência.
    analise.then(
      (janelas) => this.receberJanelas(janelas, geracao),
      (erro: unknown) => this.falhaNoDetector(erro, geracao),
    );
  }

  /** Sem VAD não há escuta: para a captura e mostra o erro; retomar tenta de novo (com um VAD novo). */
  private falhaNoDetector(erro: unknown, geracao: number): void {
    if (geracao !== this.geracao) return;
    this.pararCaptura();
    this.fase = "erro";
    this.erro = `O detector de voz da escuta falhou: ${mensagemDe(erro)}`;
    this.emitir();
  }

  private receberJanelas(janelas: JanelasAnalisadas, geracao: number): void {
    if (!this.ouvindo(geracao)) return;
    const antesMs = this.cortador.agoraMs;
    let eventos: readonly EventoDeFala[];
    try {
      eventos = this.cortador.adicionar(janelas);
    } catch {
      return;
    }
    for (const evento of eventos) {
      if (evento.tipo === "inicio") this.abrirFala(evento.emMs);
      else this.fecharFala(evento, geracao);
    }
    const fala = this.fala;
    if (fala === null || !this.cortador.emAndamento) return;
    this.completarBuffer(fala, janelas.amostras, antesMs);
    this.pedirPassadaParcialSePreciso(fala, geracao);
  }

  /** Dispara uma passada parcial se o motor está livre e já há áudio novo suficiente. */
  private pedirPassadaParcialSePreciso(fala: FalaEmAndamento, geracao: number): void {
    if (geracao !== this.geracao || this.fala !== fala || !this.cortador.emAndamento) return;
    if (this.passadasEmVoo === 0 && fala.buffer.fimMs - fala.fimDaUltimaPassadaMs >= AUDIO_NOVO_PARA_PASSADA_MS) {
      void this.passadaParcial(fala, geracao);
    }
  }

  /**
   * "inicio": buffer e confirmador novos. O áudio da fala entra no buffer logo
   * depois (`completarBuffer`). A fala nova cancela a pausa do enunciado (se
   * ela ainda não venceu): as duas entram no mesmo enunciado.
   */
  private abrirFala(emMs: number): void {
    this.cancelarPausa();
    const continuacao = this.continuacaoMs;
    this.continuacaoMs = null;
    const inicioDoBufferMs = continuacao !== null && continuacao > emMs ? continuacao : emMs;
    this.fala = {
      epoca: this.proximaEpoca++,
      inicioMs: emMs,
      buffer: new BufferDaFala(inicioDoBufferMs),
      confirmador: ConfirmadorDeTranscricao.vazio(),
      idioma: null,
      fimDaUltimaPassadaMs: inicioDoBufferMs,
      fimMs: null,
    };
  }

  /**
   * Leva ao buffer o áudio da fala até o relógio do cortador: do lote que
   * acabou de chegar ou, logo depois do "inicio" (cujo começo, com o
   * pre-roll, ficou em lotes anteriores), de todo o áudio da fala.
   */
  private completarBuffer(fala: FalaEmAndamento, lote: Float32Array, antesMs: number): void {
    const desdeMs = fala.buffer.fimMs;
    if (desdeMs >= this.cortador.agoraMs) return;
    if (desdeMs >= antesMs) {
      fala.buffer.acrescentar(lote.subarray(msParaAmostras(desdeMs - antesMs)));
      return;
    }
    const inicioDaFalaMs = this.cortador.inicioDaFalaMs ?? desdeMs;
    fala.buffer.acrescentar(this.cortador.audioDaFala().subarray(msParaAmostras(desdeMs - inicioDaFalaMs)));
  }

  /** O idioma de uma passada: português fixo, ou "automatico" até a primeira passada da fala detectar um. */
  private idiomaDaPassada(fala: FalaEmAndamento): string {
    if (this.preferencias.idioma !== "automatico") return "portuguese";
    return fala.idioma ?? "automatico";
  }

  private lembrarIdioma(fala: FalaEmAndamento, idioma: string): void {
    const codigo = idioma.trim();
    if (this.preferencias.idioma !== "automatico" || fala.idioma !== null) return;
    if (codigo === "" || codigo === "automatico") return;
    fala.idioma = codigo;
  }

  /**
   * Passada parcial (descartável) sobre o buffer: a hipótese vai ao
   * confirmador, o confirmado à legenda e o buffer é aparado até o fim do
   * último segmento todo confirmado. Descartada ou com falha, nada muda: a
   * próxima passada (ou a final) cuida do resto.
   */
  private async passadaParcial(fala: FalaEmAndamento, geracao: number): Promise<void> {
    const audio = fala.buffer.audio();
    const inicioDoAudioMs = fala.buffer.inicioMs;
    const fimDoAudioMs = fala.buffer.fimMs;
    const fimAnteriorMs = fala.fimDaUltimaPassadaMs;
    fala.fimDaUltimaPassadaMs = fimDoAudioMs;
    this.passadasEmVoo++;
    let resultado: ResultadoDaTranscricao | null = null;
    const pedidaEm = Date.now();
    try {
      resultado = await this.dependencias.motor.transcrever(audio, {
        origem: "escuta",
        idioma: this.idiomaDaPassada(fala),
        descartavel: true,
      });
      marcarEtapaDaEscuta("passada-parcial", {
        epoca: fala.epoca,
        audioMs: fimDoAudioMs - inicioDoAudioMs,
        duracaoMs: Date.now() - pedidaEm,
        texto: resultado.texto,
      });
    } catch (erro) {
      // Descartada (motor ocupado) é o esperado e fica quieta, e a próxima tentativa vem logo; falha
      // de verdade é registrada. Em ambos os casos a passada final cuida do resto.
      if (erro instanceof TranscricaoDescartada) {
        const recuo = fimDoAudioMs - (AUDIO_NOVO_PARA_PASSADA_MS - REPETIR_PASSADA_DESCARTADA_MS);
        fala.fimDaUltimaPassadaMs = Math.max(fimAnteriorMs, recuo);
      } else {
        console.warn("Passada parcial da escuta falhou:", erro);
      }
    }
    if (geracao !== this.geracao) return;
    this.passadasEmVoo--;
    // Atrasada: a fala já fechou (a final vale por ela). Mas, se cobriu toda a voz, ela
    // antecipa a pergunta que a final (presa atrás dela na fila) só traria depois.
    if (this.fala !== fala) {
      if (resultado !== null) this.avaliarPassadaAtrasada(fala, resultado, fimDoAudioMs);
      return;
    }
    if (resultado === null) {
      this.pedirPassadaParcialSePreciso(fala, geracao);
      return;
    }

    const texto = limparTexto(resultado.texto);
    if (DetectorDePergunta.ehAlucinacaoConhecida(texto)) {
      this.pedirPassadaParcialSePreciso(fala, geracao);
      return;
    }
    this.lembrarIdioma(fala, resultado.idioma);
    const passada = fala.confirmador.comHipotese(texto);
    fala.confirmador = passada.confirmador;
    const fimS = fimDoUltimoSegmentoConfirmado(resultado.segmentos, passada.confirmadoNaHipotese);
    if (fimS !== null) fala.buffer.apararAte(inicioDoAudioMs + fimS * 1000);

    const mudanca = this.legenda.comConfirmado(
      this.falaNaLegenda(fala),
      passada.confirmador.confirmado,
      passada.parcial,
      this.relogio(fimDoAudioMs),
    );
    this.aplicarNaLegenda(mudanca);
    const aberto = this.legenda.emAndamento;
    if (aberto !== null) {
      this.avaliarPerguntaProvisoria(aberto.id, aberto.inicioMs, this.legenda.falaEmAndamento ?? "", false);
    }
    this.emitir();
    // O áudio que chegou enquanto o motor trabalhava já pode pedir a próxima passada, sem esperar o próximo lote.
    this.pedirPassadaParcialSePreciso(fala, geracao);
  }

  /**
   * "fim": passada final (não descartável) com o que restou no buffer, tirado
   * do áudio do evento (que vai até o fim de verdade da fala). As finais
   * terminam na ordem das falas. A pausa do enunciado começa a contar aqui.
   */
  private fecharFala(evento: Extract<EventoDeFala, { tipo: "fim" }>, geracao: number): void {
    const fala = this.fala;
    this.fala = null;
    if (fala === null) return;
    this.ultimaFalaEncerrada = fala.epoca;
    fala.fimMs = evento.emMs;
    this.agendarPausaDoEnunciado(geracao);
    const inicioDoRestoMs = Math.min(Math.max(fala.buffer.inicioMs, evento.inicioMs), evento.emMs);
    const resto = evento.audio.slice(msParaAmostras(inicioDoRestoMs - evento.inicioMs));
    if (evento.motivo === "duracao_maxima") this.continuacaoMs = Math.max(evento.emMs, fala.buffer.inicioMs);
    const pedidaEm = Date.now();
    marcarEtapaDaEscuta("fim-da-fala", {
      epoca: fala.epoca,
      motivo: evento.motivo,
      falaMs: evento.emMs - evento.inicioMs,
      restoMs: Math.round((resto.length * 1000) / TAXA_DE_AMOSTRAGEM),
      parciaisEmVoo: this.passadasEmVoo,
    });

    type Desfecho = { readonly resultado: ResultadoDaTranscricao | null; readonly erro: unknown };
    let transcricao: Promise<Desfecho>;
    if (resto.length === 0) {
      transcricao = Promise.resolve({ resultado: null, erro: null });
    } else {
      try {
        transcricao = this.dependencias.motor
          .transcrever(resto, { origem: "escuta", idioma: this.idiomaDaPassada(fala), descartavel: false })
          .then(
            (resultado): Desfecho => ({ resultado, erro: null }),
            (erro: unknown): Desfecho => ({ resultado: null, erro }),
          );
      } catch (erro) {
        transcricao = Promise.resolve({ resultado: null, erro });
      }
    }

    this.passadasEmVoo++;
    const anterior = this.ultimaFinal;
    this.ultimaFinal = (async () => {
      const desfecho = await transcricao;
      marcarEtapaDaEscuta("passada-final", {
        epoca: fala.epoca,
        duracaoMs: Date.now() - pedidaEm,
        texto: desfecho.resultado?.texto ?? null,
      });
      await anterior;
      if (geracao !== this.geracao) return;
      this.passadasEmVoo--;
      this.concluirFala(fala, evento, desfecho.resultado, desfecho.erro);
    })();
  }

  /**
   * O texto final confirma o resto da fala: ele passa ao enunciado e a fala
   * vira um trecho da conversa. Se a pausa já venceu esperando por esta
   * passada, o enunciado fecha agora.
   */
  private concluirFala(
    fala: FalaEmAndamento,
    evento: Extract<EventoDeFala, { tipo: "fim" }>,
    resultado: ResultadoDaTranscricao | null,
    erro: unknown,
  ): void {
    // Descartada não é falha (a final não deveria ser); com falha, fica o que já estava confirmado.
    if (erro !== null && !(erro instanceof TranscricaoDescartada)) this.erro = mensagemDoErroDeTranscricao(erro);
    const texto = resultado === null ? "" : limparTexto(resultado.texto);
    const final = fala.confirmador.finalizar(DetectorDePergunta.ehAlucinacaoConhecida(texto) ? "" : texto);
    fala.confirmador = final.confirmador.paraNovaFala();
    const confirmado = final.confirmador.confirmado;
    const inicioMs = this.relogio(evento.inicioMs);
    const fimMs = this.relogio(evento.emMs);

    const mudanca = this.legenda.comFimDaFala(this.falaNaLegenda(fala), confirmado, fimMs);
    this.registrarTrecho(confirmado, inicioMs, fimMs);
    this.aplicarNaLegenda(mudanca);
    this.ultimaFalaConcluida = Math.max(this.ultimaFalaConcluida, fala.epoca);
    if (this.fecharEnunciadoAposFala !== null && fala.epoca >= this.fecharEnunciadoAposFala) {
      this.fecharEnunciadoAposFala = null;
      this.fecharEnunciado();
    }
    this.emitir();
  }

  // ---- Falas → enunciado ----

  /**
   * Conta a pausa do enunciado a partir do fim da fala. Sem fala nova até ela
   * vencer, o enunciado fecha, mas só depois que a passada final da última
   * fala chegar (ou falhar): se ela ainda não chegou, fecha logo em seguida.
   */
  private agendarPausaDoEnunciado(geracao: number): void {
    this.cancelarPausa();
    this.cancelarPausaDoEnunciado = this.dependencias.agendar(() => {
      this.cancelarPausaDoEnunciado = null;
      if (geracao !== this.geracao) return;
      if (this.ultimaFalaConcluida >= this.ultimaFalaEncerrada) {
        this.fecharEnunciado();
        this.emitir();
      } else {
        this.fecharEnunciadoAposFala = this.ultimaFalaEncerrada;
      }
    }, PAUSA_DO_ENUNCIADO_MS);
  }

  private cancelarPausa(): void {
    this.cancelarPausaDoEnunciado?.();
    this.cancelarPausaDoEnunciado = null;
  }

  /** Fecha o enunciado aberto como está e o leva à janela e à avaliação da pergunta. */
  private fecharEnunciado(): void {
    marcarEtapaDaEscuta("enunciado-fechado", { texto: this.legenda.emAndamento?.confirmado ?? null });
    this.aplicarNaLegenda(this.legenda.semEnunciadoAberto());
  }

  /**
   * Uma mudança na legenda: os enunciados que fecharam vão à janela e à
   * avaliação, e o aberto é avaliado se o confirmado passou a terminar em "?".
   */
  private aplicarNaLegenda(mudanca: MudancaNaLegenda): void {
    this.trocarLegenda(mudanca.legenda);
    this.aoFecharEnunciados(mudanca.fechadasAgora);
    this.avaliarEnunciadoAberto();
  }

  /** A fala vira um trecho da conversa (o bloco "ouvido"), se não for alucinação. */
  private registrarTrecho(texto: string, inicioMs: number, fimMs: number): void {
    const limpo = limparTexto(texto);
    if (limpo === "" || DetectorDePergunta.ehAlucinacao(limpo)) return;
    this.trechosNaTela = Object.freeze(
      [...this.trechosNaTela, { id: `trecho-${this.proximoIdDoTrecho++}`, texto: limpo, inicioMs, fimMs }].slice(
        -MAXIMO_DE_TRECHOS_NA_TELA,
      ),
    );
  }

  // ---- Enunciados → pergunta ----

  /**
   * Cada enunciado que fecha entra na janela de transcrição e, com o
   * automático, o texto inteiro dele é avaliado: com o sinal forte vira
   * pergunta direto; senão, se for candidato, vai ao servidor. O enunciado já
   * avaliado antes de fechar (terminava em "?") só é avaliado de novo se o
   * texto mudou e também termina em "?".
   */
  private aoFecharEnunciados(frases: readonly FraseDaLegenda[]): void {
    for (const frase of frases) {
      const avaliada = this.avaliacaoDoEnunciado?.id === frase.id ? this.avaliacaoDoEnunciado.texto : null;
      if (avaliada !== null) this.avaliacaoDoEnunciado = null;
      const contextoAnterior = this.registrarNaJanela(frase);
      if (contextoAnterior === null || !this.automaticoAtual()) continue;
      if (avaliada === frase.texto) continue;
      if (avaliada !== null && !DetectorDePergunta.terminaEmInterrogacao(frase.texto)) continue;
      const avaliacao = DetectorDePergunta.avaliar(frase.texto);
      if (avaliacao.candidata) this.seguirCandidata(frase.texto, contextoAnterior, frase.id, avaliacao.sinalForte);
    }
  }

  /**
   * O enunciado entra na janela de transcrição (o contexto de 60 s). Devolve
   * o contexto de antes dele (o da classificação, que não inclui o próprio
   * enunciado), ou null se ele não entrou (alucinação ou vazio).
   */
  private registrarNaJanela(frase: FraseDaLegenda): string | null {
    if (DetectorDePergunta.ehAlucinacaoConhecida(frase.texto)) return null;
    let trecho: TrechoTranscrito;
    try {
      trecho = TrechoTranscrito.criar({ texto: frase.texto, inicioMs: frase.inicioMs, fimMs: frase.fimMs });
    } catch {
      return null;
    }
    const contextoAnterior = this.janela.contexto(DURACAO_DO_CONTEXTO_MS, frase.inicioMs);
    this.trocarJanela(this.janela.com(trecho).semAntigos(this.dependencias.agora()));
    return contextoAnterior;
  }

  /**
   * Antes de fechar: quando o confirmado do enunciado aberto passa a terminar
   * em "?" e é candidato, a pergunta é avaliada na hora, sem esperar a pausa.
   * O texto avaliado fica guardado, para não repetir a avaliação (nem no
   * fechamento) enquanto ele não mudar.
   */
  private avaliarEnunciadoAberto(): void {
    const aberto = this.legenda.emAndamento;
    if (aberto === null || !this.automaticoAtual()) return;
    const texto = aberto.confirmado;
    if (!DetectorDePergunta.terminaEmInterrogacao(texto)) return;
    const anterior = this.avaliacaoDoEnunciado;
    if (anterior !== null && anterior.id === aberto.id && anterior.texto === texto) return;
    const avaliacao = DetectorDePergunta.avaliar(texto);
    if (!avaliacao.candidata) return;
    this.avaliacaoDoEnunciado = Object.freeze({ id: aberto.id, texto });
    const contexto = this.janela.contexto(DURACAO_DO_CONTEXTO_MS, aberto.inicioMs);
    this.seguirCandidata(texto, contexto, aberto.id, avaliacao.sinalForte);
  }

  /**
   * Antes do confirmador: as perguntas com sinal forte no texto provisório do
   * enunciado (confirmado + parcial), mesmo no meio de uma fala que continua
   * (cada frase que termina em "?"). Uma pergunta sai quando a mesma frase
   * aparece em duas passadas seguidas, ou numa só se a passada é `completa`
   * (cobriu a fala inteira, até o silêncio que a encerrou); com várias
   * estáveis, sai a mais recente (o texto dela já leva as anteriores). Uma
   * pergunta vista pela primeira vez só avisa a tela para adiantar o envio (o
   * print do modo invisível). Sem sinal forte, nada muda: a candidata comum
   * segue pelo confirmado e pelo servidor.
   */
  private avaliarPerguntaProvisoria(idDaFrase: string, inicioMs: number, texto: string, completa: boolean): void {
    if (!this.automaticoAtual()) return;
    const perguntas = DetectorDePergunta.perguntasFortesNoTexto(texto);
    const anterior = this.provisorio?.idDaFrase === idDaFrase ? this.provisorio : null;
    const avaliadas = anterior?.avaliadas ?? [];
    const pendentes = perguntas.filter((pergunta) => !avaliadas.includes(pergunta.frase));
    const estaveis = pendentes.filter((pergunta) => completa || (anterior?.vistas.includes(pergunta.frase) ?? false));
    const pergunta = estaveis.at(-1);
    this.provisorio = Object.freeze({
      idDaFrase,
      vistas: Object.freeze(perguntas.map((vista) => vista.frase)),
      avaliadas: Object.freeze([...avaliadas, ...estaveis.map((estavel) => estavel.frase)]),
    });
    if (pergunta === undefined) {
      if (pendentes.length > 0) this.anteciparEnvio();
      return;
    }
    marcarEtapaDaEscuta("pergunta-provisoria", { completa, texto: pergunta.texto });
    const avaliada = this.avaliacaoDoEnunciado;
    if (avaliada !== null && avaliada.id === idDaFrase && avaliada.texto === pergunta.texto) return;
    this.avaliacaoDoEnunciado = Object.freeze({ id: idDaFrase, texto: pergunta.texto });
    const contexto = this.janela.contexto(DURACAO_DO_CONTEXTO_MS, inicioMs);
    this.seguirCandidata(pergunta.texto, contexto, idDaFrase, true);
  }

  /**
   * Uma passada parcial que terminou depois do fim da fala (a final está na
   * fila atrás dela). Se ela cobriu toda a voz (até o silêncio que encerrou a
   * fala), o texto dela é o que a final vai trazer: a pergunta é avaliada já,
   * como completa. Não mexe no confirmador nem na legenda (a final cuida
   * deles); com uma fala nova em andamento ou a final já chegada, nada faz.
   */
  private avaliarPassadaAtrasada(fala: FalaEmAndamento, resultado: ResultadoDaTranscricao, fimDoAudioMs: number): void {
    if (this.fala !== null || fala.fimMs === null || this.ultimaFalaConcluida >= fala.epoca) return;
    const texto = limparTexto(resultado.texto);
    if (fimDoAudioMs < fala.fimMs - SILENCIO_QUE_ENCERRA_A_FALA_MS) {
      // Faltou o fim da voz: a pergunta ainda pode crescer ("… o corpo?" → "… o corpo humano?"). Só adianta o print.
      if (DetectorDePergunta.perguntasFortesNoTexto(texto).length > 0) this.anteciparEnvio();
      return;
    }
    if (texto === "" || DetectorDePergunta.ehAlucinacaoConhecida(texto)) return;
    const passada = fala.confirmador.comHipotese(texto);
    const previa = this.legenda.comConfirmado(
      this.falaNaLegenda(fala),
      passada.confirmador.confirmado,
      passada.parcial,
      this.relogio(fimDoAudioMs),
    ).legenda;
    const aberto = previa.emAndamento;
    if (aberto === null) return;
    this.avaliarPerguntaProvisoria(aberto.id, aberto.inicioMs, previa.falaEmAndamento ?? "", true);
    this.emitir();
  }

  /** Avisa a tela que uma pergunta deve sair logo (ela adianta o print); só quando ela vai mesmo ser enviada. */
  private anteciparEnvio(): void {
    const opcoes = this.opcoes;
    if (opcoes === null || opcoes.autorizacaoAtiva || opcoes.anteciparEnvio === undefined || !this.chatLivre()) return;
    try {
      opcoes.anteciparEnvio();
    } catch {
      // Adiantar é só otimização: o envio captura o que faltar.
    }
  }

  /** Candidata com o sinal forte vira pergunta direto; sem ele, vai à classificação no servidor. */
  private seguirCandidata(texto: string, contexto: string, idDaFrase: string, sinalForte: boolean): void {
    marcarEtapaDaEscuta("candidata", { sinalForte, texto });
    if (sinalForte) {
      // O texto do mesmo enunciado que ainda esperava o servidor ficou superado: não segura a fila.
      this.descartarClassificacaoDo(idDaFrase);
      this.perguntaDetectada(texto, idDaFrase);
    } else {
      this.pedirClassificacao({ trecho: texto, contexto, idDaFrase });
    }
  }

  /**
   * No máximo uma classificação por vez; uma candidata nova substitui a que
   * esperava. Se a classificação em andamento é de um texto mais curto do
   * MESMO enunciado, ela é cancelada e a nova sai já, sem esperar a resposta
   * de um texto que não vale mais.
   */
  private pedirClassificacao(candidata: Candidata): void {
    if (this.candidataEsperando?.idDaFrase === candidata.idDaFrase) this.candidataEsperando = null;
    if (this.classificacao !== null) {
      if (this.idDaClassificacao !== candidata.idDaFrase) {
        this.candidataEsperando = candidata;
        return;
      }
      this.classificacao.abort();
    }
    void this.classificar(candidata);
  }

  /** Esquece a classificação (em andamento ou esperando) do enunciado; a que esperava, de outro, sai em seguida. */
  private descartarClassificacaoDo(idDaFrase: string): void {
    if (this.candidataEsperando?.idDaFrase === idDaFrase) this.candidataEsperando = null;
    if (this.classificacao === null || this.idDaClassificacao !== idDaFrase) return;
    this.classificacao.abort();
    this.classificacao = null;
    this.idDaClassificacao = null;
    const proxima = this.candidataEsperando;
    this.candidataEsperando = null;
    if (proxima !== null && this.automaticoAtual()) void this.classificar(proxima);
  }

  /** Marca o enunciado na legenda e leva a pergunta ao controle de disparos. */
  private perguntaDetectada(texto: string, idDaFrase: string): void {
    this.trocarLegenda(this.legenda.comPergunta(idDaFrase));
    // O enunciado ainda aberto não está na janela: o contexto da mensagem o leva no fim.
    const janela = this.janela.contexto(DURACAO_DO_CONTEXTO_MS);
    const aberto = this.legenda.emAndamento;
    const contexto =
      aberto === null || aberto.id !== idDaFrase || aberto.confirmado === ""
        ? janela
        : limparTexto(`${janela} ${aberto.confirmado}`);
    let pergunta: PerguntaDetectada;
    try {
      pergunta = PerguntaDetectada.criar({
        pergunta: texto,
        contexto,
        detectadaEmMs: this.dependencias.agora(),
      });
    } catch {
      return;
    }
    this.decidir(pergunta);
  }

  private async classificar(candidata: Candidata): Promise<void> {
    const controlador = new AbortController();
    this.classificacao = controlador;
    this.idDaClassificacao = candidata.idDaFrase;
    const geracao = this.geracao;
    let falhou = false;
    try {
      const pedido: PedidoDeClassificacaoDaEscuta =
        candidata.contexto === "" ? { trecho: candidata.trecho } : { trecho: candidata.trecho, contexto: candidata.contexto };
      const pedidaEm = Date.now();
      const resposta = await this.dependencias.classificar(pedido, controlador.signal);
      marcarEtapaDaEscuta("classificacao", { duracaoMs: Date.now() - pedidaEm, ehPergunta: resposta.ehPergunta });
      if (controlador.signal.aborted || geracao !== this.geracao || !this.automaticoAtual()) return;
      if (resposta.ehPergunta) {
        const reescrita = resposta.pergunta?.trim() ?? "";
        this.perguntaDetectada(reescrita !== "" ? reescrita : candidata.trecho, candidata.idDaFrase);
        this.emitir();
      }
    } catch (erro) {
      if (controlador.signal.aborted || geracao !== this.geracao) return;
      falhou = true;
      const detalhe = erro instanceof ErroDaApi ? erro.message : mensagemDe(erro);
      this.erro = `A escuta não conseguiu avaliar a pergunta: ${detalhe}`;
      this.emitir();
    } finally {
      if (this.classificacao === controlador) {
        this.classificacao = null;
        this.idDaClassificacao = null;
        const proxima = this.candidataEsperando;
        this.candidataEsperando = null;
        // Depois de uma falha (ex.: 502), não tenta de novo em seguida: a que esperava é descartada.
        if (proxima !== null && !falhou && this.automaticoAtual()) void this.classificar(proxima);
      }
    }
  }

  private cancelarClassificacao(): void {
    this.classificacao?.abort();
    this.classificacao = null;
    this.idDaClassificacao = null;
    this.candidataEsperando = null;
  }

  // ---- Pergunta → chat ----

  private decidir(pergunta: PerguntaDetectada): void {
    const agora = this.dependencias.agora();
    const { decisao, controle } = this.controle.avaliar(pergunta, agora, this.chatLivre());
    this.controle = controle;
    marcarEtapaDaEscuta("decisao", { decisao, chatLivre: this.chatLivre(), pergunta: pergunta.pergunta });
    if (decisao === "enviar") void this.disparar(pergunta, agora);
    else if (decisao === "guardar" || decisao === "aguardar_intervalo") this.tentarPendente();
  }

  /** Manda a pendente se já pode; senão agenda a próxima tentativa (ou espera o chat ficar livre). */
  private readonly tentarPendente = (): void => {
    this.cancelarTimer();
    if (this.controle.pendente === null || !this.automaticoAtual() || this.fase === "parada" || !this.modoEstaAtivo()) {
      return;
    }
    const agora = this.dependencias.agora();
    const { pergunta, controle } = this.controle.retirarPendente(agora, this.chatLivre());
    this.controle = controle;
    if (pergunta !== null) {
      void this.disparar(pergunta, agora);
      return;
    }
    const espera = this.controle.msAteLiberar(agora);
    if (espera > 0) {
      this.cancelarTimerDaPendente = this.dependencias.agendar(this.tentarPendente, espera);
    } else if (this.ocupadoPorConflito) {
      this.cancelarTimerDaPendente = this.dependencias.agendar(() => {
        this.cancelarTimerDaPendente = null;
        this.ocupadoPorConflito = false;
        this.tentarPendente();
      }, ESPERA_APOS_CONFLITO_MS);
    }
    // Senão, o chat está ocupado: `atualizarOpcoes` tenta de novo quando ele ficar livre.
  };

  /** Envia (ou, com alterações autorizadas, põe no campo de mensagem) a pergunta. */
  private async disparar(pergunta: PerguntaDetectada, enviadaEmMs: number): Promise<void> {
    const opcoes = this.opcoes;
    if (opcoes === null) return;
    const texto = mensagemDaEscuta(pergunta);
    this.ultimaPergunta = pergunta.pergunta;
    this.ultimaPerguntaEnviada = Object.freeze({ pergunta: pergunta.pergunta, enviadaEmMs });
    this.emitir();

    if (opcoes.autorizacaoAtiva) {
      // Com alterações autorizadas (ADR-25), nada sai sem a pessoa conferir e apertar Enter.
      try {
        opcoes.preencherComposer(texto);
      } catch (erro) {
        this.erro = `A pergunta da escuta não foi para o campo de mensagem: ${mensagemDe(erro)}`;
        this.emitir();
      }
      return;
    }

    const geracao = this.geracao;
    const enviadaEm = Date.now();
    marcarEtapaDaEscuta("envio-pedido", { pergunta: pergunta.pergunta });
    try {
      await opcoes.enviar(texto);
      marcarEtapaDaEscuta("envio-concluido", { duracaoMs: Date.now() - enviadaEm });
    } catch (erro) {
      marcarEtapaDaEscuta("envio-falhou", { duracaoMs: Date.now() - enviadaEm, erro: mensagemDe(erro) });
      if (geracao !== this.geracao) return;
      if (erro instanceof ErroDaApi && erro.status === 409) {
        this.devolverAPendente(pergunta, enviadaEmMs);
        return;
      }
      this.erro = `A pergunta da escuta não foi enviada: ${mensagemDe(erro)}`;
      this.emitir();
    }
  }

  /**
   * O chat estava ocupado (409): a pergunta volta a ser a pendente, sem contar
   * como enviada (senão seria descartada como repetida). Se já chegou outra
   * pendente depois, fica a mais recente.
   */
  private devolverAPendente(pergunta: PerguntaDetectada, enviadaEmMs: number): void {
    const agora = this.dependencias.agora();
    const maisNova = this.controle.pendente;
    let controle = controleSemPendente(this.controle, { normalizada: pergunta.normalizada, enviadaEmMs });
    controle = controle.avaliar(pergunta, agora, false).controle;
    if (maisNova !== null) controle = controle.avaliar(maisNova, agora, false).controle;
    this.controle = controle;
    this.ocupadoPorConflito = true;
    this.tentarPendente();
  }

  // ---- Auxiliares ----

  /** O modo invisível tem prioridade: com ele ligado, vale a preferência dele mesmo com a escuta manual ligada. */
  private contextoInvisivel(): boolean {
    return this.opcoes?.modoInvisivelAtivo === true || this.opcoes === null;
  }

  /** O automático do contexto atual (modo invisível ou escuta manual). */
  private automaticoAtual(): boolean {
    return this.contextoInvisivel() ? this.preferencias.automatico : this.preferencias.automaticoManual;
  }

  private modoEstaAtivo(): boolean {
    return this.opcoes !== null && modoAtivo(this.opcoes);
  }

  private chatLivre(): boolean {
    return this.opcoes?.chatLivre === true && !this.ocupadoPorConflito && this.modoEstaAtivo();
  }

  /** Um instante do relógio do cortador (ms de áudio desde o começo da captura) no relógio da sessão. */
  private relogio(msDoCortador: number): number {
    return this.inicioDaCapturaMs + msDoCortador;
  }

  private falaNaLegenda(fala: FalaEmAndamento): FalaDaLegenda {
    return { numero: fala.epoca, inicioMs: this.relogio(fala.inicioMs) };
  }

  private cancelarTimer(): void {
    this.cancelarTimerDaPendente?.();
    this.cancelarTimerDaPendente = null;
  }

  private trocarJanela(janela: JanelaDeTranscricao): void {
    if (janela === this.janela) return;
    this.janela = janela;
    this.linhas = Object.freeze([...janela.ultimasLinhas(LINHAS_NA_TELA)]);
  }

  private trocarLegenda(legenda: LegendaDaEscuta): void {
    if (legenda === this.legenda) return;
    this.legenda = legenda;
    this.legendaNaTela =
      legenda.frases.length === 0 && legenda.emAndamento === null
        ? LEGENDA_VAZIA
        : Object.freeze({ frases: legenda.frases, emAndamento: legenda.emAndamento });
  }

  private guardarPreferencias(preferencias: PreferenciasDaEscuta): void {
    this.preferencias = Object.freeze({ ...preferencias });
    this.preferenciasDaTela = preferenciasDaTelaDe(this.preferencias);
    try {
      this.dependencias.preferencias.gravar(this.preferencias);
    } catch {
      // Sem onde gravar: vale enquanto a tela estiver aberta.
    }
  }

  private situacao(): SituacaoDaEscuta {
    const opcoes = this.opcoes;
    if (opcoes === null || !opcoes.escutaDisponivel) return "indisponivel";
    if (!modoAtivo(opcoes)) return "desligada";
    switch (this.fase) {
      case "parada":
        return "desligada";
      case "escutando":
        return this.download !== null ? "baixando-modelo" : "escutando";
      default:
        return this.fase;
    }
  }

  private montarEstado(): EstadoDaEscuta {
    return Object.freeze({
      situacao: this.situacao(),
      progressoDoDownload: this.download === null ? null : Math.round(this.download.progresso),
      linhas: this.linhas,
      linhaProvisoria: this.legenda.falaEmAndamento,
      trechos: this.trechosNaTela,
      automatico: this.automaticoAtual(),
      erro: this.erro,
      ultimaPergunta: this.ultimaPergunta,
      legenda: this.legendaNaTela,
      motor: this.motor,
      download: this.download,
      ultimaPerguntaEnviada: this.ultimaPerguntaEnviada,
      preferenciasDaTela: this.preferenciasDaTela,
    });
  }

  /** Troca o retrato só se algo mudou (o `useSyncExternalStore` compara por referência) e avisa a tela. */
  private emitir(): void {
    const novo = this.montarEstado();
    const atual = this.estado;
    const campos = Object.keys(novo) as (keyof EstadoDaEscuta)[];
    if (campos.every((campo) => novo[campo] === atual[campo])) return;
    this.estado = novo;
    for (const ouvinte of [...this.ouvintes]) ouvinte();
  }
}

function modoAtivo(opcoes: OpcoesDaEscuta): boolean {
  return opcoes.escutaDisponivel && (opcoes.modoInvisivelAtivo || opcoes.escutaManualLigada);
}

/** A escuta da tela: uma só, que sobrevive à remontagem do chat rápido (como o worker do ditado). */
export const sessaoDaEscuta = new SessaoDaEscuta();
