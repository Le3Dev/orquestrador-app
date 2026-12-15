import { useGruposDaCota } from "../../shared/hooks/useGruposDaCota";
import type { ReactNode } from "react";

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
  normal: "Memória tranquila",
  baixa: "Memória baixa",
  critica: "Memória crítica",
};

const FRASE_DO_NIVEL: Record<NivelDaMemoria, string> = {
  normal: "Dá para abrir mais orquestradores.",
  baixa: "Pedidos novos podem deixar o computador lento.",
  critica: "Espere os pedidos terminarem ou feche programas antes de pedir mais.",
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
  const rotuloDoAnel = `${percentual}% da memória em uso. ${TITULO_DO_NIVEL[nivel]}.`;
  const rotuloDaBarra = `Agentes ${formatarGb(agentes)}, app ${formatarGb(app)}, outros programas ${formatarGb(outros)}, livre ${livreTexto}`;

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
            {percentual}%<small>em uso</small>
          </b>
        </div>
        <div className="cfgapp-memoria-texto">
          <h4 className={nivel === "critica" ? "cfgapp-critico-titulo" : undefined}>{TITULO_DO_NIVEL[nivel]}</h4>
          <p>
            {livreTexto} {livreTexto === "1 GB" ? "livre" : "livres"} de {formatarGb(memoria.totalBytes)}. {FRASE_DO_NIVEL[nivel]}
          </p>
          <div className="cfgapp-empilhada" role="img" aria-label={rotuloDaBarra}>
            <i className="cfgapp-agentes" style={{ width: parte(agentes) }} />
            <i className="cfgapp-app" style={{ width: parte(app) }} />
            <i className="cfgapp-outros" style={{ width: parte(outros) }} />
          </div>
          <div className="cfgapp-legenda">
            <span>
              <i className="cfgapp-agentes" aria-hidden="true" />
              Agentes {formatarGb(agentes)}
            </span>
            <span>
              <i className="cfgapp-app" aria-hidden="true" />
              App {formatarGb(app)}
            </span>
            <span>
              <i className="cfgapp-outros" aria-hidden="true" />
              Outros {formatarGb(outros)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}


/** A situação de cada linha em texto (nunca só por cor). */
const TEXTO_DA_SITUACAO: Record<OrquestradorDaTabela["situacao"], string> = {
  ocioso: "parado",
  trabalhando: "trabalhando",
  pausado: "pausado",
};

/** O rodapé da tabela: quantos estão abertos, de quantos cabem; sem a contagem, só o limite. */
function RodapeDoLimite({ abertos }: { abertos?: number }) {
  if (abertos === undefined) {
    return <p className="cfgapp-uso-rodape">Até {LIMITE_DE_ORQUESTRADORES_ABERTOS} abertos ao mesmo tempo</p>;
  }
  const cheio = abertos >= LIMITE_DE_ORQUESTRADORES_ABERTOS;
  return (
    <p className={`cfgapp-uso-rodape ${cheio ? "cfgapp-uso-rodape-cheio" : ""}`}>
      {abertos} {abertos === 1 ? "aberto" : "abertos"} de {LIMITE_DE_ORQUESTRADORES_ABERTOS}
      {cheio && ". Feche um para abrir outro."}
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
        Por orquestrador
        {linhas.length > 0 && (
          <span className="cfgapp-titulo-resumo">
            {linhas.length} · {trabalhando} trabalhando
          </span>
        )}
      </h3>
      <div className="cfgapp-cartao cfgapp-uso-cartao">
        {linhas.length === 0 ? (
          <p className="cfgapp-vazio">Nenhum orquestrador ainda.</p>
        ) : (
          // Focável e com nome: dá para rolar a lista pelas setas do teclado.
          <div className="cfgapp-uso-rolagem" role="region" aria-label="Por orquestrador" tabIndex={0}>
            <table className="cfgapp-tabela">
              <caption className="sr-only">Memória usada por orquestrador</caption>
              <thead>
                <tr>
                  <th scope="col" className="cfgapp-tabela-nome">
                    Orquestrador
                  </th>
                  <th scope="col" className="cfgapp-tabela-situacao">
                    Situação
                  </th>
                  <th scope="col" className="cfgapp-numero">
                    Memória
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

function CartaoDaCota({ cota, agora }: { cota: JanelaDaCota[] | null; agora: Date }) {
  if (cota === null || cota.length === 0) {
    return (
      <div className="cfgapp-cartao">
        <p className="cfgapp-vazio">Uso indisponível. Este motor ainda não informou a cota.</p>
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
      {grupos.length === 0 && <p className="cfgapp-vazio">Nenhum motor com conexão confirmada.</p>}
      {grupos.map(({ motor, nome, janelas }) => (
        <section key={motor} aria-label={nome}>
          <h3 className="cfgapp-titulo">Cota do {nome}</h3>
          <CartaoDaCota cota={janelas} agora={agora} />
        </section>
      ))}
      <h3 className="cfgapp-titulo">Memória do computador</h3>
      {memoria !== null ? <CartaoDaMemoria memoria={memoria} /> : sistema}
      {orquestradores !== undefined && (
        <TabelaDeUso orquestradores={orquestradores} porOrquestrador={memoria?.porOrquestrador ?? {}} abertos={abertos} />
      )}
    </>
  );
}
