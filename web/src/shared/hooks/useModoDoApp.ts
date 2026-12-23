import { useEffect, useSyncExternalStore } from "react";

import { t } from "../../i18n";
import { api, mensagemDeErro } from "../api/cliente";
import { aplicarModoDoApp, ehModoDoApp, obterModoDoApp, ouvirModoDoApp, type ModoDoApp } from "../modoDoApp";

export type { ModoDoApp } from "../modoDoApp";

export interface UsoDoModoDoApp {
  modo: ModoDoApp;
  /** Troca o modo na hora (todos os componentes veem) e grava no servidor; se falhar, volta e preenche `erro`. */
  definirModo: (modo: ModoDoApp) => Promise<void>;
  /** Enquanto o primeiro `GET /preferencias` não volta (o `modo` é o último guardado). */
  carregando: boolean;
  /** A última falha ao ler ou trocar o modo, pronta para mostrar; `null` sem falha. */
  erro: string | null;
}

interface Estado {
  modo: ModoDoApp;
  carregando: boolean;
  erro: string | null;
}

let carregando = true;
let erro: string | null = null;
let carregamento: Promise<void> | null = null;
let foto: Estado = { modo: obterModoDoApp(), carregando, erro };
const ouvintes = new Set<() => void>();

function avisar(): void {
  const modo = obterModoDoApp();
  if (foto.modo !== modo || foto.carregando !== carregando || foto.erro !== erro) {
    foto = { modo, carregando, erro };
  }
  for (const ouvinte of ouvintes) ouvinte();
}

ouvirModoDoApp(avisar);

function assinar(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte);
  return () => {
    ouvintes.delete(ouvinte);
  };
}

const lerFoto = (): Estado => foto;

/** Lê o modo efetivo do servidor uma vez por janela. */
function carregar(): Promise<void> {
  carregamento ??= (async () => {
    try {
      const { modoDoApp } = await api.lerPreferencias();
      if (ehModoDoApp(modoDoApp)) aplicarModoDoApp(modoDoApp);
      erro = null;
    } catch (falha) {
      erro = t("comum.modoDoApp.naoCarregou", { motivo: mensagemDeErro(falha) });
    } finally {
      carregando = false;
      avisar();
    }
  })();
  return carregamento;
}

async function definirModo(modo: ModoDoApp): Promise<void> {
  const anterior = obterModoDoApp();
  aplicarModoDoApp(modo);
  try {
    const { modoDoApp } = await api.alterarPreferencias({ modoDoApp: modo });
    aplicarModoDoApp(ehModoDoApp(modoDoApp) ? modoDoApp : modo);
    erro = null;
  } catch (falha) {
    aplicarModoDoApp(anterior);
    erro = t("comum.modoDoApp.naoTrocou", { motivo: mensagemDeErro(falha) });
  }
  avisar();
}

/** O Modo do app ("simples" ou "avancado"), compartilhado por todos os componentes da janela. */
export function useModoDoApp(): UsoDoModoDoApp {
  const estado = useSyncExternalStore(assinar, lerFoto, lerFoto);
  useEffect(() => {
    void carregar();
  }, []);
  return { modo: estado.modo, carregando: estado.carregando, erro: estado.erro, definirModo };
}

/** Só para testes: esquece o carregamento, para o próximo `useModoDoApp` ler o servidor de novo. */
export function reiniciarModoDoAppParaTestes(): void {
  carregando = true;
  erro = null;
  carregamento = null;
  avisar();
}
