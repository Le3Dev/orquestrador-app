import { execFile } from "node:child_process";

/** Abre uma URL http(s) no navegador padrão do sistema (sem passar por shell). */
export function abrirNoNavegadorDoSistema(url: string): void {
  if (!/^https?:\/\//i.test(url)) {
    throw new Error("Só endereços http(s) podem ser abertos.");
  }
  const [comando, argumentos]: [string, string[]] =
    process.platform === "win32"
      ? ["rundll32", ["url.dll,FileProtocolHandler", url]]
      : process.platform === "darwin"
        ? ["open", [url]]
        : ["xdg-open", [url]];
  execFile(comando, argumentos, { windowsHide: true }, () => undefined).unref();
}
