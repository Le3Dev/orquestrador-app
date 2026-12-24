/**
 * Como cada Subagente aparece no canvas: um bixinho em pixel art.
 *
 * A aparência sai do id do Subagente, sempre igual para o mesmo id — o
 * bixinho que aparece no mapa é o mesmo citado no terminal, e continua o
 * mesmo depois de recarregar a página.
 */

export const FORMAS = ["gota", "robo", "fantasma"] as const;
export const ACESSORIOS = ["nenhum", "antena", "chapeu", "oculos", "broto"] as const;
export const CORES = ["laranja", "kraft", "azul", "verde", "creme"] as const;
/** Laranja, a cor do Claude, aparece com o dobro da frequência das outras. */
const PALETA = ["laranja", "laranja", "kraft", "azul", "verde", "creme"] as const;

export type FormaDoBixinho = (typeof FORMAS)[number];
export type AcessorioDoBixinho = (typeof ACESSORIOS)[number];
export type CorDoBixinho = (typeof CORES)[number];

export interface AparenciaDoBixinho {
  readonly nome: string;
  readonly forma: FormaDoBixinho;
  readonly acessorio: AcessorioDoBixinho;
  readonly cor: CorDoBixinho;
}

const NOMES = [
  "Bit", "Byte", "Pixel", "Nibble", "Pip", "Kilo", "Chip", "Cache", "Loop", "Tick", "Ping", "Pong",
  "Hash", "Lambda", "Fork", "Patch", "Merge", "Stack", "Heap", "Token", "Glyph", "Bolt", "Mega", "Giga",
] as const;

/** FNV-1a: espalha bem ids parecidos (os ids de Subagente diferem em poucos caracteres). */
function espalhar(texto: string): number {
  let valor = 2166136261;
  for (const caractere of texto) {
    valor ^= caractere.codePointAt(0) ?? 0;
    valor = Math.imul(valor, 16777619);
  }
  return valor >>> 0;
}

function escolher<Item>(opcoes: readonly [Item, ...Item[]], semente: number): Item {
  return opcoes[semente % opcoes.length] ?? opcoes[0];
}

/**
 * Aparências já calculadas, por id do Subagente. Devolver sempre o mesmo
 * objeto deixa o `memo` do desenho funcionar: com um objeto novo a cada
 * chamada, cada evento redesenhava as ~150 células de cada bixinho. Tem teto
 * para não crescer sem fim numa aba aberta por dias.
 */
const APARENCIAS = new Map<string, AparenciaDoBixinho>();
const LIMITE_DE_APARENCIAS = 1_000;

export function aparenciaDoBixinho(subagenteId: string): AparenciaDoBixinho {
  const guardada = APARENCIAS.get(subagenteId);
  if (guardada !== undefined) {
    return guardada;
  }
  const semente = espalhar(subagenteId);
  const aparencia: AparenciaDoBixinho = Object.freeze({
    nome: escolher(NOMES, semente),
    forma: escolher(FORMAS, semente >>> 5),
    acessorio: escolher(ACESSORIOS, semente >>> 10),
    cor: escolher(PALETA, semente >>> 15),
  });
  if (APARENCIAS.size >= LIMITE_DE_APARENCIAS) {
    // Sai a mais antiga (o Map guarda a ordem de inserção).
    const maisAntiga = APARENCIAS.keys().next();
    if (maisAntiga.done !== true) {
      APARENCIAS.delete(maisAntiga.value);
    }
  }
  APARENCIAS.set(subagenteId, aparencia);
  return aparencia;
}

/** O papel de um comando de terminal em segundo plano (igual ao `PAPEL_DO_COMANDO` do servidor). */
export const PAPEL_DO_COMANDO = "comando";

/**
 * O papel que dá nome ao bixinho: o de um subagente pronto (ou de outro tipo
 * com papel, como "revisor"). O executor comum, o workflow e os eventos
 * antigos, sem papel, não têm: o bixinho fica com o nome do bicho.
 */
export function papelQueNomeia(papel: string | null): string | null {
  return papel === null || papel === "executor" || papel === "workflow" || papel === PAPEL_DO_COMANDO ? null : papel;
}

/** A fala do balão "digita" no máximo isto, por mais longa que seja (o balão corta com reticências mesmo). */
const DURACAO_MAXIMA_DA_DIGITACAO_MS = 400;
const MS_POR_LETRA = 20;

/**
 * Como a fala do balão aparece digitada: quantos passos (letras) e quanto
 * tempo. 20 ms por letra, no máximo 400 ms, para falas longas não demorarem.
 * Sem texto, não há o que digitar (`passos` 0).
 */
export function digitacaoDaFala(texto: string): { passos: number; duracaoMs: number } {
  const passos = [...texto].length;
  return { passos, duracaoMs: Math.min(DURACAO_MAXIMA_DA_DIGITACAO_MS, passos * MS_POR_LETRA) };
}

/** O nome do bixinho no rótulo do nó e no log do terminal: o papel que nomeia ou o nome do bicho. */
export function nomeDoBixinho(subagenteId: string, papel: string | null): string {
  return papelQueNomeia(papel) ?? aparenciaDoBixinho(subagenteId).nome;
}
