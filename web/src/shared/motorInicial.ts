import type { Motor } from "./api/tipos";

/**
 * O motor inicial informado pelo servidor (`motorInicial` de `GET /preferencias`): vale enquanto a pessoa não fixa um
 * motor padrão (o app desktop o escolhe na primeira abertura). O cliente da API guarda aqui o último que chegou, para
 * `motorPadraoEfetivo` seguir a mesma regra do servidor sem cada tela precisar repassá-lo.
 */
let conhecido: Motor | null = null;

export function lembrarMotorInicial(motor: Motor | null | undefined): void {
  conhecido = motor ?? null;
}

export function motorInicialConhecido(): Motor | null {
  return conhecido;
}
