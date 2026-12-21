import { t } from "../i18n";
import type { DadosDaConfiguracao, EsforcoDeRaciocinio, ModeloDoMotor, Motor } from "./api/tipos";
import { esforcoQueValeNoMotor } from "./esforcoDosMotores";
import { ROTULOS_DAS_PERMISSOES, ROTULOS_DOS_MODELOS, rotuloDoEsforcoNaCriacao } from "./formatacao";
import {
  aceitaModelosClaude,
  ehModeloClaude,
  MODELO_PADRAO_DO_CLI,
  motorDoOrquestradorDe,
  motorDosSubagentesDe,
  ordemDeReservaDe,
  rotuloDoMotor,
} from "./modelos";

/** O nome do modelo do Claude sem versão; um modelo fora da lista volta como veio. */
function nomeDoModeloClaude(modelo: ModeloDoMotor): string {
  return ehModeloClaude(modelo) ? ROTULOS_DOS_MODELOS[modelo].nome : modelo;
}

/** Ex.: "Opus (esforço automático)". */
export function modeloComEsforco(modelo: ModeloDoMotor, esforco: EsforcoDeRaciocinio): string {
  return t("chatETelas.resumoDaConfiguracao.effortTexto", { 0: nomeDoModeloClaude(modelo), 1: rotuloDoEsforcoNaCriacao(esforco).toLowerCase() });
}

/**
 * Fora do Claude Code, o motor no lugar do modelo ("Codex", ou "Codex (gpt-5)" com um modelo escolhido) e, nos
 * CLIs que aceitam esforço (Codex, Copilot, Antigravity), o nível que vale lá: "Codex (esforço alto)", "Codex (gpt-5,
 * esforço alto)". Num agente cadastrado o esforço não vale, então não entra.
 */
function motorComModelo(motor: Motor, modelo: ModeloDoMotor, esforco: EsforcoDeRaciocinio): string {
  const vale = esforcoQueValeNoMotor(motor, esforco);
  const detalhes = [
    ...(modelo === MODELO_PADRAO_DO_CLI ? [] : [modelo]),
    ...(vale === "padrao" ? [] : [t("chatETelas.resumoDaConfiguracao.effort", { 0: rotuloDoEsforcoNaCriacao(vale).toLowerCase() })]),
  ];
  return detalhes.length === 0 ? rotuloDoMotor(motor) : `${rotuloDoMotor(motor)} (${detalhes.join(", ")})`;
}

/**
 * A configuração numa frase, para o rodapé da criação e da ⚙ do terminal.
 * Ex.: "Somente leitura, Opus (esforço automático) com até 3 subagentes Opus."
 * Com um motor que não é o Claude Code (embutido ou agente ACP), ele aparece no lugar do modelo, com o esforço nos
 * CLIs que o aceitam ("Somente leitura, Codex (esforço médio) com até 3 subagentes Codex."); com motores de reserva,
 * termina com " Reserva: Codex, Qwen Code."
 * Com a publicação de artefatos online ligada, termina com " Artefatos online ligados."; com o navegador do
 * agente, " Navegador do agente ligado."
 */
export function resumoDaConfiguracao(configuracao: DadosDaConfiguracao): string {
  const { quantidadeDeSubagentes: quantidade } = configuracao;
  const contagem = quantidade.modo === "automatica" ? t("chatETelas.resumoDaConfiguracao.upTo", { 0: quantidade.limite }) : `sempre ${quantidade.limite}`;
  const subagentes = quantidade.limite === 1 ? "subagente" : "subagentes";
  const motorDoOrquestrador = motorDoOrquestradorDe(configuracao);
  const motorDosSubagentes = motorDosSubagentesDe(configuracao);
  const doOrquestrador = aceitaModelosClaude(motorDoOrquestrador)
    ? modeloComEsforco(configuracao.modeloDoOrquestrador, configuracao.esforcoDoOrquestrador)
    : motorComModelo(motorDoOrquestrador, configuracao.modeloDoOrquestrador, configuracao.esforcoDoOrquestrador);
  const dosSubagentes =
    !aceitaModelosClaude(motorDosSubagentes)
      ? motorComModelo(motorDosSubagentes, configuracao.modeloDosSubagentes, configuracao.esforcoDosSubagentes)
      : configuracao.esforcoDosSubagentes === "padrao"
        ? nomeDoModeloClaude(configuracao.modeloDosSubagentes)
        : modeloComEsforco(configuracao.modeloDosSubagentes, configuracao.esforcoDosSubagentes);
  const reserva = ordemDeReservaDe(configuracao);
  return (
    `${ROTULOS_DAS_PERMISSOES[configuracao.nivelDePermissao].nome}, ` +
    `${doOrquestrador} ` +
    `com ${contagem} ${subagentes} ${dosSubagentes}.` +
    (reserva.length > 0 ? ` Reserva: ${reserva.map(rotuloDoMotor).join(", ")}.` : "") +
    (configuracao.permitirArtefatosOnline ? t("chatETelas.resumoDaConfiguracao.onlineArtifactsEnabled") : "") +
    (configuracao.navegadorDoAgente === true ? t("chatETelas.resumoDaConfiguracao.agentBrowserEnabled") : "")
  );
}
