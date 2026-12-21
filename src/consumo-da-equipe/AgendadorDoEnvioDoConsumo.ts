const ESPERA_INICIAL_EM_MS = 60_000;
const INTERVALO_EM_MS = 6 * 60 * 60_000;

/** Envia o consumo da equipe 1 min depois de iniciar e a cada 6 h. Timers com `unref`: não seguram o processo. */
export class AgendadorDoEnvioDoConsumo {
  private espera: NodeJS.Timeout | null = null;
  private intervalo: NodeJS.Timeout | null = null;
  private enviando = false;

  constructor(
    private readonly dependencias: {
      enviar(): Promise<unknown>;
      esperaInicialEmMs?: number;
      intervaloEmMs?: number;
    },
  ) {}

  iniciar(): void {
    if (this.espera !== null || this.intervalo !== null) return;
    this.espera = setTimeout(() => {
      this.espera = null;
      void this.executar();
    }, this.dependencias.esperaInicialEmMs ?? ESPERA_INICIAL_EM_MS);
    this.espera.unref();
    this.intervalo = setInterval(() => void this.executar(), this.dependencias.intervaloEmMs ?? INTERVALO_EM_MS);
    this.intervalo.unref();
  }

  parar(): void {
    if (this.espera !== null) clearTimeout(this.espera);
    if (this.intervalo !== null) clearInterval(this.intervalo);
    this.espera = null;
    this.intervalo = null;
  }

  private async executar(): Promise<void> {
    if (this.enviando) return;
    this.enviando = true;
    try {
      await this.dependencias.enviar();
    } catch (erro) {
      console.warn("[consumo-da-equipe] Falha no envio agendado:", erro);
    } finally {
      this.enviando = false;
    }
  }
}
