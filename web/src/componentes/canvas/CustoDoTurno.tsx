import { useId, useState } from "react";

import type { DadosDoConsumoDoTurno, DadosDoUso, Motor, UsoDoTurno } from "../../shared/api/tipos";
import { useRotuloDoMotor } from "../../shared/catalogoDosMotores";
import { formatarTokens } from "../../shared/formatacao";
import { t } from "../../i18n";

/** Pesos do índice de custo, em tokens de entrada equivalentes (os mesmos do servidor). */
const PESO_DA_CRIACAO_DE_CACHE = 1.25;
const PESO_DA_LEITURA_DE_CACHE = 0.1;
const PESO_DA_SAIDA = 5;

function indiceDe(uso: DadosDoUso): number {
  return (
    uso.entrada +
    PESO_DA_CRIACAO_DE_CACHE * uso.criacaoDeCache +
    PESO_DA_LEITURA_DE_CACHE * uso.leituraDeCache +
    PESO_DA_SAIDA * uso.saida
  );
}

function somar(a: DadosDoUso, b: DadosDoUso): DadosDoUso {
  return {
    entrada: a.entrada + b.entrada,
    criacaoDeCache: a.criacaoDeCache + b.criacaoDeCache,
    leituraDeCache: a.leituraDeCache + b.leituraDeCache,
    saida: a.saida + b.saida,
  };
}

const EXPLICACAO_DO_INDICE =
  t("canvasNos.custo.explicacaoIndice");

const EXPLICACAO_DO_PARCIAL = t("canvasNos.custo.explicacaoParcial");

function LinhaDoUso({ rotulo, uso, indice }: { rotulo: string; uso: DadosDoUso; indice: number }) {
  return (
    <tr>
      <th scope="row">{rotulo}</th>
      <td>{formatarTokens(uso.entrada)}</td>
      <td>{formatarTokens(uso.criacaoDeCache)}</td>
      <td>{formatarTokens(uso.leituraDeCache)}</td>
      <td>{formatarTokens(uso.saida)}</td>
      <td>{formatarTokens(indice)}</td>
    </tr>
  );
}

/** Por que um pedido fora do Claude Code não tem índice de custo. */
export const EXPLICACAO_SEM_INDICE_DE_CUSTO =
  t("canvasNos.custo.semIndice");

/**
 * A linha do fim de um pedido feito noutro motor (Codex, Copilot, Antigravity ou agente ACP), no lugar do custo: os
 * tokens de entrada e de saída que o CLI informou (com os dos subagentes delegados), ou que ele não informou, e
 * sempre que não há índice de custo. Nunca um zero que pareça custo.
 */
export function UsoForaDoClaude({ uso, motor }: { uso: UsoDoTurno; motor: Motor }) {
  const nome = useRotuloDoMotor(motor, true);
  const informado = uso.tokensDeEntrada + uso.tokensDeSaida > 0;
  return (
    <div className="custo-do-turno">
      <p className="mono text-secondary" title={EXPLICACAO_SEM_INDICE_DE_CUSTO}>
        {informado
          ? t("canvasNos.custo.tokensDoTurno", { entrada: formatarTokens(uso.tokensDeEntrada), saida: formatarTokens(uso.tokensDeSaida) })
          : t("canvasNos.custo.naoInformado", { nome })}
        {t("canvasNos.custo.semIndiceSufixo")}
      </p>
    </div>
  );
}

/**
 * Linha discreta no fim do pedido com o custo estimado (índice relativo) e,
 * ao abrir, a tabela por trecho: Orquestrador (principal), Subagentes e total.
 */
export function CustoDoTurno({ consumo }: { consumo: DadosDoConsumoDoTurno }) {
  const [aberto, setAberto] = useState(false);
  const idDaTabela = useId();
  const total = somar(consumo.principal, consumo.subagentes);

  return (
    <div className="custo-do-turno">
      <button
        type="button"
        className="custo-do-turno-resumo mono"
        aria-expanded={aberto}
        aria-controls={idDaTabela}
        title={consumo.parcial ? `${EXPLICACAO_DO_INDICE}\n${EXPLICACAO_DO_PARCIAL}` : EXPLICACAO_DO_INDICE}
        onClick={() => setAberto((atual) => !atual)}
      >
        {t("canvasNos.custo.resumo", { indice: formatarTokens(consumo.indiceDeCusto) })}{consumo.parcial ? t("canvasNos.custo.parcialSufixo") : ""}
      </button>
      {aberto && (
        <table id={idDaTabela} className="custo-do-turno-tabela mono">
          <thead>
            <tr>
              <th scope="col">
                <span className="sr-only">{t("canvasNos.custo.trecho")}</span>
              </th>
              <th scope="col">{t("canvasNos.custo.entrada")}</th>
              <th scope="col">{t("canvasNos.custo.criacao")}</th>
              <th scope="col">{t("canvasNos.custo.leitura")}</th>
              <th scope="col">{t("canvasNos.custo.saida")}</th>
              <th scope="col">{t("canvasNos.custo.indice")}</th>
            </tr>
          </thead>
          <tbody>
            <LinhaDoUso rotulo={t("canvasNos.custo.principal")} uso={consumo.principal} indice={indiceDe(consumo.principal)} />
            <LinhaDoUso
              rotulo={t("canvasNos.custo.subagentes", { n: consumo.subagentesMedidos })}
              uso={consumo.subagentes}
              indice={indiceDe(consumo.subagentes)}
            />
          </tbody>
          <tfoot>
            <LinhaDoUso rotulo={t("canvasNos.custo.total")} uso={total} indice={consumo.indiceDeCusto} />
          </tfoot>
        </table>
      )}
    </div>
  );
}
