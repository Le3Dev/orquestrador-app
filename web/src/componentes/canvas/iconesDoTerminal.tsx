import type { ReactNode } from "react";

/**
 * Ícones de linha do terminal e da transcrição: traço fino, herdam a cor (`currentColor`) e ficam fora da
 * leitura de tela (`aria-hidden`); quem os usa já escreve o sentido em texto.
 */

interface Props {
  tamanho?: number;
  className?: string;
}

function Linha({ tamanho = 12, className = "", children }: Props & { children: ReactNode }) {
  return (
    <svg
      width={tamanho}
      height={tamanho}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`inline-block align-[-2px] ${className}`}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** Fala do orquestrador (antes ◆). */
export function IconeFala(props: Props) {
  return (
    <Linha {...props}>
      <path d="M12 3.5 20.5 12 12 20.5 3.5 12 12 3.5Z" />
    </Linha>
  );
}

/** Concluído (antes ✓). */
export function IconeConcluido(props: Props) {
  return (
    <Linha {...props}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </Linha>
  );
}

/** Erro (antes ✗). */
export function IconeErro(props: Props) {
  return (
    <Linha {...props}>
      <path d="M6 6l12 12M18 6 6 18" />
    </Linha>
  );
}

/** Aviso do sistema (antes ○). */
export function IconeSistema(props: Props) {
  return (
    <Linha {...props}>
      <circle cx="12" cy="12" r="7.5" />
    </Linha>
  );
}

/** Subagente nascendo (antes ⚡). */
export function IconeNascimento(props: Props) {
  return (
    <Linha {...props}>
      <path d="M13.5 3 5 13.5h6.5L10.5 21 19 10.5h-6.5L13.5 3Z" />
    </Linha>
  );
}

/** Copiar a síntese. */
export function IconeCopiar(props: Props) {
  return (
    <Linha {...props}>
      <rect x="9" y="9" width="11" height="11" rx="2.5" />
      <path d="M5.5 15A2.5 2.5 0 0 1 4 12.7V6.5A2.5 2.5 0 0 1 6.5 4h6.2A2.5 2.5 0 0 1 15 5.5" />
    </Linha>
  );
}
