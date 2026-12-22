/** Um ponto no espaço da última imagem capturada (até 1280 px de largura). */
export interface PontoDaTela {
  x: number;
  y: number;
}

export const BOTOES_DO_MOUSE = ["esquerdo", "direito", "meio"] as const;
export const DIRECOES_DA_ROLAGEM = ["cima", "baixo", "esquerda", "direita"] as const;
/** O que dá para fazer com um elemento lido da janela (UI Automation / acessibilidade). */
export const OPERACOES_NO_ELEMENTO = ["clicar", "preencher", "alternar", "focar", "expandir"] as const;
export type OperacaoNoElemento = (typeof OPERACOES_NO_ELEMENTO)[number];
/** No máximo, quantos passos uma `sequencia` executa. */
export const MAXIMO_DE_PASSOS_DA_SEQUENCIA = 20;

/** Um passo de `sequencia`: só entrada e foco (nada de captura, leitura, gravação ou sequência aninhada). */
export type PassoDaSequencia =
  | ({ acao: "clicar"; botao?: (typeof BOTOES_DO_MOUSE)[number]; cliques?: 1 | 2 } & PontoDaTela)
  | ({ acao: "mover" } & PontoDaTela)
  | { acao: "arrastar"; de: PontoDaTela; para: PontoDaTela }
  | ({ acao: "rolar"; direcao: (typeof DIRECOES_DA_ROLAGEM)[number]; quantidade: number } & PontoDaTela)
  | { acao: "digitar"; texto: string }
  | { acao: "tecla"; combinacao: string }
  | { acao: "focarApp"; app: string }
  | { acao: "abrirApp"; app: string }
  | { acao: "acionar"; ref: number; operacao: OperacaoNoElemento; texto?: string };

/** Os comandos que o Electron executa no PC (`computador:comando`). `app` é o processo em minúsculas, sem ".exe". */
export type ComandoDoComputador =
  | PassoDaSequencia
  | { acao: "capturar" }
  | ({ acao: "appNoPonto" } & PontoDaTela)
  | { acao: "appEmPrimeiroPlano" }
  | { acao: "listarJanelas" }
  | { acao: "gravar"; operacao: "iniciar" | "parar" }
  | { acao: "lerJanela"; app?: string }
  | { acao: "sequencia"; passos: PassoDaSequencia[] };

/** Um elemento de `lerJanela`, já em coordenadas da imagem (como as da captura). */
export interface ElementoDaJanela {
  ref: number;
  papel: string;
  nome: string;
  valor?: string;
  habilitado: boolean;
  centro: PontoDaTela;
}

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

export class ErroDoComputador extends Error {
  constructor(
    public readonly motivo: "indisponivel" | "cancelado" | "tempo_esgotado" | "falhou",
    mensagem: string,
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
