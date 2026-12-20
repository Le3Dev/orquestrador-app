import { t } from "../../i18n";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";

import type { IdiomaDaEscuta, PrioridadeDoMotor } from "../../shared/escuta/preferenciasDaEscuta";
import type { EscutaNaTela, SituacaoDaEscuta } from "../../shared/escuta/useEscuta";
import {
  type DownloadDoModelo,
  explicacaoDoMotor,
  nomeCurtoDoModelo,
  rotuloDoMotor,
  textoDoDownload,
  tipoDoDispositivo,
} from "./motorDaEscuta";

/** `nomeDoMotorDaEscuta`: o nome curto do motor que confirma as perguntas (o do chat, ver ADR-56). */
type Props = {
  nomeDoMotorDaEscuta?: string;
} & Pick<
  EscutaNaTela,
  | "situacao"
  | "progressoDoDownload"
  | "download"
  | "motor"
  | "erro"
  | "pausar"
  | "retomar"
  | "automatico"
  | "alternarAutomatico"
  | "preferenciasDaTela"
  | "mudarIdioma"
  | "mudarPrioridadeDoMotor"
>;

/** O modelo "base" erra bastante em português: o indicador avisa, de leve. */
const AVISO_DE_PRECISAO_BAIXA =
  t("chatETelas.indicadorDaEscuta.lowAccuracyInPortugueseWith");

/** Situações em que não há escuta para indicar (fora do modo, recusada ou com o aviso na tela). */
const SEM_INDICADOR: ReadonlySet<SituacaoDaEscuta> = new Set(["indisponivel", "desligada", "aguardando-aviso"]);

const IDIOMAS: readonly { readonly valor: IdiomaDaEscuta; readonly rotulo: string; readonly explicacao: string }[] = [
  { valor: "portuguese", rotulo: t("chatETelas.indicadorDaEscuta.portuguese"), explicacao: t("chatETelas.indicadorDaEscuta.alwaysTranscribeInPortugueseFor") },
  { valor: "automatico", rotulo: t("chatETelas.indicadorDaEscuta.automatic"), explicacao: t("chatETelas.indicadorDaEscuta.detectTheLanguageOfEach") },
];

const PRIORIDADES: readonly { readonly valor: PrioridadeDoMotor; readonly rotulo: string; readonly explicacao: string }[] = [
  { valor: "velocidade", rotulo: t("chatETelas.indicadorDaEscuta.speed"), explicacao: t("chatETelas.indicadorDaEscuta.smallerModelForFasterTranscription") },
  { valor: "precisao", rotulo: t("chatETelas.indicadorDaEscuta.accuracy"), explicacao: t("chatETelas.indicadorDaEscuta.largerModelForBetterAccuracy") },
];

/** O download com o total, quando a sessão o informa; sem ele, só a porcentagem. */
function downloadDe({ download, progressoDoDownload }: Pick<Props, "download" | "progressoDoDownload">): DownloadDoModelo | null {
  if (download !== null) {
    return download;
  }
  return progressoDoDownload === null ? null : { progresso: progressoDoDownload, totalMb: null };
}

/** Os ícones do botão do indicador: pausar (duas barras), retomar (triângulo) e tentar de novo (seta circular). */
function IconeDoIndicador({ tipo }: { tipo: "pausar" | "retomar" | "repetir" }) {
  return (
    <svg
      width={12}
      height={12}
      viewBox="0 0 24 24"
      fill={tipo === "repetir" ? "none" : "currentColor"}
      stroke="currentColor"
      strokeWidth={tipo === "repetir" ? 2 : 0}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {tipo === "pausar" && (
        <>
          <rect x="6" y="5" width="4" height="14" rx="1" />
          <rect x="14" y="5" width="4" height="14" rx="1" />
        </>
      )}
      {tipo === "retomar" && <path d="M8 5.5v13a.8.8 0 0 0 1.2.7l10-6.5a.8.8 0 0 0 0-1.4l-10-6.5A.8.8 0 0 0 8 5.5Z" />}
      {tipo === "repetir" && <path d="M20 12a8 8 0 1 1-2.6-5.9M20 4v4.5h-4.5" />}
    </svg>
  );
}

/** O rótulo curto ao lado do ponto. */
function rotuloDa(situacao: SituacaoDaEscuta, download: DownloadDoModelo | null): string {
  switch (situacao) {
    case "escutando":
      return t("chatETelas.estado.escutando");
    case "pausada":
      return t("chatETelas.estado.pausada");
    case "baixando-modelo":
      return download === null ? t("chatETelas.indicadorDaEscuta.downloadingModel") : textoDoDownload(download);
    case "iniciando":
      return t("chatETelas.estado.iniciando");
    case "erro":
      return t("chatETelas.indicadorDaEscuta.listeningError");
    default:
      return "";
  }
}

/** A explicação no balão (title) do indicador. */
function explicacaoDa(
  situacao: SituacaoDaEscuta,
  erro: string | null,
  download: DownloadDoModelo | null,
  nomeDoMotor: string | undefined,
): string {
  switch (situacao) {
    case "escutando":
      return nomeDoMotor === undefined
        ? t("chatETelas.indicadorDaEscuta.listeningToComputerAudioTheTexto")
        : t("chatETelas.indicadorDaEscuta.listeningToComputerAudioThe", { 0: nomeDoMotor });
    case "pausada":
      return t("chatETelas.indicadorDaEscuta.listeningPausedTranscriptionWillResume");
    case "baixando-modelo": {
      const totalMb = download?.totalMb ?? null;
      const total = totalMb !== null && Number.isFinite(totalMb) && totalMb > 0 ? `, ${Math.round(totalMb)} MB` : "";
      return t("chatETelas.indicadorDaEscuta.downloadingTranscriptionModelFirstTime", { 0: total });
    }
    case "iniciando":
      return t("chatETelas.indicadorDaEscuta.startingToListenToComputer");
    case "erro":
      return erro === null ? t("chatETelas.indicadorDaEscuta.listeningStoppedDueToAn") : t("chatETelas.indicadorDaEscuta.listeningStopped", { 0: erro });
    default:
      return "";
  }
}

/** O menu pequeno da escuta: a chave Automático, o idioma da transcrição e o que pesa na escolha do motor. */
function MenuDaEscuta({
  id,
  automatico,
  alternarAutomatico,
  preferenciasDaTela,
  mudarIdioma,
  mudarPrioridadeDoMotor,
}: Pick<Props, "automatico" | "alternarAutomatico" | "preferenciasDaTela" | "mudarIdioma" | "mudarPrioridadeDoMotor"> & {
  readonly id: string;
}) {
  const nomeDoGrupo = useId();
  return (
    <div id={id} className="menu-da-escuta" role="group" aria-label={t("chatETelas.indicadorDaEscuta.listeningControls")}>
      <button
        type="button"
        role="switch"
        className="interruptor interruptor-da-escuta"
        aria-checked={automatico}
        title={
          automatico
            ? t("chatETelas.indicadorDaEscuta.automaticSendingIsOnDetected")
            : t("chatETelas.indicadorDaEscuta.automaticSendingIsOffAudio")
        }
        onClick={alternarAutomatico}
      >
        <span className="interruptor-trilho" aria-hidden="true" />
        {t("chatETelas.indicadorDaEscuta.automatic")}
      </button>
      <fieldset className="grupo-do-menu-da-escuta">
        <legend className="rotulo-tecnico">{t("chatETelas.indicadorDaEscuta.language")}</legend>
        {IDIOMAS.map(({ valor, rotulo, explicacao }) => (
          <label key={valor} className="opcao-do-menu-da-escuta" title={explicacao}>
            <input
              type="radio"
              name={`${nomeDoGrupo}-idioma`}
              value={valor}
              checked={preferenciasDaTela.idioma === valor}
              onChange={() => mudarIdioma(valor)}
            />
            {rotulo}
          </label>
        ))}
      </fieldset>
      <fieldset className="grupo-do-menu-da-escuta">
        <legend className="rotulo-tecnico">{t("chatETelas.indicadorDaEscuta.enginePriority")}</legend>
        {PRIORIDADES.map(({ valor, rotulo, explicacao }) => (
          <label key={valor} className="opcao-do-menu-da-escuta" title={explicacao}>
            <input
              type="radio"
              name={`${nomeDoGrupo}-prioridade`}
              value={valor}
              checked={preferenciasDaTela.prioridadeDoMotor === valor}
              onChange={() => mudarPrioridadeDoMotor(valor)}
            />
            {rotulo}
          </label>
        ))}
      </fieldset>
    </div>
  );
}

/**
 * Ao lado do olho, com a escuta ligada: uma pílula pequena em que o ponto
 * pulsa enquanto o áudio do computador é escutado e fica parado na pausa; ao
 * lado, o selo do motor ("GPU · base · q4"). O rótulo ("escutando"…) fica só
 * para leitor de tela (a barra do chat é estreita), menos baixando, quando
 * mostra o progresso com o total ("baixando o modelo 45% de 199 MB"). Clicar
 * no selo abre o menu da escuta (Automático, idioma e prioridade do motor),
 * que fecha no Esc, ao clicar fora ou no próprio selo. O botão ao lado alterna
 * pausar e retomar (aria-pressed = pausada); com erro, ele tenta de novo.
 */
export function IndicadorDaEscuta({
  situacao,
  progressoDoDownload,
  download,
  motor,
  erro,
  pausar,
  retomar,
  automatico,
  alternarAutomatico,
  preferenciasDaTela,
  mudarIdioma,
  mudarPrioridadeDoMotor,
  nomeDoMotorDaEscuta,
}: Props) {
  const [aberto, setAberto] = useState(false);
  const raiz = useRef<HTMLSpanElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const idDoMenu = useId();
  const visivel = !SEM_INDICADOR.has(situacao);

  useEffect(() => {
    if (!aberto) {
      return undefined;
    }
    const aoApertarFora = (evento: PointerEvent) => {
      if (evento.target instanceof Node && raiz.current?.contains(evento.target) !== true) {
        setAberto(false);
      }
    };
    document.addEventListener("pointerdown", aoApertarFora);
    return () => document.removeEventListener("pointerdown", aoApertarFora);
  }, [aberto]);

  if (!visivel) {
    return null;
  }

  const aoTeclar = (evento: KeyboardEvent<HTMLSpanElement>) => {
    if (aberto && evento.key === "Escape") {
      // Só fecha o menu: o Esc não chega ao chat (que ocultaria a conversa).
      evento.stopPropagation();
      setAberto(false);
      botao.current?.focus();
    }
  };

  const baixando = downloadDe({ download, progressoDoDownload });
  const pausada = situacao === "pausada";
  const comBotao = situacao === "escutando" || pausada;
  return (
    <span
      ref={raiz}
      className={`indicador-da-escuta indicador-da-escuta-${situacao}`}
      data-testid="indicador-da-escuta"
      onKeyDown={aoTeclar}
    >
      <button
        ref={botao}
        type="button"
        className="abrir-menu-da-escuta"
        title={explicacaoDa(situacao, erro, baixando, nomeDoMotorDaEscuta)}
        aria-label={t("chatETelas.indicadorDaEscuta.listeningControls")}
        aria-haspopup="true"
        aria-expanded={aberto}
        aria-controls={aberto ? idDoMenu : undefined}
        onClick={() => setAberto((atual) => !atual)}
      >
        <span className="ponto-da-escuta" aria-hidden="true" />
        <span className="rotulo-da-escuta" aria-live="polite">
          {rotuloDa(situacao, baixando)}
        </span>
        {motor !== null && (
          <span
            className={`selo-do-motor-no-indicador selo-do-motor-no-indicador-${tipoDoDispositivo(motor.dispositivo).toLowerCase()}`}
            title={explicacaoDoMotor(motor)}
            data-testid="selo-do-motor"
          >
            {rotuloDoMotor(motor)}
          </span>
        )}
        {motor !== null && nomeCurtoDoModelo(motor.modelo) === "base" && (
          <span
            className="aviso-de-precisao-baixa"
            style={{ color: "var(--warning)" }}
            title={AVISO_DE_PRECISAO_BAIXA}
            aria-label={AVISO_DE_PRECISAO_BAIXA}
            role="img"
            data-testid="aviso-de-precisao-baixa"
          >
            !
          </span>
        )}
      </button>
      {comBotao && (
        <button
          type="button"
          className="botao-da-escuta"
          aria-label={t("chatETelas.indicadorDaEscuta.pauseListening")}
          aria-pressed={pausada}
          title={pausada ? t("chatETelas.indicadorDaEscuta.resumeListening") : t("chatETelas.indicadorDaEscuta.pauseListening")}
          onClick={pausada ? retomar : pausar}
        >
          <IconeDoIndicador tipo={pausada ? "retomar" : "pausar"} />
        </button>
      )}
      {situacao === "erro" && (
        <button
          type="button"
          className="botao-da-escuta"
          aria-label={t("chatETelas.indicadorDaEscuta.tryListeningAgain")}
          title={t("chatETelas.indicadorDaEscuta.tryListeningAgain")}
          onClick={retomar}
        >
          <IconeDoIndicador tipo="repetir" />
        </button>
      )}
      {aberto && (
        <MenuDaEscuta
          id={idDoMenu}
          automatico={automatico}
          alternarAutomatico={alternarAutomatico}
          preferenciasDaTela={preferenciasDaTela}
          mudarIdioma={mudarIdioma}
          mudarPrioridadeDoMotor={mudarPrioridadeDoMotor}
        />
      )}
    </span>
  );
}
