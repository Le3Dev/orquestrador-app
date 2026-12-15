import { EventoExterno } from "../../rotinas/EventoExterno";
import { FonteDeEventos } from "../../rotinas/FonteDeEventos";
import { FonteDoEvento } from "../../rotinas/Gatilho";
import { Rotina } from "../../rotinas/Rotina";
import { ServicoDeRotinas } from "../../rotinas/ServicoDeRotinas";
import { Temporizador } from "../../rotinas/Temporizador";

/** De quanto em quanto tempo o vigia pergunta às fontes (GitHub, Slack) se houve evento novo. */
export const INTERVALO_DE_CONSULTA_DE_EVENTOS_EM_MS = 2 * 60_000;

export interface DependenciasDoVigiaDeEventos {
  servico: Pick<ServicoDeRotinas, "rotinasQueAguardamEventos" | "receberEventos">;
  temporizador: Temporizador;
  /** Uma por fonte; se vierem duas da mesma, vale a última. */
  fontes: readonly FonteDeEventos[];
  /** Padrão: 2 minutos. */
  intervaloEmMs?: number | undefined;
}

function detalheDe(erro: unknown): string {
  return erro instanceof Error ? erro.message : String(erro);
}

/**
 * O laço que dispara as Rotinas por evento. Só cuida do ritmo e de buscar: a
 * cada 2 minutos, para cada Rotina ativa com gatilho por evento, pergunta à
 * fonte dela o que ocorreu desde o marcador da Rotina e entrega ao
 * `ServicoDeRotinas`, que tem as regras (repetição, palavra-chave, teto por
 * hora, execução anterior em curso).
 *
 * As consultas nunca se sobrepõem: a próxima só é marcada quando a anterior
 * termina. Falha de uma fonte (integração não conectada, limite de uso, rede)
 * é registrada e não impede as outras Rotinas nem as consultas seguintes.
 */
export class VigiaDeEventos {
  private readonly intervaloEmMs: number;
  private readonly fontes: ReadonlyMap<FonteDoEvento, FonteDeEventos>;
  private cancelarProximaConsulta: (() => void) | null = null;
  private consultaEmCurso: Promise<void> = Promise.resolve();
  private rodando = false;
  /** O `encerrar` foi chamado: a consulta em curso para na Rotina em que está. */
  private interrompido = false;
  /** Solta a espera por uma fonte quando o vigia é encerrado no meio de uma consulta. */
  private aoEncerrar: (() => void) | null = null;
  /** Para não repetir o mesmo aviso a cada 2 minutos: a última falha registrada de cada Rotina. */
  private readonly ultimaFalha = new Map<string, string>();

  constructor(private readonly dependencias: DependenciasDoVigiaDeEventos) {
    this.intervaloEmMs = dependencias.intervaloEmMs ?? INTERVALO_DE_CONSULTA_DE_EVENTOS_EM_MS;
    this.fontes = new Map(dependencias.fontes.map((fonte) => [fonte.fonte, fonte]));
  }

  /** Começa a consultar; a primeira consulta é daqui a um intervalo (ao abrir, não há evento novo a ver). */
  iniciar(): void {
    if (this.rodando) {
      return;
    }
    this.rodando = true;
    this.interrompido = false;
    this.agendarConsulta();
  }

  /** Uma consulta agora, Rotina por Rotina. Falha de uma não impede as seguintes. */
  async consultar(): Promise<void> {
    let rotinas: readonly Rotina[];
    try {
      rotinas = this.dependencias.servico.rotinasQueAguardamEventos();
    } catch (erro) {
      console.error("[rotinas] Falha ao listar as rotinas por evento:", erro);
      return;
    }
    const parada = new Promise<null>((resolver) => {
      this.aoEncerrar = () => resolver(null);
    });
    const vigiadas = new Set<string>();
    for (const rotina of rotinas) {
      vigiadas.add(rotina.id);
      if (this.interrompido) {
        break;
      }
      try {
        const buscados = await Promise.race([this.buscar(rotina), parada]);
        if (buscados === null || this.interrompido) {
          break;
        }
        await this.dependencias.servico.receberEventos(rotina.id, buscados);
        this.ultimaFalha.delete(rotina.id);
      } catch (erro) {
        this.registrarFalha(rotina, detalheDe(erro));
      }
    }
    this.aoEncerrar = null;
    for (const id of [...this.ultimaFalha.keys()]) {
      if (!vigiadas.has(id)) {
        this.ultimaFalha.delete(id);
      }
    }
  }

  /** Para o laço. Não espera uma fonte que demora a responder: o que ela devolver depois é descartado. */
  async encerrar(): Promise<void> {
    this.rodando = false;
    this.interrompido = true;
    this.cancelarProximaConsulta?.();
    this.cancelarProximaConsulta = null;
    this.aoEncerrar?.();
    await this.consultaEmCurso;
  }

  private buscar(rotina: Rotina): Promise<EventoExterno[]> {
    const gatilho = rotina.gatilho.paraDados();
    const desde = rotina.ultimoEventoVistoEm;
    if (gatilho.tipo !== "evento" || desde === null) {
      return Promise.resolve([]);
    }
    const fonte = this.fontes.get(gatilho.fonte);
    if (fonte === undefined) {
      return Promise.reject(new Error(`não há fonte de eventos registrada para "${gatilho.fonte}".`));
    }
    return fonte.buscarDesde(gatilho, desde);
  }

  private registrarFalha(rotina: Rotina, detalhe: string): void {
    if (this.ultimaFalha.get(rotina.id) === detalhe) {
      return;
    }
    this.ultimaFalha.set(rotina.id, detalhe);
    console.warn(`[rotinas] Não foi possível buscar os eventos da rotina "${rotina.nome}" (${rotina.id}): ${detalhe}`);
  }

  /** Só marca a próxima consulta depois de a anterior terminar: o ritmo é fixo e sem sobreposição. */
  private agendarConsulta(): void {
    this.cancelarProximaConsulta = this.dependencias.temporizador.agendar(() => {
      this.cancelarProximaConsulta = null;
      this.consultaEmCurso = this.consultar().then(() => {
        if (this.rodando) {
          this.agendarConsulta();
        }
      });
    }, this.intervaloEmMs);
  }
}
