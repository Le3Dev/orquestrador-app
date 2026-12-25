import { RawData, WebSocket } from "ws";

/** Quem recebe o que chega pela conexão com a ponte. */
export interface OuvinteDaConexao {
  /** Frame de texto recebido (envelope ou frame de controle, ainda não lido). */
  aoReceber(texto: string): void;
  aoMudarSituacao(conectada: boolean): void;
}

/** Porta: a conexão do computador com a ponte (WebSocket), ligada só enquanto há celular pareado. */
export interface ConexaoDaPonte {
  /** Começa a conectar (e a reconectar sozinha). Repetir não faz nada. */
  ligar(): void;
  /** Fecha e para de reconectar. */
  desligar(): void;
  /** Envia um frame de texto; `false` se não está conectada agora. */
  enviar(texto: string): boolean;
  readonly conectada: boolean;
}

/** O mínimo do `WebSocket` do pacote `ws` que a conexão usa (os testes podem trocar). */
export type SocketDaPonte = Pick<WebSocket, "on" | "send" | "ping" | "close" | "terminate" | "readyState">;

export interface DependenciasDaConexao {
  /** Pede um ticket novo (`POST /v1/celular/conexoes`); uso único, vale 60 s. */
  pedirTicket: () => Promise<string>;
  urlDaConexao: (ticket: string) => string;
  ouvinte: OuvinteDaConexao;
  abrirSocket?: (url: string) => SocketDaPonte;
  esperaInicialMs?: number;
  esperaMaximaMs?: number;
  intervaloDoPingMs?: number;
  registrar?: (texto: string, erro?: unknown) => void;
}

const ESPERA_INICIAL_MS = 1_000;
const ESPERA_MAXIMA_MS = 60_000;
const INTERVALO_DO_PING_MS = 30_000;
const ABERTO = 1;

/**
 * Cliente WebSocket da ponte (pacote `ws`): pede o ticket, abre `abrirConexao?ticket=`,
 * manda ping a cada 30 s (sem pong até o próximo, derruba e reconecta) e, se cair ou
 * não conseguir conectar, tenta de novo com espera exponencial de até 60 s.
 */
export class ConexaoComAPonte implements ConexaoDaPonte {
  private ligada = false;
  private socket: SocketDaPonte | null = null;
  private aberta = false;
  private tentativas = 0;
  private reconexao: NodeJS.Timeout | null = null;
  private ping: NodeJS.Timeout | null = null;
  /** Muda a cada `ligar`/`desligar`: uma tentativa antiga que termina depois não mexe na atual. */
  private geracao = 0;

  constructor(private readonly dep: DependenciasDaConexao) {}

  get conectada(): boolean {
    return this.aberta;
  }

  ligar(): void {
    if (this.ligada) return;
    this.ligada = true;
    this.tentativas = 0;
    this.geracao += 1;
    void this.conectar(this.geracao);
  }

  desligar(): void {
    this.ligada = false;
    this.geracao += 1;
    this.limparTemporizadores();
    const socket = this.socket;
    this.socket = null;
    if (socket !== null) {
      try {
        socket.close(1000, "desligado");
      } catch {
        // Já fechado.
      }
    }
    this.marcarAberta(false);
  }

  enviar(texto: string): boolean {
    if (this.socket === null || !this.aberta || this.socket.readyState !== ABERTO) return false;
    try {
      this.socket.send(texto);
      return true;
    } catch (erro) {
      this.registrar("[celular] Falha ao enviar pela ponte:", erro);
      return false;
    }
  }

  /** Espera da próxima tentativa: 1 s, 2 s, 4 s... até 60 s. */
  esperaDaTentativa(tentativa: number): number {
    const inicial = this.dep.esperaInicialMs ?? ESPERA_INICIAL_MS;
    const maxima = this.dep.esperaMaximaMs ?? ESPERA_MAXIMA_MS;
    return Math.min(maxima, inicial * 2 ** Math.min(tentativa, 30));
  }

  private async conectar(geracao: number): Promise<void> {
    let url: string;
    try {
      url = this.dep.urlDaConexao(await this.dep.pedirTicket());
    } catch (erro) {
      if (geracao !== this.geracao) return;
      this.registrar("[celular] Não foi possível pedir o ticket da ponte; nova tentativa em breve:", erro);
      this.agendarReconexao(geracao);
      return;
    }
    if (geracao !== this.geracao) return;

    let socket: SocketDaPonte;
    try {
      socket = (this.dep.abrirSocket ?? ((endereco: string) => new WebSocket(endereco)))(url);
    } catch (erro) {
      this.registrar("[celular] Não foi possível abrir a conexão com a ponte:", erro);
      this.agendarReconexao(geracao);
      return;
    }
    this.socket = socket;
    let vivo = true;

    socket.on("open", () => {
      if (geracao !== this.geracao) return;
      this.tentativas = 0;
      this.marcarAberta(true);
      this.ping = setInterval(() => {
        if (!vivo) {
          socket.terminate();
          return;
        }
        vivo = false;
        try {
          socket.ping();
        } catch {
          socket.terminate();
        }
      }, this.dep.intervaloDoPingMs ?? INTERVALO_DO_PING_MS);
      this.ping.unref?.();
    });
    socket.on("pong", () => {
      vivo = true;
    });
    socket.on("message", (dados: RawData, binario: boolean) => {
      if (geracao !== this.geracao || binario) return;
      vivo = true;
      const texto = Array.isArray(dados)
        ? Buffer.concat(dados).toString("utf8")
        : Buffer.isBuffer(dados)
          ? dados.toString("utf8")
          : Buffer.from(dados).toString("utf8");
      try {
        this.dep.ouvinte.aoReceber(texto);
      } catch (erro) {
        this.registrar("[celular] Falha ao tratar uma mensagem da ponte:", erro);
      }
    });
    socket.on("error", (erro: Error) => {
      if (geracao !== this.geracao) return;
      this.registrar("[celular] Erro na conexão com a ponte:", erro);
    });
    socket.on("close", () => {
      if (geracao !== this.geracao) return;
      if (this.ping !== null) clearInterval(this.ping);
      this.ping = null;
      this.socket = null;
      this.marcarAberta(false);
      this.agendarReconexao(geracao);
    });
  }

  private agendarReconexao(geracao: number): void {
    if (!this.ligada || geracao !== this.geracao || this.reconexao !== null) return;
    const espera = this.esperaDaTentativa(this.tentativas);
    this.tentativas += 1;
    this.reconexao = setTimeout(() => {
      this.reconexao = null;
      if (this.ligada && geracao === this.geracao) void this.conectar(geracao);
    }, espera);
    this.reconexao.unref?.();
  }

  private marcarAberta(aberta: boolean): void {
    if (this.aberta === aberta) return;
    this.aberta = aberta;
    try {
      this.dep.ouvinte.aoMudarSituacao(aberta);
    } catch (erro) {
      this.registrar("[celular] Falha ao avisar a mudança da conexão:", erro);
    }
  }

  private limparTemporizadores(): void {
    if (this.reconexao !== null) clearTimeout(this.reconexao);
    if (this.ping !== null) clearInterval(this.ping);
    this.reconexao = null;
    this.ping = null;
  }

  private registrar(texto: string, erro?: unknown): void {
    (this.dep.registrar ?? ((t: string, e?: unknown) => console.warn(t, e)))(texto, erro);
  }
}
