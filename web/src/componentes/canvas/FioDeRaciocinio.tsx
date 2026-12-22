import { type CSSProperties, memo, type ReactNode, useEffect, useId, useRef, useState } from "react";

import { nomeDoBixinho } from "../../shared/canvas/bixinhos";
import type { SubagenteNaTela, TurnoNaTela } from "../../shared/estado/aplicarEvento";
import { devolucaoDoSubagente, modeloDoFio, type PassoDoFio } from "../../shared/estado/fioDeRaciocinio";
import { formatarDuracao, formatarHora, formatarTokens, idCurto } from "../../shared/formatacao";
import { TextoFormatado } from "../TextoFormatado";
import { IconeConcluido, IconeCopiar } from "./iconesDoTerminal";
import "./transcricaoFio.css";

function plural(quantidade: number, singular: string, pluralDaPalavra: string): string {
  return `${quantidade} ${quantidade === 1 ? singular : pluralDaPalavra}`;
}

function LinhaDoSubagente({ subagente }: { subagente: SubagenteNaTela }) {
  const nome = `${nomeDoBixinho(subagente.id, subagente.papel)}#${idCurto(subagente.id)}`;
  const emExecucao = subagente.situacao === "executando";
  const devolveu = devolucaoDoSubagente(subagente);
  return (
    <li className={`fio-subagente fio-subagente-${subagente.situacao}`} title={`iniciou às ${formatarHora(subagente.iniciadoEm)}`}>
      <span className="fio-subagente-nome">{nome}</span>
      <span className="fio-subagente-tarefa" title={subagente.descricao}>
        {subagente.descricao}
      </span>
      <span className="fio-subagente-medida">
        {emExecucao ? "em andamento" : `${formatarDuracao(subagente.duracaoMs)} · ${formatarTokens(subagente.tokens)} tokens`}
      </span>
      {devolveu !== "" && (
        <span className="fio-subagente-devolveu" title={subagente.resumo || (subagente.resultado ?? "")}>
          <span className="fio-subagente-devolveu-rotulo">devolveu </span>
          {devolveu}
        </span>
      )}
    </li>
  );
}

/** Um grupo recolhido por padrão: o botão diz o que há dentro e abre a lista. */
function GrupoRecolhivel({
  rotulo,
  classe,
  children,
}: {
  rotulo: string;
  classe: string;
  children: ReactNode;
}) {
  const [aberto, setAberto] = useState(false);
  const idDaLista = useId();
  return (
    <div className={`fio-grupo ${classe}`}>
      <button
        type="button"
        className="fio-grupo-botao"
        aria-expanded={aberto}
        aria-controls={idDaLista}
        onClick={() => setAberto((atual) => !atual)}
      >
        <svg className="fio-grupo-seta" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m9 5 7 7-7 7" />
        </svg>
        {rotulo}
      </button>
      {aberto && (
        <ul className="fio-grupo-lista" id={idDaLista}>
          {children}
        </ul>
      )}
    </div>
  );
}

function resumoDosSubagentes(subagentes: readonly SubagenteNaTela[]): string {
  const tokens = subagentes.reduce((total, subagente) => total + subagente.tokens, 0);
  const rodando = subagentes.filter((subagente) => subagente.situacao === "executando").length;
  const detalhe = rodando > 0 ? `${rodando} em andamento` : formatarTokens(tokens) + " tokens";
  return `${plural(subagentes.length, "subagente", "subagentes")} · ${detalhe}`;
}

function PassoDoFioNaTela({ passo, indice, anima }: { passo: PassoDoFio; indice: number; anima: boolean }) {
  return (
    <li
      className={`fio-passo ${passo.texto === null ? "fio-passo-inicial" : "fio-passo-fala"}${anima ? " fio-anima" : ""}`}
      style={{ "--i": indice } as CSSProperties}
      title={passo.em === null ? undefined : formatarHora(passo.em)}
    >
      <span className="fio-marca" aria-hidden="true" />
      <div className="fio-conteudo">
        {passo.texto !== null && <TextoFormatado texto={passo.texto} className="fio-fala markdown-terminal" />}
        {passo.subagentes.length > 0 && (
          <GrupoRecolhivel rotulo={resumoDosSubagentes(passo.subagentes)} classe="fio-subagentes">
            {passo.subagentes.map((subagente) => (
              <LinhaDoSubagente key={subagente.id} subagente={subagente} />
            ))}
          </GrupoRecolhivel>
        )}
        {passo.verificacoes.length > 0 && (
          <GrupoRecolhivel
            rotulo={plural(passo.verificacoes.length, "verificação rápida", "verificações rápidas")}
            classe="fio-verificacoes"
          >
            {passo.verificacoes.map((subagente) => (
              <LinhaDoSubagente key={subagente.id} subagente={subagente} />
            ))}
          </GrupoRecolhivel>
        )}
      </div>
      {passo.em !== null && (
        <time className="fio-hora" dateTime={passo.em}>
          {formatarHora(passo.em)}
        </time>
      )}
    </li>
  );
}

interface TotaisDaSintese {
  subagentes: number;
  duracaoMs: number;
  tokens: number;
}

/** "Síntese entregue" com os totais do pedido: a duração e os tokens do uso medido, ou o intervalo do turno. */
function totaisDaSintese(turno: TurnoNaTela): TotaisDaSintese {
  const duracaoMs =
    turno.uso?.duracaoMs ??
    (turno.encerradoEm === null ? 0 : Math.max(0, Date.parse(turno.encerradoEm) - Date.parse(turno.iniciadoEm)));
  const tokens = turno.uso === null ? 0 : turno.uso.tokensDeEntrada + turno.uso.tokensDeSaida;
  return { subagentes: turno.subagentes.length, duracaoMs, tokens };
}

/**
 * O "fio de raciocínio" do pedido: cada fala do Orquestrador é um passo, com os Subagentes que nasceram nela
 * recolhidos num grupo. Enquanto o pedido roda, o último trecho do fio é tracejado e animado; ao fim, o marcador
 * "Síntese entregue" fecha o fio (a resposta é o cartão de síntese, desenhado por quem usa este componente).
 */
export const FioDeRaciocinio = memo(function FioDeRaciocinio({
  turno,
  sinteseEntregue,
  animaSintese = false,
  preparaSintese = false,
}: {
  turno: TurnoNaTela;
  sinteseEntregue: boolean;
  /** Só na primeira aparição da síntese deste pedido (decidido por quem usa); remontar não reanima. */
  animaSintese?: boolean;
  /** Antes de a animação ligar (2 quadros após a montagem): a marca fica invisível, sem animar, para não piscar. */
  preparaSintese?: boolean;
}) {
  const { passos, comandosDeShell } = modeloDoFio(turno);
  // O que já estava no fio ao montar (histórico, recarga, remontagem por LOD/rolagem) aparece sem animação;
  // só o que chega depois, ao vivo, anima (a classe fica, então a entrada roda uma vez só).
  const [chavesNaMontagem] = useState(() => new Set(passos.map((passo) => passo.chave)));
  const [comandosNaMontagem] = useState(() => comandosDeShell.length > 0);
  const emAndamento = turno.situacao === "em_andamento";
  if (passos.length === 0 && comandosDeShell.length === 0 && !emAndamento && !sinteseEntregue) {
    return null;
  }
  return (
    <ol className="fio-de-raciocinio" aria-label="Fio de raciocínio do orquestrador">
      {passos.map((passo, indice) => (
        <PassoDoFioNaTela key={passo.chave} passo={passo} indice={indice} anima={!chavesNaMontagem.has(passo.chave)} />
      ))}
      {comandosDeShell.length > 0 && (
        <li className={`fio-passo fio-passo-verificacoes${comandosNaMontagem ? "" : " fio-anima"}`} style={{ "--i": passos.length } as CSSProperties}>
          <span className="fio-marca" aria-hidden="true" />
          <div className="fio-conteudo">
            <GrupoRecolhivel
              rotulo={plural(comandosDeShell.length, "verificação rápida", "verificações rápidas") + " · comandos"}
              classe="fio-verificacoes"
            >
              {comandosDeShell.map((comando, indice) => (
                <li key={indice} className="fio-comando mono" title={comando.detalhe}>
                  {comando.detalhe.trim().split("\n")[0]}
                </li>
              ))}
            </GrupoRecolhivel>
          </div>
        </li>
      )}
      {emAndamento && (
        <li className="fio-passo fio-passo-vivo" aria-hidden="true">
          <span className="fio-marca" />
        </li>
      )}
      {sinteseEntregue && (
        <li className={`fio-passo fio-sintese${animaSintese ? " fio-sintese-monta" : preparaSintese ? " fio-sintese-prepara" : ""}`} style={{ "--i": passos.length + 1 } as CSSProperties}>
          <span className="fio-marca" aria-hidden="true" />
          <div className="fio-conteudo">
            <p className="fio-sintese-titulo">
              <IconeConcluido tamanho={13} />
              Síntese entregue
            </p>
          </div>
        </li>
      )}
    </ol>
  );
});

const DURACAO_DO_AVISO_DE_COPIA_MS = 1800;

/** Botão que copia a síntese; por 1,8 s o rótulo vira "Copiado" (ou "Não copiou", se o sistema recusar). */
function BotaoDeCopiarSintese({ texto }: { texto: string }) {
  const [estado, setEstado] = useState<"pronto" | "copiado" | "falhou">("pronto");
  const temporizador = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(temporizador.current), []);
  const copiar = async () => {
    let novo: "copiado" | "falhou" = "copiado";
    try {
      await navigator.clipboard.writeText(texto);
    } catch {
      novo = "falhou";
    }
    setEstado(novo);
    clearTimeout(temporizador.current);
    temporizador.current = setTimeout(() => setEstado("pronto"), DURACAO_DO_AVISO_DE_COPIA_MS);
  };
  return (
    <button
      type="button"
      className="sintese-copiar"
      data-estado={estado}
      title="Copiar a síntese"
      aria-live="polite"
      onClick={() => void copiar()}
    >
      {estado === "copiado" ? <IconeConcluido tamanho={13} /> : <IconeCopiar tamanho={13} />}
      {estado === "copiado" ? "Copiado" : estado === "falhou" ? "Não copiou" : "Copiar"}
    </button>
  );
}

/** O cartão da resposta final do pedido: rótulo e botão de copiar no alto, a fala em Lora e os totais em chips. */
export function CartaoDeSintese({ turno, children }: { turno: TurnoNaTela; children: ReactNode }) {
  const totais = totaisDaSintese(turno);
  return (
    <div className="resposta-no-terminal cartao-de-sintese">
      <div className="sintese-cabecalho">
        <span className="sintese-rotulo">Síntese</span>
        <BotaoDeCopiarSintese texto={turno.resposta ?? ""} />
      </div>
      {children}
      <div className="sintese-totais" aria-label="Totais do pedido">
        {totais.subagentes > 0 && <span className="sintese-chip">{plural(totais.subagentes, "subagente", "subagentes")}</span>}
        <span className="sintese-chip">{formatarDuracao(totais.duracaoMs)}</span>
        {totais.tokens > 0 && <span className="sintese-chip">{formatarTokens(totais.tokens)} tokens</span>}
      </div>
    </div>
  );
}
