import { type KeyboardEvent as EventoDeTeclado, useCallback, useEffect, useId, useRef, useState } from "react";

import { mensagemDeErro } from "../../shared/api/cliente";
import { apiDeIntegracoes, type ConfirmacaoDeIntegracao, ouvirConfirmacoes } from "../../shared/api/integracoes";
import "../../theme/integracoes.css";
import { t } from "../../i18n";

export const INTERVALO_DA_BUSCA_DE_CONFIRMACOES_MS = 20_000;

const NOME_DA_INTEGRACAO: Record<string, string> = {
  github: "GitHub",
  gmail: "Gmail",
  agenda: t("canvasNos.integracao.agenda"),
  slack: "Slack",
  notion: "Notion",
  drive: t("canvasNos.integracao.drive"),
  docs: t("canvasNos.integracao.docs"),
  planilhas: t("canvasNos.integracao.planilhas"),
  outlook: "Outlook",
  jira: "Jira",
  confluence: "Confluence",
  netlify: "Netlify",
};

interface PropsDoCartao {
  confirmacao: ConfirmacaoDeIntegracao;
  /** Quantas outras esperam atrás desta. */
  outras: number;
  ocupado: boolean;
  erro: string | null;
  aoConfirmar: () => void;
  aoRecusar: () => void;
}

/** O cartão de uma escrita pendente. Foco inicial em Recusar; Esc recusa. */
export function CartaoDeConfirmacaoDeIntegracao({ confirmacao, outras, ocupado, erro, aoConfirmar, aoRecusar }: PropsDoCartao) {
  const idBase = useId();
  const recusar = useRef<HTMLButtonElement>(null);
  const nome = NOME_DA_INTEGRACAO[confirmacao.integracao] ?? confirmacao.integracao;

  useEffect(() => {
    recusar.current?.focus({ preventScroll: true });
  }, [confirmacao.id]);

  const aoTeclar = (evento: EventoDeTeclado<HTMLDivElement>) => {
    if (evento.key === "Escape") {
      evento.preventDefault();
      evento.stopPropagation();
      if (!ocupado) aoRecusar();
    }
  };

  return (
    <div
      className="confirmacao-integ nodrag nowheel"
      role="alertdialog"
      aria-labelledby={`${idBase}-titulo`}
      aria-describedby={`${idBase}-detalhes`}
      onKeyDown={aoTeclar}
    >
      <span className="confirmacao-integ-rotulo mono">{t("canvasNos.integracao.pedeOk", { nome })}</span>
      <h3 id={`${idBase}-titulo`}>{confirmacao.titulo}</h3>
      <pre className="confirmacao-integ-detalhes custom-scrollbar" id={`${idBase}-detalhes`} tabIndex={0}>
        {confirmacao.detalhes}
      </pre>
      {outras > 0 && (
        <span className="confirmacao-integ-mais">
          {outras === 1 ? t("canvasNos.integracao.mais1") : t("canvasNos.integracao.maisN", { n: outras })}
        </span>
      )}
      {erro !== null && (
        <div className="alert alert-error" role="alert">
          {erro}
        </div>
      )}
      <div className="confirmacao-integ-botoes">
        <button ref={recusar} type="button" className="btn btn-outline" disabled={ocupado} onClick={aoRecusar}>
          {t("canvasNos.integracao.recusar")}
        </button>
        <button type="button" className="btn btn-cta" disabled={ocupado} aria-busy={ocupado} onClick={aoConfirmar}>
          {ocupado ? t("canvasNos.integracao.enviando") : t("canvasNos.integracao.confirmar")}
        </button>
      </div>
    </div>
  );
}

/**
 * Mostra, junto do orquestrador, a próxima escrita de integração que espera confirmação. Busca as pendentes ao
 * montar e de tempos em tempos (robusto a eventos perdidos) e reage aos eventos SSE de nova e resolvida.
 */
export function ConfirmacaoDeIntegracaoDoOrquestrador({ orquestradorId }: { orquestradorId: string }) {
  const [pendentes, setPendentes] = useState<ConfirmacaoDeIntegracao[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const remover = useCallback((id: string) => setPendentes((atuais) => atuais.filter((item) => item.id !== id)), []);

  useEffect(() => {
    let ativo = true;
    const buscar = () => {
      apiDeIntegracoes
        .confirmacoesPendentes(orquestradorId)
        .then((dados) => {
          if (ativo && Array.isArray(dados)) setPendentes(dados);
        })
        .catch(() => {
          // Sem a lista, os eventos ainda chegam; a próxima busca tenta de novo.
        });
    };
    buscar();
    const intervalo = setInterval(buscar, INTERVALO_DA_BUSCA_DE_CONFIRMACOES_MS);
    const parar = ouvirConfirmacoes((evento) => {
      if (evento.orquestradorId !== orquestradorId) return;
      if (evento.tipo === "resolvida") {
        remover(evento.id);
      } else {
        setPendentes((atuais) =>
          atuais.some((item) => item.id === evento.confirmacao.id) ? atuais : [...atuais, evento.confirmacao],
        );
      }
    });
    return () => {
      ativo = false;
      clearInterval(intervalo);
      parar();
    };
  }, [orquestradorId, remover]);

  const atual = pendentes[0];
  if (atual === undefined) return null;

  const responder = async (aprovar: boolean) => {
    setOcupado(true);
    setErro(null);
    try {
      await apiDeIntegracoes.responderConfirmacao(atual.id, aprovar);
      remover(atual.id);
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <CartaoDeConfirmacaoDeIntegracao
      key={atual.id}
      confirmacao={atual}
      outras={pendentes.length - 1}
      ocupado={ocupado}
      erro={erro}
      aoConfirmar={() => void responder(true)}
      aoRecusar={() => void responder(false)}
    />
  );
}
