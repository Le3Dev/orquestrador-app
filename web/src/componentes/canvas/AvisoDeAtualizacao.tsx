import { type KeyboardEvent as EventoDeTecladoDoReact, useEffect, useRef, useState } from "react";

import {
  avisoDosOrquestradoresTrabalhando,
  avisoDosPedidosEmAndamento,
  percentualDoDownload,
  resumirMensagem,
  textoDaEspera,
  textoDaEtapa,
} from "../../shared/atualizacao";
import { useAtualizacao } from "../../shared/hooks/useAtualizacao";
import { t } from "../../i18n";

interface PropsDoAviso {
  /** Pedidos rodando agora (Orquestradores trabalhando e o chat respondendo): reiniciar os cancela. */
  pedidosEmAndamento: number;
  /**
   * "Depois": dispensa o cartão da pilha (quem desenha a pilha guarda o dispensado). Sem ela, o
   * próprio aviso se dispensa.
   */
  aoDispensar?: () => void;
}

/** "0.2.1" (sem o "v" que algumas versões trazem). */
function semPrefixo(versao: string): string {
  return versao.trim().replace(/^v/i, "");
}

interface PropsDoErroCompacto {
  /** A mensagem inteira, que pode ser longa (no Mac, o fim do log). */
  mensagem: string;
  /** Classe do parágrafo do resumo (ex.: "hint-error"). */
  className?: string;
}

/**
 * Uma mensagem de erro sem paredão de texto: a primeira linha (cortada se for
 * longa) e, quando há mais, o texto inteiro recolhido em "Ver detalhes".
 */
export function ErroCompacto({ mensagem, className = "hint-error" }: PropsDoErroCompacto) {
  const { resumo, detalhes } = resumirMensagem(mensagem);
  return (
    <div className="erro-compacto">
      <p className={className} role="alert">
        {resumo}
      </p>
      {detalhes !== null && <DetalhesDoErro texto={detalhes} />}
    </div>
  );
}

/** O texto inteiro de um erro, recolhido; aberto, rola numa caixa baixa. */
export function DetalhesDoErro({ texto }: { texto: string }) {
  return (
    <details className="detalhes-do-erro">
      <summary>{t("canvasNos.atualizacao.verDetalhes")}</summary>
      <pre className="custom-scrollbar mono">{texto}</pre>
    </details>
  );
}

/** Em que ponto está a atualização pronta: o convite, a confirmação da tela ou a recusa do app. */
type PassoDaPronta = "convite" | "confirmando" | "trabalhando";

/**
 * A atualização do app, dentro da notificação "Atualização" da pilha do canvas
 * (só no desktop), no padrão das outras: texto em cima e ações embaixo, à direita.
 * Baixando: o texto com o percentual e o medidor (no Mac, a etapa e uma barra,
 * que fica indeterminada sem percentual). Pronta: uma frase curta com
 * "Depois" (dispensa o cartão, e a versão instala ao fechar o app) e
 * "Reiniciar agora", no próprio cartão. Com a ponte nova, quem conta os
 * orquestradores trabalhando é o app: se ele recusar, o cartão oferece esperar
 * ou reiniciar mesmo assim. Na ponte antiga, com pedidos em andamento, a
 * própria tela pede confirmação. Aguardando: o aviso da espera e "Cancelar
 * espera". Nas outras situações (e sem a ponte) não desenha nada: o resultado
 * da verificação fica na paleta.
 */
export function AvisoDeAtualizacao({ pedidosEmAndamento, aoDispensar }: PropsDoAviso) {
  const atualizacao = useAtualizacao();
  const { estado, avisoDispensado, erroAoInstalar, suportaEspera, instalarAgora } = atualizacao;
  const [confirmando, setConfirmando] = useState(false);
  /** Ponte nova: quantos orquestradores fizeram o app recusar o reinício (null: não recusou). */
  const [trabalhando, setTrabalhando] = useState<number | null>(null);
  const corpo = useRef<HTMLDivElement>(null);

  const mostrarPronta = estado?.situacao === "pronta" && !avisoDispensado;
  if (!mostrarPronta && (confirmando || trabalhando !== null)) {
    // Ajuste durante o render: saiu de "pronta" (ou foi dispensada), a próxima volta começa do convite.
    setConfirmando(false);
    setTrabalhando(null);
  }
  // Se os pedidos terminam com a confirmação na tela, ela some e reiniciar fica direto.
  const pedirConfirmacao = confirmando && pedidosEmAndamento > 0;
  const passo: PassoDaPronta = trabalhando !== null ? "trabalhando" : pedirConfirmacao ? "confirmando" : "convite";

  // Ao trocar de passo o botão clicado some: o foco vai para o corpo do cartão, sem cair no body.
  const passoAnterior = useRef(passo);
  useEffect(() => {
    if (passoAnterior.current !== passo) {
      passoAnterior.current = passo;
      corpo.current?.focus();
    }
  }, [passo]);

  if (estado === null) {
    return null;
  }

  if (estado.situacao === "baixando") {
    const percentual = percentualDoDownload(estado.progresso);
    const versao = estado.versaoNova === null
        ? t("canvasNos.atualizacao.novaVersao")
        : t("canvasNos.atualizacao.aVersao", { versao: semPrefixo(estado.versaoNova) });
    const etapa = textoDaEtapa(estado.etapa);
    if (etapa !== null) {
      // Mac: a etapa ("Gerando o app…") e a barra, indeterminada sem percentual.
      return (
        <span className="aviso-de-atualizacao no-drag" role="status" title={t("canvasNos.atualizacao.preparandoTitle", { versao })}>
          {percentual === null ? etapa : `${etapa} ${percentual}%`}
          <span
            className={`medidor medidor-curto${percentual === null ? " medidor-indeterminado" : ""}`}
            aria-hidden="true"
          >
            <span style={percentual === null ? undefined : { width: `${percentual}%` }} />
          </span>
        </span>
      );
    }
    return (
      <span
        className="aviso-de-atualizacao no-drag"
        role="status"
        title={t("canvasNos.atualizacao.baixandoTitle", { versao })}
      >
        {percentual === null ? t("canvasNos.atualizacao.baixando") : t("canvasNos.atualizacao.baixandoPct", { pct: percentual })}
        {percentual !== null && (
          <span className="medidor medidor-curto" aria-hidden="true">
            <span style={{ width: `${percentual}%` }} />
          </span>
        )}
      </span>
    );
  }

  if (estado.situacao === "aguardando") {
    return (
      <div className="corpo-da-notificacao no-drag">
        <p className="aviso-de-atualizacao" role="status">
          {textoDaEspera(estado.orquestradoresTrabalhando)}
        </p>
        <div className="acoes-da-notificacao">
          <button type="button" className="botao-da-notificacao" onClick={() => void atualizacao.cancelarEspera()}>
            {t("canvasNos.atualizacao.cancelarEspera")}
          </button>
        </div>
        {erroAoInstalar !== null && <ErroCompacto mensagem={erroAoInstalar} />}
      </div>
    );
  }

  if (!mostrarPronta) {
    return null;
  }

  const versaoNova = estado.versaoNova === null ? null : semPrefixo(estado.versaoNova);

  const voltarAoConvite = () => {
    setConfirmando(false);
    setTrabalhando(null);
  };

  // Esc num passo de confirmação volta ao convite (sem dispensar o cartão).
  const aoTeclar = (evento: EventoDeTecladoDoReact<HTMLDivElement>) => {
    if (evento.key === "Escape" && passo !== "convite") {
      evento.preventDefault();
      evento.stopPropagation();
      voltarAoConvite();
    }
  };

  const reiniciarAgora = async () => {
    if (!suportaEspera) {
      // Ponte antiga: o app reinicia sem perguntar, então a tela confirma antes.
      if (pedidosEmAndamento > 0) {
        setConfirmando(true);
        return;
      }
      void instalarAgora();
      return;
    }
    const resultado = await instalarAgora();
    if (resultado !== null && !resultado.iniciou && resultado.orquestradoresTrabalhando > 0) {
      setTrabalhando(resultado.orquestradoresTrabalhando);
    }
  };

  const reiniciarQuandoTerminarem = () => {
    setTrabalhando(null);
    void atualizacao.instalarQuandoLivre();
  };

  return (
    <div ref={corpo} tabIndex={-1} className="corpo-da-notificacao corpo-da-atualizacao no-drag" onKeyDown={aoTeclar}>
      {passo === "trabalhando" && trabalhando !== null ? (
        <>
          <p role="alert">{avisoDosOrquestradoresTrabalhando(trabalhando)}</p>
          <div className="acoes-da-notificacao">
            <button
              type="button"
              className="botao-da-notificacao botao-da-notificacao-principal"
              onClick={reiniciarQuandoTerminarem}
            >
              {t("canvasNos.atualizacao.reiniciarQuandoTerminarem")}
            </button>
            <button
              type="button"
              className="botao-da-notificacao botao-da-notificacao-perigo"
              onClick={() => void instalarAgora({ forcar: true })}
            >
              {t("canvasNos.atualizacao.reiniciarMesmoAssim")}
            </button>
          </div>
        </>
      ) : passo === "confirmando" ? (
        <>
          <p role="alert">{avisoDosPedidosEmAndamento(pedidosEmAndamento)}</p>
          <div className="acoes-da-notificacao">
            <button type="button" className="botao-da-notificacao" onClick={voltarAoConvite}>
              {t("canvasNos.atualizacao.voltar")}
            </button>
            <button
              type="button"
              className="botao-da-notificacao botao-da-notificacao-perigo"
              onClick={() => void instalarAgora()}
            >
              {t("canvasNos.atualizacao.reiniciarMesmoAssim")}
            </button>
          </div>
        </>
      ) : (
        <>
          <p role="status">
            {versaoNova === null
              ? t("canvasNos.atualizacao.prontaSem")
              : t("canvasNos.atualizacao.prontaCom", { versao: versaoNova })}{" "}
            {t("canvasNos.atualizacao.instalaAoFechar")}
          </p>
          <div className="acoes-da-notificacao">
            <button
              type="button"
              className="botao-da-notificacao"
              title={t("canvasNos.atualizacao.depoisTitle")}
              onClick={aoDispensar ?? atualizacao.dispensarAviso}
            >
              {t("canvasNos.atualizacao.depois")}
            </button>
            <button
              type="button"
              className="botao-da-notificacao botao-da-notificacao-principal"
              onClick={() => void reiniciarAgora()}
            >
              {t("canvasNos.atualizacao.reiniciarAgora")}
            </button>
          </div>
        </>
      )}
      {erroAoInstalar !== null && <ErroCompacto mensagem={erroAoInstalar} />}
    </div>
  );
}
