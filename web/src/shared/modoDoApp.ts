/**
 * O Modo do app na tela: "simples" (pessoas que não programam: vocabulário do dia a dia, menos opções) ou
 * "avancado". Estado único da janela, sem dependências, para a tradução (`t`) e o `useModoDoApp` lerem o mesmo valor.
 * O servidor é a fonte da verdade (`GET/PATCH /preferencias`); o último valor fica guardado no navegador para a
 * primeira pintura já sair no modo certo.
 */
export type ModoDoApp = "simples" | "avancado";

const CHAVE_DO_MODO = "orquestrador.modoDoApp";

export function ehModoDoApp(valor: unknown): valor is ModoDoApp {
  return valor === "simples" || valor === "avancado";
}

function lerGuardado(): ModoDoApp {
  try {
    const guardado = localStorage.getItem(CHAVE_DO_MODO);
    return ehModoDoApp(guardado) ? guardado : "avancado";
  } catch {
    return "avancado";
  }
}

let atual: ModoDoApp | null = null;
const ouvintes = new Set<() => void>();

/** O modo atual (o guardado até o servidor responder). */
export function obterModoDoApp(): ModoDoApp {
  atual ??= lerGuardado();
  return atual;
}

/** Troca o modo na tela (sem falar com o servidor) e avisa quem ouve. */
export function aplicarModoDoApp(modo: ModoDoApp): void {
  if (obterModoDoApp() === modo) return;
  atual = modo;
  try {
    localStorage.setItem(CHAVE_DO_MODO, modo);
  } catch {
    // Sem localStorage o modo vale só nesta janela.
  }
  for (const ouvinte of ouvintes) ouvinte();
}

export function ouvirModoDoApp(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte);
  return () => {
    ouvintes.delete(ouvinte);
  };
}

/** Só para testes: fixa o modo sem guardar (null volta a ler o guardado). */
export function fixarModoDoAppParaTestes(modo: ModoDoApp | null): void {
  atual = modo;
  for (const ouvinte of ouvintes) ouvinte();
}
