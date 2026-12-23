import { useEffect, useState, useSyncExternalStore } from "react";

import type { Fala, Reuniao } from "../api/reunioes";
import { type DependenciasDaGravacao, type EstadoDaGravacao, GravacaoDaReuniao } from "./gravacaoDaReuniao";

export type { EstadoDaGravacao } from "./gravacaoDaReuniao";

export interface GravacaoDaReuniaoNaTela {
  /** false sem a transcrição local; fora do Windows continua true, só com o microfone. */
  disponivel: boolean;
  /** Por que não dá para gravar, ou por que só o microfone é gravado. */
  motivoIndisponivel?: string;
  estado: EstadoDaGravacao;
  /** Tempo de gravação, em segundos. */
  segundos: number;
  /** As falas já transcritas, em ordem. */
  falasAoVivo: Fala[];
  /** A reunião no servidor (com a ata quando `estado === "pronta"`). */
  reuniao?: Reuniao;
  /** Erro (estado "erro") ou aviso durante a gravação (ex.: uma das fontes parou). */
  erro?: string;
  /** Comece só depois de a pessoa confirmar que avisou os participantes. */
  iniciar(titulo?: string): Promise<void>;
  /** Para a gravação e acompanha a ata até ficar pronta. */
  parar(): Promise<void>;
}

/**
 * Assistente de reuniões e ligações: grava o som do computador e o microfone,
 * transcreve localmente ao vivo e, ao parar, entrega a ata. Ao desmontar a
 * tela durante a gravação, ela é parada (a ata continua no servidor).
 */
export function useGravacaoDaReuniao(dependencias?: DependenciasDaGravacao): GravacaoDaReuniaoNaTela {
  const [gravacao] = useState(() => new GravacaoDaReuniao(dependencias));
  const instantaneo = useSyncExternalStore(gravacao.assinar, gravacao.ler);
  useEffect(() => gravacao.descartar, [gravacao]);

  return {
    disponivel: instantaneo.disponivel,
    ...(instantaneo.motivoIndisponivel === undefined ? {} : { motivoIndisponivel: instantaneo.motivoIndisponivel }),
    estado: instantaneo.estado,
    segundos: instantaneo.segundos,
    falasAoVivo: instantaneo.falasAoVivo as Fala[],
    ...(instantaneo.reuniao === undefined ? {} : { reuniao: instantaneo.reuniao }),
    ...(instantaneo.erro === undefined ? {} : { erro: instantaneo.erro }),
    iniciar: gravacao.iniciar,
    parar: gravacao.parar,
  };
}
