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
  // Pasta.
  drive: <path d="M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4l2 2.5h8a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18.5z" />,
  // Documento com título e linhas.
  docs: (
    <>
      <rect x="5" y="3.5" width="14" height="17" rx="2" />
      <path d="M8.5 8h7M8.5 12h7M8.5 16h4" />
    </>
  ),
  // Grade de células.
  planilhas: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M3.5 9.5h17M3.5 14.5h17M9.5 4.5v15" />
    </>
  ),
  // Envelope com uma seta de resposta.
  outlook: (
    <>
      <rect x="3" y="5.5" width="18" height="13" rx="2" />
      <path d="M3.8 7.2 12 13.5l8.2-6.3M8 16.5h3" />
    </>
  ),
  // Cartão de tarefa com marca de conclusão.
  jira: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="m8.5 12.2 2.5 2.5 4.5-5" />
    </>
  ),
  // Páginas empilhadas.
  confluence: (
    <>
      <path d="M8 6.5h11v13H8z" />
      <path d="M5 16.5v-13h11M11 11h5M11 15h5" />
    </>
  ),
  // Foguete simples (publicação).
  netlify: (
    <>
      <path d="M12 3.5c3 2 4.5 5 4.5 8.5l-2 4h-5l-2-4c0-3.500 1.500-6.500 4.500-8.500z" />
      <circle cx="12" cy="10" r="1.4" />
      <path d="M9.500 16 8 20.500l4-2 4 2-1.500-4.500" />
    </>
  ),
};

export function IconeDeIntegracao({ id }: { id: string }) {
  return <svg {...PROPS}>{DESENHOS[id] ?? DESENHOS.notion}</svg>;
}
