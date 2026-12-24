import { useCallback, useLayoutEffect, useRef, useState } from "react";

import type { VinculoDto } from "../api/tipos";
import { prefereMovimentoReduzido } from "../canvas/entrega";
import type { ArestaDoCanvas, NoDoCanvas, TracoDaLinha } from "../canvas/nos";
import { idDaArestaDoVinculo } from "../canvas/vinculos";

/** Quanto a linha leva para se desenhar ao ligar e para se recolher ao desligar: os mesmos do CSS. */
export const DURACAO_DO_DESENHO_MS = 420;
export const DURACAO_DO_RECOLHER_MS = 350;
/** Quanto um vínculo pedido pelo usuário espera chegar na lista para se desenhar (a lista vem do servidor). */
const ESPERA_PELO_VINCULO_MS = 10_000;

const NENHUM = new Map<string, TracoDaLinha>();

function chaveDoPar(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * As linhas que o usuário acabou de ligar, para se desenharem uma vez da origem ao destino: as ligações são
 * marcadas na hora (`marcarLigacao`, pelo id da linha); o vínculo é pedido ao servidor, então fica esperando
 * (`esperarVinculo`) e se desenha quando chega na lista. Abrir o canvas, recarregar ou a consulta periódica não
 * desenham nada. Com o reduzir movimento, nada se desenha (a linha só aparece).
 */
export function useLinhasQueNascem(vinculos: readonly VinculoDto[]): {
  tracos: ReadonlyMap<string, TracoDaLinha>;
  marcarLigacao: (arestaId: string, traco: TracoDaLinha) => void;
  esperarVinculo: (origemId: string, destinoId: string) => void;
} {
  const [tracos, setTracos] = useState<ReadonlyMap<string, TracoDaLinha>>(NENHUM);
  const esperando = useRef(new Map<string, { origemId: string; ate: number }>());
  const conhecidos = useRef<ReadonlySet<string> | null>(null);

  const marcarLigacao = useCallback((arestaId: string, traco: TracoDaLinha) => {
    if (prefereMovimentoReduzido()) {
      return;
    }
    setTracos((atuais) => new Map(atuais).set(arestaId, traco));
    setTimeout(() => {
      setTracos((atuais) => {
        if (!atuais.has(arestaId)) {
          return atuais;
        }
        const proximos = new Map(atuais);
        proximos.delete(arestaId);
        return proximos.size === 0 ? NENHUM : proximos;
      });
    }, DURACAO_DO_DESENHO_MS + 80);
  }, []);

  const esperarVinculo = useCallback((origemId: string, destinoId: string) => {
    esperando.current.set(chaveDoPar(origemId, destinoId), { origemId, ate: Date.now() + ESPERA_PELO_VINCULO_MS });
  }, []);

  // De layout: a linha nova já pinta se desenhando, sem um quadro inteira antes.
  useLayoutEffect(() => {
    const anteriores = conhecidos.current;
    conhecidos.current = new Set(vinculos.map((vinculo) => vinculo.id));
    if (anteriores === null || esperando.current.size === 0) {
      return;
    }
    const agora = Date.now();
    for (const vinculo of vinculos) {
      if (anteriores.has(vinculo.id)) {
        continue;
      }
      const par = chaveDoPar(vinculo.orquestradorAId, vinculo.orquestradorBId);
      const espera = esperando.current.get(par);
      if (espera === undefined) {
        continue;
      }
      esperando.current.delete(par);
      if (espera.ate >= agora) {
        marcarLigacao(
          idDaArestaDoVinculo(vinculo.id),
          espera.origemId === vinculo.orquestradorAId ? "nascendo" : "nascendo-ao-contrario",
        );
      }
    }
  }, [vinculos, marcarLigacao]);

  return { tracos, marcarLigacao, esperarVinculo };
}

/** As linhas que o usuário liga e desliga: as ligações e os vínculos. */
function ehLinhaLigada(aresta: ArestaDoCanvas): boolean {
  return aresta.type === "ligacao" || aresta.type === "vinculo";
}

/** A cópia da linha que some: se recolhe até a origem, sem clique, sem pulso nem luz. */
function comoFantasma(aresta: ArestaDoCanvas): ArestaDoCanvas {
  const classes = (aresta.className ?? "")
    .split(/\s+/)
    .filter((classe) => classe !== "" && !classe.startsWith("aresta-nascendo") && !classe.startsWith("vinculo-"));
  return {
    ...aresta,
    className: [...classes, "aresta-saindo"].join(" "),
    data: { traco: "saindo" },
    selected: false,
    selectable: false,
    focusable: false,
  } as ArestaDoCanvas;
}

/**
 * As linhas que acabaram de ser desligadas (ligação desfeita, vínculo desfeito, aqui ou por fora), por
 * `DURACAO_DO_RECOLHER_MS`, para se recolherem até a origem antes de sumir. Só as que sumiram com as duas
 * janelas ainda no canvas: fechar uma janela leva a linha junto, sem animar. Com o reduzir movimento, nenhuma.
 *
 * `linhas`: as linhas de agora (as outras são ignoradas); `nos`: os nós de agora.
 */
export function useLinhasQueSaem(linhas: readonly ArestaDoCanvas[], nos: readonly NoDoCanvas[]): readonly ArestaDoCanvas[] {
  const [fantasmas, setFantasmas] = useState<readonly ArestaDoCanvas[]>([]);
  const ultimas = useRef({ linhas, nos });
  const anteriores = useRef(new Map<string, ArestaDoCanvas>());
  const chave = linhas
    .filter(ehLinhaLigada)
    .map((linha) => linha.id)
    .join("\n");

  useLayoutEffect(() => {
    ultimas.current = { linhas, nos };
  });

  useLayoutEffect(() => {
    const atuais = new Map(ultimas.current.linhas.filter(ehLinhaLigada).map((linha) => [linha.id, linha]));
    const sumiram = [...anteriores.current.values()].filter((linha) => !atuais.has(linha.id));
    anteriores.current = atuais;
    if (sumiram.length === 0 || prefereMovimentoReduzido()) {
      return;
    }
    const existentes = new Set(ultimas.current.nos.map((no) => no.id));
    const novos = sumiram
      .filter((linha) => existentes.has(linha.source) && existentes.has(linha.target))
      .map(comoFantasma);
    if (novos.length === 0) {
      return;
    }
    const ids = new Set(novos.map((fantasma) => fantasma.id));
    setFantasmas((atuais) => [...atuais.filter((fantasma) => !ids.has(fantasma.id)), ...novos]);
    setTimeout(() => {
      setFantasmas((atuais) => {
        const restantes = atuais.filter((fantasma) => !novos.includes(fantasma));
        return restantes.length === atuais.length ? atuais : restantes;
      });
    }, DURACAO_DO_RECOLHER_MS + 50);
  }, [chave]);

  return fantasmas;
}
