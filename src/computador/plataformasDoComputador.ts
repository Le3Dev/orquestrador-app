/**
 * Sistemas operacionais (process.platform) em que o app controla o computador
 * (electron/computador/). Ligar outro sistema é acrescentá-lo aqui, depois de
 * a implementação dele existir no Electron.
 */
export const PLATAFORMAS_COM_CONTROLE_DO_COMPUTADOR = ["win32", "darwin"] as const satisfies readonly NodeJS.Platform[];

export function sistemaTemControleDoComputador(platform: NodeJS.Platform): boolean {
  return (PLATAFORMAS_COM_CONTROLE_DO_COMPUTADOR as readonly NodeJS.Platform[]).includes(platform);
}
