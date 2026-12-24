import { useCallback, useEffect, useState } from "react";

import { mensagemDeErro } from "../../shared/api/cliente";
import { apiDaEquipe, type Fatura, type SituacaoDaFatura } from "../../shared/api/equipe";
import { formatarValor } from "./formatacaoDaEquipe";

const data = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });

const SELO_DA_SITUACAO: Record<SituacaoDaFatura, { texto: string; classe: string }> = {
  paga: { texto: "Paga", classe: "etiqueta-success" },
  aberta: { texto: "Em aberto", classe: "etiqueta-info" },
  falhou: { texto: "Falhou", classe: "etiqueta-error" },
  cancelada: { texto: "Cancelada", classe: "etiqueta-warning" },
  rascunho: { texto: "Rascunho", classe: "" },
};

/** Aba "Faturas": as faturas do Stripe da equipe, com os links para o PDF e a página da fatura. */
export function FaturasDaEquipe() {
  const [faturas, setFaturas] = useState<Fatura[] | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(() => {
    let valido = true;
    setCarregando(true);
    setErro(null);
    apiDaEquipe
      .lerFaturas()
      .then((lidas) => valido && setFaturas(lidas))
      .catch((falha: unknown) => valido && setErro(mensagemDeErro(falha)))
      .finally(() => valido && setCarregando(false));
    return () => {
      valido = false;
    };
  }, []);

  useEffect(carregar, [carregar]);

  return (
    <div className="aba-da-equipe">
      {carregando && (
        <p className="hint" role="status">
          Carregando as faturas…
        </p>
      )}
      {!carregando && erro !== null && (
        <div className="alert alert-error flex items-start gap-2" role="alert">
          <span className="flex-1">{erro}</span>
          <button type="button" className="btn btn-sm btn-outline" onClick={carregar}>
            Tentar de novo
          </button>
        </div>
      )}
      {!carregando && erro === null && faturas !== null && (
        faturas.length === 0 ? (
          <p className="hint">Nenhuma fatura ainda.</p>
        ) : (
          <table className="table tabela-da-equipe">
            <thead>
              <tr>
                <th scope="col">Número</th>
                <th scope="col">Data</th>
                <th scope="col">Valor</th>
                <th scope="col">Situação</th>
                <th scope="col">
                  <span className="sr-only">Documentos</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {faturas.map((fatura) => {
                const selo = SELO_DA_SITUACAO[fatura.situacao];
                return (
                  <tr key={fatura.id} data-testid={`fatura-${fatura.id}`}>
                    <td>{fatura.numero ?? <span className="text-muted">—</span>}</td>
                    <td>{data.format(new Date(fatura.criadaEm))}</td>
                    <td>{formatarValor(fatura.valor, fatura.moeda)}</td>
                    <td>
                      <span className={`etiqueta ${selo.classe}`.trim()}>{selo.texto}</span>
                    </td>
                    <td>
                      <span className="links-da-fatura">
                        {fatura.urlDoPdf !== null && (
                          <a className="btn btn-sm btn-outline" href={fatura.urlDoPdf} target="_blank" rel="noopener noreferrer">
                            PDF
                          </a>
                        )}
                        {fatura.urlDaFatura !== null && (
                          <a className="btn btn-sm btn-outline" href={fatura.urlDaFatura} target="_blank" rel="noopener noreferrer">
                            Ver fatura
                          </a>
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )
      )}
      <p className="hint">A nota fiscal será emitida automaticamente quando estiver disponível.</p>
    </div>
  );
}
