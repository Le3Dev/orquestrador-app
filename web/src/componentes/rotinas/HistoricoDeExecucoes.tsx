import { useEffect, useState } from "react";

import { mensagemDeErro } from "../../shared/api/cliente";
import { apiDasRotinas, type DadosDaExecucao, type EventoDaExecucao } from "../../shared/api/rotinas";
import { formatarDecorrido, formatarMomento } from "../../shared/formatacao";
import { EtiquetaDaSituacao } from "./EtiquetaDaSituacao";
import {
  descreverEtapa,
  descreverTipoDoEvento,
  linkSeguro,
  NOMES_DAS_FONTES,
  resumirTexto,
  ROTULOS_DAS_ORIGENS,
  ROTULOS_DOS_TIPOS_DE_ETAPA,
} from "./textos";

/**
 * O evento que disparou a execução. Título, autor e texto vêm de terceiros
 * (quem abriu o PR, quem escreveu no canal): entram como texto puro, nunca
 * como HTML ou markdown, e o link só vira âncora se for http(s).
 */
function EventoQueDisparou({ evento, agora }: { evento: EventoDaExecucao; agora: Date }) {
  const link = linkSeguro(evento.link);
  return (
    <section
      className="flex flex-col gap-1 rounded-[var(--radius-input)] border border-border bg-surface-3 px-2.5 py-2"
      aria-label="Evento que disparou"
    >
      <span className="text-support">
        {descreverTipoDoEvento(evento)} · {formatarMomento(evento.ocorridoEm, agora)}
        {evento.autor !== null && evento.autor !== "" && <> · por {evento.autor}</>}
      </span>
      <span className="break-words text-[12.5px] font-medium text-primary">{evento.titulo}</span>
      {evento.texto !== null && evento.texto.trim() !== "" && (
        <p className="custom-scrollbar m-0 max-h-32 overflow-auto whitespace-pre-wrap break-words text-[12px] text-secondary">
          {evento.texto}
        </p>
      )}
      {link !== null && (
        <a className="link-do-agente self-start text-[12px]" href={link} target="_blank" rel="noopener noreferrer">
          Abrir no {NOMES_DAS_FONTES[evento.fonte]}
          <span className="sr-only"> (abre no navegador)</span>
        </a>
      )}
    </section>
  );
}

interface PropsDaExecucao {
  execucao: DadosDaExecucao;
  nomeDoOrquestrador: (id: string) => string | null;
}

/** Uma execução: a linha-resumo e, aberta, o que deu cada etapa. */
function ItemDoHistorico({ execucao, nomeDoOrquestrador }: PropsDaExecucao) {
  const agora = new Date();
  return (
    <li>
      <details className="rounded-[var(--radius-input)] border border-border bg-surface-2 px-3 py-2">
        <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1">
          <EtiquetaDaSituacao situacao={execucao.situacao} />
          <span className="mono text-secondary">{formatarMomento(execucao.iniciadaEm, agora)}</span>
          <span className="text-support">{ROTULOS_DAS_ORIGENS[execucao.origem]}</span>
          {execucao.evento != null && (
            <span className="min-w-0 basis-full truncate text-[12px] text-secondary sm:basis-auto sm:flex-1">
              {resumirTexto(execucao.evento.titulo, 80)}
            </span>
          )}
          {execucao.situacao !== "pulada" && (
            <span className="text-support ml-auto">{formatarDecorrido(execucao.iniciadaEm, execucao.encerradaEm, agora)}</span>
          )}
        </summary>

        <div className="mt-2 flex flex-col gap-2">
          {execucao.evento != null && <EventoQueDisparou evento={execucao.evento} agora={agora} />}
          {execucao.motivo !== null && <div className="alert alert-warning">{execucao.motivo}</div>}
          {execucao.etapas.length > 0 && execucao.situacao !== "pulada" && (
            <ol className="m-0 flex list-none flex-col gap-1.5 p-0" aria-label="Resultado de cada etapa">
              {execucao.etapas.map((etapa, indice) => {
                const resultado = execucao.resultados[indice];
                return (
                  <li key={indice} className="flex flex-col gap-1 border-t border-border pt-1.5 first:border-t-0 first:pt-0">
                    <span className="flex flex-wrap items-center gap-2 text-[12px] text-primary">
                      <span className="font-titulo font-medium">
                        {indice + 1}. {ROTULOS_DOS_TIPOS_DE_ETAPA[etapa.tipo]}
                      </span>
                      {resultado !== undefined ? (
                        <EtiquetaDaSituacao situacao={resultado.situacao} />
                      ) : (
                        <span className="text-support">não chegou a rodar</span>
                      )}
                    </span>
                    <span className="text-support">{descreverEtapa(etapa, nomeDoOrquestrador)}</span>
                    {resultado !== undefined && resultado.resposta !== null && resultado.resposta !== "" && (
                      <pre className="custom-scrollbar m-0 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-[var(--radius-input)] bg-surface-3 px-2.5 py-2 font-mono text-[11.5px] text-secondary">
                        {resultado.resposta}
                      </pre>
                    )}
                    {resultado !== undefined && resultado.erro !== null && resultado.erro !== "" && (
                      <div className="alert alert-error">{resultado.erro}</div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </details>
    </li>
  );
}

interface Props {
  rotinaId: string;
  /** Quando a execução em curso muda de etapa ou termina, o histórico é lido de novo. */
  execucaoAtiva: DadosDaExecucao | null;
  ultimaExecucaoEm: string | null;
  nomeDoOrquestrador: (id: string) => string | null;
}

/** As execuções da rotina, da mais recente para a mais antiga, com o resultado de cada etapa. */
export function HistoricoDeExecucoes({ rotinaId, execucaoAtiva, ultimaExecucaoEm, nomeDoOrquestrador }: Props) {
  const [execucoes, setExecucoes] = useState<DadosDaExecucao[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const andamento =
    execucaoAtiva === null ? "" : `${execucaoAtiva.id}:${execucaoAtiva.situacao}:${execucaoAtiva.resultados.length}`;

  useEffect(() => {
    let atual = true;
    apiDasRotinas
      .listarExecucoes(rotinaId)
      .then((lista) => {
        if (atual) {
          setExecucoes(lista);
          setErro(null);
        }
      })
      .catch((falha: unknown) => {
        if (atual) {
          setErro(mensagemDeErro(falha));
        }
      });
    return () => {
      atual = false;
    };
  }, [rotinaId, andamento, ultimaExecucaoEm]);

  return (
    <section className="flex flex-col gap-2" aria-label="Histórico de execuções">
      <h3 className="font-titulo text-[12.5px] font-medium text-primary">Histórico</h3>
      {erro !== null && (
        <div className="alert alert-error" role="alert">
          Não foi possível carregar o histórico: {erro}
        </div>
      )}
      {execucoes === null ? (
        erro === null && <span className="hint">carregando…</span>
      ) : execucoes.length === 0 ? (
        <span className="hint">Esta rotina ainda não rodou.</span>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {execucoes.map((execucao) => (
            <ItemDoHistorico key={execucao.id} execucao={execucao} nomeDoOrquestrador={nomeDoOrquestrador} />
          ))}
        </ul>
      )}
    </section>
  );
}
