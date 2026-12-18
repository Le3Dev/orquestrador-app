import { useEffect, useState } from "react";

import { api } from "../api/cliente";
import type { ComandoDoPrompt } from "../api/tipos";

/**
 * A lista de comandos de barra de cada Orquestrador, guardada por `chave` (o motor e o último fim de turno): muda
 * o motor ou termina um pedido (uma skill nova pode ter aparecido), e a próxima "/" busca de novo.
 */
const guardadas = new Map<string, { chave: string; comandos: readonly ComandoDoPrompt[] }>();
const buscando = new Map<string, Promise<readonly ComandoDoPrompt[]>>();

/** Só para os testes: esquece as listas guardadas. */
export function esquecerComandosGuardados(): void {
  guardadas.clear();
  buscando.clear();
}

function buscar(orquestradorId: string, chave: string): Promise<readonly ComandoDoPrompt[]> {
  const idDaBusca = `${orquestradorId}\n${chave}`;
  const emAndamento = buscando.get(idDaBusca);
  if (emAndamento !== undefined) {
    return emAndamento;
  }
  const busca = api
    .listarComandos(orquestradorId)
    .then((lista) => {
      guardadas.set(orquestradorId, { chave, comandos: lista.comandos });
      return lista.comandos;
    })
    .finally(() => buscando.delete(idDaBusca));
  buscando.set(idDaBusca, busca);
  return busca;
}

export interface ComandosDoServidor {
  /** `null` antes de chegar, sem Orquestrador ou se a busca falhou. */
  comandos: readonly ComandoDoPrompt[] | null;
  carregando: boolean;
  falhou: boolean;
}

/**
 * Os comandos do servidor para o prompt deste Orquestrador. Só busca quando `ativo` (a "/" foi digitada), para
 * a janela não chamar o servidor à toa; a lista fica guardada por `chave`.
 */
export function useComandosDoPrompt(orquestradorId: string | undefined, chave: string, ativo: boolean): ComandosDoServidor {
  const guardada = orquestradorId === undefined ? undefined : guardadas.get(orquestradorId);
  const valida = guardada !== undefined && guardada.chave === chave ? guardada.comandos : null;
  const [estado, setEstado] = useState<{ chave: string; falhou: boolean; versao: number }>({
    chave,
    falhou: false,
    versao: 0,
  });
  const falhou = estado.chave === chave && estado.falhou;

  useEffect(() => {
    if (orquestradorId === undefined || !ativo || valida !== null || falhou) {
      return undefined;
    }
    let vivo = true;
    buscar(orquestradorId, chave).then(
      () => vivo && setEstado((atual) => ({ chave, falhou: false, versao: atual.versao + 1 })),
      () => vivo && setEstado((atual) => ({ chave, falhou: true, versao: atual.versao + 1 })),
    );
    return () => {
      vivo = false;
    };
  }, [orquestradorId, chave, ativo, valida, falhou]);

  return {
    comandos: valida,
    carregando: orquestradorId !== undefined && ativo && valida === null && !falhou,
    falhou,
  };
}
