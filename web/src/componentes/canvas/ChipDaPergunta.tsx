import { t } from "../../i18n";
import "../../theme/animacao-pergunta.css";

/** O selo kraft da barra do terminal enquanto o Claude espera uma resposta. */
export function ChipDaPergunta() {
  return (
    <span className="chip-da-pergunta mono" role="status" title={t("canvasNos.pergunta.dica")}>
      <i className="ponto-da-pergunta" aria-hidden="true" />
      {t("canvasNos.pergunta.pendente")}
    </span>
  );
}
