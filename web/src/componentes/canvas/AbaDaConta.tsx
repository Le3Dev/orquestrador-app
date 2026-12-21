import { useEffect, useMemo, useState } from "react";

import { formatarData, t } from "../../i18n";
import {
  mascararCodigoDeAtivacao,
  obterPonteDaLicenca,
  type PonteDaLicenca,
  type StatusDaLicencaParaOApp,
} from "../../shared/ponteDaLicenca";
import { AvisoDoMembroDaEquipe } from "../equipe/AvisoDoMembroDaEquipe";

function PrazoDoTeste({ status, ponte }: { status: StatusDaLicencaParaOApp; ponte: PonteDaLicenca }) {
  const [falha, setFalha] = useState(false);
  const { testeAte, diasRestantesDoTeste: dias, cancelamentoAgendado } = status;
  if (!testeAte) return null;
  const prazo = new Date(testeAte);
  const gerenciar = async () => {
    try {
      setFalha(!(await ponte.abrirLink?.("portal")));
    } catch {
      setFalha(true);
    }
  };

  return (
    <div className="cfgapp-linha cfgapp-linha-segmentada">
      <div className="cfgapp-linha-texto">
        <b>
          {t("canvasConfiguracoes.conta.teste")}
          {dias !== undefined && ` · ${t(dias === 1 ? "canvasConfiguracoes.conta.testeUmDia" : "canvasConfiguracoes.conta.testeDias", { dias })}`}
        </b>
        <span>
          {t(cancelamentoAgendado ? "canvasConfiguracoes.conta.testeCancelamento" : "canvasConfiguracoes.conta.testeCobranca")}{" "}
          <time dateTime={prazo.toISOString()}>{formatarData(prazo, { dateStyle: "long", timeStyle: "short" })}</time> {t("canvasConfiguracoes.conta.testeHorarioLocal")}
        </span>
        {!cancelamentoAgendado && (
          <span>{t("canvasConfiguracoes.conta.testeEvitar")}</span>
        )}
        {falha && <span className="cfgapp-erro" role="alert">{t("canvasConfiguracoes.conta.testePortalErro")}</span>}
      </div>
      <button type="button" className="btn btn-outline" style={{ minHeight: 44 }} onClick={() => void gerenciar()}>
        {t("canvasConfiguracoes.conta.testeGerenciar")}
      </button>
    </div>
  );
}

function CartaoDaLicenca({ ponte }: { ponte: PonteDaLicenca }) {
  const [status, setStatus] = useState<StatusDaLicencaParaOApp | null>(null);
  const [revelado, setRevelado] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [falhaAoCopiar, setFalhaAoCopiar] = useState(false);

  useEffect(() => {
    let ativo = true;
    ponte
      .status()
      .then((dados) => {
        if (ativo) setStatus(dados);
      })
      .catch(() => {
        // Sem status legível, o cartão simplesmente não aparece.
      });
    return () => {
      ativo = false;
    };
  }, [ponte]);

  useEffect(() => {
    if (!copiado) return undefined;
    const tempo = window.setTimeout(() => setCopiado(false), 2000);
    return () => window.clearTimeout(tempo);
  }, [copiado]);

  if (status === null || status.email === null) return null;
  const codigo = status.codigoDeAtivacao;
  const validade = status.testeAte ? null : status.pagaAte ?? status.expiraEm;

  const copiar = async () => {
    if (codigo === null) return;
    try {
      await navigator.clipboard.writeText(codigo);
      setFalhaAoCopiar(false);
      setCopiado(true);
    } catch {
      setFalhaAoCopiar(true);
    }
  };

  return (
    <>
      <h3 className="cfgapp-titulo">{t("canvasConfiguracoes.conta.licenca")}</h3>
      <div className="cfgapp-cartao" data-testid="cartao-da-licenca">
        <div className="cfgapp-linha">
          <div className="cfgapp-linha-texto">
            <b>{status.email}</b>
            {(status.plano !== null || validade !== null) && (
              <span>
                {status.plano !== null && (
                  <>
                    {t("canvasConfiguracoes.conta.plano")} <span className="cfgapp-plano">{status.plano}</span>
                  </>
                )}
                {validade !== null && `${status.plano !== null ? " · " : ""}${t("canvasConfiguracoes.conta.validaAte", { data: formatarData(new Date(validade), { day: "2-digit", month: "long", year: "numeric" }) })}`}
              </span>
            )}
          </div>
        </div>
        <PrazoDoTeste status={status} ponte={ponte} />
        <div className="cfgapp-linha cfgapp-linha-segmentada">
          <div className="cfgapp-linha-texto">
            <b>{t("canvasConfiguracoes.conta.codigo")}</b>
            {codigo === null ? (
              <span>{t("canvasConfiguracoes.conta.reative")}</span>
            ) : (
              <span className="cfgapp-codigo" data-testid="codigo-de-ativacao">
                {revelado ? codigo : mascararCodigoDeAtivacao(codigo)}
              </span>
            )}
            {falhaAoCopiar && (
              <span className="cfgapp-erro" role="alert">
                {t("canvasConfiguracoes.conta.naoCopiou")}
              </span>
            )}
          </div>
          {codigo !== null && (
            <div className="cfgapp-acoes-da-licenca">
              <button
                type="button"
                className="btn btn-sm btn-outline"
                aria-pressed={revelado}
                onClick={() => setRevelado((v) => !v)}
              >
                {revelado ? t("canvasConfiguracoes.conta.ocultar") : t("canvasConfiguracoes.conta.revelar")}
              </button>
              <button type="button" className="btn btn-sm btn-outline" onClick={() => void copiar()}>
                {copiado ? t("canvasConfiguracoes.conta.copiado") : t("canvasConfiguracoes.conta.copiar")}
              </button>
              <span className="sr-only" role="status">
                {copiado ? t("canvasConfiguracoes.conta.codigoCopiado") : ""}
              </span>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

interface Props {
  /** A ponte da licença; por padrão a do Electron (nula no navegador). Os testes injetam. */
  ponteDaLicenca?: PonteDaLicenca | null;
}

/**
 * A aba Conta: a Licença (e-mail, plano e validade, código de ativação
 * mascarado). Só o app instalado tem a ponte; no navegador, uma linha diz
 * onde ela aparece. A seção Versão vem logo depois, em ConfiguracoesDoApp.
 * A cota do Claude fica na aba Uso. Não há troca de conta aqui: sair ou
 * trocar de computador é na tela Entrar.
 */
export function AbaDaConta({ ponteDaLicenca }: Props) {
  const ponte = useMemo(() => (ponteDaLicenca === undefined ? obterPonteDaLicenca() : ponteDaLicenca), [ponteDaLicenca]);
  if (ponte !== null) {
    return (
      <>
        <AvisoDoMembroDaEquipe />
        <CartaoDaLicenca ponte={ponte} />
      </>
    );
  }
  return (
    <>
      <AvisoDoMembroDaEquipe />
      <h3 className="cfgapp-titulo">{t("canvasConfiguracoes.conta.licenca")}</h3>
      <div className="cfgapp-cartao">
        <p className="cfgapp-vazio">{t("canvasConfiguracoes.conta.soNoApp")}</p>
      </div>
    </>
  );
}
