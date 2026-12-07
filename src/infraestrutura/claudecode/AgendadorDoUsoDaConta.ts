import type { JanelaDaCota } from "../../orquestracao/EventoDeOrquestracao";
import type { ResultadoDoUso } from "./ConsultorDeUsoDaConta";

const INTERVALO_EM_MS = 5 * 60_000;
const ESPERA_APOS_TURNO_EM_MS = 5_000;

/**
 * Consulta o uso da conta ao subir, a cada 5 minutos e logo depois de cada turno (com espera, para não
 * consultar em rajada). Nunca há duas consultas ao mesmo tempo; um 429 pula o próximo ciclo.
 */
export class AgendadorDoUsoDaConta {
  private intervalo: NodeJS.Timeout | null = null;
  private espera: NodeJS.Timeout | null = null;
  private consultando = false;
  private pendente = false;
  private ciclosParaPular = 0;
  private parado = false;

  constructor(
    private readonly dependencias: {
      consultar(): Promise<ResultadoDoUso>;
      publicar(janelas: JanelaDaCota[]): void;
      intervaloEmMs?: number;
      esperaAposTurnoEmMs?: number;
    },
  ) {}

  iniciar(): void {
    if (this.intervalo !== null || this.parado) {
      return;
    }
    void this.executar();
    this.intervalo = setInterval(() => {
      if (this.ciclosParaPular > 0) {
        this.ciclosParaPular -= 1;
        return;
      }
      void this.executar();
    }, this.dependencias.intervaloEmMs ?? INTERVALO_EM_MS);
    this.intervalo.unref();
  }

  /** Um turno terminou: consulta daqui a pouco; vários avisos seguidos viram uma só consulta. */
  aoTerminarTurno(): void {
    if (this.parado) {
      return;
    }
    if (this.espera !== null) {
      clearTimeout(this.espera);
    }
    this.espera = setTimeout(() => {
      this.espera = null;
      void this.executar();
    }, this.dependencias.esperaAposTurnoEmMs ?? ESPERA_APOS_TURNO_EM_MS);
    this.espera.unref();
  }

  parar(): void {
    this.parado = true;
    if (this.intervalo !== null) {
      clearInterval(this.intervalo);
      this.intervalo = null;
    }
    if (this.espera !== null) {
      clearTimeout(this.espera);
      this.espera = null;
    }
  }

  private async executar(): Promise<void> {
    if (this.consultando) {
      this.pendente = true;
      return;
    }
    this.consultando = true;
    try {
      const resultado = await this.dependencias.consultar();
      if (this.parado) {
        return;
      }
      if (resultado.tipo === "janelas") {
        this.dependencias.publicar(resultado.janelas);
      } else if (resultado.limitado) {
        this.ciclosParaPular = 1;
        this.pendente = false;
      }
    } catch {
      // Falha em silêncio: a cota atual continua valendo.
    } finally {
      this.consultando = false;
    }
    if (this.pendente && !this.parado) {
      this.pendente = false;
      void this.executar();
    }
  }
}
