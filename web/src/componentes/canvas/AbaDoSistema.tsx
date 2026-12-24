import { useGruposDaCota } from "../../shared/hooks/useGruposDaCota";
import type { ReactNode } from "react";

import { t } from "../../i18n";

import type { JanelaDaCota, LeituraDeMemoria } from "../../shared/api/tipos";
import { LIMITE_DE_ORQUESTRADORES_ABERTOS } from "../../shared/canvas/limiteDeTerminais";
import { descreverRenovacao, TEXTO_DA_JANELA_RENOVADA } from "../../shared/formatacao";
import { type NivelDaMemoria, nivelDaMemoria } from "../../shared/memoria";
import { COTA_ALTA } from "./PopoverDoUso";
import {
  type OrquestradorDaTabela,
  formatarGb,
  formatarMb,
  nomeLegivelDaCota,
  ordenarOrquestradores,
} from "./usoDoSistema";

const TITULO_DO_NIVEL: Record<NivelDaMemoria, string> = {
  normal: t("canvasConfiguracoes.sistema.memNormal"),
  baixa: t("canvasConfiguracoes.sistema.memBaixa"),
  critica: t("canvasConfiguracoes.sistema.memCritica"),
};

const FRASE_DO_NIVEL: Record<NivelDaMemoria, string> = {
  normal: t("canvasConfiguracoes.sistema.fraseNormal"),
  baixa: t("canvasConfiguracoes.sistema.fraseBaixa"),
  critica: t("canvasConfiguracoes.sistema.fraseCritica"),
};

const RAIO = 40;
const TRACO = 7;
const TAMANHO = 92;
const CIRCUNFERENCIA = 2 * Math.PI * RAIO;

function limitar(fracao: number): number {
  return Math.min(1, Math.max(0, Number.isFinite(fracao) ? fracao : 0));
}

/** O cartão do topo: anel de uso, nível, GB livres e a barra empilhada. */
function CartaoDaMemoria({ memoria }: { memoria: LeituraDeMemoria }) {
  const nivel = nivelDaMemoria(memoria);
  const usadaBytes = Math.max(0, memoria.totalBytes - memoria.livreBytes);
  const usada = limitar(memoria.totalBytes > 0 ? usadaBytes / memoria.totalBytes : 0);
  const percentual = Math.round(usada * 100);
  const agentes = Math.max(0, memoria.agentesBytes);
  const app = Math.max(0, memoria.servidorBytes);
  const outros = Math.max(0, usadaBytes - agentes - app);
  const parte = (bytes: number) => `${limitar(memoria.totalBytes > 0 ? bytes / memoria.totalBytes : 0) * 100}%`;
  const livreTexto = formatarGb(memoria.livreBytes);
  const rotuloDoAnel = t("canvasConfiguracoes.sistema.anel", { pct: percentual, nivel: TITULO_DO_NIVEL[nivel] });
  const rotuloDaBarra = t("canvasConfiguracoes.sistema.barra", { agentes: formatarGb(agentes), app: formatarGb(app), outros: formatarGb(outros), livre: livreTexto });

  return (
    <div className={`cfgapp-cartao cfgapp-memoria-cartao ${nivel === "critica" ? "cfgapp-critico" : ""}`} data-testid="cartao-de-memoria">
      <div className="cfgapp-memoria">
        <div className={`cfgapp-anel cfgapp-anel-${nivel}`} role="img" aria-label={rotuloDoAnel}>
          <svg width={TAMANHO} height={TAMANHO} viewBox={`0 0 ${TAMANHO} ${TAMANHO}`} aria-hidden="true">
            <circle className="cfgapp-anel-trilha" cx={TAMANHO / 2} cy={TAMANHO / 2} r={RAIO} fill="none" strokeWidth={TRACO} />
            <circle
              className="cfgapp-anel-arco"
              cx={TAMANHO / 2}
              cy={TAMANHO / 2}
              r={RAIO}
              fill="none"
              strokeWidth={TRACO}
              strokeLinecap="round"
              strokeDasharray={`${CIRCUNFERENCIA * usada} ${CIRCUNFERENCIA}`}
              transform={`rotate(-90 ${TAMANHO / 2} ${TAMANHO / 2})`}
            />
          </svg>
          <b aria-hidden="true">
            {percentual}%<small>{t("canvasConfiguracoes.sistema.emUso")}</small>
          </b>
        </div>
        <div className="cfgapp-memoria-texto">
          <h4 className={nivel === "critica" ? "cfgapp-critico-titulo" : undefined}>{TITULO_DO_NIVEL[nivel]}</h4>
          <p>
            {t(livreTexto === "1 GB" ? "canvasConfiguracoes.sistema.livreUm" : "canvasConfiguracoes.sistema.livreVarios", { livre: livreTexto, total: formatarGb(memoria.totalBytes) })} {FRASE_DO_NIVEL[nivel]}
          </p>
          <div className="cfgapp-empilhada" role="img" aria-label={rotuloDaBarra}>
            <i className="cfgapp-agentes" style={{ width: parte(agentes) }} />
            <i className="cfgapp-app" style={{ width: parte(app) }} />
            <i className="cfgapp-outros" style={{ width: parte(outros) }} />
          </div>
          <div className="cfgapp-legenda">
            <span>
              <i className="cfgapp-agentes" aria-hidden="true" />
              {t("canvasConfiguracoes.sistema.legAgentes", { gb: formatarGb(agentes) })}
            </span>
            <span>
              <i className="cfgapp-app" aria-hidden="true" />
              {t("canvasConfiguracoes.sistema.legApp", { gb: formatarGb(app) })}
            </span>
            <span>
              <i className="cfgapp-outros" aria-hidden="true" />
              {t("canvasConfiguracoes.sistema.legOutros", { gb: formatarGb(outros) })}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}


/** A situação de cada linha em texto (nunca só por cor). */
const TEXTO_DA_SITUACAO: Record<OrquestradorDaTabela["situacao"], string> = {
  ocioso: t("canvasConfiguracoes.menuNovo.parado"),
  trabalhando: t("canvasConfiguracoes.menuNovo.trabalhando"),
  pausado: t("canvasConfiguracoes.sistema.pausado"),
};

/** O rodapé da tabela: quantos estão abertos, de quantos cabem; sem a contagem, só o limite. */
function RodapeDoLimite({ abertos }: { abertos?: number }) {
  if (abertos === undefined) {
    return <p className="cfgapp-uso-rodape">{t("canvasConfiguracoes.sistema.ate", { limite: LIMITE_DE_ORQUESTRADORES_ABERTOS })}</p>;
  }
  const cheio = abertos >= LIMITE_DE_ORQUESTRADORES_ABERTOS;
  return (
    <p className={`cfgapp-uso-rodape ${cheio ? "cfgapp-uso-rodape-cheio" : ""}`}>
      {t(abertos === 1 ? "canvasConfiguracoes.sistema.abertoUm" : "canvasConfiguracoes.sistema.abertosVarios", { abertos, limite: LIMITE_DE_ORQUESTRADORES_ABERTOS })}
      {cheio && t("canvasConfiguracoes.sistema.feche")}
    </p>
  );
}

/**
 * Por orquestrador: a tabela rola por dentro (altura máxima, cabeçalho fixo) e
 * o resto da aba fica parado. No painel estreito, cada linha quebra em duas
 * (só CSS, pela container query de configuracoes-do-app.css).
 */
function TabelaDeUso({
  orquestradores,
  porOrquestrador,
  abertos,
}: {
  orquestradores: readonly OrquestradorDaTabela[];
  porOrquestrador: Record<string, number>;
  abertos?: number;
}) {
  const linhas = ordenarOrquestradores(orquestradores, porOrquestrador);
  const trabalhando = linhas.filter((linha) => linha.situacao === "trabalhando").length;
  return (
    <>
      <h3 className="cfgapp-titulo">
        {t("canvasConfiguracoes.sistema.porOrquestrador")}
        {linhas.length > 0 && (
          <span className="cfgapp-titulo-resumo">
            {linhas.length} · {t("canvasConfiguracoes.sistema.nTrabalhando", { n: trabalhando })}
          </span>
        )}
      </h3>
      <div className="cfgapp-cartao cfgapp-uso-cartao">
        {linhas.length === 0 ? (
          <p className="cfgapp-vazio">{t("canvasConfiguracoes.menuNovo.nenhumOrquestrador")}</p>
        ) : (
          // Focável e com nome: dá para rolar a lista pelas setas do teclado.
          <div className="cfgapp-uso-rolagem" role="region" aria-label={t("canvasConfiguracoes.sistema.porOrquestrador")} tabIndex={0}>
            <table className="cfgapp-tabela">
              <caption className="sr-only">{t("canvasConfiguracoes.sistema.memoriaPorOrq")}</caption>
              <thead>
                <tr>
                  <th scope="col" className="cfgapp-tabela-nome">
                    {t("canvasConfiguracoes.motores.orquestrador")}
                  </th>
                  <th scope="col" className="cfgapp-tabela-situacao">
                    {t("canvasConfiguracoes.sistema.situacao")}
                  </th>
                  <th scope="col" className="cfgapp-numero">
                    {t("canvasConfiguracoes.sistema.memoria")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {linhas.map((linha) => (
                  <tr key={linha.id}>
                    <td className="cfgapp-tabela-nome" title={linha.nome}>
                      {linha.nome}
                    </td>
                    <td className={`cfgapp-tabela-situacao cfgapp-situacao-${linha.situacao}`}>
                      {TEXTO_DA_SITUACAO[linha.situacao]}
                    </td>
                    <td className="cfgapp-numero">{formatarMb(linha.bytes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <RodapeDoLimite abertos={abertos} />
      </div>
    </>
  );
}

/** Uma janela da cota: nome, barra, percentual usado e quando renova. */
function LinhaDaCota({ janela, agora }: { janela: JanelaDaCota; agora: Date }) {
  const percentual = Math.min(100, Math.max(0, Math.round(janela.utilizacao * 100)));
  const nome = nomeLegivelDaCota(janela.nome);
  const vencida = janela.vencida === true;
  const renovacao = vencida
    ? TEXTO_DA_JANELA_RENOVADA
    : janela.renovaEm === null
      ? t("canvasConfiguracoes.sistema.semHorario")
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
          aria-valuetext={vencida ? t("canvasConfiguracoes.sistema.usoDesconhecido") : t("canvasConfiguracoes.sistema.pctUsada", { pct: percentual })}
        >
          <i style={{ width: `${vencida ? 0 : percentual}%` }} />
        </span>
        <span>
          {!vencida && `${t("canvasConfiguracoes.sistema.pctUsada", { pct: percentual })} · `}
          {janela.situacao === "rejected" && <em className="cfgapp-no-limite">{t("canvasConfiguracoes.sistema.noLimite")} · </em>}
          {renovacao}
        </span>
      </div>
    </div>
  );
}

function CartaoDaCota({ cota, agora }: { cota: JanelaDaCota[] | null; agora: Date }) {
  if (cota === null || cota.length === 0) {
    return (
      <div className="cfgapp-cartao">
        <p className="cfgapp-vazio">{t("canvasConfiguracoes.sistema.usoIndisponivel")}</p>
      </div>
    );
  }
  return (
    <div className="cfgapp-cartao" data-testid="cotas-da-conta">
      {cota.map((janela) => (
        <LinhaDaCota key={janela.nome} janela={janela} agora={agora} />
      ))}
    </div>
  );
}

interface Props {
  /** As janelas das cotas por motor; nulo até o primeiro pedido. */
  cota?: JanelaDaCota[] | null;
  /** Hora de referência da renovação da cota (os testes fixam). */
  agora?: Date;
  /** A leitura de memória do servidor; sem ela, vale `sistema`. */
  memoria?: LeituraDeMemoria | null;
  /** Os orquestradores, para a tabela de uso. */
  orquestradores?: readonly OrquestradorDaTabela[];
  /** Quantos orquestradores estão abertos no canvas, para o rodapé da tabela; sem o número, só o limite. */
  abertos?: number;
  /** Fallback: o status antigo, mostrado no lugar do cartão quando não há leitura de memória. */
  sistema?: ReactNode;
}

/**
 * A aba Uso, de cima para baixo: a cota por motor, a memória do computador
 * (anel, nível e barra empilhada) e o uso por orquestrador, com o limite de
 * abertos no rodapé da tabela. Só leitura: os ajustes ficam nas outras abas.
 */
export function AbaDoSistema({ cota = null, agora = new Date(), memoria = null, orquestradores, abertos, sistema }: Props) {
  const grupos = useGruposDaCota(cota);
  return (
    <>
      {grupos.length === 0 && <p className="cfgapp-vazio">{t("canvasConfiguracoes.sistema.nenhumMotor")}</p>}
      {grupos.map(({ motor, nome, janelas }) => (
        <section key={motor} aria-label={nome}>
          <h3 className="cfgapp-titulo">{t("canvasConfiguracoes.sistema.cotaDo", { nome })}</h3>
          <CartaoDaCota cota={janelas} agora={agora} />
        </section>
      ))}
      <h3 className="cfgapp-titulo">{t("canvasConfiguracoes.sistema.memoriaDoComputador")}</h3>
      {memoria !== null ? <CartaoDaMemoria memoria={memoria} /> : sistema}
      {orquestradores !== undefined && (
        <TabelaDeUso orquestradores={orquestradores} porOrquestrador={memoria?.porOrquestrador ?? {}} abertos={abertos} />
      )}
    </>
  );
}
