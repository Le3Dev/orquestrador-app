import { useState } from "react";

import { t } from "../../i18n";
import { mensagemDeErro } from "../../shared/api/cliente";
import type { ResumoDaRotina } from "../../shared/api/rotinas";
import { formatarMomento } from "../../shared/formatacao";
import { EtiquetaDaSituacao } from "./EtiquetaDaSituacao";
import { HistoricoDeExecucoes } from "./HistoricoDeExecucoes";
import { descreverEtapa, descreverGatilho, descreverProximaExecucao } from "./textos";

interface Props {
  rotina: ResumoDaRotina;
  nomeDoOrquestrador: (id: string) => string | null;
  aoEditar: () => void;
  aoExecutarAgora: (id: string) => Promise<unknown>;
  aoAlterarAtiva: (id: string, ativa: boolean) => Promise<unknown>;
  aoApagar: (id: string) => Promise<unknown>;
  aoCancelarExecucao: (execucaoId: string) => Promise<unknown>;
}

const TEXTO_DO_AO_PERDER = {
  pular: t("chatETelas.rotinas.det.pular"),
  executar_ao_abrir: t("chatETelas.rotinas.det.executarAoAbrir"),
} as const;

/**
 * A rotina escolhida: quando roda, as etapas, os botões (executar agora,
 * ativar, desativar, editar e apagar — este pede confirmação) e o histórico.
 * O cartão de aprovação fica no topo do painel, não aqui: ele não pode
 * depender de qual rotina está aberta.
 */
export function DetalheDaRotina({
  rotina,
  nomeDoOrquestrador,
  aoEditar,
  aoExecutarAgora,
  aoAlterarAtiva,
  aoApagar,
  aoCancelarExecucao,
}: Props) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [confirmandoApagar, setConfirmandoApagar] = useState(false);
  const { execucaoAtiva } = rotina;

  async function fazer(acao: () => Promise<unknown>): Promise<void> {
    setErro(null);
    setOcupado(true);
    try {
      await acao();
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="subagentes-editor custom-scrollbar gap-3" role="region" aria-label={t("chatETelas.rotinas.det.regiao", { nome: rotina.nome })}>
      <div className="flex flex-wrap items-center gap-2 pt-2">
        <h3 className="font-titulo min-w-0 break-words text-[14px] font-medium text-primary">{rotina.nome}</h3>
        <span className={`etiqueta ${rotina.ativa ? "etiqueta-success" : ""}`}>{rotina.ativa ? t("chatETelas.rotinas.det.ativa") : t("chatETelas.rotinas.desativadaCurto")}</span>
      </div>

      <dl className="m-0 grid grid-cols-[8.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-[12.5px]">
        <dt className="text-muted">{t("chatETelas.rotinas.det.quando")}</dt>
        <dd className="m-0 text-primary">{descreverGatilho(rotina.gatilho)}</dd>
        <dt className="text-muted">{t("chatETelas.rotinas.det.proxima")}</dt>
        <dd className="m-0 text-primary">{descreverProximaExecucao(rotina)}</dd>
        <dt className="text-muted">{t("chatETelas.rotinas.det.ultima")}</dt>
        <dd className="m-0 text-primary">{rotina.ultimaExecucaoEm === null ? t("chatETelas.rotinas.det.nuncaRodou") : formatarMomento(rotina.ultimaExecucaoEm)}</dd>
        {rotina.gatilho.tipo === "evento" ? (
          <>
            <dt className="text-muted">{t("chatETelas.rotinas.det.primeiraEtapa")}</dt>
            <dd className="m-0 text-primary">
              {rotina.planoNaPrimeiraEtapa === false ? t("chatETelas.rotinas.det.executaDireto") : t("chatETelas.rotinas.det.planMode")}
            </dd>
            <dt className="text-muted">{t("chatETelas.rotinas.det.atencao")}</dt>
            <dd className="m-0 text-secondary">{t("chatETelas.rotinas.det.atencaoTexto")}</dd>
          </>
        ) : (
          <>
            <dt className="text-muted">{t("chatETelas.rotinas.det.sePerder")}</dt>
            <dd className="m-0 text-primary">{TEXTO_DO_AO_PERDER[rotina.aoPerder]}</dd>
          </>
        )}
      </dl>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn btn-sm btn-cta"
          disabled={ocupado || execucaoAtiva !== null}
          title={execucaoAtiva !== null ? t("chatETelas.rotinas.det.jaEmCurso") : t("chatETelas.rotinas.det.rodaAgora")}
          onClick={() => void fazer(() => aoExecutarAgora(rotina.id))}
        >
          {t("chatETelas.rotinas.det.executarAgora")}
        </button>
        <button
          type="button"
          className="btn btn-sm btn-outline"
          disabled={ocupado}
          onClick={() => void fazer(() => aoAlterarAtiva(rotina.id, !rotina.ativa))}
        >
          {rotina.ativa ? t("chatETelas.rotinas.det.desativar") : t("chatETelas.rotinas.det.ativar")}
        </button>
        <button type="button" className="btn btn-sm btn-outline" disabled={ocupado} onClick={aoEditar}>
          {t("chatETelas.rotinas.det.editar")}
        </button>
        <button type="button" className="btn btn-sm btn-danger ml-auto" disabled={ocupado} onClick={() => setConfirmandoApagar(true)}>
          {t("chatETelas.rotinas.det.apagar")}
        </button>
      </div>

      {confirmandoApagar && (
        <div className="alert alert-warning flex flex-col gap-2" role="alertdialog" aria-label={t("chatETelas.rotinas.det.confirmarExclusao")}>
          <span>{t("chatETelas.rotinas.det.apagarPergunta", { nome: rotina.nome })}</span>
          <span className="flex justify-end gap-2">
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmandoApagar(false)}>
              {t("chatETelas.rotinas.det.manter")}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-danger"
              disabled={ocupado}
              onClick={() => void fazer(() => aoApagar(rotina.id))}
            >
              {t("chatETelas.rotinas.det.apagarDeVez")}
            </button>
          </span>
        </div>
      )}

      {erro !== null && (
        <div className="alert alert-error" role="alert">
          {erro}
        </div>
      )}

      {execucaoAtiva !== null && (
        <div className="flex flex-wrap items-center gap-2 rounded-[var(--radius-input)] border border-border bg-surface-2 px-3 py-2">
          <EtiquetaDaSituacao situacao={execucaoAtiva.situacao} />
          <span className="text-[12.5px] text-primary">
            {execucaoAtiva.etapaAtual === null
              ? t("chatETelas.rotinas.det.encerrando")
              : t("chatETelas.rotinas.det.etapaDe", { atual: execucaoAtiva.etapaAtual + 1, total: execucaoAtiva.etapas.length })}
          </span>
          <button
            type="button"
            className="btn btn-sm btn-ghost ml-auto"
            disabled={ocupado}
            onClick={() => void fazer(() => aoCancelarExecucao(execucaoAtiva.id))}
          >
            {t("chatETelas.rotinas.det.cancelarExecucao")}
          </button>
        </div>
      )}

      <section className="flex flex-col gap-1.5" aria-label={t("chatETelas.rotinas.det.etapas")}>
        <h3 className="font-titulo text-[12.5px] font-medium text-primary">{t("chatETelas.rotinas.det.etapas")}</h3>
        <ol className="m-0 flex list-none flex-col gap-1 p-0 text-[12.5px] text-secondary">
          {rotina.etapas.map((etapa, indice) => (
            <li key={indice} className="flex gap-2">
              <span className="mono text-muted">{indice + 1}.</span>
              <span className="min-w-0 break-words">{descreverEtapa(etapa, nomeDoOrquestrador)}</span>
            </li>
          ))}
        </ol>
      </section>

      <HistoricoDeExecucoes
        rotinaId={rotina.id}
        execucaoAtiva={execucaoAtiva}
        ultimaExecucaoEm={rotina.ultimaExecucaoEm}
        nomeDoOrquestrador={nomeDoOrquestrador}
      />
    </div>
  );
}
