import {
  buscarReuniao,
  encerrarReuniao,
  enviarFalas,
  type Fala,
  iniciarReuniao,
  type OrigemDaFala,
  type Reuniao,
} from "../api/reunioes";
import { type MotorDeTranscricao, motorDeTranscricao } from "../ditado/motor";
import {
  type CapturaDoAudio,
  iniciarCapturaDoAudio,
  iniciarCapturaDoMicrofone,
  type OuvintesDaCaptura,
} from "../escuta/capturaDoAudio";
import { CortadorDeFala, type EventoDeFala } from "../escuta/CortadorDeFala";
import type { DetectorDeVoz, JanelasAnalisadas } from "../escuta/DetectorDeVoz";
import { DetectorDeVozSilero } from "../escuta/DetectorDeVozSilero";
import { preferenciasNoNavegador } from "../escuta/preferenciasDaEscuta";
import { apiDaTranscricaoNativa, apiDoModoInvisivel } from "../ponteDoDesktop";

export type EstadoDaGravacao = "parada" | "gravando" | "organizando" | "pronta" | "erro";

export interface InstantaneoDaGravacao {
  readonly disponivel: boolean;
  readonly motivoIndisponivel?: string;
  readonly estado: EstadoDaGravacao;
  readonly segundos: number;
  readonly falasAoVivo: readonly Fala[];
  readonly reuniao?: Reuniao;
  readonly erro?: string;
}

/** O que separa as falas: só a parte do cortador que a gravação usa. */
export interface CortadorDaGravacao {
  adicionar(janelas: JanelasAnalisadas): readonly EventoDeFala[];
  encerrar(): readonly EventoDeFala[];
}

export interface ApiDaGravacao {
  iniciarReuniao(titulo?: string): Promise<Reuniao>;
  enviarFalas(id: string, falas: readonly Fala[]): Promise<{ quantidadeDeFalas: number }>;
  encerrarReuniao(id: string): Promise<Reuniao>;
  buscarReuniao(id: string): Promise<Reuniao>;
}

/** O que a gravação usa do navegador, do app e do servidor; os testes trocam por falsos. */
export interface DependenciasDaGravacao {
  iniciarCapturaDoSistema(ouvintes: OuvintesDaCaptura): Promise<CapturaDoAudio>;
  iniciarCapturaDoMicrofone(ouvintes: OuvintesDaCaptura): Promise<CapturaDoAudio>;
  criarDetectorDeVoz(): DetectorDeVoz;
  criarCortador(): CortadorDaGravacao;
  motor: MotorDeTranscricao;
  api: ApiDaGravacao;
  /** true quando o app grava o som do computador (getDisplayMedia com loopback: hoje só no Windows). */
  somDoComputadorDisponivel(): boolean;
  /** true quando o app roda a transcrição local (Whisper nativo). */
  transcricaoDisponivel(): boolean;
  /** "portuguese" ou "automatico" (as preferências da escuta). */
  idioma(): string;
  agora(): number;
  /** Agenda `acao` daqui a `ms`; devolve o cancelamento. */
  agendar(acao: () => void, ms: number): () => void;
}

/** De quanto em quanto tempo as falas novas vão ao servidor (para não perder tudo se o app fechar). */
export const INTERVALO_DE_ENVIO_MS = 5_000;
/** De quanto em quanto tempo a tela pergunta se a ata ficou pronta. */
export const INTERVALO_DA_CONSULTA_MS = 2_000;

export const MOTIVO_SEM_TRANSCRICAO =
  "A transcrição local não está disponível: o assistente de reuniões só funciona no app desktop, num computador que rode a transcrição.";
export const MOTIVO_SO_MICROFONE =
  "Neste sistema o som do computador não é gravado, só o microfone. Para registrar o que os outros falam, deixe o som da chamada no alto-falante.";

export function dependenciasPadraoDaGravacao(): DependenciasDaGravacao {
  return {
    iniciarCapturaDoSistema: (ouvintes) => iniciarCapturaDoAudio(ouvintes),
    iniciarCapturaDoMicrofone: (ouvintes) => iniciarCapturaDoMicrofone(ouvintes),
    criarDetectorDeVoz: () => new DetectorDeVozSilero(),
    criarCortador: () => new CortadorDeFala(),
    motor: motorDeTranscricao,
    api: { iniciarReuniao, enviarFalas, encerrarReuniao, buscarReuniao },
    somDoComputadorDisponivel: () => apiDoModoInvisivel()?.escutaDisponivel === true,
    transcricaoDisponivel: () => apiDaTranscricaoNativa()?.disponivel === true,
    idioma: () => preferenciasNoNavegador.ler().idioma,
    agora: () => Date.now(),
    agendar: (acao, ms) => {
      const id = setTimeout(acao, ms);
      return () => clearTimeout(id);
    },
  };
}

function mensagemDe(erro: unknown): string {
  return erro instanceof Error ? erro.message : String(erro);
}

/**
 * Uma fonte de áudio da reunião (sistema = "outras", microfone = "voce"): a
 * captura, o VAD e o cortador próprios. Cada fala que fecha é transcrita e
 * entregue com os tempos desde o início da reunião.
 */
class FonteDaReuniao {
  private captura: CapturaDoAudio | null = null;
  private readonly detector: DetectorDeVoz;
  private readonly cortador: CortadorDaGravacao;
  private cadeia: Promise<void> = Promise.resolve();
  private readonly transcricoes = new Set<Promise<void>>();
  private deslocamentoMs = 0;
  private ativa = false;

  constructor(
    readonly origem: OrigemDaFala,
    private readonly dependencias: DependenciasDaGravacao,
    private readonly aoFalar: (fala: Fala) => void,
    private readonly aoEncerrarSozinha: (fonte: FonteDaReuniao, motivo: string) => void,
  ) {
    this.detector = dependencias.criarDetectorDeVoz();
    this.cortador = dependencias.criarCortador();
  }

  get ligada(): boolean {
    return this.ativa;
  }

  async iniciar(inicioDaReuniao: number): Promise<void> {
    const ouvintes: OuvintesDaCaptura = {
      aoReceberAmostras: (amostras) => this.receber(amostras),
      aoEncerrar: (motivo) => {
        this.ativa = false;
        this.aoEncerrarSozinha(this, motivo);
      },
    };
    try {
      this.captura =
        this.origem === "outras"
          ? await this.dependencias.iniciarCapturaDoSistema(ouvintes)
          : await this.dependencias.iniciarCapturaDoMicrofone(ouvintes);
    } catch (erro) {
      this.detector.encerrar();
      throw erro;
    }
    this.deslocamentoMs = Math.max(0, this.dependencias.agora() - inicioDaReuniao);
    this.ativa = true;
  }

  /** Para a captura, fecha a fala em andamento e espera todas as transcrições. */
  async parar(): Promise<void> {
    this.ativa = false;
    this.captura?.parar();
    this.captura = null;
    await this.cadeia;
    this.tratarEventos(this.cortador.encerrar());
    while (this.transcricoes.size > 0) {
      await Promise.all([...this.transcricoes]);
    }
    this.detector.encerrar();
  }

  private receber(amostras: Float32Array): void {
    // As análises do VAD respondem na ordem: a cadeia mantém os eventos do cortador em ordem também.
    const analise = this.detector.analisar(amostras);
    this.cadeia = this.cadeia
      .then(() => analise)
      .then((janelas) => this.tratarEventos(this.cortador.adicionar(janelas)))
      .catch((erro: unknown) => {
        console.warn(`[reunioes] Falha ao analisar o áudio (${this.origem}):`, erro);
      });
  }

  private tratarEventos(eventos: readonly EventoDeFala[]): void {
    for (const evento of eventos) {
      if (evento.tipo === "fim") this.transcrever(evento.audio, evento.inicioMs, evento.emMs);
    }
  }

  private transcrever(audio: Float32Array, inicioMs: number, fimMs: number): void {
    const passada = this.dependencias.motor
      .transcrever(audio, { origem: "escuta", idioma: this.dependencias.idioma(), descartavel: false })
      .then((resultado) => {
        const texto = resultado.texto.trim();
        if (texto === "") return;
        this.aoFalar({
          origem: this.origem,
          texto,
          inicioMs: Math.round(this.deslocamentoMs + inicioMs),
          fimMs: Math.round(this.deslocamentoMs + Math.max(inicioMs, fimMs)),
        });
      })
      .catch((erro: unknown) => {
        console.warn(`[reunioes] Falha ao transcrever uma fala (${this.origem}):`, erro);
      });
    this.transcricoes.add(passada);
    void passada.finally(() => this.transcricoes.delete(passada));
  }
}

/**
 * Grava uma reunião ou ligação com duas fontes separadas (o som do computador,
 * "outras", e o microfone, "voce"), transcreve localmente ao vivo, manda as
 * falas ao servidor aos poucos e, ao parar, acompanha a ata até ficar pronta.
 * Nada de áudio sai do computador nem é gravado em disco: só o texto das falas.
 */
export class GravacaoDaReuniao {
  private instantaneo: InstantaneoDaGravacao;
  private readonly ouvintes = new Set<() => void>();
  private fontes: FonteDaReuniao[] = [];
  private falas: Fala[] = [];
  private pendentes: Fala[] = [];
  private inicio = 0;
  private reuniaoId: string | null = null;
  private envio: Promise<void> = Promise.resolve();
  private cancelamentos: (() => void)[] = [];
  private encerrando = false;

  constructor(private readonly dependencias: DependenciasDaGravacao = dependenciasPadraoDaGravacao()) {
    this.instantaneo = { ...this.disponibilidade(), estado: "parada", segundos: 0, falasAoVivo: [] };
  }

  readonly assinar = (ouvinte: () => void): (() => void) => {
    this.ouvintes.add(ouvinte);
    return () => this.ouvintes.delete(ouvinte);
  };

  readonly ler = (): InstantaneoDaGravacao => this.instantaneo;

  readonly iniciar = async (titulo?: string): Promise<void> => {
    const atual = this.instantaneo;
    if (atual.estado === "gravando" || atual.estado === "organizando" || this.encerrando) return;
    if (!atual.disponivel) {
      this.publicar({ estado: "erro", erro: atual.motivoIndisponivel ?? MOTIVO_SEM_TRANSCRICAO });
      return;
    }
    this.falas = [];
    this.pendentes = [];
    this.reuniaoId = null;
    this.publicar({ estado: "gravando", segundos: 0, falasAoVivo: [], reuniao: undefined, erro: undefined });

    try {
      await this.dependencias.motor.preparar("escuta");
      const reuniao = await this.dependencias.api.iniciarReuniao(titulo);
      this.reuniaoId = reuniao.id;
      this.inicio = this.dependencias.agora();
      this.publicar({ reuniao });

      const avisos: string[] = [];
      const candidatas: FonteDaReuniao[] = [this.criarFonte("voce")];
      if (this.dependencias.somDoComputadorDisponivel()) candidatas.push(this.criarFonte("outras"));
      for (const fonte of candidatas) {
        try {
          await fonte.iniciar(this.inicio);
          this.fontes.push(fonte);
        } catch (erro) {
          avisos.push(mensagemDe(erro));
        }
      }
      if (this.fontes.length === 0) {
        throw new Error(avisos.join(" ") || "Nenhuma fonte de áudio pôde ser gravada.");
      }
      if (avisos.length > 0) this.publicar({ erro: avisos.join(" ") });
      this.agendarRelogio();
      this.agendarEnvio();
    } catch (erro) {
      await this.desligarFontes();
      this.cancelarAgendados();
      const id = this.reuniaoId;
      // A reunião criada sem nenhuma fala vira "erro" no servidor (nada foi transcrito).
      if (id !== null) await this.dependencias.api.encerrarReuniao(id).catch(() => undefined);
      this.publicar({ estado: "erro", erro: mensagemDe(erro) });
    }
  };

  readonly parar = async (): Promise<void> => {
    if (this.instantaneo.estado !== "gravando" || this.encerrando) return;
    const id = this.reuniaoId;
    if (id === null) return;
    this.encerrando = true;
    try {
      this.cancelarAgendados();
      this.publicar({ estado: "organizando", segundos: this.segundosDesdeOInicio() });
      await this.desligarFontes();
      await this.enviarPendentes();
      if (this.pendentes.length > 0) await this.enviarPendentes();
      if (this.pendentes.length > 0) {
        throw new Error("Algumas falas não chegaram ao servidor. Confira se o app está aberto e tente de novo.");
      }
      const reuniao = await this.dependencias.api.encerrarReuniao(id);
      this.aplicarReuniao(reuniao);
    } catch (erro) {
      this.publicar({ estado: "erro", erro: mensagemDe(erro) });
    } finally {
      this.encerrando = false;
    }
  };

  /** Ao desmontar a tela: para a gravação (a ata continua sendo gerada no servidor) e os temporizadores. */
  readonly descartar = (): void => {
    if (this.instantaneo.estado === "gravando") {
      void this.parar().finally(() => this.cancelarAgendados());
      return;
    }
    this.cancelarAgendados();
  };

  private disponibilidade(): Pick<InstantaneoDaGravacao, "disponivel" | "motivoIndisponivel"> {
    if (!this.dependencias.transcricaoDisponivel()) {
      return { disponivel: false, motivoIndisponivel: MOTIVO_SEM_TRANSCRICAO };
    }
    if (!this.dependencias.somDoComputadorDisponivel()) {
      return { disponivel: true, motivoIndisponivel: MOTIVO_SO_MICROFONE };
    }
    return { disponivel: true };
  }

  private criarFonte(origem: OrigemDaFala): FonteDaReuniao {
    return new FonteDaReuniao(
      origem,
      this.dependencias,
      (fala) => this.registrarFala(fala),
      (fonte, motivo) => {
        if (this.instantaneo.estado !== "gravando" || this.encerrando) return;
        this.publicar({ erro: motivo });
        if (!this.fontes.some((outra) => outra !== fonte && outra.ligada)) void this.parar();
      },
    );
  }

  private registrarFala(fala: Fala): void {
    this.falas = [...this.falas, fala].sort((a, b) => a.inicioMs - b.inicioMs);
    this.pendentes.push(fala);
    this.publicar({ falasAoVivo: this.falas });
  }

  private async desligarFontes(): Promise<void> {
    const fontes = this.fontes;
    this.fontes = [];
    await Promise.all(fontes.map((fonte) => fonte.parar()));
  }

  /** Manda as falas pendentes; o que falhar fica para a próxima vez (o servidor ignora repetidas). */
  private enviarPendentes(): Promise<void> {
    this.envio = this.envio.then(async () => {
      const id = this.reuniaoId;
      if (id === null || this.pendentes.length === 0) return;
      const lote = this.pendentes.slice(0, 500);
      try {
        await this.dependencias.api.enviarFalas(id, lote);
        this.pendentes = this.pendentes.filter((fala) => !lote.includes(fala));
      } catch (erro) {
        console.warn("[reunioes] Falas não enviadas; nova tentativa em seguida:", erro);
      }
    });
    return this.envio;
  }

  private agendarEnvio(): void {
    this.cancelamentos.push(
      this.dependencias.agendar(() => {
        void this.enviarPendentes();
        if (this.instantaneo.estado === "gravando" && !this.encerrando) this.agendarEnvio();
      }, INTERVALO_DE_ENVIO_MS),
    );
  }

  private agendarRelogio(): void {
    this.cancelamentos.push(
      this.dependencias.agendar(() => {
        if (this.instantaneo.estado !== "gravando" || this.encerrando) return;
        this.publicar({ segundos: this.segundosDesdeOInicio() });
        this.agendarRelogio();
      }, 1_000),
    );
  }

  private aplicarReuniao(reuniao: Reuniao): void {
    if (reuniao.situacao === "pronta") {
      this.publicar({ estado: "pronta", reuniao, erro: undefined });
    } else if (reuniao.situacao === "erro") {
      this.publicar({ estado: "erro", reuniao, erro: reuniao.erro ?? "Não foi possível organizar a reunião." });
    } else {
      this.publicar({ estado: "organizando", reuniao });
      this.cancelamentos.push(
        this.dependencias.agendar(() => {
          this.dependencias.api
            .buscarReuniao(reuniao.id)
            .then((atual) => this.aplicarReuniao(atual))
            .catch(() => this.aplicarReuniao(reuniao));
        }, INTERVALO_DA_CONSULTA_MS),
      );
    }
  }

  private cancelarAgendados(): void {
    for (const cancelar of this.cancelamentos.splice(0)) cancelar();
  }

  private segundosDesdeOInicio(): number {
    return Math.max(0, Math.floor((this.dependencias.agora() - this.inicio) / 1000));
  }

  private publicar(mudanca: Partial<{ [Chave in keyof InstantaneoDaGravacao]: InstantaneoDaGravacao[Chave] | undefined }>): void {
    const proximo: Record<string, unknown> = { ...this.instantaneo, ...mudanca };
    for (const chave of Object.keys(proximo)) {
      if (proximo[chave] === undefined) delete proximo[chave];
    }
    this.instantaneo = proximo as unknown as InstantaneoDaGravacao;
    for (const ouvinte of this.ouvintes) ouvinte();
  }
}
