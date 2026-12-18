import { useState } from "react";

import { api, mensagemDeErro } from "../../shared/api/cliente";
import type { PedidoDePermissao } from "../../shared/api/tipos";
import { IconeDeIntegracao } from "./IconesDeIntegracao";
import { t } from "../../i18n";

interface Props {
  orquestradorId: string;
  /** O nome do Orquestrador que pede. */
  nomeDoOrquestrador: string;
  pedido: PedidoDePermissao;
  /** Sem servidor, não dá para decidir agora. */
  desabilitado?: boolean;
}

/**
 * O Orquestrador pede para usar uma integração conectada. O estado vem do
 * servidor (`pedido.estado`): depois de decidido, o cartão só informa o que
 * ficou combinado, inclusive ao recarregar a tela.
 */
export function CartaoDePermissao({ orquestradorId, nomeDoOrquestrador, pedido, desabilitado = false }: Props) {
  const [enviando, setEnviando] = useState<"permitida" | "recusada" | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [resolvido, setResolvido] = useState<PedidoDePermissao | null>(null);
  const atual = resolvido ?? pedido;
  const pendente = atual.estado === "pendente";

  const resolver = async (resolucao: "permitida" | "recusada") => {
    if (enviando !== null) return;
    setErro(null);
    setEnviando(resolucao);
    try {
      const resposta = await api.resolverPermissao(orquestradorId, pedido.id, resolucao);
      setResolvido(resposta.pedido);
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setEnviando(null);
    }
  };

  return (
    <div
      className={`cartao-de-pergunta ${pendente ? "cartao-de-pergunta-pendente" : "cartao-de-pergunta-respondida"}`}
      role="group"
      aria-label={t("canvasNos.permissao.aria", { nome: atual.nomeDaIntegracao })}
    >
      <div className="cabecalho-do-cartao">
        <span className="icone-do-cartao" aria-hidden="true">
          <IconeDeIntegracao id={atual.integracao} />
        </span>
        <span className="rotulo-tecnico">
          {t("canvasNos.permissao.querUsar", { orquestrador: nomeDoOrquestrador, nome: atual.nomeDaIntegracao })}
          {atual.estado === "permitida" ? t("canvasNos.permissao.permitidaSufixo") : atual.estado === "recusada" ? t("canvasNos.permissao.recusadaSufixo") : ""}
        </span>
      </div>
      <p className="texto-longo">{atual.motivo}</p>
      {pendente ? (
        <>
          <p className="texto-longo">{t("canvasNos.permissao.acessoVale")}</p>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-sm btn-cta"
              disabled={desabilitado || enviando !== null}
              aria-busy={enviando === "permitida"}
              onClick={() => void resolver("permitida")}
            >
              {t("canvasNos.permissao.permitir")}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline"
              disabled={desabilitado || enviando !== null}
              aria-busy={enviando === "recusada"}
              onClick={() => void resolver("recusada")}
            >
              {t("canvasNos.permissao.recusar")}
            </button>
          </div>
        </>
      ) : (
        <p className="texto-longo" role="status">
          {atual.estado === "permitida"
            ? t("canvasNos.permissao.vocePermitiu", { nome: atual.nomeDaIntegracao })
            : t("canvasNos.permissao.voceRecusou")}
        </p>
      )}
      {erro !== null && (
        <p className="texto-longo text-error" role="alert">
          {erro}
        </p>
      )}
    </div>
  );
}
