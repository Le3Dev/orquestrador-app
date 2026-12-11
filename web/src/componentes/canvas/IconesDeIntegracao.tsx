/** Ícones próprios (traço simples, 24x24) das integrações: não copiam as marcas, só lembram o assunto. */
const PROPS = {
  width: 22,
  height: 22,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
  focusable: false,
} as const;

const DESENHOS: Record<string, React.ReactNode> = {
  // Ramificação de código: dois pontos presos a um tronco.
  github: (
    <>
      <circle cx="6" cy="5.5" r="2.2" />
      <circle cx="6" cy="18.5" r="2.2" />
      <circle cx="18" cy="9" r="2.2" />
      <path d="M6 7.7v8.6M18 11.2c0 3.6-5 2.8-11 6" />
    </>
  ),
  // Envelope.
  gmail: (
    <>
      <rect x="3" y="5.5" width="18" height="13" rx="2" />
      <path d="m3.8 7.2 8.2 6.3 8.2-6.3" />
    </>
  ),
  // Calendário.
  agenda: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
      <circle cx="12" cy="15" r="1.3" />
    </>
  ),
  // Cerquilha de canal.
  slack: <path d="M9.5 4 8 20M16 4l-1.5 16M4.5 9h16M3.5 15h16" />,
  // Página com dobra e linhas de texto.
  notion: (
    <>
      <path d="M6 3.5h8.5L19 8v12.5H6z" />
      <path d="M14.5 3.5V8H19M9 12.5h7M9 16h5" />
    </>
  ),
};

export function IconeDeIntegracao({ id }: { id: string }) {
  return <svg {...PROPS}>{DESENHOS[id] ?? DESENHOS.notion}</svg>;
}
