import { useRef, useState } from "react";

import type { AcaoDePausaDoOrquestrador } from "../../shared/api/acaoDePausa";
import { t } from "../../i18n";
import { api, ErroDaApi, mensagemDeErro } from "../../shared/api/cliente";
import type { ModoDaPausa, ResumoDoOrquestrador } from "../../shared/api/tipos";
import { IconeContinuar, IconeMarcado, IconeOrquestrador, IconePausar } from "../Icones";
import type { PropsDasAcoesDoChat } from "./CartaoDeAcao";

interface Props {
  acao: AcaoDePausaDoOrquestrador;
  orquestradores: PropsDasAcoesDoChat["orquestradores"];
  aoAtualizarOrquestradores?: PropsDasAcoesDoChat["aoAtualizarOrquestradores"];
}

type Etapa =
  | { tipo: "pronto" }
  | { tipo: "executando" }
  | { tipo: "feito"; modo: ModoDaPausa }
  // `repetir`: falha passageira (rede, servidor). Sem ele, o estado já mudou e repetir não adianta.
  | { tipo: "erro"; mensagem: string; repetir: boolean };

/** Compara pastas sem diferenciar maiúsculas nem `\` de `/` (e sem a barra final). */
function mesmaPasta(a: string, b: string): boolean {
  const normalizar = (pasta: string) => pasta.trim().replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  return normalizar(a) === normalizar(b);
}

type Resolucao = { tipo: "achado"; orquestrador: ResumoDoOrquestrador } | { tipo: "ausente" } | { tipo: "ambiguo" };

/**
 * O orquestrador da ação, como o servidor resolve: pelo `id`, na mesma pasta;
 * sem ele (ações antigas), pelo nome exato e pela pasta, e só se houver um.
 */
function resolver(lista: readonly ResumoDoOrquestrador[], acao: AcaoDePausaDoOrquestrador): Resolucao {
  const { id, nome, pasta } = acao.orquestrador;
  const candidatos = lista.filter(
    (item) => (id === undefined ? item.nome === nome : item.id === id) && mesmaPasta(item.pastaDeTrabalho, pasta),
  );
  if (candidatos.length > 1) {
    return { tipo: "ambiguo" };
  }
  const [achado] = candidatos;
  return achado === undefined ? { tipo: "ausente" } : { tipo: "achado", orquestrador: achado };
}

function descreverModo(modo: ModoDaPausa): string {
  return modo === "congelado" ? t("chatETelas.pausa.congelado") : t("chatETelas.pausa.pelaConversa");
}

function descreverEstado(orquestrador: ResumoDoOrquestrador): string {
  if (orquestrador.situacao === "pausado") {
    const modo = orquestrador.pausa?.modo;
    return modo === undefined ? t("chatETelas.pausa.pausado") : t("chatETelas.pausa.pausadoModo", { modo: descreverModo(modo) });
  }
  return orquestrador.situacao;
}

/**
 * Por que a ação não vale para o estado atual, com as mesmas palavras do
 * servidor; nulo quando vale.
 */
function motivoDaRecusa(orquestrador: ResumoDoOrquestrador, pausar: boolean): string | null {
  if (pausar && orquestrador.situacao === "pausado") {
    return t("chatETelas.pausa.jaPausado", { nome: orquestrador.nome });
  }
  if (pausar && orquestrador.situacao !== "trabalhando") {
    return t("chatETelas.pausa.semPedido", { nome: orquestrador.nome });
  }
  if (!pausar && orquestrador.situacao !== "pausado") {
    return t("chatETelas.pausa.naoPausado", { nome: orquestrador.nome });
  }
  return null;
}

/**
 * Ação sugerida pelo Claude no chat: pausar o pedido em andamento de um
 * Orquestrador ou tirá-lo da pausa. Só acontece no clique: relê a lista do
 * servidor, acha o orquestrador pelo id (ou, nas ações antigas, pelo nome
 * exato e único na pasta) e confere o estado antes de chamar a pausa. Se ele
 * sumiu, é ambíguo ou o estado já mudou (inclusive um 409 do servidor), o
 * cartão diz isso numa linha, sem repetir a ação.
 */
export function CartaoDePausaDoOrquestrador({ acao, orquestradores, aoAtualizarOrquestradores }: Props) {
  const [etapa, setEtapa] = useState<Etapa>({ tipo: "pronto" });
  // Trava do clique: o estado só muda na próxima renderização, e dois cliques
  // no mesmo ciclo veriam ambos "pronto". Fica presa depois de concluída.
  const emAndamento = useRef(false);
  const pausar = acao.tipo === "pausar_orquestrador";
  const { nome, pasta } = acao.orquestrador;
  const naTela = resolver(orquestradores, acao);

  async function executar(): Promise<void> {
    if (emAndamento.current) {
      return;
    }
    emAndamento.current = true;
    let concluida = false;
    setEtapa({ tipo: "executando" });
    try {
      const resolucao = resolver(await api.listarOrquestradores(), acao);
      if (resolucao.tipo !== "achado") {
        setEtapa({
          tipo: "erro",
          mensagem:
            resolucao.tipo === "ambiguo"
              ? t("chatETelas.pausa.ambiguo", { nome })
              : t("chatETelas.pausa.naoExiste", { nome }),
          repetir: false,
        });
        return;
      }
      const orquestrador = resolucao.orquestrador;
      const recusa = motivoDaRecusa(orquestrador, pausar);
      if (recusa !== null) {
        setEtapa({ tipo: "erro", mensagem: recusa, repetir: false });
        return;
      }
      const modo = pausar
        ? (await api.pausar(orquestrador.id)).pausa.modo
        : (await api.continuar(orquestrador.id)).modo;
      concluida = true;
      setEtapa({ tipo: "feito", modo });
      await aoAtualizarOrquestradores?.().catch(() => undefined);
    } catch (falha) {
      // 409: o estado mudou entre a leitura e o clique; 404: ele foi removido.
      const mudou = falha instanceof ErroDaApi && (falha.status === 409 || falha.status === 404);
      setEtapa({
        tipo: "erro",
        mensagem: mensagemDeErro(falha),
        repetir: !mudou,
      });
    } finally {
      if (!concluida) {
        emAndamento.current = false;
      }
    }
  }

  const rotulo = pausar ? t("chatETelas.pausa.pausarNome", { nome }) : t("chatETelas.pausa.continuarNome", { nome });
  // O ícone só acompanha o rótulo de pausar ou continuar; o visto, o "feito".
  const comRotulo = etapa.tipo === "pronto" || (etapa.tipo === "erro" && !etapa.repetir);

  return (
    <div className="cartao-de-acao">
      <span className="icone-do-cartao" aria-hidden="true">
        <IconeOrquestrador tamanho={16} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="titulo-do-cartao">{pausar ? t("chatETelas.pausa.tituloPausar") : t("chatETelas.pausa.tituloContinuar")}</span>
        <span className="mono truncate text-muted" title={pasta}>
          {pasta}
        </span>
        {etapa.tipo === "feito" ? (
          <span className="mono texto-longo text-[11.5px] text-secondary" data-testid="estado-da-pausa">
            {pausar
              ? t("chatETelas.pausa.estadoPausado", { nome, modo: descreverModo(etapa.modo) })
              : t("chatETelas.pausa.estadoContinuando", { nome })}
          </span>
        ) : (
          naTela.tipo === "achado" && (
            <span className="mono texto-longo text-[11.5px] text-secondary" data-testid="estado-da-pausa">
              {nome}: {descreverEstado(naTela.orquestrador)}
            </span>
          )
        )}
        {etapa.tipo === "erro" && (
          <span className="hint-error texto-longo" role="alert">
            {etapa.mensagem}
          </span>
        )}
      </div>
      {/* Nome longo não espreme o cartão: o rótulo corta com reticências e fica inteiro no title. */}
      <button
        type="button"
        className={`btn btn-sm max-w-[45%] shrink-0 ${etapa.tipo === "feito" ? "btn-outline" : "btn-cta"}`}
        title={rotulo}
        disabled={etapa.tipo === "executando" || etapa.tipo === "feito" || (etapa.tipo === "erro" && !etapa.repetir)}
        onClick={() => void executar()}
      >
        {comRotulo && (pausar ? <IconePausar /> : <IconeContinuar />)}
        <span className="truncate">
          {etapa.tipo === "executando"
            ? pausar
              ? t("chatETelas.pausa.pausando")
              : t("chatETelas.pausa.continuandoPontos")
            : etapa.tipo === "feito"
              ? pausar
                ? t("chatETelas.pausa.pausado")
                : t("chatETelas.pausa.continuando")
              : etapa.tipo === "erro" && etapa.repetir
                ? t("comum.tentarDeNovo")
                : rotulo}
        </span>
        {etapa.tipo === "feito" && <IconeMarcado />}
      </button>
    </div>
  );
}
