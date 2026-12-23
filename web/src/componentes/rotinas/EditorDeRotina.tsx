import { t, formatarNumero } from "../../i18n";
import { useEffect, useId, useMemo, useState } from "react";

import { mensagemDeErro } from "../../shared/api/cliente";
import {
  apiDasRotinas,
  type DadosDoGatilho,
  type FonteDeEvento,
  type FontesDeEventos,
  LIMITES_DAS_ROTINAS,
  type AoPerder,
  type ModoDoPedido,
  type TipoDeGatilho,
} from "../../shared/api/rotinas";
import { Dica } from "../Dica";
import {
  type EtapaEmEdicao,
  etapaVazia,
  EVENTOS_DAS_FONTES,
  gatilhoParaOServidor,
  type GatilhoEmEdicao,
  itensDoFiltro,
  MAXIMO_DE_ITENS_DO_FILTRO,
  problemaDaRotina,
  type RotinaEmEdicao,
  TAMANHO_MAXIMO_DA_PASTA,
  TAMANHO_MAXIMO_DO_TEXTO_DO_FILTRO,
} from "./edicao";
import { descreverGatilho, ROTULOS_CURTOS_DOS_EVENTOS, ROTULOS_DOS_TIPOS_DE_ETAPA } from "./textos";

/** Um orquestrador que um pedido pode receber (a tela tem a lista toda; aqui só o id e o nome importam). */
export interface OrquestradorEscolhivel {
  id: string;
  nome: string;
}

const OPCOES_DE_GATILHO: { valor: TipoDeGatilho; rotulo: string }[] = [
  { valor: "diario", rotulo: t("chatETelas.editorDeRotina.everyDay") },
  { valor: "semanal", rotulo: t("chatETelas.editorDeRotina.onSelectedWeekdays") },
  { valor: "intervalo", rotulo: t("chatETelas.editorDeRotina.everyFewMinutes") },
  { valor: "uma_vez", rotulo: t("chatETelas.editorDeRotina.once") },
  { valor: "evento", rotulo: t("chatETelas.editorDeRotina.whenAnEventOccurs") },
];

/** Na ordem em que a semana aparece (começa na segunda); o número é o do servidor (0 = domingo). */
const DIAS_DA_SEMANA: { numero: number; curto: string; completo: string }[] = [
  { numero: 1, curto: t("chatETelas.editorDeRotina.mon"), completo: t("chatETelas.rotina.dia1") },
  { numero: 2, curto: t("chatETelas.editorDeRotina.tue"), completo: t("chatETelas.editorDeRotina.tuesday") },
  { numero: 3, curto: t("chatETelas.editorDeRotina.wed"), completo: t("chatETelas.rotina.dia3") },
  { numero: 4, curto: t("chatETelas.editorDeRotina.thu"), completo: t("chatETelas.rotina.dia4") },
  { numero: 5, curto: t("chatETelas.editorDeRotina.fri"), completo: t("chatETelas.rotina.dia5") },
  { numero: 6, curto: t("chatETelas.editorDeRotina.sat"), completo: t("chatETelas.editorDeRotina.saturday") },
  { numero: 0, curto: t("chatETelas.editorDeRotina.sun"), completo: t("chatETelas.rotina.dia0") },
];

const OPCOES_DE_AO_PERDER: { valor: AoPerder; rotulo: string }[] = [
  { valor: "pular", rotulo: t("chatETelas.editorDeRotina.skipThisRunDefault") },
  { valor: "executar_ao_abrir", rotulo: t("chatETelas.editorDeRotina.runWhenTheAppOpens") },
];

const OPCOES_DE_MODO: { valor: ModoDoPedido; rotulo: string }[] = [
  { valor: "execucao", rotulo: t("chatETelas.editorDeRotina.run") },
  {
    valor: "planejamento",
    rotulo: t("chatETelas.editorDeRotina.planOnlyWaitForApproval"),
  },
];



interface PropsDoGatilho {
  gatilho: GatilhoEmEdicao;
  aoMudar: (alteracao: Partial<GatilhoEmEdicao>) => void;
}

const NOMES_DAS_FONTES: Record<FonteDeEvento, string> = {
  github: "GitHub",
  slack: "Slack",
  gmail: "Gmail",
  pasta: "Pasta do computador",
  telegram: "Telegram",
};

/** As fontes que avisam na hora (sem a consulta de 2 minutos). */
const FONTES_IMEDIATAS: readonly FonteDeEvento[] = ["pasta", "telegram"];

/** Os campos do gatilho por evento: a fonte, o evento, o filtro e o aviso se a integração não está conectada. */
function CamposDoEvento({ id, gatilho, aoMudar }: PropsDoGatilho & { id: string }) {
  const [fontes, setFontes] = useState<FontesDeEventos | null>(null);
  useEffect(() => {
    let atual = true;
    apiDasRotinas
      .fontesDeEventos()
      .then((resposta) => {
        if (atual) {
          setFontes(resposta);
        }
      })
      .catch(() => undefined);
    return () => {
      atual = false;
    };
  }, []);

  const github = gatilho.fonte === "github";
  const temLista = gatilho.fonte === "github" || gatilho.fonte === "slack";
  const disponivel = fontes?.fontes.find((fonte) => fonte.fonte === gatilho.fonte);
  const desconectada = disponivel !== undefined && !disponivel.conectada;
  const maximo = disponivel?.maximoDeItensDoFiltro ?? MAXIMO_DE_ITENS_DO_FILTRO[gatilho.fonte];
  const eventos = disponivel?.eventos.length ? disponivel.eventos : EVENTOS_DAS_FONTES[gatilho.fonte];
  const quantidade = itensDoFiltro(gatilho.itens).length;

  return (
    <div className="flex flex-col gap-2 rounded-[var(--radius-card)] border border-border bg-surface-2 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <select
          className="select campo-escuro select-do-subagente"
          aria-label={t("chatETelas.editorDeRotina.eventSource")}
          value={gatilho.fonte}
          onChange={(evento) => {
            const fonte = evento.target.value as FonteDeEvento;
            aoMudar({
              fonte,
              evento: EVENTOS_DAS_FONTES[fonte][0] ?? "",
              itens: "",
              remetente: "",
              assuntoContem: "",
              comAnexoPdf: false,
              pasta: "",
              extensoes: "",
            });
          }}
        >
          {(Object.keys(NOMES_DAS_FONTES) as FonteDeEvento[]).map((fonte) => (
            <option key={fonte} value={fonte}>
              {NOMES_DAS_FONTES[fonte]}
            </option>
          ))}
        </select>
        <select
          className="select campo-escuro select-do-subagente"
          aria-label={t("chatETelas.editorDeRotina.eventThatTriggersTheRoutine")}
          value={gatilho.evento}
          onChange={(evento) => aoMudar({ evento: evento.target.value })}
        >
          {eventos.map((evento) => (
            <option key={evento} value={evento}>
              {ROTULOS_CURTOS_DOS_EVENTOS[evento] ?? evento}
            </option>
          ))}
        </select>
      </div>

      {desconectada && (
        <div className="alert alert-warning" role="status">
          {t("chatETelas.editorDeRotina.theService")} {NOMES_DAS_FONTES[gatilho.fonte]} {t("chatETelas.editorDeRotina.isDisconnectedSoThisRoutine")}
        </div>
      )}

      {gatilho.fonte === "gmail" && (
        <>
          <div className="flex flex-col gap-1">
            <label className="text-[12px] text-secondary" htmlFor={`${id}-remetente`}>
              Só de quem (o remetente contém)
            </label>
            <input
              id={`${id}-remetente`}
              className="input campo-escuro"
              maxLength={TAMANHO_MAXIMO_DO_TEXTO_DO_FILTRO}
              placeholder="Ex.: banco.com.br"
              value={gatilho.remetente}
              onChange={(evento) => aoMudar({ remetente: evento.target.value })}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[12px] text-secondary" htmlFor={`${id}-assunto`}>
              Só se o assunto contém
            </label>
            <input
              id={`${id}-assunto`}
              className="input campo-escuro"
              maxLength={TAMANHO_MAXIMO_DO_TEXTO_DO_FILTRO}
              placeholder="Ex.: boleto"
              value={gatilho.assuntoContem}
              onChange={(evento) => aoMudar({ assuntoContem: evento.target.value })}
            />
          </div>
          <label className="flex min-h-[44px] items-center gap-2 text-[12px] text-secondary">
            <input type="checkbox" checked={gatilho.comAnexoPdf} onChange={(evento) => aoMudar({ comAnexoPdf: evento.target.checked })} />
            Só e-mails com PDF anexo
          </label>
        </>
      )}

      {gatilho.fonte === "pasta" && (
        <>
          <div className="flex flex-col gap-1">
            <label className="text-[12px] text-secondary" htmlFor={`${id}-pasta`}>
              Pasta a vigiar (caminho completo)
            </label>
            <input
              id={`${id}-pasta`}
              className="input campo-escuro mono"
              maxLength={TAMANHO_MAXIMO_DA_PASTA}
              spellCheck={false}
              placeholder="C:\Users\voce\Downloads"
              value={gatilho.pasta}
              onChange={(evento) => aoMudar({ pasta: evento.target.value })}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[12px] text-secondary" htmlFor={`${id}-extensoes`}>
              Só estes tipos de arquivo (vazio: todos)
            </label>
            <input
              id={`${id}-extensoes`}
              className="input campo-escuro mono"
              spellCheck={false}
              placeholder="pdf, jpg"
              value={gatilho.extensoes}
              onChange={(evento) => aoMudar({ extensoes: evento.target.value })}
            />
            <span className="hint">Arquivos que ainda estão baixando ou sendo copiados esperam terminar. Os que já estavam na pasta não contam.</span>
          </div>
        </>
      )}

      {temLista && (
      <div className="flex flex-col gap-1">
        <label className="text-[12px] text-secondary" htmlFor={`${id}-itens`}>
          {github ? t("chatETelas.editorDeRotina.repositoriesOwnerrepoOnePerLine") : t("chatETelas.editorDeRotina.channelsIDOnePerLine")}
        </label>
        <textarea
          id={`${id}-itens`}
          className="textarea campo-escuro mono custom-scrollbar"
          rows={3}
          spellCheck={false}
          placeholder={github ? "minha-org/meu-repo" : "C0123ABCD"}
          aria-invalid={quantidade > maximo}
          value={gatilho.itens}
          onChange={(evento) => aoMudar({ itens: evento.target.value })}
        />
        <span className={`hint ${quantidade > maximo ? "text-error" : ""}`}>
          {quantidade} / {maximo} {github ? t("chatETelas.editorDeRotina.repositories") : t("chatETelas.estado.canais")}
          {!github && t("chatETelas.editorDeRotina.idDoCanal")}
        </span>
      </div>
      )}

      <div className="flex flex-col gap-1">
        <label className="text-[12px] text-secondary" htmlFor={`${id}-palavra`}>
          {gatilho.fonte === "telegram" ? "A palavra que começa a automação (obrigatória)" : t("chatETelas.editorDeRotina.onlyIfItContainsThis")}
        </label>
        <input
          id={`${id}-palavra`}
          className="input campo-escuro"
          maxLength={LIMITES_DAS_ROTINAS.tamanhoDaPalavraChave}
          placeholder={gatilho.fonte === "telegram" ? "Ex.: boletos" : t("chatETelas.editorDeRotina.exampleBug")}
          value={gatilho.palavraChave}
          onChange={(evento) => aoMudar({ palavraChave: evento.target.value })}
        />
      </div>

      {gatilho.fonte === "slack" && (
        <label className="flex min-h-[44px] items-center gap-2 text-[12px] text-secondary">
          <input
            type="checkbox"
            checked={gatilho.ignorarMinhasMensagens}
            onChange={(evento) => aoMudar({ ignorarMinhasMensagens: evento.target.checked })}
          />
          {t("chatETelas.editorDeRotina.ignoreMyMessages")}
        </label>
      )}

      {FONTES_IMEDIATAS.includes(gatilho.fonte) ? (
        <span className="hint">
          {gatilho.fonte === "telegram"
            ? "Mande a palavra ao seu bot no Telegram: a automação começa na hora, e a mensagem não vira pedido ao Assistente."
            : "O app olha a pasta a cada poucos segundos, enquanto estiver aberto."}{" "}
          No máximo {fontes?.limiteDeDisparosPorHora ?? 10} {t("chatETelas.editorDeRotina.runsPerHour")}
        </span>
      ) : (
      <span className="hint">
        {t("chatETelas.editorDeRotina.theAppChecksTheSource")} {fontes ? Math.round(fontes.intervaloDeConsultaEmSegundos / 60) || 1 : 2} {t("chatETelas.editorDeRotina.minutesEventsThatOccurWhile")} {fontes?.limiteDeDisparosPorHora ?? 10} {t("chatETelas.editorDeRotina.runsPerHour")}
      </span>
      )}
    </div>
  );
}

/** Os campos do "Quando": o tipo e, conforme ele, a hora, os dias, o intervalo ou a data. */
function CamposDoGatilho({ gatilho, aoMudar }: PropsDoGatilho) {
  const id = useId();
  const alternarDia = (dia: number) =>
    aoMudar({
      dias: gatilho.dias.includes(dia) ? gatilho.dias.filter((outro) => outro !== dia) : [...gatilho.dias, dia],
    });
  const convertido: DadosDoGatilho | null = gatilhoParaOServidor(gatilho);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <select
          id={`${id}-tipo`}
          className="select campo-escuro select-do-subagente"
          aria-label={t("chatETelas.editorDeRotina.whenTheRoutineRuns")}
          value={gatilho.tipo}
          onChange={(evento) => aoMudar({ tipo: evento.target.value as TipoDeGatilho })}
        >
          {OPCOES_DE_GATILHO.map((opcao) => (
            <option key={opcao.valor} value={opcao.valor}>
              {opcao.rotulo}
            </option>
          ))}
        </select>
        {(gatilho.tipo === "diario" || gatilho.tipo === "semanal") && (
          <label className="flex items-center gap-2 text-[12px] text-secondary">
            {t("chatETelas.editorDeRotina.at")}
            <input
              type="time"
              className="input campo-escuro mono w-auto!"
              aria-label={t("chatETelas.editorDeRotina.routineTime")}
              value={gatilho.hora}
              onChange={(evento) => aoMudar({ hora: evento.target.value })}
            />
          </label>
        )}
        {gatilho.tipo === "intervalo" && (
          <label className="flex items-center gap-2 text-[12px] text-secondary">
            {t("chatETelas.editorDeRotina.every")}
            <input
              type="number"
              className="input campo-escuro mono w-24!"
              aria-label={t("chatETelas.editorDeRotina.intervalInMinutes")}
              min={LIMITES_DAS_ROTINAS.minimoDeMinutosDoIntervalo}
              max={LIMITES_DAS_ROTINAS.maximoDeMinutosDoIntervalo}
              step={1}
              value={gatilho.minutos}
              onChange={(evento) => aoMudar({ minutos: evento.target.value })}
            />
            {t("chatETelas.editorDeRotina.minutesTexto")}
          </label>
        )}
        {gatilho.tipo === "uma_vez" && (
          <input
            type="datetime-local"
            className="input campo-escuro mono w-auto!"
            aria-label={t("chatETelas.editorDeRotina.runDateAndTime")}
            value={gatilho.em}
            onChange={(evento) => aoMudar({ em: evento.target.value })}
          />
        )}
      </div>
      {gatilho.tipo === "semanal" && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("chatETelas.editorDeRotina.daysOfTheWeek")}>
          {DIAS_DA_SEMANA.map((dia) => {
            const marcado = gatilho.dias.includes(dia.numero);
            return (
              <button
                key={dia.numero}
                type="button"
                className={`btn btn-sm ${marcado ? "btn-cta" : "btn-outline"}`}
                aria-pressed={marcado}
                aria-label={dia.completo}
                onClick={() => alternarDia(dia.numero)}
              >
                {dia.curto}
              </button>
            );
          })}
        </div>
      )}
      {gatilho.tipo === "evento" && <CamposDoEvento id={id} gatilho={gatilho} aoMudar={aoMudar} />}
      {convertido !== null ? (
        <span className="hint">{descreverGatilho(convertido)}</span>
      ) : gatilho.tipo === "intervalo" ? (
        <span className="hint">
          {t("chatETelas.editorDeRotina.from")} {LIMITES_DAS_ROTINAS.minimoDeMinutosDoIntervalo} {t("chatETelas.editorDeRotina.to")} {formatarNumero(LIMITES_DAS_ROTINAS.maximoDeMinutosDoIntervalo)}{" "}
          {t("chatETelas.editorDeRotina.minutes")}
        </span>
      ) : null}
    </div>
  );
}

interface PropsDaEtapa {
  etapa: EtapaEmEdicao;
  numero: number;
  total: number;
  orquestradores: readonly OrquestradorEscolhivel[] | null;
  aoMudar: (alteracao: Partial<EtapaEmEdicao>) => void;
  aoMover: (deslocamento: -1 | 1) => void;
  aoRemover: () => void;
}

/** Uma etapa: o cabeçalho com subir, descer e remover, e os campos do tipo dela. */
function CamposDaEtapa({ etapa, numero, total, orquestradores, aoMudar, aoMover, aoRemover }: PropsDaEtapa) {
  const id = useId();
  const mudar = (alteracao: Record<string, unknown>) => aoMudar(alteracao as Partial<EtapaEmEdicao>);
  return (
    <li className="flex flex-col gap-2 rounded-[var(--radius-card)] border border-border bg-surface-2 p-3" aria-label={t("chatETelas.rotina.etapaNumero", { numero })}>
      <div className="flex items-center gap-2">
        <span className="font-titulo text-[12.5px] font-medium text-primary">
          {t("chatETelas.editorDeRotina.step")} {numero} · {ROTULOS_DOS_TIPOS_DE_ETAPA[etapa.tipo]}
        </span>
        <span className="ml-auto flex items-center gap-1">
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            aria-label={t("chatETelas.editorDeRotina.moveStepUp", { 0: numero })}
            title={t("chatETelas.editorDeRotina.moveUp")}
            disabled={numero === 1}
            onClick={() => aoMover(-1)}
          >
            ↑
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            aria-label={t("chatETelas.editorDeRotina.moveStepDown", { 0: numero })}
            title={t("chatETelas.editorDeRotina.moveDown")}
            disabled={numero === total}
            onClick={() => aoMover(1)}
          >
            ↓
          </button>
          <button type="button" className="btn btn-sm btn-danger" aria-label={t("chatETelas.editorDeRotina.removeStep", { 0: numero })} onClick={aoRemover}>
            {t("chatETelas.editorDeRotina.remove")}
          </button>
        </span>
      </div>

      {etapa.tipo === "pedido" && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <select
              className="select campo-escuro select-do-subagente"
              aria-label={t("chatETelas.editorDeRotina.orchestratorForStep", { 0: numero })}
              value={etapa.orquestradorId}
              disabled={orquestradores === null}
              onChange={(evento) => mudar({ orquestradorId: evento.target.value })}
            >
              <option value="">{orquestradores === null ? "carregando…" : t("chatETelas.editorDeRotina.chooseAnOrchestrator")}</option>
              {(orquestradores ?? []).map((orquestrador) => (
                <option key={orquestrador.id} value={orquestrador.id}>
                  {orquestrador.nome}
                </option>
              ))}
              {orquestradores !== null &&
                etapa.orquestradorId !== "" &&
                !orquestradores.some((orquestrador) => orquestrador.id === etapa.orquestradorId) && (
                  <option value={etapa.orquestradorId}>{t("chatETelas.editorDeRotina.orchestratorRemoved")}</option>
                )}
            </select>
            <select
              className="select campo-escuro select-do-subagente"
              aria-label={t("chatETelas.editorDeRotina.modeForStep", { 0: numero })}
              value={etapa.modo}
              onChange={(evento) => mudar({ modo: evento.target.value as ModoDoPedido })}
            >
              {OPCOES_DE_MODO.map((opcao) => (
                <option key={opcao.valor} value={opcao.valor}>
                  {opcao.rotulo}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <textarea
              id={`${id}-texto`}
              className="textarea campo-escuro textarea-instrucoes custom-scrollbar"
              rows={4}
              aria-label={t("chatETelas.editorDeRotina.requestForStep", { 0: numero })}
              placeholder={t("chatETelas.editorDeRotina.exampleRunTheTestsAnd")}
              aria-invalid={etapa.texto.length > LIMITES_DAS_ROTINAS.tamanhoDoTextoDoPedido}
              value={etapa.texto}
              onChange={(evento) => mudar({ texto: evento.target.value })}
            />
            <span
              className={`font-mono self-end text-[10.5px] ${etapa.texto.length > LIMITES_DAS_ROTINAS.tamanhoDoTextoDoPedido ? "text-error" : "text-muted"}`}
              aria-live="polite"
            >
              {formatarNumero(etapa.texto.length)} / {formatarNumero(LIMITES_DAS_ROTINAS.tamanhoDoTextoDoPedido)}
            </span>
          </div>
        </>
      )}

      {etapa.tipo === "aprovacao" && (
        <div className="flex flex-col gap-1">
          <textarea
            className="textarea campo-escuro custom-scrollbar"
            rows={2}
            maxLength={LIMITES_DAS_ROTINAS.tamanhoDaMensagemDeAprovacao}
            aria-label={t("chatETelas.editorDeRotina.messageForStep", { 0: numero })}
            placeholder={t("chatETelas.editorDeRotina.exampleCanIPublishThe")}
            value={etapa.mensagem}
            onChange={(evento) => mudar({ mensagem: evento.target.value })}
          />
          <span className="hint">{t("chatETelas.editorDeRotina.theRoutinePausesHereUntil")}</span>
        </div>
      )}

      {etapa.tipo === "espera" && (
        <label className="flex items-center gap-2 text-[12px] text-secondary">
          {t("chatETelas.editorDeRotina.waitTexto")}
          <input
            type="number"
            className="input campo-escuro mono w-24!"
            aria-label={t("chatETelas.editorDeRotina.waitTimeInMinutesFor", { 0: numero })}
            min={1}
            max={LIMITES_DAS_ROTINAS.maximoDeMinutosDaEspera}
            step={1}
            value={etapa.minutos}
            onChange={(evento) => mudar({ minutos: evento.target.value })}
          />
          {t("chatETelas.editorDeRotina.minutesBeforeContinuing")}
        </label>
      )}
    </li>
  );
}

interface Props {
  titulo: string;
  inicial: RotinaEmEdicao;
  /** O gatilho salvo, na edição (ver `problemaDaRotina`). */
  gatilhoSalvo?: DadosDoGatilho;
  /** A lista de orquestradores que existem; nula enquanto não chegou. */
  orquestradores: readonly OrquestradorEscolhivel[] | null;
  /** Rejeitar mostra a mensagem no editor e deixa tudo como está. */
  aoSalvar: (rotina: RotinaEmEdicao) => Promise<void>;
  aoCancelar: () => void;
}

/**
 * O editor de uma rotina: nome, quando roda, as etapas (adicionar, remover e
 * reordenar) e o que fazer se perder a hora. O Salvar só liga com tudo certo;
 * o que falta aparece ao lado, como "Para salvar, …".
 */
export function EditorDeRotina({ titulo, inicial, gatilhoSalvo, orquestradores, aoSalvar, aoCancelar }: Props) {
  const id = useId();
  const [rotina, setRotina] = useState<RotinaEmEdicao>(inicial);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const existentes = useMemo(
    () => (orquestradores === null ? null : new Set(orquestradores.map((orquestrador) => orquestrador.id))),
    [orquestradores],
  );
  const problema = problemaDaRotina(rotina, {
    orquestradoresExistentes: existentes,
    ...(gatilhoSalvo ? { gatilhoSalvo } : {}),
  });
  const cheia = rotina.etapas.length >= LIMITES_DAS_ROTINAS.maximoDeEtapas;

  function mudarGatilho(alteracao: Partial<GatilhoEmEdicao>): void {
    setRotina((atual) => ({
      ...atual,
      gatilho: { ...atual.gatilho, ...alteracao },
    }));
  }

  function mudarEtapa(chave: string, alteracao: Partial<EtapaEmEdicao>): void {
    setRotina((atual) => ({
      ...atual,
      etapas: atual.etapas.map((etapa) => (etapa.chave === chave ? ({ ...etapa, ...alteracao } as EtapaEmEdicao) : etapa)),
    }));
  }

  function moverEtapa(indice: number, deslocamento: -1 | 1): void {
    setRotina((atual) => {
      const destino = indice + deslocamento;
      if (destino < 0 || destino >= atual.etapas.length) {
        return atual;
      }
      const etapas = [...atual.etapas];
      const [movida] = etapas.splice(indice, 1);
      if (movida !== undefined) {
        etapas.splice(destino, 0, movida);
      }
      return { ...atual, etapas };
    });
  }

  function adicionarEtapa(tipo: EtapaEmEdicao["tipo"]): void {
    // Um pedido novo já sai com o orquestrador do pedido anterior: o comum é a rotina falar com um só.
    const anterior = [...rotina.etapas].reverse().find((etapa) => etapa.tipo === "pedido");
    const orquestradorId = anterior?.tipo === "pedido" ? anterior.orquestradorId : "";
    setRotina((atual) => ({
      ...atual,
      etapas: [...atual.etapas, etapaVazia(tipo, orquestradorId)],
    }));
  }

  async function salvar(): Promise<void> {
    setErro(null);
    setSalvando(true);
    try {
      await aoSalvar(rotina);
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      aria-label={titulo}
      onSubmit={(evento) => {
        evento.preventDefault();
        if (problema === null && !salvando) {
          void salvar();
        }
      }}
    >
      <div className="subagentes-editor custom-scrollbar">
        <div className="linha-de-campo">
          <span className="rotulo-de-campo">
            <label htmlFor={`${id}-nome`}>{t("chatETelas.editorDeRotina.name")}</label>
          </span>
          <input
            id={`${id}-nome`}
            className="input campo-escuro"
            value={rotina.nome}
            maxLength={LIMITES_DAS_ROTINAS.tamanhoDoNome}
            placeholder={t("chatETelas.editorDeRotina.exampleMorningReport")}
            onChange={(evento) => setRotina((atual) => ({ ...atual, nome: evento.target.value }))}
          />
        </div>

        <div className="linha-de-campo">
          <span className="rotulo-de-campo">
            {t("chatETelas.editorDeRotina.when")}
            <Dica sobre={t("chatETelas.editorDeRotina.when")} titulo={t("chatETelas.editorDeRotina.whenTheRoutineRunsAutomatically")}>
              {t("chatETelas.editorDeRotina.goSubagentsMustBeOpen")}
            </Dica>
          </span>
          <CamposDoGatilho gatilho={rotina.gatilho} aoMudar={mudarGatilho} />
        </div>

        <div className="linha-de-campo">
          <span className="rotulo-de-campo">
            {t("chatETelas.editorDeRotina.stepsTexto")}
            <Dica sobre={t("chatETelas.editorDeRotina.stepsTexto")} titulo={t("chatETelas.editorDeRotina.whatTheRoutineDoesIn")}>
              {t("chatETelas.editorDeRotina.requestSendsAMessageTo")}{" "}
              {LIMITES_DAS_ROTINAS.maximoDeEtapas} {t("chatETelas.editorDeRotina.steps")}
            </Dica>
          </span>
          <div className="flex min-w-0 flex-col gap-2">
            <ol className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t("chatETelas.editorDeRotina.routineSteps")}>
              {rotina.etapas.map((etapa, indice) => (
                <CamposDaEtapa
                  key={etapa.chave}
                  etapa={etapa}
                  numero={indice + 1}
                  total={rotina.etapas.length}
                  orquestradores={orquestradores}
                  aoMudar={(alteracao) => mudarEtapa(etapa.chave, alteracao)}
                  aoMover={(deslocamento) => moverEtapa(indice, deslocamento)}
                  aoRemover={() =>
                    setRotina((atual) => ({
                      ...atual,
                      etapas: atual.etapas.filter((outra) => outra.chave !== etapa.chave),
                    }))
                  }
                />
              ))}
            </ol>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn btn-sm btn-outline" disabled={cheia} onClick={() => adicionarEtapa("pedido")}>
                {t("chatETelas.editorDeRotina.request")}
              </button>
              <button type="button" className="btn btn-sm btn-outline" disabled={cheia} onClick={() => adicionarEtapa("aprovacao")}>
                {t("chatETelas.editorDeRotina.approval")}
              </button>
              <button type="button" className="btn btn-sm btn-outline" disabled={cheia} onClick={() => adicionarEtapa("espera")}>
                {t("chatETelas.editorDeRotina.wait")}
              </button>
              <span className={`mono ml-auto ${cheia ? "text-warning" : "text-muted"}`}>
                {rotina.etapas.length} / {LIMITES_DAS_ROTINAS.maximoDeEtapas}
              </span>
            </div>
          </div>
        </div>

        {rotina.gatilho.tipo === "evento" ? (
          <div className="linha-de-campo">
            <span className="rotulo-de-campo">
              Plan Mode
              <Dica sobre="Plan Mode" titulo={t("chatETelas.editorDeRotina.planBeforeTakingAction")}>
                {t("chatETelas.editorDeRotina.eventTextComesFromThird")}
              </Dica>
            </span>
            <label className="flex min-h-[44px] items-center gap-2 text-[12.5px] text-secondary">
              <input
                type="checkbox"
                checked={rotina.planoNaPrimeiraEtapa}
                onChange={(evento) =>
                  setRotina((atual) => ({
                    ...atual,
                    planoNaPrimeiraEtapa: evento.target.checked,
                  }))
                }
              />
              {t("chatETelas.editorDeRotina.firstStepInPlanMode")}
            </label>
          </div>
        ) : (
          <div className="linha-de-campo">
            <span className="rotulo-de-campo">
              <label htmlFor={`${id}-ao-perder`}>{t("chatETelas.editorDeRotina.missedRuns")}</label>
              <Dica sobre={t("chatETelas.editorDeRotina.missedRuns")} titulo={t("chatETelas.editorDeRotina.whenTheAppWasClosed")}>
                {t("chatETelas.editorDeRotina.skippingIsSafestEachRun")}
              </Dica>
            </span>
            <select
              id={`${id}-ao-perder`}
              className="select campo-escuro select-do-subagente"
              value={rotina.aoPerder}
              onChange={(evento) =>
                setRotina((atual) => ({
                  ...atual,
                  aoPerder: evento.target.value as AoPerder,
                }))
              }
            >
              {OPCOES_DE_AO_PERDER.map((opcao) => (
                <option key={opcao.valor} value={opcao.valor}>
                  {opcao.rotulo}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="linha-de-campo">
          <span className="rotulo-de-campo">Avisar no Telegram</span>
          <label className="flex min-h-[44px] items-center gap-2 text-[12.5px] text-secondary">
            <input
              type="checkbox"
              checked={rotina.avisarNoTelegram}
              onChange={(evento) =>
                setRotina((atual) => ({
                  ...atual,
                  avisarNoTelegram: evento.target.checked,
                }))
              }
            />
            Ao terminar, me avisar no Telegram (com os arquivos novos)
          </label>
        </div>
      </div>

      {erro !== null && (
        <div className="alert alert-error mx-4 mb-1" role="alert">
          {erro}
        </div>
      )}
      <div className="painel-da-barra-rodape">
        {problema !== null && <span className="mr-auto text-[11px] text-warning">{t("chatETelas.editorDeRotina.toSave")} {problema}</span>}
        <button type="button" className="btn btn-sm btn-ghost" onClick={aoCancelar}>
          {t("chatETelas.editorDeRotina.cancel")}
        </button>
        <button type="submit" className="btn btn-sm btn-cta" disabled={salvando || problema !== null}>
          {salvando ? t("chatETelas.editorDeRotina.saving") : t("chatETelas.editorDeRotina.save")}
        </button>
      </div>
    </form>
  );
}
