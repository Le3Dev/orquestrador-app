import { useRef, useState } from "react";

import { mensagemDeErro } from "../../shared/api/cliente";
import { apiDasRotinas, type NovaRotina } from "../../shared/api/rotinas";
import type { AcaoDeCriarRotina } from "../../shared/api/tipos";
import { IconeMarcado, IconeRelogio } from "../Icones";
import type { PropsDasAcoesDoChat } from "./CartaoDeAcao";
import { registrarResolucaoDaAcao, type PropsDeResolucaoDaAcao } from "./registrarResolucaoDaAcao";
import "../../theme/animacao-sintese.css";

interface Props extends PropsDeResolucaoDaAcao {
  acao: AcaoDeCriarRotina;
  orquestradores: PropsDasAcoesDoChat["orquestradores"];
}

type Etapa = { tipo: "pronto" } | { tipo: "criando" } | { tipo: "criada" } | { tipo: "descartada" } | { tipo: "erro"; mensagem: string };

const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

const EVENTOS: Record<string, string> = {
  pr_aberto: "um pull request for aberto",
  issue_nova: "uma issue nova for criada",
  ci_quebrado: "o CI quebrar",
  mensagem: "chegar uma mensagem",
};

function texto(valor: unknown): string {
  return typeof valor === "string" ? valor : "";
}

function lista(valor: unknown): string[] {
  return Array.isArray(valor) ? valor.filter((item): item is string => typeof item === "string") : [];
}

/** O gatilho em linguagem humana. */
function descreverGatilho(gatilho: AcaoDeCriarRotina["rotina"]["gatilho"]): string {
  switch (gatilho.tipo) {
    case "diario":
      return `Todo dia às ${texto(gatilho.hora)}`;
    case "semanal": {
      const dias = Array.isArray(gatilho.dias) ? gatilho.dias.map((dia) => DIAS[Number(dia)] ?? String(dia)) : [];
      return `Toda ${dias.join(", ")} às ${texto(gatilho.hora)}`;
    }
    case "intervalo":
      return `A cada ${String(gatilho.minutos)} minutos`;
    case "uma_vez": {
      const data = new Date(texto(gatilho.em));
      return `Uma vez, em ${Number.isNaN(data.getTime()) ? texto(gatilho.em) : data.toLocaleString("pt-BR")}`;
    }
    case "evento": {
      const filtro = (gatilho.filtro ?? {}) as Record<string, unknown>;
      const onde = gatilho.fonte === "slack" ? lista(filtro.canais) : lista(filtro.repositorios);
      const fonte = gatilho.fonte === "slack" ? "Slack" : "GitHub";
      const palavra = texto(filtro.palavraChave);
      return (
        `Quando ${EVENTOS[texto(gatilho.evento)] ?? texto(gatilho.evento)} no ${fonte}` +
        (onde.length > 0 ? ` (${onde.join(", ")})` : "") +
        (palavra !== "" ? `, com "${palavra}"` : "")
      );
    }
    default:
      return gatilho.tipo;
  }
}

function descreverEtapa(etapa: AcaoDeCriarRotina["rotina"]["etapas"][number], orquestradores: Props["orquestradores"]): string {
  if (etapa.tipo === "pedido") {
    const id = texto(etapa.orquestradorId);
    const nome = orquestradores.find((candidato) => candidato.id === id)?.nome ?? id;
    return `${etapa.modo === "planejamento" ? "Planejar" : "Pedir"} a ${nome}: ${texto(etapa.texto)}`;
  }
  if (etapa.tipo === "aprovacao") {
    return `Aguardar aprovação: ${texto(etapa.mensagem)}`;
  }
  if (etapa.tipo === "espera") {
    return `Esperar ${String(etapa.minutos)} minutos`;
  }
  return etapa.tipo;
}

/**
 * Rotina sugerida pelo Claude no chat. Só é criada no clique, pela mesma rota
 * `POST /api/rotinas` da tela de Rotinas; o servidor valida tudo de novo e o
 * erro 400 aparece no cartão.
 */
export function CartaoDeRotina({ acao, orquestradores, resolvida, ...posicao }: Props) {
  const [localEtapa, setEtapa] = useState<Etapa>({ tipo: "pronto" });
  // Guarda contra duplo clique: o estado só muda no próximo render.
  const emCriacao = useRef(false);
  const { rotina } = acao;
  // O que o servidor guardou vale depois de recarregar; sem isso vale o estado local.
  const etapa: Etapa =
    localEtapa.tipo === "criando" || localEtapa.tipo === "criada" || localEtapa.tipo === "descartada"
      ? localEtapa
      : resolvida === "feita"
        ? { tipo: "criada" }
        : resolvida === "descartada"
          ? { tipo: "descartada" }
          : localEtapa;
  const encerrado = etapa.tipo === "criando" || etapa.tipo === "criada" || etapa.tipo === "descartada";

  async function criar(): Promise<void> {
    if (encerrado || emCriacao.current) {
      return;
    }
    emCriacao.current = true;
    setEtapa({ tipo: "criando" });
    try {
      await apiDasRotinas.criar(rotina as unknown as NovaRotina);
      setEtapa({ tipo: "criada" });
      registrarResolucaoDaAcao(posicao, "feita");
    } catch (falha) {
      emCriacao.current = false;
      setEtapa({ tipo: "erro", mensagem: mensagemDeErro(falha) });
    }
  }

  return (
    <div className="cartao-de-acao cartao-de-subagente-chega" data-testid="cartao-de-rotina">
      <span className="icone-do-cartao" aria-hidden="true">
        <IconeRelogio tamanho={16} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="titulo-do-cartao">Nova rotina</span>
        <span className="texto-longo text-secondary">{rotina.nome}</span>
        <span className="texto-longo text-[12px] text-secondary">{descreverGatilho(rotina.gatilho)}</span>
        <ol className="list-decimal pl-4 text-[12px] text-secondary">
          {rotina.etapas.map((passo, indice) => (
            <li key={indice} className="texto-longo">
              {descreverEtapa(passo, orquestradores)}
            </li>
          ))}
        </ol>
        {etapa.tipo === "erro" && (
          <span className="hint-error texto-longo" role="alert">
            {etapa.mensagem}
          </span>
        )}
      </div>
      <div className="flex flex-col gap-1">
        <button type="button" className={`btn btn-sm ${etapa.tipo === "criada" ? "btn-outline" : "btn-cta"}`} disabled={encerrado} onClick={() => void criar()}>
          {etapa.tipo === "criando" ? "criando…" : etapa.tipo === "criada" ? <>criada<IconeMarcado /></> : etapa.tipo === "descartada" ? "descartada" : etapa.tipo === "erro" ? "tentar de novo" : "criar"}
        </button>
        {!encerrado && (
          <button type="button" className="btn btn-sm btn-outline" onClick={() => {
              setEtapa({ tipo: "descartada" });
              registrarResolucaoDaAcao(posicao, "descartada");
            }}>
            descartar
          </button>
        )}
      </div>
    </div>
  );
}
