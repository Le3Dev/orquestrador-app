import type { EstadoDaPilula } from "./estadoDaPilula";

const ROTULOS: Readonly<Record<EstadoDaPilula, string>> = {
  trabalhando: "trabalhando",
  pausado: "pausado",
  aguardando: "aguardando você",
  concluido: "concluído",
  erro: "erro",
  pronto: "pronto",
};

/** Pílula de estado da barra de título: ponto + palavra (nunca só a cor); o ponto pulsa só enquanto trabalha. */
export function PilulaDeEstado({ estado }: { estado: EstadoDaPilula }) {
  return (
    <span className="estado-pilula" data-e={estado} title="Estado do orquestrador">
      <span className="sr-only">Estado: </span>
      {ROTULOS[estado]}
    </span>
  );
}
