import { t } from "../../i18n";

/** A tecla, no formato de acelerador do Electron; null para teclas modificadoras ou desconhecidas. */
function teclaDoAcelerador(evento: Pick<KeyboardEvent, "key" | "code">): string | null {
  const { key, code } = evento;
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^F([1-9]|1\d|2[0-4])$/.test(key)) return key;
  const especiais: Record<string, string> = {
    " ": "Space",
    ArrowUp: "Up",
    ArrowDown: "Down",
    ArrowLeft: "Left",
    ArrowRight: "Right",
    Enter: "Enter",
    Tab: "Tab",
    Backspace: "Backspace",
    Delete: "Delete",
    Insert: "Insert",
    Home: "Home",
    End: "End",
    PageUp: "PageUp",
    PageDown: "PageDown",
  };
  return especiais[key] ?? null;
}

/**
 * A combinação apertada, como acelerador do Electron (ex.: "Ctrl+Shift+Space").
 * null enquanto só há modificadores, ou sem nenhum modificador (o atalho é
 * global: uma tecla sozinha atrapalharia a digitação em outros apps).
 */
export function aceleradorDoEvento(
  evento: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">,
  noMac: boolean,
): string | null {
  const tecla = teclaDoAcelerador(evento);
  if (tecla === null) return null;
  const partes: string[] = [];
  if (evento.ctrlKey) partes.push("Ctrl");
  if (evento.metaKey) partes.push(noMac ? "Command" : "Super");
  if (evento.altKey) partes.push(noMac ? "Option" : "Alt");
  if (evento.shiftKey) partes.push("Shift");
  if (partes.length === 0) return null;
  return [...partes, tecla].join("+");
}

const MODIFICADORES_NO_MAC: Readonly<Record<string, string>> = {
  commandorcontrol: "⌘",
  cmdorctrl: "⌘",
  command: "⌘",
  cmd: "⌘",
  super: "⌘",
  meta: "⌘",
  control: "⌃",
  ctrl: "⌃",
  alt: "⌥",
  option: "⌥",
  altgr: "⌥",
  shift: "⇧",
};

const MODIFICADORES_NO_WINDOWS: Readonly<Record<string, string>> = {
  commandorcontrol: "Ctrl",
  cmdorctrl: "Ctrl",
  control: "Ctrl",
  ctrl: "Ctrl",
  command: "Win",
  cmd: "Win",
  super: "Win",
  meta: "Win",
  alt: "Alt",
  option: "Alt",
  altgr: "AltGr",
  shift: "Shift",
};

const SETAS: Readonly<Record<string, string>> = { up: "↑", down: "↓", left: "←", right: "→" };

/**
 * O acelerador do Electron como o usuário o lê: no Mac "⌘⇧Espaço"; no Windows
 * "Ctrl+Shift+Espaço" (`CommandOrControl` vira Cmd no Mac e Ctrl no Windows).
 */
export function atalhoLegivel(acelerador: string, noMac: boolean): string {
  const partes = acelerador.split("+").filter((parte) => parte !== "");
  const tecla = partes.pop() ?? "";
  const nomes = noMac ? MODIFICADORES_NO_MAC : MODIFICADORES_NO_WINDOWS;
  const modificadores = partes.map((parte) => nomes[parte.toLowerCase()] ?? parte);
  const minuscula = tecla.toLowerCase();
  const teclaLegivel = minuscula === "space" ? t("voz.tecla.espaco") : (SETAS[minuscula] ?? tecla);
  return noMac ? [...modificadores, teclaLegivel].join("") : [...modificadores, teclaLegivel].join("+");
}
