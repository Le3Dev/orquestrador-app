import { useState } from "react";

import { mensagemDeErro } from "../../shared/api/cliente";
import { apiDasRotinas, type DadosDaEtapa, type DadosDoGatilho, type NovaRotina } from "../../shared/api/rotinas";
import type { AcaoDeCriarRotina, EtapaDaRotinaNoChat } from "../../shared/api/tipos";
import { IconeRelogio } from "../Icones";
import { descreverEtapa } from "../rotinas/textos";
import { descreverGatilhoDaRotina } from "./gatilhoDaRotina";
import "../../theme/animacao-sintese.css";

interface Props {
  acao: AcaoDeCriarRotina;
}

type Etapa = { tipo: "pronto" } | { tipo: "executando" } | { tipo: "feito" } | { tipo: "erro"; mensagem: string };

/** A etapa como a rota de rotinas a recebe: sem o nome do orquestrador, que é só leitura. */
function etapaParaOServidor(etapa: EtapaDaRotinaNoChat): DadosDaEtapa {
  if (etapa.tipo !== "pedido") {
    return etapa;
  }
  const { tipo, orquestradorId, texto, modo } = etapa;
  return { tipo, orquestradorId, texto, modo };
}

function rotinaParaOServidor(acao: AcaoDeCriarRotina): NovaRotina {
  return {
    nome: acao.nome,
    // O gatilho de evento ainda não está no tipo de `shared/api/rotinas`; o servidor é quem o confere.
    gatilho: acao.gatilho as DadosDoGatilho,
    etapas: acao.etapas.map(etapaParaOServidor),
  };
}

/**
 * Ação sugerida pelo Claude no chat: criar uma rotina. Só acontece no clique,
 * pela mesma rota do painel Rotinas; o que o servidor recusar (hora, limites,
 * orquestrador removido, integração não conectada) aparece no cartão com a
 * mensagem dele. O painel Rotinas se atualiza pelos eventos do servidor.
 */
export function CartaoDeRotina({ acao }: Props) {
  const [etapa, setEtapa] = useState<Etapa>({ tipo: "pronto" });

  async function executar(): Promise<void> {
    if (etapa.tipo === "executando" || etapa.tipo === "feito") {
      return;
    }
    setEtapa({ tipo: "executando" });
    try {
      await apiDasRotinas.criar(rotinaParaOServidor(acao));
      setEtapa({ tipo: "feito" });
    } catch (falha) {
      setEtapa({ tipo: "erro", mensagem: mensagemDeErro(falha) });
    }
  }

  return (
    <div className="cartao-de-acao cartao-de-subagente-chega">
      <span className="icone-do-cartao" aria-hidden="true">
        <IconeRelogio tamanho={16} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="titulo-do-cartao">Criar rotina</span>
        <span className="texto-longo text-secondary" title={acao.nome}>
          {acao.nome}
        </span>
        <span className="texto-longo text-[12px] text-secondary">quando: {descreverGatilhoDaRotina(acao.gatilho)}</span>
        <ol className="flex list-decimal flex-col gap-0.5 pl-4 text-[12px] text-secondary" aria-label="Etapas da rotina">
          {acao.etapas.map((item, indice) => (
            <li key={indice} className="texto-longo">
              {descreverEtapa(item, () => (item.tipo === "pedido" ? item.orquestradorNome : null))}
            </li>
          ))}
        </ol>
        {acao.etapas.some((item) => item.tipo === "pedido" && item.modo === "planejamento") && (
          <span className="texto-longo text-[11.5px] text-muted">
            Plan Mode: no pedido para planejar, o orquestrador devolve um plano e espera a sua aprovação.
          </span>
        )}
        {acao.gatilho.tipo === "evento" && (
          <span className="texto-longo text-[11.5px] text-muted">
            Precisa da integração com o {acao.gatilho.fonte === "github" ? "GitHub" : "Slack"} conectada.
          </span>
        )}
        {etapa.tipo === "erro" && (
          <span className="hint-error texto-longo" role="alert">
            {etapa.mensagem}
          </span>
        )}
      </div>
      <button
        type="button"
        className={`btn btn-sm ${etapa.tipo === "feito" ? "btn-outline" : "btn-cta"}`}
        disabled={etapa.tipo === "executando" || etapa.tipo === "feito"}
        onClick={() => void executar()}
      >
        {etapa.tipo === "executando"
          ? "criando…"
          : etapa.tipo === "feito"
            ? "criada ✓"
            : etapa.tipo === "erro"
              ? "tentar de novo"
              : "criar"}
      </button>
    </div>
  );
}
