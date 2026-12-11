import { ServicoDeRotinas } from "../../rotinas/ServicoDeRotinas";
import { Temporizador } from "../../rotinas/Temporizador";

/** De quanto em quanto tempo a vigia pergunta às fontes (GitHub, Slack) o que aconteceu. */
export const INTERVALO_DE_CONSULTA_DE_EVENTOS_EM_MS = 120_000;

export interface DependenciasDaVigiaDeEventos {
  servico: ServicoDeRotinas;
  temporizador: Temporizador;
  /** Padrão: 2 minutos. */
  intervaloEmMs?: number | undefined;
}

/**
 * O laço que dispara as Rotinas por evento (ADR: consulta periódica, sem
 * servidor de webhooks). Só cuida do ritmo; as regras (filtro, marcador, teto
 * de disparos, Plan Mode) são do `ServicoDeRotinas`.
 *
 * `iniciar` primeiro leva o marcador de cada rotina para "agora": o que
 * aconteceu com o app fechado não dispara. Depois consulta a cada 2 minutos,
 * e as consultas nunca se sobrepõem.
 */
export class VigiaDeEventos {
  private readonly intervaloEmMs: number;
  private cancelarProximaConsulta: (() => void) | null = null;
  private consultaEmCurso: Promise<void> = Promise.resolve();
  private rodando = false;

  constructor(private readonly dependencias: DependenciasDaVigiaDeEventos) {
    this.intervaloEmMs = dependencias.intervaloEmMs ?? INTERVALO_DE_CONSULTA_DE_EVENTOS_EM_MS;
  }

  async iniciar(): Promise<void> {
    if (this.rodando) {
      return;
    }
    this.rodando = true;
    try {
      await this.dependencias.servico.inicializarMarcadoresDeEventos();
    } catch (erro) {
      // Falha ao inicializar não pode impedir a vigia: a rotina sem marcador o inicializa na primeira consulta.
      console.error("[rotinas] Falha ao iniciar a vigia de eventos:", erro);
    }
    if (this.rodando) {
      this.agendarConsulta();
    }
  }

  /** Uma consulta agora. Falha de uma não impede as seguintes. */
  async consultar(): Promise<void> {
    try {
      await this.dependencias.servico.consultarEventos();
    } catch (erro) {
      console.error("[rotinas] Falha ao consultar os eventos das rotinas:", erro);
    }
  }

  async encerrar(): Promise<void> {
    this.rodando = false;
    this.cancelarProximaConsulta?.();
    this.cancelarProximaConsulta = null;
    await this.consultaEmCurso;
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
