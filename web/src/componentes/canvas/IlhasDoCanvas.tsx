import { nomeDaCota, useGruposDaCota } from "../../shared/hooks/useGruposDaCota";
import { useReactFlow, useStore } from "@xyflow/react";
import { memo, type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";

import type { JanelaDaCota, LeituraDeMemoria } from "../../shared/api/tipos";
import { descreverRenovacao, formatarPercentual } from "../../shared/formatacao";
import { useAtualizacao } from "../../shared/hooks/useAtualizacao";
import {
  AVISO_DE_MEMORIA_INICIAL,
  avisoDaMemoriaVisivel,
  dispensarAvisoDeMemoria,
  nivelDaMemoria,
  type NivelDaMemoria,
  registrarLeituraDeMemoria,
} from "../../shared/memoria";
import { apiDaJanela, rodandoNoMac } from "../../shared/ponteDoDesktop";
import urlDoLogotipo from "../../assets/marca/logotipo-escuro.svg?url";
import urlDoLogotipoClaro from "../../assets/marca/logotipo-claro.svg?url";
import urlDoMascote from "../../assets/marca/mascote.svg?url";
import { IconeDesenhar, IconeEngrenagem, IconeFechar, IconeGrade } from "../Icones";
import { AvisoDeAtualizacao } from "./AvisoDeAtualizacao";
import { ControlesDaJanela } from "./ControlesDaJanela";
import {
  IconeEnquadrar,
  IconeLupa,
  IconeMais,
  IconeMemoria,
  IconeMenos,
  IconeTrabalhando,
} from "./IconesDasIlhas";
import { MenuNovo, type PropsDoMenuNovo } from "./MenuNovo";
import { COTA_ALTA } from "./PopoverDoUso";
import { SeloDaCopiaDeTeste } from "./SeloDaCopiaDeTeste";
import { nomeCurtoDaCota, tipoDaCota } from "./usoDoSistema";
import "../../theme/ilhas.css";
import { localeAtual, t } from "../../i18n";

/** Nome e dica do "Organizar" e do "Desenhar" na ilha de ferramentas (os mesmos dos antigos controles). */
export const DICA_DO_ORGANIZAR = t("canvasNos.ilhas.organizarDica");
export const DICA_DO_DESENHAR = t("canvasNos.ilhas.desenharDica");

/** O nome do produto, na grafia fixa da marca. */
export const NOME_DO_PRODUTO = "Go subagents";

/**
 * App desktop: a faixa invisível de 36 px no topo da janela, de ponta a ponta. Só no Mac ela arrasta
 * a janela (e, com duplo clique, dá zoom, como a barra nativa); no Windows e no Linux o vão entre as
 * ilhas faz o pan do canvas. Sem fundo, borda nem sombra: o canvas aparece por baixo. Só existe no
 * Electron; no navegador não é montada. Tem de vir ANTES, no DOM, de tudo o que precisa receber
 * clique, porque o `no-drag` de quem vem depois é o que a recorta.
 */
export function FaixaDeArrasto() {
  // Maximizada, nada arrasta a janela fora do Mac: a classe no <html> desliga o arrasto das ilhas (ilhas.css).
  // No Mac a classe `janela-no-mac` liga o arrasto da faixa, também maximizada (menos em tela cheia).
  useEffect(() => {
    const api = apiDaJanela();
    if (!api) return;
    const raiz = document.documentElement;
    raiz.classList.toggle("janela-no-mac", rodandoNoMac());
    let ativo = true;
    const aplicar = (maximizada: boolean) => raiz.classList.toggle("janela-maximizada", maximizada);
    api
      .estaMaximizada()
      .then((valor) => {
        if (ativo) aplicar(valor);
      })
      .catch(() => undefined);
    const cancelar = api.aoMudarMaximizada?.(aplicar);
    return () => {
      ativo = false;
      cancelar?.();
      raiz.classList.remove("janela-maximizada", "janela-no-mac");
    };
  }, []);
  return <div className="faixa-de-arrasto" data-testid="faixa-de-arrasto" aria-hidden="true" />;
}

/**
 * Ilha do canto superior esquerdo: o logotipo do app (mascote e nome), um divisor e o
 * botão `+ Novo` com o menu (ver `MenuNovo`). No app desktop o fundo dela
 * arrasta a janela (`ilha-arrasta`); o botão, o menu e o submenu são `no-drag`.
 */
export function IlhaDoNome(menu: PropsDoMenuNovo) {
  return (
    <header className="ilha ilha-arrasta ilha-do-nome nodrag nopan nowheel" data-testid="ilha-do-nome">
      {/* Duas versões do logotipo (texto claro p/ tema escuro, texto escuro p/ tema claro), alternadas por CSS. Em janela estreita fica só o mascote. */}
      <h1 className="nome-do-app">
        <img className="logotipo-do-app logotipo-no-escuro" src={urlDoLogotipo} alt="" width={164} height={24} draggable={false} />
        <img className="logotipo-do-app logotipo-no-claro" src={urlDoLogotipoClaro} alt="" width={164} height={24} draggable={false} />
        <img className="mascote-do-app" src={urlDoMascote} alt="" width={32} height={24} draggable={false} />
        <span className="sr-only">{NOME_DO_PRODUTO}</span>
      </h1>
      <SeloDaCopiaDeTeste />
      <span className="divisor-da-ilha" aria-hidden="true" />
      <MenuNovo {...menu} />
    </header>
  );
}

interface PropsDoAnel {
  /** Quanto do arco fica preenchido, de 0 a 1. */
  usada: number;
  /** O anel da memória (com o chip) ou o da cota (com o número); a cota de cada motor tem ainda a classe do nível. */
  classe: string;
  /** Sem uso, o anel da cota fica só com a trilha; o da memória sempre desenha o arco. */
  omitirArcoVazio?: boolean;
  children: ReactNode;
}

/** O desenho dos dois anéis da ilha: a trilha, o arco que cresce com o uso e o que fica no meio. */
function Anel({ usada, classe, omitirArcoVazio = false, children }: PropsDoAnel) {
  const tamanho = 24;
  const traco = 2.2;
  const raio = (tamanho - traco) / 2;
  const circunferencia = 2 * Math.PI * raio;
  return (
    <span className={classe} aria-hidden="true">
      <svg width={tamanho} height={tamanho} viewBox={`0 0 ${tamanho} ${tamanho}`}>
        <circle className="trilha-do-anel" cx={tamanho / 2} cy={tamanho / 2} r={raio} fill="none" strokeWidth={traco} />
        {!(omitirArcoVazio && usada <= 0) && (
          <circle
            className="arco-do-anel"
            cx={tamanho / 2}
            cy={tamanho / 2}
            r={raio}
            fill="none"
            strokeWidth={traco}
            strokeLinecap="round"
            strokeDasharray={`${circunferencia * usada} ${circunferencia}`}
            transform={`rotate(-90 ${tamanho / 2} ${tamanho / 2})`}
          />
        )}
      </svg>
      {children}
    </span>
  );
}

/** O anel de uso da memória: o arco cresce com o uso e o chip fica no meio. */
function AnelDeMemoria({ memoria }: { memoria: LeituraDeMemoria | null }) {
  const usada = memoria === null ? 0 : Math.min(1, Math.max(0, 1 - memoria.livreBytes / memoria.totalBytes));
  return (
    <Anel usada={usada} classe="anel-de-memoria">
      <IconeMemoria className="chip-do-anel" />
    </Anel>
  );
}

const TEXTO_DO_NIVEL: Record<NivelDaMemoria, string> = { normal: "", baixa: t("canvasNos.ilhas.memoriaBaixa"), critica: t("canvasNos.ilhas.memoriaCritica") };

type NivelDaCota = "normal" | "alta" | "critica";
/** Daqui para cima a cota está no limite (a partir de `COTA_ALTA`, que é o aviso, ela está alta). */
const COTA_NO_LIMITE = 0.95;
const TEXTO_DO_NIVEL_DA_COTA: Record<NivelDaCota, string> = { normal: "", alta: t("canvasNos.ilhas.cotaAlta"), critica: t("canvasNos.ilhas.cotaLimite") };
const PESO_DO_NIVEL_DA_COTA: Record<NivelDaCota, number> = { normal: 0, alta: 1, critica: 2 };

function nivelDaJanela(janela: JanelaDaCota): NivelDaCota {
  if (janela.vencida === true) {
    return "normal";
  }
  if (janela.situacao === "rejected" || janela.utilizacao >= COTA_NO_LIMITE) {
    return "critica";
  }
  return janela.utilizacao >= COTA_ALTA ? "alta" : "normal";
}

const chaveDaCota = (j: JanelaDaCota) => JSON.stringify([j.motor ?? "claude-code", j.nome, j.renovaEm]);

const aPercentual = (utilizacao: number) => Math.min(100, Math.max(0, Math.round(utilizacao * 100)));

interface ResumoDaCota {
  /** A janela do anel: a semanal geral (7 dias) ou, sem ela, a semanal mais usada ou, sem semanal, a mais usada; nulo sem leitura. */
  principal: JanelaDaCota | null;
  /** A pior situação entre todas as janelas (é ela que dá a classe do botão e o texto curto). */
  nivel: NivelDaCota;
  /** A frase única do `title` e do `aria-label`. */
  rotulo: string;
}

/** "Cota da semana" vira "semana"; "Cota de 30 dias" vira "30 dias". */
const nomeCurtoDaJanela = nomeCurtoDaCota;

const ehDaSessao = (janela: JanelaDaCota) => tipoDaCota(janela.nome) === "sessao";
const ehDaSemana = (janela: JanelaDaCota) => tipoDaCota(janela.nome) === "semana";

/** A janela mais usada entre as que passam no filtro; nulo se nenhuma passa. */
function maisUsada(janelas: JanelaDaCota[], filtro: (janela: JanelaDaCota) => boolean): JanelaDaCota | null {
  return janelas
    .filter((janela) => janela.vencida !== true && filtro(janela))
    .reduce<JanelaDaCota | null>((maior, janela) => (maior === null || janela.utilizacao > maior.utilizacao ? janela : maior), null);
}

/**
 * "semana 38%, renova em 16/11, 12:00"; "semana (Opus) 55%". A sessão de 5 horas, se um dia voltar a vir,
 * só aparece aqui (e na cor de alerta): o anel nunca a desenha.
 */
function trechoDaJanela(janela: JanelaDaCota, agora: Date, comRenovacao: boolean): string {
  const [, base = "", modelo] = /^(.*?)(?: \((.+)\))?$/.exec(nomeCurtoDaJanela(janela.nome)) ?? [];
  const nome = tipoDaCota(janela.nome) === "sessao" ? t("canvasNos.ilhas.sessao5h") : base;
  if (janela.vencida === true) {
    return t("canvasNos.ilhas.renovou", { nome: `${nome}${modelo === undefined ? "" : ` (${modelo})`}` });
  }
  const renovacao = !comRenovacao || janela.renovaEm === null ? "" : `, ${descreverRenovacao(janela.renovaEm, agora)}`;
  return `${nome}${modelo === undefined ? "" : ` (${modelo})`} ${aPercentual(janela.utilizacao)}%${renovacao}`;
}

function resumirCota(cota: JanelaDaCota[], agora: Date, nome: string): ResumoDaCota {
  const janelas = cota ?? [];
  if (janelas.length === 0) {
    return { principal: null, nivel: "normal", rotulo: t("canvasNos.ilhas.usoSemLeitura", { nome }) };
  }
  const principal =
    janelas.find((janela) => janela.vencida !== true && nomeCurtoDaCota(janela.nome) === t("canvasNos.cota.semanaCurto")) ??
    maisUsada(janelas, ehDaSemana) ??
    maisUsada(janelas, (janela) => (janela.motor ?? "claude-code") !== "claude-code" || !ehDaSessao(janela));
  const nivel = janelas.reduce<NivelDaCota>((pior, janela) => {
    const dela = nivelDaJanela(janela);
    return PESO_DO_NIVEL_DA_COTA[dela] > PESO_DO_NIVEL_DA_COTA[pior] ? dela : pior;
  }, "normal");
  const partes = [
    ...(principal === null ? [] : [trechoDaJanela(principal, agora, true)]),
    ...janelas.filter((janela) => janela !== principal).map((janela) => trechoDaJanela(janela, agora, false)),
  ];
  const aviso = nivel === "normal" ? "" : ` ${TEXTO_DO_NIVEL_DA_COTA[nivel]}.`;
  return { principal, nivel, rotulo: t("canvasNos.ilhas.uso", { nome, partes: partes.join("; "), aviso }) };
}

/**
 * O anel de uso da cota do motor: o arco é a janela principal (a semana) e o número no meio, o percentual
 * inteiro dela. Ele tem a cor do nível da própria janela; sem leitura, "–" e só a trilha.
 */
function AnelDeUso({ principal }: { principal: JanelaDaCota | null }) {
  const percentual = principal === null ? null : aPercentual(principal.utilizacao);
  const nivel = principal === null ? "normal" : nivelDaJanela(principal);
  return (
    <Anel usada={percentual === null ? 0 : percentual / 100} classe={`anel-de-uso anel-de-uso-${nivel}`} omitirArcoVazio>
      <span className={`valor-do-anel ${percentual === 100 ? "valor-do-anel-cheio" : ""}`}>{percentual ?? "–"}</span>
    </Anel>
  );
}

interface PropsDaIlhaDaDireita {
  /** Abre a paleta de comandos (o mesmo do Ctrl+K). */
  aoBuscar: () => void;
  /** Orquestradores trabalhando agora. */
  trabalhando: number;
  memoria: LeituraDeMemoria | null;
  /** As janelas da cota do motor (a leitura mais recente); nulo ou vazio até o primeiro pedido. */
  cota: JanelaDaCota[] | null;
  /** Abre as Configurações (ou fecha, se já estavam na mesma aba); sem aba, na aba padrão. */
  aoAlternarConfiguracoes: (aba?: "sistema" | "conta") => void;
  configuracoesAbertas: boolean;
  /** Em qual aba as Configurações estão; nulo com elas fechadas. */
  abaAberta: string | null;
  /**
   * Windows e Linux no app desktop: a janela não tem botões nativos, então ─ ☐ ✕ vão para o fim
   * da ilha, depois de um divisor. No Mac (bolinhas nativas) e no navegador, fica falso.
   */
  controlesDaJanela?: boolean;
  /** O botão "Minha equipe" (ele mesmo só aparece ao gestor), logo antes da engrenagem. */
  botaoDaEquipe?: ReactNode;
}

/**
 * Ilha do canto superior direito: a lupa (paleta de comandos), o contador de
 * quem está trabalhando, os anéis de uso por motor e o anel de memória
 * (os dois abrem Configurações na aba Uso) e a engrenagem (abre
 * Configurações). No app desktop o fundo dela arrasta a janela
 * (`ilha-arrasta`); o que é clicável é `no-drag`.
 */
export function IlhaDaDireita({
  aoBuscar,
  trabalhando,
  memoria,
  cota,
  aoAlternarConfiguracoes,
  configuracoesAbertas,
  abaAberta,
  controlesDaJanela = false,
  botaoDaEquipe,
}: PropsDaIlhaDaDireita) {
  const nivel = memoria === null ? "normal" : nivelDaMemoria(memoria);
  const percentual = memoria === null ? null : Math.round((1 - memoria.livreBytes / memoria.totalBytes) * 100);
  const texto = TEXTO_DO_NIVEL[nivel];
  const grupos = useGruposDaCota(cota);
  const rotuloDoAnel =
    percentual === null
      ? t("canvasNos.ilhas.memSemLeitura")
      : texto === ""
        ? t("canvasNos.ilhas.memEmUso", { percentual })
        : t("canvasNos.ilhas.memEmUsoNivel", { percentual, nivel: texto.toLowerCase() });
  return (
    <div className="ilha ilha-arrasta ilha-da-direita nodrag nopan nowheel" role="group" aria-label={t("canvasNos.ilhas.grupoAria")}>
      <button
        type="button"
        className="botao-da-ilha no-drag"
        onClick={aoBuscar}
        aria-label={t("canvasNos.ilhas.buscarAria")}
        aria-keyshortcuts="Control+K"
        title={t("canvasNos.ilhas.paletaTitle")}
      >
        <IconeLupa tamanho={18} />
      </button>
      {trabalhando > 0 && (
        <span
          className="contador-da-ilha no-drag"
          role="status"
          aria-label={t("canvasNos.ilhas.trabalhandoAgora", { n: trabalhando })}
          title={t("canvasNos.ilhas.trabalhandoAgora", { n: trabalhando })}
          data-testid="contador-trabalhando"
        >
          {/* O giro fica no span, e não no svg: girar o próprio svg não vai para o compositor (ver ilhas.css). */}
          <span className="giro-do-contador" aria-hidden="true">
            <IconeTrabalhando tamanho={14} />
          </span>
          <span aria-hidden="true">{trabalhando}</span>
          <span className="texto-do-contador" aria-hidden="true">
            {t("canvasNos.ilhas.trabalhando")}
          </span>
        </span>
      )}
      {grupos.map(({ motor, nome, janelas }) => {
        const resumoDaCota = resumirCota(janelas, new Date(), nome);
        const textoDaCota = TEXTO_DO_NIVEL_DA_COTA[resumoDaCota.nivel];
        return (
          <button
            key={motor}
            type="button"
            className={`anel-da-ilha anel-da-ilha-${resumoDaCota.nivel} no-drag`}
            aria-pressed={configuracoesAbertas && abaAberta === "conta"}
            aria-label={resumoDaCota.rotulo}
            title={resumoDaCota.rotulo}
            data-testid="indicador-de-uso"
            onClick={() => aoAlternarConfiguracoes("conta")}
          >
            <span className="nome-do-motor-da-cota mono">{nome}</span>
            <AnelDeUso principal={resumoDaCota.principal} />
            {grupos.length === 1 && textoDaCota !== "" && <span className="texto-do-anel">{textoDaCota}</span>}
          </button>
        );
      })}
      <button
        type="button"
        className={`anel-da-ilha anel-da-ilha-${nivel} no-drag`}
        aria-pressed={configuracoesAbertas && abaAberta === "sistema"}
        aria-label={rotuloDoAnel}
        title={percentual === null ? t("canvasNos.ilhas.memTitleSemLeitura") : t("canvasNos.ilhas.memTitleEmUso", { percentual })}
        data-testid="anel-de-memoria"
        onClick={() => aoAlternarConfiguracoes("sistema")}
      >
        <AnelDeMemoria memoria={memoria} />
        {texto !== "" && <span className="texto-do-anel">{texto}</span>}
      </button>
      {botaoDaEquipe}
      <button
        type="button"
        className="botao-da-ilha no-drag"
        aria-pressed={configuracoesAbertas && abaAberta !== "sistema" && abaAberta !== "conta"}
        aria-label={t("canvasNos.ilhas.configuracoes")}
        title={t("canvasNos.ilhas.configuracoes")}
        onClick={() => aoAlternarConfiguracoes()}
      >
        <IconeEngrenagem tamanho={18} />
      </button>
      {controlesDaJanela && (
        <>
          <span className="divisor-da-ilha" aria-hidden="true" />
          <ControlesDaJanela />
        </>
      )}
    </div>
  );
}

interface PropsDaIlhaDeFerramentas {
  aoEnquadrar: () => void;
  aoOrganizar: () => void;
  podeOrganizar: boolean;
  aoAlternarDesenho: () => void;
  desenhoAberto: boolean;
}

/**
 * Ilha vertical do canto inferior esquerdo: aproximar, afastar, ajustar à
 * tela, organizar e desenhar (a caneta abre a barra de desenho ao lado).
 * Chama as mesmas funções dos antigos controles do React Flow.
 */
export const IlhaDeFerramentas = memo(function IlhaDeFerramentas({
  aoEnquadrar,
  aoOrganizar,
  podeOrganizar,
  aoAlternarDesenho,
  desenhoAberto,
}: PropsDaIlhaDeFerramentas) {
  const fluxo = useReactFlow();
  // Só os limites mudam o resultado: o zoom contínuo não re-renderiza a ilha.
  const noMaximo = useStore((estado) => estado.transform[2] >= estado.maxZoom);
  const noMinimo = useStore((estado) => estado.transform[2] <= estado.minZoom);
  return (
    <div
      className="ilha ilha-de-ferramentas nodrag nopan nowheel"
      role="group"
      aria-label={t("canvasNos.ilhas.ferramentasAria")}
      data-testid="ilha-de-ferramentas"
    >
      <button
        type="button"
        className="botao-da-ilha-vertical"
        onClick={() => void fluxo.zoomIn({ duration: 200 })}
        disabled={noMaximo}
        aria-label={t("canvasNos.ilhas.aproximar")}
        title={t("canvasNos.ilhas.aproximar")}
      >
        <IconeMais tamanho={15} />
      </button>
      <button
        type="button"
        className="botao-da-ilha-vertical"
        onClick={() => void fluxo.zoomOut({ duration: 200 })}
        disabled={noMinimo}
        aria-label={t("canvasNos.ilhas.afastar")}
        title={t("canvasNos.ilhas.afastar")}
      >
        <IconeMenos tamanho={15} />
      </button>
      <button
        type="button"
        className="botao-da-ilha-vertical"
        onClick={aoEnquadrar}
        aria-label={t("canvasNos.ilhas.ajustarAria")}
        title={t("canvasNos.ilhas.ajustarTitle")}
      >
        <IconeEnquadrar tamanho={14} />
      </button>
      <button
        type="button"
        className="botao-da-ilha-vertical"
        onClick={aoOrganizar}
        disabled={!podeOrganizar}
        aria-label={t("canvasNos.ilhas.organizarAria")}
        title={DICA_DO_ORGANIZAR}
      >
        <IconeGrade tamanho={14} />
      </button>
      <button
        type="button"
        className="botao-da-ilha-vertical botao-de-desenhar"
        onClick={aoAlternarDesenho}
        aria-pressed={desenhoAberto}
        aria-label={t("canvasNos.ilhas.desenharAria")}
        title={DICA_DO_DESENHAR}
      >
        <IconeDesenhar tamanho={14} />
      </button>
    </div>
  );
});

/** Onde a pilha de notificações começa: abaixo da ilha da direita (16 de margem, 50 de altura e 8 de respiro). */
const TOPO_DAS_NOTIFICACOES_PX = 74;

const AVISO_DA_MEMORIA = {
  baixa: t("canvasNos.ilhas.avisoMemBaixa"),
  critica:
    t("canvasNos.ilhas.avisoMemCritica"),
} as const;

interface PropsDoDispensar {
  /** O nome acessível, que diz qual aviso some (ex.: "Dispensar aviso de memória"). */
  rotulo: string;
  aoDispensar: () => void;
}

/** O X discreto no canto dos cartões da pilha (a atualização pronta dispensa pelo "Depois"). */
function BotaoDeDispensar({ rotulo, aoDispensar }: PropsDoDispensar) {
  return (
    <button type="button" className="fechar-da-notificacao" onClick={aoDispensar} aria-label={rotulo} title={t("canvasNos.ilhas.dispensar")}>
      <IconeFechar tamanho={12} />
    </button>
  );
}

interface PropsDaNotificacao {
  /** A cor e o papel do aviso: memória baixa, crítica ou cota (atenção). */
  tom: "baixa" | "critica" | "cota";
  /** O rótulo curto, com o ponto de cor do tom, ex.: "Memória crítica". */
  rotulo: string;
  children: ReactNode;
  aoVerSistema: () => void;
  aoDispensar: () => void;
  rotuloDoDispensar: string;
}

function Notificacao({ tom, rotulo, children, aoVerSistema, aoDispensar, rotuloDoDispensar }: PropsDaNotificacao) {
  return (
    <div className={`notificacao notificacao-${tom}`} role={tom === "critica" ? "alert" : "status"}>
      <span className="rotulo-da-notificacao">{rotulo}</span>
      <div className="corpo-da-notificacao">
        {children}
        <div className="acoes-da-notificacao">
          <button type="button" className="botao-da-notificacao" onClick={aoVerSistema}>
            {t("canvasNos.ilhas.verUso")}
          </button>
        </div>
      </div>
      <BotaoDeDispensar rotulo={rotuloDoDispensar} aoDispensar={aoDispensar} />
    </div>
  );
}

const HORARIO_DA_RENOVACAO = new Intl.DateTimeFormat(localeAtual(), { hour: "2-digit", minute: "2-digit" });
const DIA_DA_RENOVACAO = new Intl.DateTimeFormat(localeAtual(), { day: "2-digit", month: "2-digit" });

/** "5 horas em 92%, renova às 14:30." (outro dia: "renova 18/12 às 09:00"; sem a hora, só o percentual). */
function fraseDaCotaAlta(janela: JanelaDaCota, agora: Date): string {
  const uso = t("canvasNos.ilhas.cotaEm", { nome: janela.nome, percentual: formatarPercentual(janela.utilizacao) });
  if (!janela.renovaEm) {
    return `${uso}.`;
  }
  const momento = new Date(janela.renovaEm);
  const hora = HORARIO_DA_RENOVACAO.format(momento);
  const quando =
    momento.toDateString() === agora.toDateString()
      ? t("canvasNos.ilhas.cotaRenovaHoje", { uso, hora })
      : t("canvasNos.ilhas.cotaRenovaDia", { uso, dia: DIA_DA_RENOVACAO.format(momento), hora });
  return quando;
}

/** Quanto o aviso da ligação recusada fica na tela antes de sumir sozinho. */
export const DURACAO_DO_AVISO_DA_LIGACAO_MS = 4_000;
/** A saída suave do aviso (com movimento reduzido, a animação é instantânea e só resta esta espera). */
const DURACAO_DA_SAIDA_DO_AVISO_MS = 200;

/** Um aviso passageiro da ligação recusada; `vez` distingue dois avisos de mesmo texto. */
export interface AvisoDaLigacao {
  texto: string;
  vez: number;
}

interface PropsDoAvisoDaLigacao {
  texto: string;
  aoFechar: () => void;
}

/**
 * O aviso de uma ligação que não foi feita, com a pele das notificações: entra com a
 * mola, some sozinho depois de {@link DURACAO_DO_AVISO_DA_LIGACAO_MS} (ou pelo X) e
 * sai esmaecendo antes de desmontar.
 */
function NotificacaoDaLigacao({ texto, aoFechar }: PropsDoAvisoDaLigacao) {
  const [saindo, setSaindo] = useState(false);
  useEffect(() => {
    const sumir = setTimeout(() => setSaindo(true), DURACAO_DO_AVISO_DA_LIGACAO_MS);
    return () => clearTimeout(sumir);
  }, []);
  useEffect(() => {
    if (!saindo) {
      return undefined;
    }
    const fechar = setTimeout(aoFechar, DURACAO_DA_SAIDA_DO_AVISO_MS);
    return () => clearTimeout(fechar);
  }, [saindo, aoFechar]);
  return (
    <div
      className={`notificacao notificacao-aviso notificacao-passageira${saindo ? " notificacao-saindo" : ""}`}
      role="status"
    >
      <span className="rotulo-da-notificacao">{t("canvasNos.ilhas.ligacao")}</span>
      <div className="corpo-da-notificacao">
        <p className="titulo-da-notificacao">{t("canvasNos.ilhas.ligacaoNaoFeita")}</p>
        <p>{texto}</p>
      </div>
      <BotaoDeDispensar rotulo={t("canvasNos.ilhas.dispensarLigacao")}aoDispensar={() => setSaindo(true)} />
    </div>
  );
}

interface PropsDasNotificacoes {
  memoria: LeituraDeMemoria | null;
  cota: JanelaDaCota[] | null;
  /** Abre as Configurações na aba Uso. */
  aoVerSistema: () => void;
  /** Pedidos rodando agora: reiniciar para atualizar o app pede confirmação. */
  pedidosEmAndamento: number;
  /**
   * Avisa o topo livre abaixo da pilha, em px do contêiner (ou `null` sem pilha): é o `topo` do
   * painel de Configurações, que desce para baixo das notificações.
   */
  aoMedirTopoLivre?: (topo: number | null) => void;
  /** O aviso da ligação recusada (soltar a linha numa janela que não a aceita), ou `null`. */
  avisoDaLigacao?: AvisoDaLigacao | null;
  aoFecharAvisoDaLigacao?: () => void;
}

/** Quantos cartões a pilha mostra de cara; os outros ficam atrás de "Mais N avisos". */
export const MAXIMO_DE_NOTIFICACOES_VISIVEIS = 3;

/**
 * As notificações do canto superior direito, logo abaixo da ilha da direita:
 * a ligação recusada, memória baixa ou crítica, a cota alta (um cartão só, com
 * uma frase por janela alta) e a atualização do app (baixando, pronta ou aguardando os
 * orquestradores). Cada aviso fica até o X enquanto o motivo valer; se a
 * memória piorar (baixa para crítica) ou normalizar e apertar de novo, ele
 * volta, e a cota volta se outra janela passar do limite. Mostra até
 * {@link MAXIMO_DE_NOTIFICACOES_VISIVEIS} cartões; o resto abre por "Mais N avisos".
 * Não somem com um menu aberto: ficam do lado oposto ao do `+ Novo`.
 */
export function NotificacoesDoCanvas({
  memoria,
  cota,
  aoVerSistema,
  pedidosEmAndamento,
  aoMedirTopoLivre,
  avisoDaLigacao = null,
  aoFecharAvisoDaLigacao,
}: PropsDasNotificacoes) {
  const aoMedirRef = useRef(aoMedirTopoLivre);
  useEffect(() => {
    aoMedirRef.current = aoMedirTopoLivre;
  });
  // Ref com cleanup: mede a pilha enquanto ela existe e libera o topo ao sumir.
  const medirAPilha = useCallback((pilha: HTMLDivElement | null) => {
    if (pilha === null) {
      return;
    }
    const publicar = () => aoMedirRef.current?.(TOPO_DAS_NOTIFICACOES_PX + pilha.offsetHeight + 8);
    publicar();
    const observador = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(publicar);
    observador?.observe(pilha);
    return () => {
      observador?.disconnect();
      aoMedirRef.current?.(null);
    };
  }, []);
  const idDaPilha = `${useId()}-pilha`;
  const [avisoDeMemoria, setAvisoDeMemoria] = useState(AVISO_DE_MEMORIA_INICIAL);
  const [cotasDispensadas, setCotasDispensadas] = useState<ReadonlySet<string>>(new Set());
  const [expandida, setExpandida] = useState(false);
  const { estado, avisoDispensado, dispensarAviso } = useAtualizacao();

  // Ajustes durante o render (padrão do React para estado derivado): cada leitura nova passa pela
  // histerese do aviso; sem leitura (servidor fora), o aviso fica como estava.
  const avisoComALeitura = memoria === null ? avisoDeMemoria : registrarLeituraDeMemoria(avisoDeMemoria, memoria);
  if (avisoComALeitura !== avisoDeMemoria) {
    setAvisoDeMemoria(avisoComALeitura);
  }
  const cotasAltas = (cota ?? []).filter((janela) => nivelDaJanela(janela) !== "normal");
  const aindaAltas = [...cotasDispensadas].filter((nome) => cotasAltas.some((janela) => chaveDaCota(janela) === nome));
  if (aindaAltas.length !== cotasDispensadas.size) {
    setCotasDispensadas(new Set(aindaAltas));
  }

  const avisoDaMemoria = avisoDaMemoriaVisivel(avisoComALeitura);
  // Um cartão por motor com janela alta ainda não dispensada; ele volta com todas as altas daquele motor.
  const motoresDaCota = [...new Set(cotasAltas.map(nomeDaCota))]
    .map((nome) => ({ nome, janelas: cotasAltas.filter((janela) => nomeDaCota(janela) === nome) }))
    .filter(({ janelas }) => janelas.some((janela) => !cotasDispensadas.has(chaveDaCota(janela))));
  const atualizacaoPronta = estado?.situacao === "pronta" && !avisoDispensado;
  const atualizacao = estado?.situacao === "baixando" || estado?.situacao === "aguardando" || atualizacaoPronta;

  const avisoDaLigacaoVisivel = avisoDaLigacao !== null && aoFecharAvisoDaLigacao !== undefined;

  // Na ordem da pilha: ligação, memória, cota e atualização.
  const cartoes: { chave: string; elemento: ReactNode }[] = [];
  if (avisoDaLigacaoVisivel) {
    cartoes.push({
      chave: `ligacao-${avisoDaLigacao.vez}`,
      elemento: <NotificacaoDaLigacao texto={avisoDaLigacao.texto} aoFechar={aoFecharAvisoDaLigacao} />,
    });
  }
  if (avisoDaMemoria !== null) {
    cartoes.push({
      chave: "memoria",
      elemento: (
        <Notificacao
          tom={avisoDaMemoria}
          rotulo={avisoDaMemoria === "critica" ? t("canvasNos.ilhas.memoriaCritica") : t("canvasNos.ilhas.memoriaBaixa")}
          aoVerSistema={aoVerSistema}
          aoDispensar={() => setAvisoDeMemoria(dispensarAvisoDeMemoria)}
          rotuloDoDispensar={t("canvasNos.ilhas.dispensarMemoria")}
        >
          <p>{AVISO_DA_MEMORIA[avisoDaMemoria]}</p>
        </Notificacao>
      ),
    });
  }
  for (const { nome, janelas } of motoresDaCota) {
    cartoes.push({
      chave: `cota-${nome}`,
      elemento: (
        <Notificacao
          tom="cota"
          rotulo={t("canvasNos.ilhas.cotaDoMotor", { nome })}
          aoVerSistema={aoVerSistema}
          aoDispensar={() =>
            setCotasDispensadas((atuais) => new Set([...atuais, ...janelas.map((janela) => chaveDaCota(janela))]))
          }
          rotuloDoDispensar={t("canvasNos.ilhas.dispensarCota", { nome })}
        >
          <p>{janelas.map((janela) => fraseDaCotaAlta(janela, new Date())).join(" ")}</p>
        </Notificacao>
      ),
    });
  }
  if (atualizacao) {
    cartoes.push({
      chave: "atualizacao",
      elemento: (
        // Sem X: na pronta, quem dispensa é o "Depois" do próprio cartão.
        <div className="notificacao-da-atualizacao">
          <span className="rotulo-da-notificacao">{t("canvasNos.ilhas.atualizacao")}</span>
          <AvisoDeAtualizacao pedidosEmAndamento={pedidosEmAndamento} aoDispensar={dispensarAviso} />
        </div>
      ),
    });
  }

  const extras = cartoes.length - MAXIMO_DE_NOTIFICACOES_VISIVEIS;
  if (extras <= 0 && expandida) {
    // Ajuste durante o render: cabe tudo de novo, a próxima sobra começa recolhida.
    setExpandida(false);
  }
  if (cartoes.length === 0) {
    return null;
  }
  return (
    <div
      ref={medirAPilha}
      id={idDaPilha}
      className="notificacoes-do-canvas nodrag nopan nowheel"
      role="region"
      aria-label={t("canvasNos.ilhas.notificacoes")}
    >
      {/* Os de trás ficam montados (escondidos) no mesmo lugar, sem perder o estado, ex.: o cartão da atualização. */}
      {cartoes.map((cartao, indice) => (
        <div key={cartao.chave} className="item-da-pilha" hidden={indice >= MAXIMO_DE_NOTIFICACOES_VISIVEIS && !expandida}>
          {cartao.elemento}
        </div>
      ))}
      {extras > 0 && (
        <button
          type="button"
          className="mais-notificacoes"
          aria-expanded={expandida}
          aria-controls={idDaPilha}
          onClick={() => setExpandida((atual) => !atual)}
        >
          {expandida
            ? t("canvasNos.ilhas.mostrarMenos")
            : extras === 1
              ? t("canvasNos.ilhas.mais1Aviso")
              : t("canvasNos.ilhas.maisAvisos", { extras })}
        </button>
      )}
    </div>
  );
}
