/**
 * Versão do protocolo do controle pelo celular. Vai no campo `v` do envelope e do QR.
 * Mudança incompatível no formato sobe este número; campos novos opcionais não sobem.
 */
export const VERSAO_DO_PROTOCOLO = 1 as const;

export type VersaoDoProtocolo = typeof VERSAO_DO_PROTOCOLO;
