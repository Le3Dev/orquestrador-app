import { useEffect, useMemo, useState } from "react";

import type { JanelaDaCota } from "../../shared/api/tipos";
import { descreverRenovacao, TEXTO_DA_JANELA_RENOVADA } from "../../shared/formatacao";
import {
  mascararCodigoDeAtivacao,
  obterPonteDaLicenca,
  type PonteDaLicenca,
  type StatusDaLicencaParaOApp,
} from "../../shared/ponteDaLicenca";
import { AvisoDoMembroDaEquipe } from "../equipe/AvisoDoMembroDaEquipe";
import { COTA_ALTA } from "./PopoverDoUso";
import { nomeLegivelDaCota } from "./usoDoSistema";

function LinhaDaCota({ janela, agora }: { janela: JanelaDaCota; agora: Date }) {
  const percentual = Math.min(100, Math.max(0, Math.round(janela.utilizacao * 100)));
  const nome = nomeLegivelDaCota(janela.nome);
  const vencida = janela.vencida === true;
  const renovacao = vencida
    ? TEXTO_DA_JANELA_RENOVADA
    : janela.renovaEm === null
      ? "sem horário de renovação"
      : descreverRenovacao(janela.renovaEm, agora);
  const alta = !vencida && janela.utilizacao >= COTA_ALTA;
  return (
    <div className="cfgapp-linha">
      <div className="cfgapp-linha-texto" title={janela.nome}>
        <b>{nome}</b>
        <span
          className={`cfgapp-barra ${alta ? "cfgapp-barra-alta" : ""}`}
          role="meter"
          aria-label={nome}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={vencida ? undefined : percentual}
          aria-valuetext={vencida ? "uso desconhecido" : `${percentual}% usada`}
        >
          <i style={{ width: `${vencida ? 0 : percentual}%` }} />
        </span>
        <span>
          {!vencida && `${percentual}% usada · `}
          {janela.situacao === "rejected" && <em className="cfgapp-no-limite">no limite · </em>}
          {renovacao}
        </span>
      </div>
    </div>
  );
}

const formatoDaData = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "long", year: "numeric" });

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
  const validade = status.pagaAte ?? status.expiraEm;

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
    <div className="cfgapp-cartao" data-testid="cartao-da-licenca">
      <div className="cfgapp-linha">
        <div className="cfgapp-linha-texto">
          <b>Licença</b>
          <span>{status.email}</span>
        </div>
      </div>
      <div className="cfgapp-linha cfgapp-linha-segmentada">
        <div className="cfgapp-linha-texto">
          <b>Código de ativação</b>
          {codigo === null ? (
            <span>Código não disponível — reative a licença para exibi-lo</span>
          ) : (
            <span className="cfgapp-codigo" data-testid="codigo-de-ativacao">
              {revelado ? codigo : mascararCodigoDeAtivacao(codigo)}
            </span>
          )}
          {falhaAoCopiar && <span className="cfgapp-erro">Não foi possível copiar. Revele e copie à mão.</span>}
        </div>
        {codigo !== null && (
          <div className="cfgapp-acoes-da-licenca">
            <button type="button" className="btn btn-sm btn-outline" aria-pressed={revelado} onClick={() => setRevelado((v) => !v)}>
              {revelado ? "Ocultar" : "Revelar"}
            </button>
            <button type="button" className="btn btn-sm btn-outline" onClick={() => void copiar()}>
              {copiado ? "Copiado" : "Copiar"}
            </button>
            <span className="sr-only" role="status">
              {copiado ? "Código copiado" : ""}
            </span>
          </div>
        )}
      </div>
      {(status.plano !== null || validade !== null) && (
        <div className="cfgapp-linha">
          <div className="cfgapp-linha-texto">
            <b>Plano</b>
            <span>
              {status.plano !== null && <span className="cfgapp-plano">{status.plano}</span>}
              {validade !== null && `${status.plano !== null ? " · " : ""}válida até ${formatoDaData.format(new Date(validade))}`}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

interface Props {
  /** As janelas da cota do Claude; nulo até o primeiro pedido. */
  cota: JanelaDaCota[] | null;
  /** Hora de referência da renovação (os testes fixam). */
  agora?: Date;
  /** A ponte da licença; por padrão a do Electron (nula no navegador). Os testes injetam. */
  ponteDaLicenca?: PonteDaLicenca | null;
}

/**
 * A aba Conta: o cartão da Licença (e-mail, código de ativação mascarado, plano
 * e validade, só no app desktop) e o uso de cada janela da cota do Claude
 * (sessão, semana e as por modelo), com barra, percentual e quando renova.
 * Não há troca de conta aqui: sair ou trocar de computador é na tela Entrar.
 */
export function AbaDaConta({ cota, agora = new Date(), ponteDaLicenca }: Props) {
  const ponte = useMemo(() => (ponteDaLicenca === undefined ? obterPonteDaLicenca() : ponteDaLicenca), [ponteDaLicenca]);
  const cartaoDaLicenca = (
    <>
      <AvisoDoMembroDaEquipe />
      {ponte !== null && <CartaoDaLicenca ponte={ponte} />}
    </>
  );
  if (cota === null || cota.length === 0) {
    return (
      <>
        {cartaoDaLicenca}
        <div className="cfgapp-cartao">
          <div className="cfgapp-linha">
            <div className="cfgapp-linha-texto">
              <b>Cota do Claude</b>
              <span>O uso aparece depois do primeiro pedido.</span>
            </div>
          </div>
        </div>
      </>
    );
  }
  return (
    <>
      {cartaoDaLicenca}
      <div className="cfgapp-cartao" data-testid="cotas-da-conta">
        {cota.map((janela) => (
          <LinhaDaCota key={janela.nome} janela={janela} agora={agora} />
        ))}
      </div>
    </>
  );
}
