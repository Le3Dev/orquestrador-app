import { useEffect, useRef, useState } from "react";

import { formatarNumero, t } from "../../i18n";
import { api, mensagemDeErro } from "../../shared/api/cliente";
import type {
  AcaoDeCriarSubagente,
  AcaoDeEditarSubagente,
  DadosDoSubagentePronto,
} from "../../shared/api/tipos";
import { tamanhoDasInstrucoes } from "../../shared/instrucoes";
import { avisarSubagentesProntosMudaram, rotuloDoChipDoSubagente } from "../../shared/subagentesProntos";
import { IconeMarcado, IconePessoas } from "../Icones";
import { registrarResolucaoDaAcao, type PropsDeResolucaoDaAcao } from "./registrarResolucaoDaAcao";
import "../../theme/animacao-sintese.css";

interface Props extends PropsDeResolucaoDaAcao {
  acao: AcaoDeCriarSubagente | AcaoDeEditarSubagente;
}

type Etapa = { tipo: "pronto" } | { tipo: "executando" } | { tipo: "feito" } | { tipo: "erro"; mensagem: string };

type MotorEModelo = Pick<DadosDoSubagentePronto, "motor" | "modelo">;

/** O motor e o modelo depois da edição: um motor novo leva o modelo (ou `herdar`); sem ele, mantém o motor. */
function motorEModeloEditados(acao: AcaoDeEditarSubagente, atual: MotorEModelo): MotorEModelo {
  const motor = acao.motor ?? null;
  if (motor !== null) {
    return { motor, modelo: acao.modelo ?? "herdar" };
  }
  return { ...(atual.motor === undefined ? {} : { motor: atual.motor }), modelo: acao.modelo ?? atual.modelo };
}

/** A lista com a ação aplicada, ou a mensagem de por que ela não vale contra a lista atual. */
function aplicar(
  acao: AcaoDeCriarSubagente | AcaoDeEditarSubagente,
  lista: readonly DadosDoSubagentePronto[],
): DadosDoSubagentePronto[] | string {
  const existente = lista.find((subagente) => subagente.nome === acao.nome);
  if (acao.tipo === "criar_subagente") {
    if (existente !== undefined) {
      return t("chatETelas.subagente.jaExiste", { nome: acao.nome });
    }
    const { nome, descricao, prompt, modelo } = acao;
    const motor = acao.motor ?? null;
    return [...lista, { nome, descricao, prompt, ...(motor === null ? {} : { motor }), modelo }];
  }
  if (existente === undefined) {
    return t("chatETelas.subagente.naoExiste", { nome: acao.nome });
  }
  return lista.map((subagente) =>
    subagente === existente
      ? {
          ...subagente,
          descricao: acao.descricao ?? subagente.descricao,
          prompt: acao.prompt ?? subagente.prompt,
          ...motorEModeloEditados(acao, subagente),
        }
      : subagente,
  );
}

/**
 * Ação sugerida pelo Claude no chat: criar um subagente pronto ou trocar
 * campos de um existente. Só acontece no clique: relê a biblioteca, aplica a
 * ação (criar com um nome que já existe, ou editar um que não existe, vira
 * erro no cartão, sem gravar) e grava a lista inteira, como o painel
 * Subagentes. Um 400 do servidor (formato do nome, reservado, tamanhos,
 * máximo de 30) aparece no cartão com a mensagem dele.
 *
 * No editar, o cartão lê a biblioteca ao aparecer para mostrar o antes e o
 * depois de cada campo trocado; sem ela, mostra só o valor novo.
 */
export function CartaoDeSubagente({ acao, resolvida, ...posicao }: Props) {
  const [localEtapa, setEtapa] = useState<Etapa>({ tipo: "pronto" });
  // Guarda contra duplo clique: o estado só muda no próximo render.
  const emExecucao = useRef(false);
  // O que o servidor guardou vale depois de recarregar a página.
  const etapa: Etapa = localEtapa.tipo === "pronto" || localEtapa.tipo === "erro" ? (resolvida === "feita" ? { tipo: "feito" } : localEtapa) : localEtapa;
  const [antes, setAntes] = useState<DadosDoSubagentePronto | null>(null);
  const editar = acao.tipo === "editar_subagente";

  useEffect(() => {
    if (!editar) {
      return;
    }
    let atual = true;
    api
      .lerPreferencias()
      .then((preferencias) => {
        if (atual) {
          setAntes(preferencias.subagentesProntos.find((subagente) => subagente.nome === acao.nome) ?? null);
        }
      })
      .catch(() => undefined);
    return () => {
      atual = false;
    };
  }, [editar, acao.nome]);

  async function executar(): Promise<void> {
    if (etapa.tipo === "executando" || etapa.tipo === "feito" || emExecucao.current) {
      return;
    }
    emExecucao.current = true;
    setEtapa({ tipo: "executando" });
    try {
      const { subagentesProntos } = await api.lerPreferencias();
      const lista = aplicar(acao, subagentesProntos);
      if (typeof lista === "string") {
        setEtapa({ tipo: "erro", mensagem: lista });
        emExecucao.current = false;
        return;
      }
      await api.alterarPreferencias({ subagentesProntos: lista });
      avisarSubagentesProntosMudaram();
      setEtapa({ tipo: "feito" });
      registrarResolucaoDaAcao(posicao, "feita");
    } catch (falha) {
      emExecucao.current = false;
      setEtapa({ tipo: "erro", mensagem: mensagemDeErro(falha) });
    }
  }

  // O chip mostra o motor e o modelo como ficam, com o mesmo texto do painel Subagentes.
  const motorNovo = acao.motor ?? null;
  const depois: MotorEModelo | null =
    acao.tipo === "criar_subagente"
      ? { ...(motorNovo === null ? {} : { motor: motorNovo }), modelo: acao.modelo }
      : antes !== null
        ? motorEModeloEditados(acao, antes)
        : motorNovo !== null || acao.modelo !== null
          ? motorEModeloEditados(acao, { modelo: "herdar" })
          : null;
  const trocaMotorOuModelo = acao.tipo === "editar_subagente" && (motorNovo !== null || acao.modelo !== null);

  return (
    <div className="cartao-de-acao cartao-de-subagente-chega">
      <span className="icone-do-cartao" aria-hidden="true">
        <IconePessoas tamanho={16} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="titulo-do-cartao">
          {editar ? t("chatETelas.subagente.editar") : t("chatETelas.subagente.novo")}
        </span>
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="mono truncate text-secondary" title={acao.nome}>
            {acao.nome}
          </span>
          {depois !== null && <span className="chip-de-modelo">{rotuloDoChipDoSubagente(depois)}</span>}
        </span>
        {acao.tipo === "criar_subagente" ? (
          <>
            <span className="texto-longo text-[12px] text-secondary">{t("chatETelas.subagente.quandoUsar")} {acao.descricao}</span>
            <details className="prompt-do-subagente">
              <summary>{t("chatETelas.subagente.prompt", { n: formatarNumero(tamanhoDasInstrucoes(acao.prompt)) })}</summary>
              <p className="texto-longo">{acao.prompt}</p>
            </details>
          </>
        ) : (
          <div className="flex flex-col gap-0.5 text-[12px]" data-testid="o-que-muda">
            {acao.descricao !== null && (
              <span className="texto-longo text-secondary">
                {t("chatETelas.subagente.quandoUsar")}{" "}
                {antes !== null && antes.descricao !== acao.descricao && (
                  <>
                    <del className="text-muted">{antes.descricao}</del> →{" "}
                  </>
                )}
                {acao.descricao}
              </span>
            )}
            {trocaMotorOuModelo && depois !== null && (
              <span className="mono text-[11.5px] text-secondary">
                {t("chatETelas.subagente.modelo")} {antes !== null && <>{rotuloDoChipDoSubagente(antes)} → </>}
                {rotuloDoChipDoSubagente(depois)}
              </span>
            )}
            {acao.prompt !== null && (
              <details className="prompt-do-subagente">
                <summary>{t("chatETelas.subagente.promptNovo", { n: formatarNumero(tamanhoDasInstrucoes(acao.prompt)) })}</summary>
                {antes !== null && (
                  <>
                    <span className="rotulo-do-prompt">{t("chatETelas.subagente.antes")}</span>
                    <p className="texto-longo text-muted">{antes.prompt}</p>
                    <span className="rotulo-do-prompt">{t("chatETelas.subagente.depois")}</span>
                  </>
                )}
                <p className="texto-longo">{acao.prompt}</p>
              </details>
            )}
          </div>
        )}
        {etapa.tipo === "erro" && (
          <span className="hint-error texto-longo" role="alert">
            {etapa.mensagem}
          </span>
        )}
      </div>
      <button
        type="button"
        className={`btn btn-sm ${etapa.tipo === "feito" ? "btn-outline" : "btn-cta"}`}
        disabled={etapa.tipo === "executando" || etapa.tipo === "feito"}
        onClick={() => void executar()}
      >
        {etapa.tipo === "executando"
          ? t("chatETelas.subagente.salvando")
          : etapa.tipo === "feito"
            ? (
                <>
                  {editar ? t("chatETelas.subagente.alterado") : t("chatETelas.subagente.criado")}
                  <IconeMarcado />
                </>
              )
            : etapa.tipo === "erro"
              ? t("comum.tentarDeNovo")
              : editar
                ? t("chatETelas.subagente.aplicar")
                : t("comum.criar")}
      </button>
    </div>
  );
}
