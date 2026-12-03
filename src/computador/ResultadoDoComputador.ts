import { ErroDoComputador } from "./ErroDoComputador";

export interface CapturaDeTela {
  readonly imagemBase64: string;
  readonly tipoDeMidia: string;
  readonly largura: number;
  readonly altura: number;
  /** Pixels reais da tela / pixels da imagem. O app converte as coordenadas recebidas por ela. */
  readonly escala: number;
}

export interface JanelaAberta {
  readonly titulo: string;
  readonly app: string;
}

/** O que o computador devolveu (objeto de valor): captura, janelas ou uma descrição do que foi feito. */
export interface ResultadoDoComputador {
  readonly captura?: CapturaDeTela;
  readonly janelas?: readonly JanelaAberta[];
  readonly descricao?: string;
}

function numeroPositivo(valor: unknown): number | null {
  return typeof valor === "number" && Number.isFinite(valor) && valor > 0 ? valor : null;
}

/**
 * Converte a resposta do app no resultado do domínio.
 *
 * @throws ErroDoComputador `falha` quando a resposta não tem o formato esperado.
 */
export function criarResultadoDoComputador(bruto: unknown): ResultadoDoComputador {
  if (typeof bruto !== "object" || bruto === null) {
    throw new ErroDoComputador("falha", "Resposta inválida do controle do computador.");
  }
  const dados = bruto as Record<string, unknown>;
  const resultado: { captura?: CapturaDeTela; janelas?: readonly JanelaAberta[]; descricao?: string } = {};

  if (typeof dados["imagemBase64"] === "string") {
    const largura = numeroPositivo(dados["largura"]);
    const altura = numeroPositivo(dados["altura"]);
    const escala = numeroPositivo(dados["escala"]);
    if (dados["imagemBase64"] === "" || largura === null || altura === null || escala === null) {
      throw new ErroDoComputador("falha", "Captura de tela inválida.");
    }
    const tipoDeMidia = typeof dados["mimeType"] === "string" && dados["mimeType"] !== "" ? dados["mimeType"] : "image/jpeg";
    resultado.captura = { imagemBase64: dados["imagemBase64"], tipoDeMidia, largura, altura, escala };
  }
  if (Array.isArray(dados["janelas"])) {
    resultado.janelas = dados["janelas"].flatMap((item: unknown): JanelaAberta[] => {
      if (typeof item !== "object" || item === null) return [];
      const janela = item as Record<string, unknown>;
      if (typeof janela["titulo"] !== "string") return [];
      return [{ titulo: janela["titulo"], app: typeof janela["app"] === "string" ? janela["app"] : "" }];
    });
  }
  if (typeof dados["descricao"] === "string" && dados["descricao"] !== "") resultado.descricao = dados["descricao"];
  return Object.freeze(resultado);
}
