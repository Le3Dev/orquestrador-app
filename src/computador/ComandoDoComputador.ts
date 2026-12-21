/** Um ponto no espaço da última imagem capturada (até 1280 px de largura). */
export interface PontoDaTela {
  x: number;
  y: number;
}

export const BOTOES_DO_MOUSE = ["esquerdo", "direito", "meio"] as const;
export const DIRECOES_DA_ROLAGEM = ["cima", "baixo", "esquerda", "direita"] as const;

/** Os comandos que o Electron executa no PC (`computador:comando`). `app` é o processo em minúsculas, sem ".exe". */
export type ComandoDoComputador =
  | { acao: "capturar" }
  | ({ acao: "appNoPonto" } & PontoDaTela)
  | { acao: "appEmPrimeiroPlano" }
  | ({ acao: "clicar"; botao?: (typeof BOTOES_DO_MOUSE)[number]; cliques?: 1 | 2 } & PontoDaTela)
  | ({ acao: "mover" } & PontoDaTela)
  | { acao: "arrastar"; de: PontoDaTela; para: PontoDaTela }
  | ({ acao: "rolar"; direcao: (typeof DIRECOES_DA_ROLAGEM)[number]; quantidade: number } & PontoDaTela)
  | { acao: "digitar"; texto: string }
  | { acao: "tecla"; combinacao: string }
  | { acao: "listarJanelas" }
  | { acao: "focarApp"; app: string }
  | { acao: "abrirApp"; app: string }
  | { acao: "gravar"; operacao: "iniciar" | "parar" };

/** A resposta do Electron: depende da ação (ver `ResultadoDaCaptura` e `AppEmFoco`). */
export type ResultadoDoComputador = Readonly<Record<string, unknown>>;

export interface AppEmFoco {
  app: string;
  titulo: string;
}

export interface ResultadoDaCaptura extends AppEmFoco {
  imagemPngBase64: string;
  largura: number;
  altura: number;
}

/**
 * Por que o comando falhou. "sem_permissao": o macOS não deu ao app a permissão
 * do sistema (Acessibilidade ou Gravação de Tela); a mensagem diz qual ligar.
 */
export type MotivoDoErroDoComputador = "indisponivel" | "cancelado" | "tempo_esgotado" | "falhou" | "sem_permissao";

/** A permissão do macOS que o controle usa: Acessibilidade (mouse e teclado) ou Gravação de Tela (ver a tela). */
export type PermissaoDoComputador = "acessibilidade" | "gravacaoDeTela";

export const PERMISSOES_DO_COMPUTADOR: readonly PermissaoDoComputador[] = ["acessibilidade", "gravacaoDeTela"];

export class ErroDoComputador extends Error {
  /** `permissao`: só no "sem_permissao", qual permissão do macOS falta (ausente com um app antigo). */
  constructor(
    public readonly motivo: MotivoDoErroDoComputador,
    mensagem: string,
    public readonly permissao?: PermissaoDoComputador,
  ) {
    super(mensagem);
    this.name = "ErroDoComputador";
  }
}

export const MENSAGEM_DO_COMPUTADOR_SO_NO_DESKTOP = "O controle do computador só funciona no aplicativo desktop.";
export const MENSAGEM_DE_COMANDO_DO_COMPUTADOR_CANCELADO = "O comando do computador foi cancelado.";

/** Quem executa os comandos (o Electron, em produção). */
export interface ControleDoComputador {
  executar(orquestradorId: string, comando: ComandoDoComputador, sinal: AbortSignal): Promise<ResultadoDoComputador>;
}
