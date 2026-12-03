import { ErroDoComputador } from "./ErroDoComputador";

export const BOTOES_DO_MOUSE = ["esquerdo", "direito", "meio"] as const;
export type BotaoDoMouse = (typeof BOTOES_DO_MOUSE)[number];

export const DIRECOES_DE_ROLAGEM_DO_COMPUTADOR = ["cima", "baixo", "esquerda", "direita"] as const;
export type DirecaoDeRolagemDoComputador = (typeof DIRECOES_DE_ROLAGEM_DO_COMPUTADOR)[number];

export const TAMANHO_MAXIMO_DO_TEXTO_DO_COMPUTADOR = 5000;
export const TAMANHO_MAXIMO_DO_TITULO_DA_JANELA = 300;
export const QUANTIDADE_MAXIMA_DE_TECLAS = 6;
export const TAMANHO_MAXIMO_DO_NOME_DE_TECLA = 30;
export const QUANTIDADE_MAXIMA_DE_ROLAGEM_DO_COMPUTADOR = 50;
export const MAIOR_COORDENADA = 100_000;

/**
 * Um comando que o agente manda ao computador (objeto de valor, imutável). A
 * única forma de obter um é `criarComandoDoComputador`, que valida e normaliza.
 * Coordenadas são em pixels da captura de tela mais recente.
 */
export type ComandoDoComputador =
  | { readonly acao: "capturar_tela" }
  | { readonly acao: "listar_janelas" }
  | { readonly acao: "focar_janela"; readonly titulo: string }
  | { readonly acao: "mover_mouse"; readonly x: number; readonly y: number }
  | { readonly acao: "clicar"; readonly x: number; readonly y: number; readonly botao: BotaoDoMouse; readonly duplo: boolean }
  | {
      readonly acao: "rolar";
      readonly x?: number;
      readonly y?: number;
      readonly direcao: DirecaoDeRolagemDoComputador;
      readonly quantidade: number;
    }
  | { readonly acao: "digitar"; readonly texto: string }
  | { readonly acao: "tecla"; readonly teclas: readonly string[] };

export type AcaoDoComputador = ComandoDoComputador["acao"];

export const ACOES_DO_COMPUTADOR: readonly AcaoDoComputador[] = [
  "capturar_tela",
  "listar_janelas",
  "focar_janela",
  "mover_mouse",
  "clicar",
  "rolar",
  "digitar",
  "tecla",
];

function invalido(mensagem: string): never {
  throw new ErroDoComputador("falha", mensagem);
}

function registro(bruto: unknown): Record<string, unknown> {
  if (typeof bruto !== "object" || bruto === null || Array.isArray(bruto)) {
    return invalido("O comando do computador deve ser um objeto.");
  }
  return bruto as Record<string, unknown>;
}

function coordenada(campo: string, valor: unknown): number {
  if (typeof valor !== "number" || !Number.isInteger(valor) || valor < 0 || valor > MAIOR_COORDENADA) {
    invalido(`"${campo}" deve ser um número inteiro de pixels, maior ou igual a 0 (coordenada da captura de tela mais recente).`);
  }
  return valor;
}

function coordenadaOpcional(campo: string, valor: unknown): number | undefined {
  if (valor === undefined || valor === null) return undefined;
  return coordenada(campo, valor);
}

function textoNaoVazio(campo: string, valor: unknown, maximo: number): string {
  if (typeof valor !== "string" || valor.trim() === "") invalido(`Informe "${campo}" (texto não vazio).`);
  if (valor.length > maximo) invalido(`"${campo}" passa de ${maximo} caracteres.`);
  return valor;
}

function criarClicar(dados: Record<string, unknown>): ComandoDoComputador {
  const botao = dados["botao"] ?? "esquerdo";
  if (typeof botao !== "string" || !(BOTOES_DO_MOUSE as readonly string[]).includes(botao)) {
    invalido(`"botao" deve ser um destes: ${BOTOES_DO_MOUSE.join(", ")}.`);
  }
  const duplo = dados["duplo"] ?? false;
  if (typeof duplo !== "boolean") invalido('"duplo" deve ser verdadeiro ou falso.');
  return {
    acao: "clicar",
    x: coordenada("x", dados["x"]),
    y: coordenada("y", dados["y"]),
    botao: botao as BotaoDoMouse,
    duplo,
  };
}

function criarRolar(dados: Record<string, unknown>): ComandoDoComputador {
  const direcao = dados["direcao"];
  if (typeof direcao !== "string" || !(DIRECOES_DE_ROLAGEM_DO_COMPUTADOR as readonly string[]).includes(direcao)) {
    invalido(`"direcao" deve ser uma destas: ${DIRECOES_DE_ROLAGEM_DO_COMPUTADOR.join(", ")}.`);
  }
  const quantidade = dados["quantidade"];
  if (
    typeof quantidade !== "number" ||
    !Number.isInteger(quantidade) ||
    quantidade < 1 ||
    quantidade > QUANTIDADE_MAXIMA_DE_ROLAGEM_DO_COMPUTADOR
  ) {
    invalido(`"quantidade" (de passos da roda do mouse) deve ser um inteiro entre 1 e ${QUANTIDADE_MAXIMA_DE_ROLAGEM_DO_COMPUTADOR}.`);
  }
  const x = coordenadaOpcional("x", dados["x"]);
  const y = coordenadaOpcional("y", dados["y"]);
  if ((x === undefined) !== (y === undefined)) invalido('Informe "x" e "y" juntos, ou nenhum dos dois.');
  return {
    acao: "rolar",
    ...(x !== undefined && y !== undefined ? { x, y } : {}),
    direcao: direcao as DirecaoDeRolagemDoComputador,
    quantidade,
  };
}

function criarTecla(dados: Record<string, unknown>): ComandoDoComputador {
  const teclas = dados["teclas"];
  if (!Array.isArray(teclas) || teclas.length === 0 || teclas.length > QUANTIDADE_MAXIMA_DE_TECLAS) {
    return invalido(`"teclas" deve ser uma lista de 1 a ${QUANTIDADE_MAXIMA_DE_TECLAS} nomes de tecla, ex.: ["control","c"].`);
  }
  const nomes = teclas.map((tecla) => textoNaoVazio("teclas", tecla, TAMANHO_MAXIMO_DO_NOME_DE_TECLA).trim());
  return { acao: "tecla", teclas: Object.freeze(nomes) };
}

/**
 * Valida o que o agente mandou e devolve o comando imutável.
 *
 * @throws ErroDoComputador `falha` quando um campo falta ou foge da regra.
 */
export function criarComandoDoComputador(bruto: unknown): ComandoDoComputador {
  const dados = registro(bruto);
  const acao = dados["acao"];
  let comando: ComandoDoComputador;
  switch (acao) {
    case "capturar_tela":
    case "listar_janelas":
      comando = { acao };
      break;
    case "focar_janela":
      comando = { acao, titulo: textoNaoVazio("titulo", dados["titulo"], TAMANHO_MAXIMO_DO_TITULO_DA_JANELA).trim() };
      break;
    case "mover_mouse":
      comando = { acao, x: coordenada("x", dados["x"]), y: coordenada("y", dados["y"]) };
      break;
    case "clicar":
      comando = criarClicar(dados);
      break;
    case "rolar":
      comando = criarRolar(dados);
      break;
    case "digitar":
      comando = { acao, texto: textoNaoVazio("texto", dados["texto"], TAMANHO_MAXIMO_DO_TEXTO_DO_COMPUTADOR) };
      break;
    case "tecla":
      comando = criarTecla(dados);
      break;
    default:
      return invalido(`Ação desconhecida: ${typeof acao === "string" ? `"${acao}"` : "ação ausente"}.`);
  }
  return Object.freeze(comando);
}
