import { useEffect, useState } from "react";

import { t } from "../../i18n";
import { mensagemDeErro } from "../../shared/api/cliente";
import { apiDasRotinas, type DadosDaExecucao, type EventoDaExecucao } from "../../shared/api/rotinas";
import { formatarDecorrido, formatarMomento } from "../../shared/formatacao";
import { EtiquetaDaSituacao } from "./EtiquetaDaSituacao";
import { descreverEtapa, resumirTexto, ROTULOS_CURTOS_DOS_EVENTOS, ROTULOS_DAS_ORIGENS, ROTULOS_DOS_TIPOS_DE_ETAPA } from "./textos";

/** O evento que disparou a execução: título, autor, onde aconteceu e o link. */
function EventoQueDisparou({ evento }: { evento: EventoDaExecucao }) {
  const onde = evento.repositorio ?? (evento.canal === null ? null : t("chatETelas.rotinas.hist.canal", { canal: evento.canal }));
  const titulo = evento.titulo ?? (evento.texto === null ? null : resumirTexto(evento.texto, 140));
  const url = evento.url !== null && /^https?:\/\//i.test(evento.url) ? evento.url : null;
  return (
    <div className="flex flex-col gap-0.5 rounded-[var(--radius-input)] border border-border bg-surface-3 px-2.5 py-2 text-[12px]">
      <span className="text-muted">
        {t("chatETelas.rotinas.hist.disparada", {
          evento: ROTULOS_CURTOS_DOS_EVENTOS[evento.tipo]?.toLowerCase() ?? evento.tipo,
          fonte: evento.fonte === "github" ? "GitHub" : "Slack",
        })}
      </span>
      {titulo !== null && <span className="break-words text-primary">{titulo}</span>}
      <span className="flex flex-wrap items-center gap-x-3 text-support">
        {evento.autor !== null && <span>{t("chatETelas.rotinas.hist.por", { autor: evento.autor })}</span>}
        {onde !== null && <span className="mono">{onde}</span>}
        {evento.ocorridoEm !== null && <span>{formatarMomento(evento.ocorridoEm)}</span>}
        {url !== null && (
          <a href={url} target="_blank" rel="noreferrer noopener" className="underline">
            {t("chatETelas.rotinas.hist.abrirOrigem")}
          </a>
        )}
      </span>
    </div>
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
          {execucao.situacao !== "pulada" && (
            <span className="text-support ml-auto">{formatarDecorrido(execucao.iniciadaEm, execucao.encerradaEm, agora)}</span>
          )}
        </summary>

        <div className="mt-2 flex flex-col gap-2">
          {execucao.evento != null && <EventoQueDisparou evento={execucao.evento} />}
          {execucao.motivo !== null && (
            <div className="alert alert-warning">{execucao.situacao === "pulada" ? t("chatETelas.rotinas.hist.pulada", { motivo: execucao.motivo }) : execucao.motivo}</div>
          )}
          {execucao.etapas.length > 0 && execucao.situacao !== "pulada" && (
            <ol className="m-0 flex list-none flex-col gap-1.5 p-0" aria-label={t("chatETelas.rotinas.hist.resultadoDeCada")}>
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
                        <span className="text-support">{t("chatETelas.rotinas.hist.naoRodou")}</span>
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
  const andamento = execucaoAtiva === null ? "" : `${execucaoAtiva.id}:${execucaoAtiva.situacao}:${execucaoAtiva.resultados.length}`;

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
    <section className="flex flex-col gap-2" aria-label={t("chatETelas.rotinas.hist.aria")}>
      <h3 className="font-titulo text-[12.5px] font-medium text-primary">{t("chatETelas.rotinas.hist.titulo")}</h3>
      {erro !== null && (
        <div className="alert alert-error" role="alert">
          {t("chatETelas.rotinas.hist.erro", { erro })}
        </div>
      )}
      {execucoes === null ? (
        erro === null && <span className="hint">{t("chatETelas.rotinas.carregando")}</span>
      ) : execucoes.length === 0 ? (
        <span className="hint">{t("chatETelas.rotinas.hist.semExecucoes")}</span>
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
