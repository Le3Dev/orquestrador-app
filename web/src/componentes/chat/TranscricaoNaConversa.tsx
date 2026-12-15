import { useEffect, useId, useMemo, useRef, useState } from "react";

import { montarPedidoDeResposta } from "../../shared/escuta/pedidoDeResposta";
import type { EstadoDaEscuta } from "../../shared/escuta/sessaoDaEscuta";
import type { SituacaoDaEscuta } from "../../shared/escuta/useEscuta";
import {
  escolherPerguntaEmFoco,
  frasesDaLegenda,
  perguntaAguardando,
  type PerguntaEnviada,
} from "./apresentacaoDaTranscricao";
import { type DownloadDoModelo, textoDoDownload } from "./motorDaEscuta";

import "./TranscricaoNaConversa.css";

export interface PropsDaTranscricaoNaConversa {
  readonly legenda: EstadoDaEscuta["legenda"];
  readonly situacao: SituacaoDaEscuta;
  /** O modelo baixando (com o total, quando há); null fora disso. */
  readonly download: DownloadDoModelo | null;
  /** Uma resposta já está sendo gerada: desabilita "Responder agora". */
  readonly respondendo: boolean;
  /** Recebe o texto de `montarPedidoDeResposta`. */
  readonly aoResponderAgora: (pedido: string) => void;
  /** A última pergunta que a escuta entregou (ao chat ou ao campo): ela já está na conversa e não se repete. */
  readonly perguntaEnviada?: PerguntaEnviada | null;
  /** O balão mudou de altura (abriu "ver falas", entrou uma pergunta na fila): a conversa decide se acompanha o fim. */
  readonly aoMudarAltura?: () => void;
}

/** A lista de falas só acompanha o fim se o usuário estiver a menos disto (px) dele. */
const MARGEM_DO_FIM_PX = 24;

const ATALHO_DE_RESPONDER_AGORA = "Ctrl+Shift+Enter";

const doisDigitos = (numero: number): string => String(numero).padStart(2, "0");

function Hora({ momentoMs }: { readonly momentoMs: number }) {
  if (!Number.isFinite(momentoMs)) return null;
  const data = new Date(momentoMs);
  return (
    <time className="transcricao-viva-hora" dateTime={data.toISOString()}>
      {`${doisDigitos(data.getHours())}:${doisDigitos(data.getMinutes())}:${doisDigitos(data.getSeconds())}`}
    </time>
  );
}

/** Ícones de traço fino: responder (avião de papel, o "enviar") e as falas (linhas de texto). */
function Icone({ tipo }: { readonly tipo: "responder" | "falas" }) {
  return (
    <svg
      width={14}
      height={14}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {tipo === "responder" ? <path d="M21 3 10 14M21 3l-7 18-4-7-7-4 18-7Z" /> : <path d="M4 6h16M4 12h16M4 18h10" />}
    </svg>
  );
}

/**
 * A linha de estado, quando ainda não há fala para mostrar (com fala, o texto
 * fala por si e não há rótulo). Os controles ficam no indicador, ao lado do campo.
 */
function estadoDa(situacao: SituacaoDaEscuta, download: DownloadDoModelo | null, nadaAinda: boolean): string {
  switch (situacao) {
    case "pausada":
      return "Escuta pausada: retome no indicador, ao lado do campo.";
    case "baixando-modelo":
      return `Aguarde, ${download === null ? "baixando o modelo…" : `${textoDoDownload(download)}.`} A transcrição começa em seguida.`;
    case "iniciando":
      return "Preparando a escuta…";
    case "erro":
      return "A escuta parou: veja o aviso acima do campo.";
    default:
      return nadaAinda ? "Ouvindo… nada falado ainda." : "Ouvindo…";
  }
}

/**
 * A transcrição ao vivo dentro da conversa do chat rápido: texto corrido, sem
 * moldura, o último item da conversa, que se atualiza no lugar (não vira
 * mensagem nem entra no histórico). Mostra a fala corrente como legenda (até
 * três linhas, esmaecida; o provisório mais apagado e em itálico), a pergunta
 * detectada enquanto ela espera o chat liberar e, recolhidas em "ver falas",
 * as falas com a hora. A pergunta que já foi entregue está na conversa (com o
 * selo "escuta") e sai daqui.
 */
export function TranscricaoNaConversa({
  legenda,
  situacao,
  download,
  respondendo,
  aoResponderAgora,
  perguntaEnviada,
  aoMudarAltura,
}: PropsDaTranscricaoNaConversa) {
  const [historicoAberto, setHistoricoAberto] = useState(false);
  const historico = useRef<HTMLOListElement>(null);
  const noFim = useRef(true);
  const idDoHistorico = useId();
  const avisarAltura = useRef(aoMudarAltura);
  useEffect(() => {
    avisarAltura.current = aoMudarAltura;
  });
  const { frases, emAndamento } = legenda;

  const pedido = useMemo(() => montarPedidoDeResposta(frases, emAndamento, Date.now()), [frases, emAndamento]);
  // A legenda começa depois da última pergunta (entregue ou na fila): o texto dela não aparece duas vezes.
  const idDoCorte = useMemo(() => escolherPerguntaEmFoco(frases, perguntaEnviada)?.idDaFrase ?? null, [frases, perguntaEnviada]);
  const aguardando = useMemo(() => perguntaAguardando(frases, perguntaEnviada), [frases, perguntaEnviada]);
  const recentes = useMemo(() => frasesDaLegenda(frases, idDoCorte), [frases, idDoCorte]);

  useEffect(() => {
    const elemento = historico.current;
    if (elemento !== null && noFim.current) elemento.scrollTop = elemento.scrollHeight;
  }, [frases, historicoAberto]);

  const confirmado = emAndamento?.confirmado.trim() ?? "";
  const parcial = emAndamento?.parcial.trim() ?? "";
  const comAndamento = confirmado !== "" || parcial !== "";
  const nadaAinda = frases.length === 0 && !comAndamento;
  const semLinhas = recentes.length === 0 && !comAndamento;

  useEffect(() => {
    avisarAltura.current?.();
  }, [historicoAberto, aguardando?.chave, situacao, semLinhas]);

  const aoRolar = () => {
    const elemento = historico.current;
    if (elemento === null) return;
    noFim.current = elemento.scrollHeight - elemento.scrollTop - elemento.clientHeight <= MARGEM_DO_FIM_PX;
  };

  return (
    <section
      className={`transcricao-viva transcricao-viva-${situacao}${semLinhas ? " transcricao-viva-sem-fala" : ""}`}
      aria-label="Transcrição ao vivo"
      data-testid="transcricao-na-conversa"
    >
      {aguardando !== null && (
        <p key={aguardando.chave} className="transcricao-viva-pergunta" title={aguardando.completo} data-testid="pergunta-na-fila">
          <span className="transcricao-viva-pergunta-rotulo">pergunta na fila do chat</span>
          <span className="transcricao-viva-pergunta-texto">{aguardando.texto}</span>
        </p>
      )}

      <div className="transcricao-viva-legenda" role="log" aria-live="polite" aria-label="Legenda ao vivo">
        {semLinhas ? (
          <p className="transcricao-viva-estado">{estadoDa(situacao, download, nadaAinda)}</p>
        ) : (
          <p className="transcricao-viva-linhas">
            {recentes.map((frase) => (
              <span key={frase.id} className="transcricao-viva-dita">
                {`${frase.texto.trim()} `}
              </span>
            ))}
            {comAndamento && (
              <span data-testid="fala-em-andamento">
                {confirmado !== "" && <span className="transcricao-viva-confirmado">{confirmado}</span>}
                {confirmado !== "" && parcial !== "" && " "}
                {parcial !== "" && (
                  <span className="transcricao-viva-parcial" aria-hidden="true">
                    {parcial}
                  </span>
                )}
              </span>
            )}
          </p>
        )}
      </div>

      <div className="transcricao-viva-acoes">
        {frases.length > 0 && (
          <button
            type="button"
            className="transcricao-viva-acao"
            aria-label={historicoAberto ? "Recolher as falas" : "Ver as falas"}
            aria-expanded={historicoAberto}
            aria-controls={historicoAberto ? idDoHistorico : undefined}
            title={historicoAberto ? "Recolher as falas" : "Ver as falas com a hora"}
            onClick={() => setHistoricoAberto((aberto) => !aberto)}
          >
            <Icone tipo="falas" />
          </button>
        )}
        <button
          type="button"
          className="transcricao-viva-acao transcricao-viva-responder"
          aria-label="Responder agora"
          aria-keyshortcuts="Control+Shift+Enter"
          title={`Responder agora (${ATALHO_DE_RESPONDER_AGORA})`}
          disabled={respondendo || pedido === null}
          onClick={() => {
            if (pedido !== null) aoResponderAgora(pedido);
          }}
        >
          <Icone tipo="responder" />
        </button>
      </div>

      {historicoAberto && (
        <ol
          id={idDoHistorico}
          ref={historico}
          className="transcricao-viva-historico"
          aria-label="Falas ouvidas"
          onScroll={aoRolar}
          tabIndex={0}
        >
          {frases.map((frase) => (
            <li
              key={frase.id}
              className={`transcricao-viva-fala${frase.pergunta ? " transcricao-viva-fala-pergunta" : ""}`}
              data-testid="fala-da-transcricao"
            >
              <Hora momentoMs={frase.inicioMs} />
              <span className="transcricao-viva-texto">{frase.texto.trim()}</span>
              {frase.pergunta && <span className="transcricao-viva-so-leitor"> (pergunta)</span>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
