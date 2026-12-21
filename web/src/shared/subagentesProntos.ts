import { t } from "../i18n";
import type { DadosDoSubagentePronto, ModeloDoSubagentePronto, Motor } from "./api/tipos";
import { aceitaModelosClaude, descricaoDoMotor, nomeCurtoDoMotor } from "./catalogoDosMotores";
import { MODELOS_DO_CHAT, nomeDoModeloDoMotor, PADRAO_DO_ID_DE_MODELO } from "./modelos";

/** O nome vira chave no Claude Code: minúsculas, hífen no lugar de espaço, sem acento. */
export function nomeDeSubagente(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "");
}

/** Ligado na biblioteca; sem o campo (salvo antes da opção), vale ligado. */
export function subagenteAtivo(subagente: { ativo?: boolean }): boolean {
  return subagente.ativo !== false;
}

/**
 * Que modelos o motor do subagente aceita: `claude` (sem motor próprio ou no Claude Code) aceita
 * herdar e os modelos do seletor do chat (fable/opus/sonnet/haiku); `cli` (Codex, Copilot, Antigravity) aceita herdar, o padrão do CLI ou
 * um id bem formado; `acp` (agente cadastrado) só herdar.
 */
export type FamiliaDoMotorDoSubagente = "claude" | "cli" | "acp";

export function familiaDoMotorDoSubagente(motor: Motor | undefined): FamiliaDoMotorDoSubagente {
  if (motor === undefined || aceitaModelosClaude(motor)) {
    return "claude";
  }
  // Fora do catálogo (ainda não carregado) só pode ser um agente cadastrado: os embutidos estão sempre nele.
  return descricaoDoMotor(motor)?.tipo === "embutido" ? "cli" : "acp";
}

/** Os mesmos modelos do seletor do chat (Fable, Opus, Sonnet, Haiku), na mesma ordem. */
export const MODELOS_CLAUDE_DO_SUBAGENTE: readonly { valor: ModeloDoSubagentePronto; rotulo: string }[] = MODELOS_DO_CHAT.map(
  (item) => ({ valor: item.modelo, rotulo: item.nome }),
);

/** O que impede salvar por causa do modelo (em minúscula, para seguir "Para salvar,"), ou nulo. */
export function problemaDoModeloDoSubagente(subagente: Pick<DadosDoSubagentePronto, "motor" | "modelo">): string | null {
  const { modelo } = subagente;
  if (modelo === "herdar") {
    return null;
  }
  switch (familiaDoMotorDoSubagente(subagente.motor)) {
    case "cli":
      if (modelo.trim() === "") {
        return t("chatETelas.subagentesProntos.enterAModelIDOr");
      }
      return PADRAO_DO_ID_DE_MODELO.test(modelo)
        ? null
        : t("chatETelas.subagentesProntos.useOnlyLettersNumbersDots");
    case "acp":
      return t("chatETelas.subagentesProntos.selectInheritToUseThe");
    default:
      return MODELOS_CLAUDE_DO_SUBAGENTE.some((item) => item.valor === modelo) ? null : t("chatETelas.subagentesProntos.chooseAModelFromThe");
  }
}

/** O chip do cartão: "sonnet"/"herda" sem motor próprio; "Codex · GPT-6.2 Sol" ou "Codex · herda" com ele. */
export function rotuloDoChipDoSubagente(subagente: Pick<DadosDoSubagentePronto, "motor" | "modelo">): string {
  const { motor, modelo } = subagente;
  if (motor === undefined) {
    return modelo === "herdar" ? "herda" : modelo;
  }
  // Id ainda vazio ("Outro modelo…" recém-aberto) ou inválido: só o motor, sem "Codex ·" pela metade.
  if (modelo.trim() === "" || problemaDoModeloDoSubagente(subagente) !== null) {
    return nomeCurtoDoMotor(motor);
  }
  return `${nomeCurtoDoMotor(motor)} · ${modelo === "herdar" ? "herda" : nomeDoModeloDoMotor(motor, modelo)}`;
}

const ouvintesDaBiblioteca = new Set<() => void>();

/**
 * Quem grava a biblioteca de subagentes prontos fora do painel Subagentes (o
 * cartão do chat) avisa aqui, para a contagem do botão da barra reler.
 */
export function avisarSubagentesProntosMudaram(): void {
  for (const ouvinte of ouvintesDaBiblioteca) {
    ouvinte();
  }
}

/** Assina o aviso de que a biblioteca mudou; devolve o cancelamento. */
export function aoMudarSubagentesProntos(ouvinte: () => void): () => void {
  ouvintesDaBiblioteca.add(ouvinte);
  return () => {
    ouvintesDaBiblioteca.delete(ouvinte);
  };
}
