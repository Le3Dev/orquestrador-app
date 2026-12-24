import { BaseEdge, EdgeLabelRenderer, type EdgeProps } from "@xyflow/react";
import { type CSSProperties, memo, useLayoutEffect, useMemo, useRef } from "react";

import { DURACAO_DO_PULSO_MS } from "../../shared/canvas/comunicacao";
import type { ArestaDoVinculo as TipoDaAresta } from "../../shared/canvas/nos";
import { type CubicaNoCanvas, passosDoFluxo, useLinhaFlutuante } from "../../shared/canvas/linhaFlutuante";

/** O pulso: a cabeça clara e o rastro de bolinhas laranja, cada uma um pouco atrás e menor. */
const PONTOS_DO_PULSO = [4, 3, 2, 1, 0] as const;
/** O atraso de cada ponto do rastro em relação à cabeça, em segundos. */
const ATRASO_DO_RASTRO_S = 0.035;

/**
 * Um ponto de luz que corre pela linha, uma vez, de quem mandou para quem recebeu (`aoContrario`: do `target`
 * para o `source`). SMIL com `begin="indefinite"`, disparado aqui (como o envelope dos bixinhos): segue a curva
 * mesmo com uma ponta sendo arrastada. Some com o canvas em movimento e sem servidor (CSS).
 */
function PulsoDoVinculo({ caminho, aoContrario }: { caminho: string; aoContrario: boolean }) {
  const grupo = useRef<SVGGElement>(null);
  // De layout: começa antes de o navegador pintar os pontos parados na origem do canvas.
  useLayoutEffect(() => {
    grupo.current?.querySelectorAll<SVGAnimationElement>("animateMotion, animate").forEach((animacao) => {
      if (typeof animacao.beginElementAt === "function") {
        animacao.beginElementAt(Number(animacao.dataset.ponto ?? 0) * ATRASO_DO_RASTRO_S);
      }
    });
  }, []);
  const duracao = `${DURACAO_DO_PULSO_MS}ms`;
  return (
    <g ref={grupo} className="pulso-do-vinculo" aria-hidden="true">
      {/* Do último ao primeiro: a cabeça fica por cima do rastro. */}
      {PONTOS_DO_PULSO.map((ponto) => (
        <circle key={ponto} r={6 - ponto} opacity={0} className={ponto === 0 ? "pulso-do-vinculo-cabeca" : "pulso-do-vinculo-rastro"}>
          <animateMotion
            data-ponto={ponto}
            path={caminho}
            begin="indefinite"
            dur={duracao}
            fill="freeze"
            calcMode="spline"
            keyPoints={aoContrario ? "1;0" : "0;1"}
            keyTimes="0;1"
            keySplines="0.45 0 0.55 1"
          />
          <animate
            data-ponto={ponto}
            attributeName="opacity"
            begin="indefinite"
            dur={duracao}
            fill="freeze"
            values={`0;${1 - ponto * 0.2};${1 - ponto * 0.2};0`}
            keyTimes="0;0.08;0.9;1"
          />
        </circle>
      ))}
    </g>
  );
}

/**
 * O fluxo da linha acesa: uma faísca a cada 40 px da curva (no máximo 24), andando a 36 px por segundo. Cada
 * faísca a mais custa um pouco na thread principal (o navegador acompanha cada animação), daí o teto.
 */
const ESPACO_ENTRE_FAISCAS = 40;
const MAXIMO_DE_FAISCAS = 24;
const VELOCIDADE_DO_FLUXO = 36;

/**
 * O fluxo de traços curtos no sentido da conversa. São elementos HTML (na camada de rótulos das linhas, por cima
 * delas e por baixo das janelas) que andam pela curva só com `transform`: o navegador anima no compositor, a 60
 * quadros, sem repintar nem ocupar a thread principal. Os pontos da curva vão em variáveis CSS (`--x0`, `--y0`,
 * `--a0`...), lidas pelo `@keyframes fluxo-do-vinculo`; cada faísca começa um pouco adiante da anterior.
 */
function FluxoDoVinculo({ cubica, classe }: { cubica: CubicaNoCanvas; classe: string }) {
  const { pontos, faiscas, duracao } = useMemo(() => {
    const { passos, comprimento } = passosDoFluxo(cubica);
    const variaveis: Record<string, string> = {};
    passos.forEach((passo, i) => {
      variaveis[`--x${i}`] = `${passo.x.toFixed(1)}px`;
      variaveis[`--y${i}`] = `${passo.y.toFixed(1)}px`;
      variaveis[`--a${i}`] = `${passo.angulo.toFixed(1)}deg`;
    });
    return {
      pontos: variaveis as CSSProperties,
      faiscas: Math.min(MAXIMO_DE_FAISCAS, Math.max(1, Math.round(comprimento / ESPACO_ENTRE_FAISCAS))),
      duracao: Math.max(comprimento, 1) / VELOCIDADE_DO_FLUXO,
    };
  }, [cubica]);
  return (
    <EdgeLabelRenderer>
      <div className={`fluxo-do-vinculo ${classe}`} style={pontos} aria-hidden="true">
        {Array.from({ length: faiscas }, (_, i) => (
          <span
            key={i}
            className="faisca-do-vinculo"
            style={{ animationDuration: `${duracao.toFixed(2)}s`, animationDelay: `${(-(duracao * i) / faiscas).toFixed(2)}s` }}
          />
        ))}
      </div>
    </EdgeLabelRenderer>
  );
}

/**
 * A linha de um vínculo entre dois orquestradores: flutuante (cada ponta no meio do lado voltado para o outro
 * terminal), com o traço mais grosso e um "elo" no meio, para não se confundir com as outras linhas. O clique
 * (tratado pelo canvas) abre o painel do vínculo; a área de clique é folgada.
 *
 * A comunicação entre os dois (`data`): o pulso que corre de quem mandou para quem recebeu, e a luz enquanto o
 * destino trabalha: um brilho laranja por baixo da linha e um fluxo leve de traços no sentido da conversa, que
 * apagam devagar (`luz: "apagando"`, a transição do CSS). Só CSS e SMIL, e só nesses momentos.
 *
 * Com `data.traco` (ligou ou desligou agora), a linha mede 1 e o CSS a desenha ou recolhe; o elo espera.
 */
export const ArestaDoVinculo = memo(function ArestaDoVinculo({ source, target, data, style }: EdgeProps<TipoDaAresta>) {
  const linha = useLinhaFlutuante(source, target);
  if (linha === null) {
    return null;
  }
  const { caminho, meio } = linha;
  const luz = data?.luz;
  const sentido = data?.luzAoContrario === true ? " volta" : "";
  return (
    <>
      {luz !== undefined && <path d={caminho} className={`brilho-do-vinculo ${luz}`} aria-hidden="true" />}
      <BaseEdge path={caminho} pathLength={data?.traco === undefined ? undefined : 1} style={style} interactionWidth={28} />
      {luz !== undefined && <FluxoDoVinculo cubica={linha.cubica} classe={`${luz}${sentido}`} />}
      {data?.traco === undefined && <circle cx={meio.x} cy={meio.y} r={5} className="elo-do-vinculo" aria-hidden="true" />}
      {data?.pulso !== undefined && (
        <PulsoDoVinculo key={data.pulso} caminho={caminho} aoContrario={data.pulsoAoContrario === true} />
      )}
    </>
  );
});
