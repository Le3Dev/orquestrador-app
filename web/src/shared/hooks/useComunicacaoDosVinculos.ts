import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { prefereMovimentoReduzido } from "../canvas/entrega";
import {
  chaveDaComunicacao,
  comunicacoesNovas,
  DURACAO_DO_ANEL_MS,
  DURACAO_DO_APAGAR_MS,
  DURACAO_DO_PULSO_MS,
  type EfeitoNaLinhaDoVinculo,
  ESPERA_PELO_TRABALHO_MS,
  luzApaga,
  type LuzDoVinculo,
  MAXIMO_ACESA_MS,
} from "../canvas/comunicacao";
import type { EstadoDaConversa } from "../estado/aplicarEvento";

type Pulso = { chave: string; deId: string };

const NENHUM = new Map<string, never>();

/** O mapa sem a chave; o mesmo mapa quando ela não estava lá (ou já mudou: `aindaE` diz se é a mesma). */
function sem<T>(mapa: ReadonlyMap<string, T>, chave: string, aindaE: (valor: T) => boolean = () => true): ReadonlyMap<string, T> {
  const valor = mapa.get(chave);
  if (valor === undefined || !aindaE(valor)) {
    return mapa;
  }
  const proximo = new Map(mapa);
  proximo.delete(chave);
  return proximo.size === 0 ? NENHUM : proximo;
}

/**
 * A comunicação dos vínculos na tela (`shared/canvas/comunicacao.ts`): lê as comunicações que chegam nas
 * conversas (uma vez cada, só as recentes), e devolve o efeito em cada linha de vínculo (pelo id do vínculo) e
 * as bolinhas que piscam agora (pelo id do Orquestrador, com uma chave nova a cada chegada).
 *
 * `idsTrabalhando`: os Orquestradores trabalhando num turno agora. A linha de uma mensagem fica acesa enquanto
 * o destino trabalha e apaga quando ele para (ou não começa, ou passa do máximo). Com o reduzir movimento, sem
 * pulso nem anel: só a luz, que troca de cor.
 *
 * Os timers não são desfeitos ao desmontar: só trocam o estado (sem efeito depois de desmontado), e a dupla
 * montagem do StrictMode não deixa um pulso preso.
 */
export function useComunicacaoDosVinculos(
  conversas: ReadonlyMap<string, EstadoDaConversa>,
  idsTrabalhando: readonly string[],
): { efeitos: ReadonlyMap<string, EfeitoNaLinhaDoVinculo>; chegadas: ReadonlyMap<string, string> } {
  const vistas = useRef(new Set<string>());
  const [pulsos, setPulsos] = useState<ReadonlyMap<string, Pulso>>(NENHUM);
  const [luzes, setLuzes] = useState<ReadonlyMap<string, LuzDoVinculo>>(NENHUM);
  const [apagando, setApagando] = useState<ReadonlyMap<string, LuzDoVinculo>>(NENHUM);
  const [chegadas, setChegadas] = useState<ReadonlyMap<string, string>>(NENHUM);
  // As luzes e quem trabalha, lidas na hora pelos timers.
  const luzesAtuais = useRef<ReadonlyMap<string, LuzDoVinculo>>(NENHUM);
  const trabalhandoAtual = useRef<ReadonlySet<string>>(new Set(idsTrabalhando));

  const trocarLuzes = useCallback((proximas: ReadonlyMap<string, LuzDoVinculo>) => {
    luzesAtuais.current = proximas;
    setLuzes(proximas);
  }, []);

  /** Tira as luzes da lista e as deixa apagando por `DURACAO_DO_APAGAR_MS` (a transição do CSS). */
  const apagar = useCallback(
    (ids: readonly string[]) => {
      if (ids.length === 0) {
        return;
      }
      const restantes = new Map(luzesAtuais.current);
      const saindo = new Map<string, LuzDoVinculo>();
      for (const id of ids) {
        const luz = restantes.get(id);
        if (luz !== undefined) {
          saindo.set(id, luz);
          restantes.delete(id);
        }
      }
      trocarLuzes(restantes.size === 0 ? NENHUM : restantes);
      setApagando((atuais) => new Map([...atuais, ...saindo]));
      setTimeout(() => {
        setApagando((atuais) => {
          let proximas = atuais;
          for (const [id, luz] of saindo) {
            proximas = sem(proximas, id, (atual) => atual === luz);
          }
          return proximas;
        });
      }, DURACAO_DO_APAGAR_MS);
    },
    [trocarLuzes],
  );

  const conferir = useCallback(
    (vinculoId: string) => {
      const luz = luzesAtuais.current.get(vinculoId);
      if (luz !== undefined && luzApaga(luz, trabalhandoAtual.current, Date.now())) {
        apagar([vinculoId]);
      }
    },
    [apagar],
  );

  useEffect(() => {
    const novas = comunicacoesNovas(conversas, vistas.current, Date.now());
    if (novas.length === 0) {
      return;
    }
    const semMovimento = prefereMovimentoReduzido();
    for (const comunicacao of novas) {
      const { vinculoId, deId, paraId, natureza } = comunicacao;
      const chave = chaveDaComunicacao(comunicacao);
      if (!semMovimento) {
        setPulsos((atuais) => new Map(atuais).set(vinculoId, { chave, deId }));
        setTimeout(() => {
          setPulsos((atuais) => sem(atuais, vinculoId, (pulso) => pulso.chave === chave));
          setChegadas((atuais) => new Map(atuais).set(paraId, chave));
          setTimeout(() => setChegadas((atuais) => sem(atuais, paraId, (atual) => atual === chave)), DURACAO_DO_ANEL_MS);
        }, DURACAO_DO_PULSO_MS);
      }
      if (natureza === "mensagem") {
        const luz: LuzDoVinculo = { deId, paraId, desde: Date.now(), destinoTrabalhou: trabalhandoAtual.current.has(paraId) };
        trocarLuzes(new Map(luzesAtuais.current).set(vinculoId, luz));
        setApagando((atuais) => sem(atuais, vinculoId));
        setTimeout(() => conferir(vinculoId), ESPERA_PELO_TRABALHO_MS);
        setTimeout(() => conferir(vinculoId), MAXIMO_ACESA_MS);
      }
    }
  }, [conversas, trocarLuzes, conferir]);

  // O destino começou a trabalhar (a luz passa a esperar o fim) ou parou (apaga).
  useEffect(() => {
    const trabalhando = new Set(idsTrabalhando);
    trabalhandoAtual.current = trabalhando;
    if (luzesAtuais.current.size === 0) {
      return;
    }
    const agora = Date.now();
    const proximas = new Map(luzesAtuais.current);
    const apagam: string[] = [];
    let mudou = false;
    for (const [id, luz] of luzesAtuais.current) {
      if (trabalhando.has(luz.paraId) && !luz.destinoTrabalhou) {
        proximas.set(id, { ...luz, destinoTrabalhou: true });
        mudou = true;
      } else if (luzApaga(luz, trabalhando, agora)) {
        apagam.push(id);
      }
    }
    if (mudou) {
      trocarLuzes(proximas);
    }
    apagar(apagam);
  }, [idsTrabalhando, trocarLuzes, apagar]);

  const efeitos = useMemo(() => {
    const mapa = new Map<string, EfeitoNaLinhaDoVinculo>();
    for (const [id, pulso] of pulsos) {
      mapa.set(id, { pulso });
    }
    for (const [id, luz] of apagando) {
      mapa.set(id, { ...mapa.get(id), luz: { fase: "apagando", deId: luz.deId } });
    }
    for (const [id, luz] of luzes) {
      mapa.set(id, { ...mapa.get(id), luz: { fase: "acesa", deId: luz.deId } });
    }
    return mapa.size === 0 ? (NENHUM as ReadonlyMap<string, EfeitoNaLinhaDoVinculo>) : mapa;
  }, [pulsos, luzes, apagando]);

  return { efeitos, chegadas };
}
