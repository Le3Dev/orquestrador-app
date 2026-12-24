import { useCallback, useEffect, useMemo, useState } from "react";

import { mensagemDeErro } from "../../shared/api/cliente";
import { apiDaEquipe, type ConsumoDaEquipe as Consumo, type ConsumoDaPessoa } from "../../shared/api/equipe";
import { diasNoMes, formatarTokens, mesDe, mesesRecentes, nomeDoMes } from "./formatacaoDaEquipe";

const inteiro = new Intl.NumberFormat("pt-BR");

/** Aba "Consumo": resumo de uso de cada pessoa no mês escolhido, com um gráfico de pedidos por dia. */
export function ConsumoDaEquipe() {
  const meses = useMemo(() => mesesRecentes(), []);
  const [mes, setMes] = useState(() => mesDe(new Date()));
  const [consumo, setConsumo] = useState<Consumo | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(() => {
    let valido = true;
    setCarregando(true);
    setErro(null);
    apiDaEquipe
      .lerConsumo(mes)
      .then((lido) => valido && setConsumo(lido))
      .catch((falha: unknown) => valido && setErro(mensagemDeErro(falha)))
      .finally(() => valido && setCarregando(false));
    return () => {
      valido = false;
    };
  }, [mes]);

  useEffect(carregar, [carregar]);

  return (
    <div className="aba-da-equipe">
      <div className="barra-do-consumo">
        <div className="field">
          <label className="label" htmlFor="mes-do-consumo">
            Mês
          </label>
          <select id="mes-do-consumo" className="input" value={mes} onChange={(evento) => setMes(evento.target.value)}>
            {meses.map((opcao) => (
              <option key={opcao} value={opcao}>
                {nomeDoMes(opcao)}
              </option>
            ))}
          </select>
        </div>
        <p className="hint">Resumo de uso enviado pelo app de cada pessoa: contagens, nunca o conteúdo.</p>
      </div>
      {carregando && (
        <p className="hint" role="status">
          Carregando o consumo…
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
      {!carregando && erro === null && consumo !== null && consumo.mes === mes && (
        consumo.pessoas.length === 0 ? (
          <p className="hint">Ninguém usou o app neste mês ainda.</p>
        ) : (
          <ul className="lista-do-consumo">
            {consumo.pessoas.map((pessoa) => (
              <ConsumoDeUmaPessoa key={`${pessoa.email}-${pessoa.assentoId ?? "desvinculada"}`} pessoa={pessoa} mes={mes} />
            ))}
          </ul>
        )
      )}
    </div>
  );
}

function ConsumoDeUmaPessoa({ pessoa, mes }: { pessoa: ConsumoDaPessoa; mes: string }) {
  const totais = pessoa.dias.reduce(
    (soma, dia) => ({
      pedidos: soma.pedidos + dia.pedidos,
      subagentes: soma.subagentes + dia.subagentes,
      tokens: soma.tokens + dia.tokensDeEntrada + dia.tokensDeSaida,
    }),
    { pedidos: 0, subagentes: 0, tokens: 0 },
  );
  const porDia = new Map(pessoa.dias.map((dia) => [dia.dia, dia]));
  const dias = Array.from({ length: diasNoMes(mes) }, (_, i) => {
    const chave = `${mes}-${String(i + 1).padStart(2, "0")}`;
    return { numero: i + 1, dia: porDia.get(chave) };
  });
  const maximo = Math.max(1, ...pessoa.dias.map((dia) => dia.pedidos));

  return (
    <li className="card consumo-da-pessoa" data-testid={`consumo-${pessoa.email}`}>
      <div className="consumo-da-pessoa-cabecalho">
        <span className="flex min-w-0 items-center gap-2">
          <b className="truncate text-primary">{pessoa.email}</b>
          {pessoa.assentoId === null && <span className="etiqueta etiqueta-warning">desvinculada</span>}
        </span>
        <dl className="resumo-da-equipe">
          <div>
            <dt>Pedidos</dt>
            <dd>{inteiro.format(totais.pedidos)}</dd>
          </div>
          <div>
            <dt>Subagentes</dt>
            <dd>{inteiro.format(totais.subagentes)}</dd>
          </div>
          <div>
            <dt>Tokens</dt>
            <dd>{formatarTokens(totais.tokens)}</dd>
          </div>
        </dl>
      </div>
      <div className="grafico-do-consumo" role="img" aria-label={`Pedidos por dia de ${pessoa.email} em ${nomeDoMes(mes)}`}>
        {dias.map(({ numero, dia }) => {
          const pedidos = dia?.pedidos ?? 0;
          const descricao = dia
            ? `Dia ${numero}: ${inteiro.format(pedidos)} pedidos, ${inteiro.format(dia.subagentes)} subagentes, ${formatarTokens(dia.tokensDeEntrada + dia.tokensDeSaida)} tokens`
            : `Dia ${numero}: sem uso`;
          return (
            <span key={numero} className="coluna-do-grafico" title={descricao}>
              <span className="barra-do-grafico" style={{ transform: `scaleY(${pedidos / maximo})` }} />
            </span>
          );
        })}
      </div>
    </li>
  );
}
