import { useEffect, useRef, useState } from "react";

import { avisarFimDoPedido } from "../canvas/notificacaoDoPedido";
import { tocarSomDaPergunta, tocarSomDoErro, tocarSomDoTermino } from "../canvas/somDaPergunta";
import { eventoAoVivo } from "../enderecosLocais";
import type { PreferenciasDaTela } from "./usePreferenciasDaTela";

const DURACAO_DO_BALANCO_MS = 700;

/** O aviso do fim do pedido: a pergunta pendente, o término sem perguntas ou o erro. */
export type SomDoTurno = "pergunta" | "termino" | "erro";

/** As preferências que ligam cada som. */
export type SonsLigados = Pick<PreferenciasDaTela, "somDaPergunta" | "somDoTermino" | "somDoErro">;

const PREFERENCIA_DO_SOM: Record<SomDoTurno, keyof SonsLigados> = {
  pergunta: "somDaPergunta",
  termino: "somDoTermino",
  erro: "somDoErro",
};

const TOCAR: Record<SomDoTurno, () => void> = {
  pergunta: tocarSomDaPergunta,
  termino: tocarSomDoTermino,
  erro: tocarSomDoErro,
};

type TurnoDoAviso = { id: string; situacao: string; perguntas?: readonly unknown[]; encerradoEm: string | null };

/** O pedido que terminou com perguntas ainda sem resposta: o último, concluído e com perguntas. */
export function perguntaPendenteDoTurno(turno: TurnoDoAviso | undefined): { chave: string; aoVivo: boolean } | null {
  if (turno === undefined || turno.situacao !== "concluido" || (turno.perguntas?.length ?? 0) === 0) {
    return null;
  }
  return { chave: turno.id, aoVivo: turno.encerradoEm !== null && eventoAoVivo(turno.encerradoEm, Date.now()) };
}

/**
 * Qual som o fim do pedido pede: concluído com perguntas, o da pergunta; concluído
 * sem perguntas, o do término; falhou ou interrompido, o do erro. Cancelado (foi o
 * usuário), pausado e em andamento ficam em silêncio.
 */
export function somDoFimDoTurno(situacao: string, temPerguntas: boolean): SomDoTurno | null {
  if (situacao === "concluido") {
    return temPerguntas ? "pergunta" : "termino";
  }
  if (situacao === "falhou" || situacao === "interrompido") {
    return "erro";
  }
  return null;
}

/** O fim do último pedido e o som dele; nulo enquanto ele não terminou (ou se termina em silêncio). */
export function avisoDoFimDoTurno(
  turno: TurnoDoAviso | undefined,
): { chave: string; som: SomDoTurno; aoVivo: boolean } | null {
  if (turno === undefined) {
    return null;
  }
  const som = somDoFimDoTurno(turno.situacao, (turno.perguntas?.length ?? 0) > 0);
  if (som === null) {
    return null;
  }
  return { chave: turno.id, som, aoVivo: turno.encerradoEm !== null && eventoAoVivo(turno.encerradoEm, Date.now()) };
}

/** O que a notificação do computador cita: o Orquestrador, o nome dele e o começo da resposta. */
export type DadosDaNotificacao = { orquestradorId: string; nome: string; trecho: string };

/**
 * O que acontece uma vez, quando um pedido termina com o terminal no canvas
 * (aberto, minimizado ou fora da tela): com a preferência do som ligada, toca o
 * aviso dele; numa pergunta nova, o nó também balança (`balancando`); com
 * `notificacaoNoComputador` ligada e `lerNotificacao`, pede ao app desktop a
 * notificação do sistema (o app só mostra com a janela fora de foco). Um fim que
 * já estava lá ao abrir (histórico) não avisa; o mesmo pedido nunca avisa duas
 * vezes, mesmo se o som for ligado depois.
 *
 * `lerNotificacao` só é chamada no fim do pedido: o trecho da resposta não é
 * calculado a cada renderização.
 */
export function useAvisoDoTurno(
  fim: { chave: string; som: SomDoTurno; aoVivo: boolean } | null,
  sons: SonsLigados & Partial<Pick<PreferenciasDaTela, "notificacaoNoComputador">>,
  lerNotificacao?: (tipo: SomDoTurno) => DadosDaNotificacao,
): { balancando: boolean } {
  const avisado = useRef<string | null>(null);
  const [balancandoDe, setBalancandoDe] = useState<string | null>(null);
  const chave = fim?.chave ?? null;
  const som = fim?.som ?? null;
  const aoVivo = fim?.aoVivo ?? false;
  const somLigado = som !== null && sons[PREFERENCIA_DO_SOM[som]];
  const notificacaoLigada = sons.notificacaoNoComputador === true;
  // Lida na hora do aviso: a função muda a cada renderização e não deve disparar o efeito.
  // Este efeito vem antes do aviso, então o aviso sempre lê a da renderização atual.
  const leitorDaNotificacao = useRef(lerNotificacao);
  useEffect(() => {
    leitorDaNotificacao.current = lerNotificacao;
  });

  useEffect(() => {
    if (chave === null || som === null || !aoVivo || avisado.current === chave) {
      return;
    }
    avisado.current = chave;
    if (som === "pergunta") {
      setBalancandoDe(chave);
    }
    if (somLigado) {
      TOCAR[som]();
    }
    const ler = leitorDaNotificacao.current;
    if (notificacaoLigada && ler !== undefined) {
      avisarFimDoPedido({ chave, tipo: som, ...ler(som) });
    }
  }, [chave, som, aoVivo, somLigado, notificacaoLigada]);

  // O balanço dura 0,5 s: a classe sai logo depois, para não repetir quando o canvas parar de mover.
  useEffect(() => {
    if (balancandoDe === null) {
      return;
    }
    const prazo = setTimeout(() => setBalancandoDe(null), DURACAO_DO_BALANCO_MS);
    return () => clearTimeout(prazo);
  }, [balancandoDe]);

  return { balancando: balancandoDe !== null && balancandoDe === chave };
}
