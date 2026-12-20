const SEPARADOR = " · ";

interface Props {
  texto: string;
  className: string;
}

/**
 * A linha de dica embaixo do prompt, sempre numa linha só: o começo (o comando), o meio (a descrição) cortado com
 * reticências e o fim (o atalho) sempre à vista. O texto inteiro fica no title.
 */
export function LinhaDeDica({ texto, className }: Props) {
  const partes = texto.split(SEPARADOR);
  const inicio = partes[0] ?? "";
  const fim = partes.length > 1 ? partes.at(-1) : undefined;
  const meio = partes.length > 2 ? partes.slice(1, -1).join(SEPARADOR) : undefined;
  return (
    <p className={`${className} linha-de-dica`} role="status" title={texto}>
      <span className="linha-de-dica-inicio">{inicio}</span>
      {meio !== undefined && (
        <>
          <span className="linha-de-dica-separador">{SEPARADOR}</span>
          <span className="linha-de-dica-meio">{meio}</span>
        </>
      )}
      {fim !== undefined && (
        <>
          <span className="linha-de-dica-separador">{SEPARADOR}</span>
          <span className="linha-de-dica-fim">{fim}</span>
        </>
      )}
    </p>
  );
}
