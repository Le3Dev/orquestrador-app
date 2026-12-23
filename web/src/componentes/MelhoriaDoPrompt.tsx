import { t } from "../i18n";
import { formatarTokens } from "../shared/formatacao";
import type { MelhoriaDoPrompt } from "../shared/hooks/useMelhorarPrompt";
import { IconeBrilho } from "./Icones";

interface PropsDoBotao {
  melhoria: MelhoriaDoPrompt;
  /** Campo vazio, servidor fora ou um pedido rodando. Não vale para o "cancelar". */
  desabilitado: boolean;
  /** O nome curto do motor que melhora o pedido (o do chat, ver ADR-56); sem ele, o texto não cita o motor. */
  nomeDoMotor?: string;
}

/** O ✨ ao lado do campo; melhorando, vira "cancelar". */
export function BotaoDeMelhorar({ melhoria, desabilitado, nomeDoMotor }: PropsDoBotao) {
  const comOMotor = nomeDoMotor === undefined ? "" : t("chatETelas.melhoria.comOMotor", { motor: nomeDoMotor });
  if (melhoria.melhorando) {
    return (
      <button
        type="button"
        className="btn btn-sm btn-ghost"
        aria-label={t("chatETelas.melhoria.cancelarAria")}
        title={t("chatETelas.melhoria.cancelarTitulo", { comOMotor })}
        onClick={melhoria.cancelar}
      >
        {t("chatETelas.chat.cancelar")}
      </button>
    );
  }
  return (
    <button
      type="button"
      className="botao-icone botao-de-melhorar"
      aria-label={t("chatETelas.chat.melhorar")}
      title={t("chatETelas.melhoria.melhorarTitulo", { comOMotor })}
      disabled={desabilitado}
      onClick={melhoria.melhorar}
    >
      <IconeBrilho />
    </button>
  );
}

interface PropsDoAviso {
  melhoria: MelhoriaDoPrompt;
  className?: string;
  /** O nome curto do motor que melhora o pedido; sem ele, o aviso não cita o motor. */
  nomeDoMotor?: string;
}

/** A linha perto do campo: "melhorando…", "melhorado · ≈ índice X · desfazer" ou o erro. */
export function AvisoDaMelhoria({ melhoria, className = "", nomeDoMotor }: PropsDoAviso) {
  const { estado } = melhoria;
  if (estado.fase === "melhorando") {
    return (
      <p className={`mono hint ${className}`} role="status">
        {t("chatETelas.melhoria.melhorando", {
          comOMotor: nomeDoMotor === undefined ? "" : t("chatETelas.melhoria.comOMotor", { motor: nomeDoMotor }),
        })}
      </p>
    );
  }
  if (estado.fase === "melhorado") {
    return (
      <p className={`mono hint ${className}`} role="status">
        {t("chatETelas.melhoria.melhorado", { indice: formatarTokens(estado.indiceDeCusto) })} ·{" "}
        <button
          type="button"
          className="botao-de-texto"
          title={t("chatETelas.melhoria.desfazerTitulo")}
          onClick={melhoria.desfazer}
        >
          {t("chatETelas.melhoria.desfazer")}
        </button>
      </p>
    );
  }
  if (estado.fase === "erro") {
    return (
      <p className={`hint-error texto-longo ${className}`} role="alert">
        {estado.mensagem}
      </p>
    );
  }
  return null;
}
