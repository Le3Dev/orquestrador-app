import { useSyncExternalStore } from "react";

import { api } from "./api/cliente";
import type { Motor, SituacaoDoMotor, TipoDeMotor } from "./api/tipos";

/**
 * O catálogo dos motores que a tela conhece: quem é cada um (nome, nome curto, se é embutido ou um agente ACP) e se
 * fala os modelos do Claude. Vem de `GET /api/motores` e fica guardado aqui, para todas as telas (inclusive as
 * funções puras que escrevem o log) nomearem o motor do mesmo jeito. Antes da resposta, e sem ela, valem os
 * embutidos; um motor que ninguém conhece aparece pelo id.
 */

export interface DescricaoDoMotor {
  motor: Motor;
  rotulo: string;
  nomeCurto: string;
  tipo: TipoDeMotor;
  aceitaModelosClaude: boolean;
}

/** O motor de quem não escolheu nenhum (e das configurações e eventos gravados antes dos outros motores). */
export const MOTOR_PADRAO: Motor = "claude-code";

/** Os motores que vêm com o app, na ordem do servidor: valem antes de `GET /api/motores` responder. */
export const MOTORES_EMBUTIDOS: readonly DescricaoDoMotor[] = [
  { motor: "claude-code", rotulo: "Claude Code", nomeCurto: "Claude", tipo: "embutido", aceitaModelosClaude: true },
  { motor: "codex", rotulo: "Codex", nomeCurto: "Codex", tipo: "embutido", aceitaModelosClaude: false },
  { motor: "copilot", rotulo: "GitHub Copilot CLI", nomeCurto: "Copilot", tipo: "embutido", aceitaModelosClaude: false },
  { motor: "antigravity", rotulo: "Antigravity CLI", nomeCurto: "Antigravity", tipo: "embutido", aceitaModelosClaude: false },
];

let catalogo: readonly DescricaoDoMotor[] = MOTORES_EMBUTIDOS;
let carga: Promise<void> | null = null;
const ouvintes = new Set<() => void>();

function avisar(): void {
  for (const ouvinte of ouvintes) {
    ouvinte();
  }
}

function inscrever(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte);
  return () => ouvintes.delete(ouvinte);
}

function texto(valor: unknown): string {
  return typeof valor === "string" ? valor.trim() : "";
}

/**
 * Um motor como o servidor o descreveu. Um servidor anterior aos agentes plugáveis não manda o nome curto, o tipo
 * nem `aceitaModelosClaude`: valem os do embutido de mesmo id (ou o rótulo e o padrão de um motor que não é o Claude).
 */
function descreverSituacao(situacao: SituacaoDoMotor): DescricaoDoMotor {
  const embutido = MOTORES_EMBUTIDOS.find((item) => item.motor === situacao.motor);
  const rotulo = texto(situacao.rotulo) || embutido?.rotulo || situacao.motor;
  const parcial: Partial<SituacaoDoMotor> = situacao;
  return {
    motor: situacao.motor,
    rotulo,
    nomeCurto: texto(parcial.nomeCurto) || embutido?.nomeCurto || rotulo,
    tipo: parcial.tipo === "acp" || parcial.tipo === "embutido" ? parcial.tipo : (embutido?.tipo ?? "acp"),
    aceitaModelosClaude:
      typeof parcial.aceitaModelosClaude === "boolean" ? parcial.aceitaModelosClaude : (embutido?.aceitaModelosClaude ?? false),
  };
}

function ehSituacaoValida(valor: unknown): valor is SituacaoDoMotor {
  return typeof valor === "object" && valor !== null && "motor" in valor && texto(valor.motor) !== "";
}

/**
 * Guarda a lista do servidor: os embutidos primeiro (sempre, na ordem do app, com o que o servidor disse deles) e
 * depois os cadastrados, na ordem do servidor. Um agente removido some daqui.
 */
export function registrarMotores(lista: readonly unknown[]): void {
  const doServidor = new Map<Motor, DescricaoDoMotor>();
  for (const item of lista) {
    if (ehSituacaoValida(item) && !doServidor.has(item.motor)) {
      doServidor.set(item.motor, descreverSituacao(item));
    }
  }
  const embutidos = MOTORES_EMBUTIDOS.map((item) => doServidor.get(item.motor) ?? item);
  const cadastrados = [...doServidor.values()].filter((item) => !MOTORES_EMBUTIDOS.some((embutido) => embutido.motor === item.motor));
  catalogo = [...embutidos, ...cadastrados];
  avisar();
}

/** Um motor verificado de novo (Testar conexão): troca o que se sabia dele, ou entra no fim. */
export function registrarMotor(situacao: SituacaoDoMotor): void {
  if (!ehSituacaoValida(situacao)) {
    return;
  }
  const nova = descreverSituacao(situacao);
  const existe = catalogo.some((item) => item.motor === nova.motor);
  catalogo = existe ? catalogo.map((item) => (item.motor === nova.motor ? nova : item)) : [...catalogo, nova];
  avisar();
}

/** Lê `GET /api/motores` e guarda; sem a rota ou com erro, ficam os que já se sabia (no começo, os embutidos). */
export function carregarCatalogoDosMotores(): Promise<void> {
  carga ??= api
    .listarMotores()
    .then((lista) => {
      if (Array.isArray(lista)) {
        registrarMotores(lista);
      }
    })
    .catch(() => undefined)
    .finally(() => {
      carga = null;
    });
  return carga;
}

/** Só para os testes: volta aos embutidos. */
export function restaurarCatalogoDosMotores(): void {
  catalogo = MOTORES_EMBUTIDOS;
  carga = null;
  avisar();
}

/** Os motores que a tela conhece agora, na ordem em que aparecem. */
export function motoresDoCatalogo(): readonly DescricaoDoMotor[] {
  return catalogo;
}

export function descricaoDoMotor(motor: string): DescricaoDoMotor | null {
  return catalogo.find((item) => item.motor === motor) ?? null;
}

/** Um id de motor bem formado (os agentes cadastrados têm ids que a tela não conhece de antemão). */
export function ehMotor(valor: unknown): valor is Motor {
  return typeof valor === "string" && valor.trim() !== "";
}

/** O nome do motor como o usuário o conhece; um motor que a tela não conhece volta como veio. */
export function rotuloDoMotor(motor: string): string {
  return descricaoDoMotor(motor)?.rotulo ?? motor;
}

/** O motor numa frase curta: "limite do Claude atingido". */
export function nomeCurtoDoMotor(motor: string): string {
  return descricaoDoMotor(motor)?.nomeCurto ?? motor;
}

/** Se o motor fala os modelos do Claude (o catálogo fable/opus/sonnet/haiku e o esforço): só o Claude Code. */
export function aceitaModelosClaude(motor: string): boolean {
  return descricaoDoMotor(motor)?.aceitaModelosClaude ?? motor === MOTOR_PADRAO;
}

/** Os motores do catálogo; a tela renderiza de novo quando a lista do servidor chega ou muda. */
export function useMotoresDoCatalogo(): readonly DescricaoDoMotor[] {
  return useSyncExternalStore(inscrever, motoresDoCatalogo);
}

/** O nome de um motor, que acompanha o catálogo (o nome de um agente cadastrado chega depois). */
export function useRotuloDoMotor(motor: string, curto = false): string {
  return useSyncExternalStore(inscrever, () => (curto ? nomeCurtoDoMotor(motor) : rotuloDoMotor(motor)));
}
