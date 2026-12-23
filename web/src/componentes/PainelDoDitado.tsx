import { useEffect, useRef, useState } from "react";

import { t } from "../i18n";
import { LIMIAR_DE_SILENCIO, TEMPO_PARA_AVISAR_SILENCIO_MS } from "../shared/ditado/gravacao";
import { formatarCronometro, TEXTO_DO_SILENCIO } from "../shared/ditado/texto";
import type { FaseDoDitado, MemoriaDaOnda } from "../shared/ditado/useDitado";
import { IconeMarcado } from "./Icones";

/** Quantas barras a onda tem; cada uma é um instante da voz, e a mais nova fica à direita. */
const BARRAS_DA_ONDA = 28;
/** A onda avança uma barra a cada tanto tempo. */
const PASSO_DA_ONDA_MS = 80;
/** Com movimento reduzido, o nível estático só é redesenhado neste intervalo. */
const PASSO_ESTATICO_MS = 250;
/** Altura mínima de uma barra (fração da altura), para a onda nunca sumir. */
const ALTURA_MINIMA = 0.08;

function prefereMovimentoReduzido(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

interface PropsDaGravacao {
  lerNivel: () => number | null;
  /** Quando a gravação começou (ms); sem ele, conta a partir da montagem. */
  gravandoDesde?: number | null;
  /** A onda guardada com a gravação; sem ela, a onda começa vazia. */
  onda?: MemoriaDaOnda;
  aoConcluir: () => void;
  aoDescartar: () => void;
}

/**
 * Enquanto grava: ponto vermelho, cronômetro, ondas que seguem a voz e o aviso
 * de silêncio. Tudo vive num único `requestAnimationFrame` que lê o nível do
 * microfone; as barras são desenhadas direto no DOM (sem estado por quadro).
 * Ao desmontar (concluir, descartar ou sair da tela) o laço para. O início e a
 * onda vêm da gravação: montado de novo (ex.: tela cheia), o cronômetro e a onda
 * seguem de onde estavam.
 */
function PainelGravando({ lerNivel, gravandoDesde = null, onda, aoConcluir, aoDescartar }: PropsDaGravacao) {
  const barras = useRef<Array<HTMLSpanElement | null>>([]);
  const [segundos, setSegundos] = useState(() =>
    gravandoDesde === null ? 0 : Math.max(0, Math.floor((Date.now() - gravandoDesde) / 1000)),
  );
  const [semSom, setSemSom] = useState(false);

  useEffect(() => {
    const reduzido = prefereMovimentoReduzido();
    const agoraNaMontagem = Date.now();
    const inicio = gravandoDesde ?? agoraNaMontagem;
    const memoria: MemoriaDaOnda = onda ?? { historico: [], ultimaVoz: inicio };
    if (memoria.historico.length !== BARRAS_DA_ONDA) {
      memoria.historico = [...new Array<number>(BARRAS_DA_ONDA).fill(0), ...memoria.historico].slice(-BARRAS_DA_ONDA);
    }
    const historico = memoria.historico;
    let ultimoPasso = agoraNaMontagem;
    let pico = 0;
    let quadro = 0;

    function desenhar(): void {
      barras.current.forEach((barra, i) => {
        if (barra === null) return;
        // Movimento reduzido: todas as barras mostram o mesmo nível, sem onda correndo.
        const nivel = reduzido ? (historico[BARRAS_DA_ONDA - 1] ?? 0) : (historico[i] ?? 0);
        barra.style.transform = `scaleY(${Math.max(ALTURA_MINIMA, nivel).toFixed(3)})`;
      });
    }

    function passo(): void {
      const agora = Date.now();
      setSegundos(Math.floor((agora - inicio) / 1000));
      const nivel = lerNivel();
      if (nivel !== null) {
        pico = Math.max(pico, nivel);
        if (nivel >= LIMIAR_DE_SILENCIO) memoria.ultimaVoz = agora;
        setSemSom(agora - memoria.ultimaVoz >= TEMPO_PARA_AVISAR_SILENCIO_MS);
      }
      if (agora - ultimoPasso >= (reduzido ? PASSO_ESTATICO_MS : PASSO_DA_ONDA_MS)) {
        ultimoPasso = agora;
        historico.shift();
        historico.push(pico);
        pico = 0;
        desenhar();
      }
      quadro = requestAnimationFrame(passo);
    }

    // A onda que já existia aparece logo, sem esperar o primeiro passo.
    desenhar();
    quadro = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(quadro);
  }, [lerNivel, gravandoDesde, onda]);

  return (
    <>
      <div className="linha-do-ditado">
        <span className="ponto-do-ditado" aria-hidden="true" />
        <span className="mono cronometro-do-ditado" aria-hidden="true" data-testid="cronometro-do-ditado">
          {formatarCronometro(segundos)}
        </span>
        <span className="onda-do-ditado" aria-hidden="true" data-testid="onda-do-ditado">
          {Array.from({ length: BARRAS_DA_ONDA }, (_, i) => (
            <span
              key={i}
              className="barra-da-onda"
              ref={(elemento) => {
                barras.current[i] = elemento;
              }}
            />
          ))}
        </span>
        <button type="button" className="botao-do-ditado botao-do-ditado-principal" onClick={aoConcluir}>
          {t("chatETelas.ditado.concluir")}
        </button>
        <button type="button" className="botao-do-ditado" onClick={aoDescartar}>
          {t("chatETelas.ditado.descartar")}
        </button>
      </div>
      <span className="dica-do-ditado">{t("chatETelas.ditado.enterOuEsc")}</span>
      <span className="aviso-de-silencio-do-ditado" role="status" aria-live="polite">
        {semSom ? TEXTO_DO_SILENCIO : ""}
      </span>
    </>
  );
}

interface Props {
  fase: FaseDoDitado;
  baixando: number | null;
  segundosDeAudio: number | null;
  lerNivel: () => number | null;
  /** Quando a gravação começou (ms), para o cronômetro seguir ao remontar. */
  gravandoDesde?: number | null;
  /** A onda guardada com a gravação, para seguir ao remontar. */
  onda?: MemoriaDaOnda;
  /** O texto acabou de entrar no campo (some sozinho). */
  inserido: boolean;
  aoConcluir: () => void;
  aoDescartar: () => void;
}

/**
 * O retorno visual do ditado, ao lado do microfone: pedindo a permissão,
 * gravando (cronômetro e ondas), baixando o modelo ou transcrevendo, e o aviso
 * de que o texto entrou. Fora disso não renderiza nada.
 */
export function PainelDoDitado({
  fase,
  baixando,
  segundosDeAudio,
  lerNivel,
  gravandoDesde,
  onda,
  inserido,
  aoConcluir,
  aoDescartar,
}: Props) {
  if (fase === "parado" && !inserido) return null;

  let conteudo;
  if (fase === "pedindo-microfone") {
    conteudo = (
      <>
        <div className="linha-do-ditado">
          <span className="girador-do-ditado" aria-hidden="true" />
          <strong className="titulo-do-ditado">{t("chatETelas.ditado.permita")}</strong>
        </div>
        <span className="dica-do-ditado">{t("chatETelas.ditado.permitaDica")}</span>
      </>
    );
  } else if (fase === "gravando") {
    conteudo = (
      <PainelGravando
        lerNivel={lerNivel}
        gravandoDesde={gravandoDesde}
        onda={onda}
        aoConcluir={aoConcluir}
        aoDescartar={aoDescartar}
      />
    );
  } else if (fase === "transcrevendo" && baixando !== null) {
    conteudo = (
      <>
        <div className="linha-do-ditado">
          <strong className="titulo-do-ditado">{t("chatETelas.ditado.baixandoModelo")}</strong>
          <span className="mono porcentagem-do-ditado" data-testid="porcentagem-do-ditado">
            {baixando}%
          </span>
        </div>
        <div
          className="trilho-do-ditado"
          role="progressbar"
          aria-label={t("chatETelas.ditado.downloadAria")}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={baixando}
        >
          <span className="barra-do-download-do-ditado" style={{ width: `${baixando}%` }} />
        </div>
        <span className="dica-do-ditado">{t("chatETelas.ditado.soPrimeiraVez")}</span>
      </>
    );
  } else if (fase === "transcrevendo") {
    conteudo = (
      <>
        <div className="linha-do-ditado">
          <span className="girador-do-ditado" aria-hidden="true" />
          <strong className="titulo-do-ditado">
            {segundosDeAudio === null
              ? t("chatETelas.ditado.preparando")
              : t("chatETelas.ditado.transcrevendo", { s: segundosDeAudio })}
          </strong>
        </div>
        <span className="esqueleto-do-ditado" aria-hidden="true">
          <span />
          <span />
        </span>
      </>
    );
  } else {
    conteudo = (
      <div className="linha-do-ditado">
        <IconeMarcado tamanho={13} className="visto-do-ditado" />
        <strong className="titulo-do-ditado">{t("chatETelas.ditado.textoAdicionado")}</strong>
      </div>
    );
  }

  return (
    <div className={`painel-do-ditado painel-do-ditado-${inserido && fase === "parado" ? "inserido" : fase}`}>
      {conteudo}
    </div>
  );
}
