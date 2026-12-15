import type { GatilhoDaRotinaNoChat } from "../../shared/api/tipos";
import { descreverGatilho } from "../rotinas/textos";

/** "Todo dia às 09:00", "Quando abrir um PR em dono/repo", "Quando chegar uma mensagem no canal C0123 do Slack". */
export function descreverGatilhoDaRotina(gatilho: GatilhoDaRotinaNoChat): string {
  if (gatilho.tipo !== "evento") {
    return descreverGatilho(gatilho);
  }
  const palavraChave = (gatilho.palavraChave ?? "").trim();
  const filtro = palavraChave === "" ? "" : ` com "${palavraChave}"`;
  if (gatilho.fonte === "slack") {
    return `Quando chegar uma mensagem no canal ${gatilho.canal} do Slack${filtro}`;
  }
  switch (gatilho.evento) {
    case "pr_aberto":
      return `Quando abrir um PR em ${gatilho.repositorio}${filtro}`;
    case "issue_nova":
      return `Quando abrir uma issue em ${gatilho.repositorio}${filtro}`;
    case "ci_quebrado":
      return `Quando o CI quebrar em ${gatilho.repositorio}${filtro}`;
  }
}
