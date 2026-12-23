import type { IdDaTarefa } from "./tarefas";

const CAMINHOS: Readonly<Record<IdDaTarefa, string>> = {
  gastos: "M4 4h16v16H4zM4 10h16M10 4v16",
  comprovantes: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
  viagem: "M2 16l20-8-6 12-3-5zM13 15l-2 5",
  curriculo: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 4-6 8-6s8 2 8 6",
  contrato: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5",
  precos: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  fotos: "M3 6h18v14H3zM3 16l5-5 4 4 3-3 6 6M15 9.5a1.5 1.5 0 1 0 0 .01",
};

export function IconeDaTarefa({ id, tamanho = 26 }: { id: IdDaTarefa; tamanho?: number }) {
  return (
    <svg width={tamanho} height={tamanho} viewBox="0 0 24 24" aria-hidden="true">
      <path d={CAMINHOS[id]} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
