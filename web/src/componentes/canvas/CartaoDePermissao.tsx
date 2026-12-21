import { useState } from "react";

import { api, mensagemDeErro } from "../../shared/api/cliente";
import type { PedidoDePermissao, PedidoDePermissaoDeOpcao } from "../../shared/api/tipos";
import { IconeDeIntegracao } from "./IconesDeIntegracao";
import { t, type ChaveDeTexto } from "../../i18n";

interface Props {
  orquestradorId: string;
  /** O nome do Orquestrador que pede. */
  nomeDoOrquestrador: string;
  pedido: PedidoDePermissao;
  /** Sem servidor, não dá para decidir agora. */
  desabilitado?: boolean;
}

/** O nome da opção na língua da tela (o servidor manda o nome só em português). */
const NOME_DA_OPCAO: Record<PedidoDePermissaoDeOpcao["opcao"], ChaveDeTexto> = {
  edicao: "canvasNos.permissao.nomeDaOpcao.edicao",
  edicao_e_comandos: "canvasNos.permissao.nomeDaOpcao.edicao_e_comandos",
  commit_e_push: "canvasNos.permissao.nomeDaOpcao.commit_e_push",
  navegador: "canvasNos.permissao.nomeDaOpcao.navegador",
  artefatos_online: "canvasNos.permissao.nomeDaOpcao.artefatos_online",
  computador: "canvasNos.permissao.nomeDaOpcao.computador",
};

/** Interruptor: o pedido muda uma opção da configuração, não conecta nada. */
function IconeDeOpcao() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2.5" y="7" width="19" height="10" rx="5" />
      <circle cx="16.5" cy="12" r="2.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Monitor com cursor: o pedido libera o controle de um aplicativo na tela. */
function IconeDeAplicativo() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2.5" y="4" width="19" height="13" rx="2" />
      <path d="M8 21h8M12 17v4" />
      <path d="M10 8l5 2.2-2.1.8-.8 2.1z" fill="currentColor" />
    </svg>
  );
}

/** "chrome.exe" ou "chrome" vira "Chrome". */
function nomeDoAplicativo(processo: string): string {
  const limpo = processo.replace(/\.exe$/i, "").trim();
  return limpo.charAt(0).toUpperCase() + limpo.slice(1);
}

/**
 * O Orquestrador pede para usar uma integração conectada ou para ativar uma
 * opção da própria configuração (`tipo: "opcao"`). O estado vem do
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

  const opcao = atual.tipo === "opcao";
  const aplicativo = atual.tipo === "aplicativo";
  const nome =
    atual.tipo === "aplicativo"
      ? nomeDoAplicativo(atual.aplicativo)
      : atual.tipo !== "opcao"
        ? atual.nomeDaIntegracao
        : Object.hasOwn(NOME_DA_OPCAO, atual.opcao)
          ? t(NOME_DA_OPCAO[atual.opcao])
          : atual.nomeDaOpcao;
  const sufixoDoEstado =
    atual.estado === "pendente"
      ? ""
      : t(
          aplicativo
            ? atual.estado === "permitida"
              ? "canvasNos.permissao.aplicativoPermitidoSufixo"
              : "canvasNos.permissao.aplicativoNaoPermitidoSufixo"
            : opcao
              ? atual.estado === "permitida"
                ? "canvasNos.permissao.opcaoAtivadaSufixo"
                : "canvasNos.permissao.opcaoNaoAtivadaSufixo"
              : atual.estado === "permitida"
                ? "canvasNos.permissao.permitidaSufixo"
                : "canvasNos.permissao.recusadaSufixo",
        );

  return (
    <div
      className={`cartao-de-pergunta ${pendente ? "cartao-de-pergunta-pendente" : "cartao-de-pergunta-respondida"}`}
      role="group"
      aria-label={t(
        aplicativo ? "canvasNos.permissao.aplicativoAria" : opcao ? "canvasNos.permissao.opcaoAria" : "canvasNos.permissao.aria",
        { nome },
      )}
    >
      <div className="cabecalho-do-cartao">
        <span className="icone-do-cartao" aria-hidden="true">
          {atual.tipo === "aplicativo" ? <IconeDeAplicativo /> : atual.tipo === "opcao" ? <IconeDeOpcao /> : <IconeDeIntegracao id={atual.integracao} />}
        </span>
        <span className="rotulo-tecnico">
          {aplicativo
            ? t("canvasNos.permissao.aplicativoTitulo", { nome })
            : opcao
              ? t("canvasNos.permissao.opcaoTitulo", { nome })
              : t("canvasNos.permissao.querUsar", { orquestrador: nomeDoOrquestrador, nome })}
          {sufixoDoEstado}
        </span>
      </div>
      <p className="texto-longo">{atual.motivo}</p>
      {pendente ? (
        <>
          <p className="texto-longo">
            {aplicativo
              ? t("canvasNos.permissao.aplicativoAviso")
              : opcao
                ? t("canvasNos.permissao.opcaoAviso", { orquestrador: nomeDoOrquestrador })
                : t("canvasNos.permissao.acessoVale")}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-sm btn-cta"
              disabled={desabilitado || enviando !== null}
              aria-busy={enviando === "permitida"}
              onClick={() => void resolver("permitida")}
            >
              {t(aplicativo || !opcao ? "canvasNos.permissao.permitir" : "canvasNos.permissao.opcaoAtivar")}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline"
              disabled={desabilitado || enviando !== null}
              aria-busy={enviando === "recusada"}
              onClick={() => void resolver("recusada")}
            >
              {t(aplicativo ? "canvasNos.permissao.aplicativoAgoraNao" : opcao ? "canvasNos.permissao.opcaoAgoraNao" : "canvasNos.permissao.recusar")}
            </button>
          </div>
        </>
      ) : (
        <p className="texto-longo" role="status">
          {aplicativo
            ? atual.estado === "permitida"
              ? t("canvasNos.permissao.aplicativoPermitido", { nome })
              : t("canvasNos.permissao.aplicativoNaoPermitido")
            : opcao
              ? atual.estado === "permitida"
                ? t("canvasNos.permissao.opcaoAtivada", { nome })
                : t("canvasNos.permissao.opcaoNaoAtivada")
              : atual.estado === "permitida"
                ? t("canvasNos.permissao.vocePermitiu", { nome })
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
