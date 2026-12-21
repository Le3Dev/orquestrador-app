import { t } from "../i18n";
import type { SituacaoDoOrquestrador, SituacaoDoSubagente, SituacaoDoTurno } from "../shared/api/tipos";

type Situacao = SituacaoDoOrquestrador | SituacaoDoTurno | SituacaoDoSubagente;

const APARENCIA: Readonly<Record<Situacao, { rotulo: string; classe: string }>> = {
  ocioso: { rotulo: t("chatETelas.etiqueta.idle"), classe: "" },
  trabalhando: { rotulo: t("chatETelas.etiqueta.working"), classe: "etiqueta-ativa etiqueta-pulso" },
  em_andamento: { rotulo: t("chatETelas.etiqueta.inProgress"), classe: "etiqueta-ativa etiqueta-pulso" },
  executando: { rotulo: t("chatETelas.etiqueta.running"), classe: "etiqueta-ativa etiqueta-pulso" },
  concluido: { rotulo: t("chatETelas.etiqueta.completed"), classe: "etiqueta-success" },
  falhou: { rotulo: t("chatETelas.etiqueta.failed"), classe: "etiqueta-error" },
  cancelado: { rotulo: t("chatETelas.etiqueta.canceled"), classe: "etiqueta-warning" },
  interrompido: { rotulo: t("chatETelas.etiqueta.interrupted"), classe: "etiqueta-warning" },
  pausado: { rotulo: t("chatETelas.etiqueta.paused"), classe: "etiqueta-warning" },
};

export function Etiqueta({ situacao }: { situacao: Situacao }) {
  const { rotulo, classe } = APARENCIA[situacao];
  return <span className={`etiqueta ${classe}`}>{rotulo}</span>;
}
