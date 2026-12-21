import { useRef, useState } from "react";

import { localeAtual, t, type ChaveDeTexto } from "../../i18n";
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

function nomeDoDia(indice: number): string | undefined {
  return indice >= 0 && indice <= 6 ? t(`chatETelas.cartaoRotina.dia${indice}` as ChaveDeTexto) : undefined;
}

function nomeDoEvento(evento: string): string {
  return evento in EVENTOS ? t(EVENTOS[evento] as ChaveDeTexto) : evento;
}

const EVENTOS: Record<string, string> = {
  pr_aberto: "chatETelas.cartaoRotina.evento.pr_aberto",
  issue_nova: "chatETelas.cartaoRotina.evento.issue_nova",
  ci_quebrado: "chatETelas.cartaoRotina.evento.ci_quebrado",
  mensagem: "chatETelas.cartaoRotina.evento.mensagem",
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
      return t("chatETelas.cartaoRotina.diario", { hora: texto(gatilho.hora) });
    case "semanal": {
      const dias = Array.isArray(gatilho.dias) ? gatilho.dias.map((dia) => nomeDoDia(Number(dia)) ?? String(dia)) : [];
      return t("chatETelas.cartaoRotina.semanal", { dias: dias.join(", "), hora: texto(gatilho.hora) });
    }
    case "intervalo":
      return t("chatETelas.cartaoRotina.intervalo", { minutos: String(gatilho.minutos) });
    case "uma_vez": {
      const data = new Date(texto(gatilho.em));
      return t("chatETelas.cartaoRotina.umaVez", {
        data: Number.isNaN(data.getTime()) ? texto(gatilho.em) : data.toLocaleString(localeAtual()),
      });
    }
    case "evento": {
      const filtro = (gatilho.filtro ?? {}) as Record<string, unknown>;
      const onde = gatilho.fonte === "slack" ? lista(filtro.canais) : lista(filtro.repositorios);
      const fonte = gatilho.fonte === "slack" ? "Slack" : "GitHub";
      const palavra = texto(filtro.palavraChave);
      return (
        t("chatETelas.cartaoRotina.quando", { evento: nomeDoEvento(texto(gatilho.evento)), fonte }) +
        (onde.length > 0 ? ` (${onde.join(", ")})` : "") +
        (palavra !== "" ? t("chatETelas.cartaoRotina.comPalavra", { palavra }) : "")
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
    return t(etapa.modo === "planejamento" ? "chatETelas.cartaoRotina.planejar" : "chatETelas.cartaoRotina.pedir", {
      nome,
      texto: texto(etapa.texto),
    });
  }
  if (etapa.tipo === "aprovacao") {
    return t("chatETelas.cartaoRotina.aprovacao", { mensagem: texto(etapa.mensagem) });
  }
  if (etapa.tipo === "espera") {
    return t("chatETelas.cartaoRotina.espera", { minutos: String(etapa.minutos) });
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
        <span className="titulo-do-cartao">{t("chatETelas.cartaoRotina.titulo")}</span>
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
          {etapa.tipo === "criando" ? t("chatETelas.cartaoRotina.criando") : etapa.tipo === "criada" ? <>{t("chatETelas.cartaoRotina.criada")}<IconeMarcado /></> : etapa.tipo === "descartada" ? t("chatETelas.cartaoRotina.descartada") : etapa.tipo === "erro" ? t("comum.tentarDeNovo") : t("comum.criar")}
        </button>
        {!encerrado && (
          <button type="button" className="btn btn-sm btn-outline" onClick={() => {
              setEtapa({ tipo: "descartada" });
              registrarResolucaoDaAcao(posicao, "descartada");
            }}>
            {t("chatETelas.cartaoRotina.descartar")}
          </button>
        )}
      </div>
    </div>
  );
}
