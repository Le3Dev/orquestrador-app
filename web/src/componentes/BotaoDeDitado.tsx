import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";

import { t } from "../i18n";
import { anuncioDoDitado } from "../shared/ditado/texto";
import { useDitado } from "../shared/ditado/useDitado";
import { IconeFechar, IconeMicrofone } from "./Icones";
import { PainelDoDitado } from "./PainelDoDitado";

/** Quanto tempo o aviso "texto adicionado" e o destaque no campo ficam à vista. */
export const TEMPO_DO_DESTAQUE_DO_DITADO_MS = 1_800;

/** O campo de texto do lugar onde o microfone está (chat, prompt do terminal ou campo de instruções). */
function campoDoMicrofone(raiz: HTMLElement | null): HTMLTextAreaElement | null {
  return raiz?.closest(".composer-do-chat, .prompt-do-terminal, .field")?.querySelector("textarea") ?? null;
}

interface Props {
  /** Recebe o texto transcrito, para juntar ao campo. */
  aoTranscrever: (texto: string) => void;
  /** Onde o texto vai parar, para o rótulo do botão (ex.: "a mensagem"). */
  destino: string;
  className?: string;
  /** Com chave, a gravação e a transcrição sobrevivem ao botão ser montado de novo (ver `useDitado`). */
  chave?: string;
}

/**
 * Microfone: clica para falar, clica de novo para virar texto. A
 * transcrição roda no próprio computador (Whisper), e o áudio não sai dele.
 * Gravando, um painel ao lado mostra o cronômetro e as ondas da voz; ao
 * transcrever, o progresso; e o campo ganha um destaque rápido quando o texto
 * entra. Esc ou Enter, com o foco no microfone ou no painel, conclui (para e
 * transcreve: o Esc pode ser o de sair da tela cheia, e a fala não se perde);
 * descartar só pelo botão do painel. Se a transcrição falhar, o áudio fica
 * guardado e o aviso oferece transcrever de novo. Por isso o botão nunca fica
 * `disabled` (o navegador tira o foco de um botão focado que desabilita, e o
 * Esc iria para o corpo da página): enquanto pede o microfone ou transcreve, ele
 * fica `aria-disabled` e o clique é ignorado.
 */
export function BotaoDeDitado({ aoTranscrever, destino, className = "", chave }: Props) {
  const [inserido, setInserido] = useState(false);
  const raiz = useRef<HTMLSpanElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const aoEntregar = useCallback(
    (texto: string) => {
      aoTranscrever(texto);
      setInserido(true);
    },
    [aoTranscrever],
  );
  const {
    fase,
    gravandoDesde,
    onda,
    baixando,
    segundosDeAudio,
    erro,
    temAudioGuardado,
    lerNivel,
    alternar,
    descartar,
    transcreverDeNovo,
    fecharErro,
  } = useDitado(aoEntregar, chave);
  const gravando = fase === "gravando";
  const ocupado = fase === "pedindo-microfone" || fase === "transcrevendo";

  const titulo = gravando
    ? t("chatETelas.ditado.tituloGravando")
    : baixando !== null
      ? t("chatETelas.ditado.tituloBaixando", { pct: baixando })
      : fase === "transcrevendo"
        ? t("chatETelas.ditado.tituloTranscrevendo")
        : t("chatETelas.ditado.tituloDitar", { destino });

  // O aviso de "texto adicionado" some sozinho.
  useEffect(() => {
    if (!inserido) return;
    const cronometro = setTimeout(() => setInserido(false), TEMPO_DO_DESTAQUE_DO_DITADO_MS);
    return () => clearTimeout(cronometro);
  }, [inserido]);

  // No campo: brilho suave enquanto transcreve e um destaque quando o texto entra (por atributo, o React não o apaga).
  const estadoDoCampo = fase === "transcrevendo" ? "transcrevendo" : inserido ? "inserido" : null;
  useEffect(() => {
    const campo = campoDoMicrofone(raiz.current);
    if (estadoDoCampo === null || campo === null) return;
    campo.setAttribute("data-ditado", estadoDoCampo);
    return () => campo.removeAttribute("data-ditado");
  }, [estadoDoCampo]);

  /** Os botões do painel somem ao agir: o foco volta ao microfone, para o Esc e o Enter seguirem valendo. */
  function agirNoPainel(acao: () => void): () => void {
    return () => {
      acao();
      botao.current?.focus();
    };
  }

  function aoTeclar(evento: KeyboardEvent<HTMLElement>): void {
    if (evento.key === "Escape" && gravando) {
      evento.preventDefault();
      evento.stopPropagation();
      alternar();
    }
  }

  return (
    <span ref={raiz} className={`ditado nodrag ${className}`} onKeyDown={aoTeclar}>
      <button
        ref={botao}
        type="button"
        className={`botao-icone ${gravando ? "botao-ditado-gravando" : ""}`}
        title={titulo}
        aria-label={gravando ? t("chatETelas.ditado.pararAria") : t("chatETelas.ditado.ditarAria", { destino })}
        aria-pressed={gravando}
        aria-busy={ocupado}
        aria-disabled={ocupado}
        onClick={() => {
          if (!ocupado) {
            alternar();
          }
        }}
      >
        {ocupado ? <span className="girador-do-ditado" aria-hidden="true" /> : <IconeMicrofone />}
      </button>
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {anuncioDoDitado(fase, baixando, inserido)}
      </span>
      <PainelDoDitado
        fase={fase}
        baixando={baixando}
        segundosDeAudio={segundosDeAudio}
        lerNivel={lerNivel}
        gravandoDesde={gravandoDesde}
        onda={onda}
        inserido={inserido}
        aoConcluir={agirNoPainel(alternar)}
        aoDescartar={agirNoPainel(descartar)}
      />
      {erro !== null && (
        <span className="balao-do-ditado balao-do-ditado-erro" role="alert">
          <span className="flex-1">
            {erro}
            {temAudioGuardado && (
              <>
                {" "}
                <button type="button" className="botao-link" onClick={transcreverDeNovo}>
                  {t("chatETelas.ditado.transcreverDeNovo")}
                </button>
              </>
            )}
          </span>
          <button type="button" className="botao-icone shrink-0" aria-label={t("chatETelas.ditado.fecharAviso")} onClick={fecharErro}>
            <IconeFechar tamanho={12} />
          </button>
        </span>
      )}
    </span>
  );
}
