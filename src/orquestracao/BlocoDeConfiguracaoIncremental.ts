import { createHash } from "node:crypto";

/**
 * Economia de tokens do bloco `<configuracao-do-pedido>` no Claude Code: a
 * conversa segue com `--resume`, então o histórico já guarda o bloco anterior.
 * O primeiro pedido da sessão leva o bloco completo; os seguintes, só uma linha
 * ("sem mudanças") ou as linhas alteradas. O bloco completo volta ao mudar a
 * sessão, o motor, o modelo ou a conta, depois de o Claude Code compactar o
 * histórico e a cada `PEDIDOS_ATE_REENVIAR_BLOCO` pedidos, por segurança.
 */
export const PEDIDOS_ATE_REENVIAR_BLOCO = 10;

/** O último bloco completo enviado à sessão, guardado junto do estado dela. */
export interface EstadoDoBloco {
  /** Sessão, motor, modelo e conta a que o bloco pertence; mudou, vai completo. */
  chave: string;
  hash: string;
  /** As linhas do bloco completo (sem as marcas), base da comparação. */
  linhas: string[];
  /** Pedidos enviados desde o último bloco completo, contando o próprio. */
  pedidos: number;
}

export interface ControleDoBloco {
  /** O estado gravado; nulo/ausente (ou sessão ainda sem histórico): bloco completo. */
  anterior: EstadoDoBloco | null | undefined;
  chave: string;
  /** Recebe o estado a gravar depois do pedido. */
  registrar: (estado: EstadoDoBloco) => void;
}

export interface BlocoDecidido {
  completo: boolean;
  /** Só no bloco reduzido: as linhas de dentro das marcas. */
  reduzido: string[];
}

export function hashDasLinhas(linhas: readonly string[]): string {
  return createHash("sha256").update(linhas.join("\n")).digest("hex");
}

export function chaveDoBloco(partes: readonly (string | null | undefined)[]): string {
  return partes.map((parte) => parte ?? "").join("|");
}

function resumida(linha: string): string {
  const aparada = linha.trim();
  return aparada.length > 80 ? `${aparada.slice(0, 80)}…` : aparada;
}

/** Diferença entre dois blocos, como multiconjuntos de linhas (a ordem não conta). */
function diferencas(antes: readonly string[], depois: readonly string[]): { novas: string[]; removidas: string[] } {
  const contagem = new Map<string, number>();
  for (const linha of antes) {
    contagem.set(linha, (contagem.get(linha) ?? 0) + 1);
  }
  const novas: string[] = [];
  for (const linha of depois) {
    const restante = contagem.get(linha) ?? 0;
    if (restante > 0) {
      contagem.set(linha, restante - 1);
    } else if (linha.trim() !== "") {
      novas.push(linha);
    }
  }
  const removidas: string[] = [];
  for (const [linha, restante] of contagem) {
    if (restante > 0 && linha.trim() !== "") {
      removidas.push(linha);
    }
  }
  return { novas, removidas };
}

/**
 * Decide o que vai no lugar do bloco e registra o novo estado. Sem controle
 * (motores fora do Claude Code), sempre o bloco completo.
 */
export function decidirBloco(linhas: readonly string[], controle: ControleDoBloco | null): BlocoDecidido {
  if (controle === null) {
    return { completo: true, reduzido: [] };
  }
  const anterior = controle.anterior;
  const valido =
    anterior !== null &&
    anterior !== undefined &&
    anterior.chave === controle.chave &&
    anterior.pedidos < PEDIDOS_ATE_REENVIAR_BLOCO &&
    Array.isArray(anterior.linhas);
  if (!valido) {
    controle.registrar({ chave: controle.chave, hash: hashDasLinhas(linhas), linhas: [...linhas], pedidos: 1 });
    return { completo: true, reduzido: [] };
  }
  controle.registrar({ ...anterior, pedidos: anterior.pedidos + 1 });
  const hash = hashDasLinhas(linhas);
  if (hash === anterior.hash) {
    return { completo: false, reduzido: [] };
  }
  const { novas, removidas } = diferencas(anterior.linhas, linhas);
  return {
    completo: false,
    reduzido: [
      "Alteração do último bloco completo (o que não aparece aqui segue como estava; \"-\" é o que deixou de valer):",
      ...novas.map((linha) => `+ ${linha}`),
      ...removidas.map((linha) => `- ${resumida(linha)}`),
    ],
  };
}

/** Lê o estado gravado no `orquestrador.json`; qualquer dado fora do formato vale ausência (bloco completo). */
export function estadoDoBlocoDosDados(dados: unknown): EstadoDoBloco | null {
  if (typeof dados !== "object" || dados === null) {
    return null;
  }
  const { chave, hash, linhas, pedidos } = dados as Record<string, unknown>;
  if (
    typeof chave !== "string" ||
    typeof hash !== "string" ||
    typeof pedidos !== "number" ||
    !Array.isArray(linhas) ||
    !linhas.every((linha) => typeof linha === "string")
  ) {
    return null;
  }
  return { chave, hash, linhas: [...(linhas as string[])], pedidos };
}
