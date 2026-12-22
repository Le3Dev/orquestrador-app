import { useCallback, useEffect, useRef, useState } from "react";

import { t, type ChaveDeTexto } from "../../i18n";

import { api, mensagemDeErro } from "../../shared/api/cliente";
import { ConexoesDeEventos, type FonteDeEventos } from "../../shared/api/ConexoesDeEventos";
import { apiDaVoz, type ConfiguracaoDaVoz } from "../../shared/api/voz";
import { LIMIAR_DE_SILENCIO } from "../../shared/ditado/gravacao";
import { useDitado } from "../../shared/ditado/useDitado";
import { ponteDaVoz, rodandoNoMac, type ApiDaVozNaPonte } from "../../shared/ponteDoDesktop";
import { AjustesDaVoz } from "./AjustesDaVoz";
import { ANDAMENTO_INICIAL, alvoDaPermissao, aplicarEventoDaVoz, type Andamento } from "./andamento";
import { calar, falarPrimeiraFrase } from "./fala";

/** Silêncio depois de falar que encerra a gravação sozinho. */
const SILENCIO_PARA_PARAR_MS = 1_500;
/** Quanto tempo o texto entendido fica na tela (com Cancelar) antes de ir. */
const TEMPO_DE_CONFIRMACAO_MS = 1_000;
/** Depois de concluir, o painel se esconde sozinho (se o mouse não estiver sobre ele). */
const TEMPO_PARA_ESCONDER_MS = 6_000;
const INTERVALO_DO_NIVEL_MS = 100;
const BARRAS_DA_ONDA = 7;

type Etapa = "pronto" | "ouvindo" | "confirmando" | "enviando" | "andamento" | "erro";

interface Props {
  ponte: ApiDaVozNaPonte;
  /** Para os testes: troca o `EventSource` por um falso. */
  criarFonte?: (endereco: string) => FonteDeEventos;
}

/** A tela `?tela=voz`: o painel quando a ponte do app existe; no navegador comum, só um aviso. */
export function TelaDeVoz() {
  const ponte = ponteDaVoz();
  if (ponte === null) {
    return (
      <main className="voz-tela">
        <p className="alert alert-info voz-aviso" role="status">
          {t("voz.soNoApp")}
        </p>
      </main>
    );
  }
  return (
    <main className="voz-tela">
      <PainelDeVoz ponte={ponte} />
    </main>
  );
}

/**
 * O painel flutuante do comando por voz: o atalho global começa a ouvir; ao
 * soltar (ou depois de um silêncio) transcreve, mostra o texto, envia ao
 * Orquestrador da voz e acompanha o andamento até a resposta.
 */
export function PainelDeVoz({ ponte, criarFonte }: Props) {
  const [etapa, setEtapa] = useState<Etapa>("pronto");
  const [textoEntendido, setTextoEntendido] = useState("");
  const [andamento, setAndamento] = useState<Andamento>(ANDAMENTO_INICIAL);
  const [erro, setErro] = useState<string | null>(null);
  const [nivel, setNivel] = useState(0);
  const [configuracao, setConfiguracao] = useState<ConfiguracaoDaVoz | null>(null);
  const [ajustesAbertos, setAjustesAbertos] = useState(false);
  const [respondendo, setRespondendo] = useState(false);
  const [erroDaPermissao, setErroDaPermissao] = useState<string | null>(null);

  const etapaRef = useRef<Etapa>("pronto");
  const andamentoRef = useRef<Andamento>(ANDAMENTO_INICIAL);
  const configuracaoRef = useRef<ConfiguracaoDaVoz | null>(null);
  const orquestradorIdRef = useRef<string | null>(null);
  const enviadoEmRef = useRef(0);
  const sequencias = useRef(new Map<string, number>());
  const confirmacao = useRef<ReturnType<typeof setTimeout> | null>(null);
  const esconder = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mouseSobre = useRef(false);
  const fecharAoSair = useRef(false);
  const capturandoAtalho = useRef(false);
  const ditadoAtivo = useRef(false);
  const falou = useRef(false);
  const ultimaVoz = useRef(0);
  /** O Electron já sabe que o painel não está ouvindo (o próximo aperto do atalho volta a começar). */
  const electronSabeQueParou = useRef(true);

  const mudarEtapa = useCallback((nova: Etapa) => {
    etapaRef.current = nova;
    setEtapa(nova);
  }, []);

  const limparTimers = useCallback(() => {
    if (confirmacao.current !== null) clearTimeout(confirmacao.current);
    if (esconder.current !== null) clearTimeout(esconder.current);
    confirmacao.current = null;
    esconder.current = null;
    fecharAoSair.current = false;
  }, []);

  const fechar = useCallback(() => {
    limparTimers();
    void Promise.resolve(ponte.fechar()).catch((motivo: unknown) => console.error("Não foi possível esconder o painel de voz:", motivo));
  }, [ponte, limparTimers]);

  /** O painel parou de ouvir por conta própria: avisa o Electron uma vez (não quando a parada veio do atalho). */
  const informarQueParou = useCallback(() => {
    if (electronSabeQueParou.current) return;
    electronSabeQueParou.current = true;
    void Promise.resolve(ponte.informarParou()).catch((motivo: unknown) =>
      console.error("Não foi possível avisar que o painel de voz parou:", motivo),
    );
  }, [ponte]);

  const agendarEsconder = useCallback(() => {
    if (esconder.current !== null) clearTimeout(esconder.current);
    esconder.current = setTimeout(() => {
      esconder.current = null;
      if (mouseSobre.current) fecharAoSair.current = true;
      else fechar();
    }, TEMPO_PARA_ESCONDER_MS);
  }, [fechar]);

  const mudarAndamento = useCallback(
    (novo: Andamento) => {
      const anterior = andamentoRef.current;
      andamentoRef.current = novo;
      setAndamento(novo);
      if (novo.etapa === "concluido" && anterior.etapa !== "concluido") {
        if (configuracaoRef.current?.respostaFalada === true) falarPrimeiraFrase(novo.resposta);
        agendarEsconder();
      }
    },
    [agendarEsconder],
  );

  // A conexão nasce uma vez; o tratamento do andamento usa sempre a função mais nova.
  const mudarAndamentoRef = useRef(mudarAndamento);
  mudarAndamentoRef.current = mudarAndamento;

  const [conexoes] = useState(
    () =>
      new ConexoesDeEventos(
        {
          aoReceber: (orquestradorId, evento) => {
            sequencias.current.set(orquestradorId, Math.max(sequencias.current.get(orquestradorId) ?? 0, evento.sequencia));
            if (orquestradorId !== orquestradorIdRef.current || etapaRef.current !== "andamento") return;
            const novo = aplicarEventoDaVoz(andamentoRef.current, evento, enviadoEmRef.current);
            if (novo !== andamentoRef.current) mudarAndamentoRef.current(novo);
          },
          aoSinal: () => undefined,
          aoMudarSituacao: () => undefined,
          ultimaSequencia: (orquestradorId) => sequencias.current.get(orquestradorId) ?? 0,
        },
        criarFonte,
      ),
  );

  useEffect(() => () => conexoes.fecharTodas(), [conexoes]);

  const enviar = useCallback(
    async (texto: string) => {
      mudarEtapa("enviando");
      enviadoEmRef.current = Date.now();
      try {
        const { orquestradorId } = await apiDaVoz.enviarPedido(texto);
        if (etapaRef.current !== "enviando") return;
        orquestradorIdRef.current = orquestradorId;
        andamentoRef.current = ANDAMENTO_INICIAL;
        setAndamento(ANDAMENTO_INICIAL);
        mudarEtapa("andamento");
        conexoes.sincronizar(new Set([orquestradorId]));
      } catch (motivo) {
        if (etapaRef.current !== "enviando") return;
        setErro(mensagemDeErro(motivo));
        mudarEtapa("erro");
      }
    },
    [conexoes, mudarEtapa],
  );

  const aoTranscrever = useCallback(
    (texto: string) => {
      if (etapaRef.current !== "ouvindo") return;
      const limpo = texto.trim();
      if (limpo === "") return;
      informarQueParou();
      setTextoEntendido(limpo);
      mudarEtapa("confirmando");
      confirmacao.current = setTimeout(() => {
        confirmacao.current = null;
        void enviar(limpo);
      }, TEMPO_DE_CONFIRMACAO_MS);
    },
    [enviar, informarQueParou, mudarEtapa],
  );

  const ditado = useDitado(aoTranscrever);
  const ditadoRef = useRef(ditado);
  ditadoRef.current = ditado;

  // A gravação terminou sem texto (silêncio ou falha): avisa em vez de ficar "ouvindo".
  useEffect(() => {
    if (etapaRef.current === "ouvindo") {
      if (ditado.erro !== null) {
        informarQueParou();
        setErro(ditado.erro);
        mudarEtapa("erro");
      } else if (ditado.fase === "parado" && ditadoAtivo.current) {
        informarQueParou();
        setErro(t("voz.naoEntendi"));
        mudarEtapa("erro");
      }
    }
    ditadoAtivo.current = ditado.fase !== "parado";
  }, [ditado.fase, ditado.erro, informarQueParou, mudarEtapa]);

  // Enquanto grava: o nível da onda e o silêncio depois da fala, que encerra sozinho.
  useEffect(() => {
    if (etapa !== "ouvindo" || ditado.fase !== "gravando") return;
    const intervalo = setInterval(() => {
      const atual = ditadoRef.current.lerNivel() ?? 0;
      setNivel(atual);
      const agora = Date.now();
      if (atual > LIMIAR_DE_SILENCIO) {
        falou.current = true;
        ultimaVoz.current = agora;
      } else if (falou.current && agora - ultimaVoz.current >= SILENCIO_PARA_PARAR_MS) {
        clearInterval(intervalo);
        informarQueParou();
        ditadoRef.current.alternar();
      }
    }, INTERVALO_DO_NIVEL_MS);
    return () => clearInterval(intervalo);
  }, [etapa, ditado.fase, informarQueParou]);

  const cancelar = useCallback(() => {
    calar();
    limparTimers();
    informarQueParou();
    ditadoRef.current.descartar();
    setTextoEntendido("");
    setErro(null);
    mudarEtapa("pronto");
    fechar();
  }, [fechar, informarQueParou, limparTimers, mudarEtapa]);

  // Os avisos do atalho global e o Esc.
  useEffect(() => {
    const comecar = () => {
      calar();
      limparTimers();
      setTextoEntendido("");
      setErro(null);
      setErroDaPermissao(null);
      setNivel(0);
      falou.current = false;
      ultimaVoz.current = Date.now();
      electronSabeQueParou.current = false;
      mudarEtapa("ouvindo");
      if (ditadoRef.current.fase === "parado") ditadoRef.current.alternar();
    };
    const parar = () => {
      // Quem mandou parar foi o próprio atalho: o Electron já sabe.
      electronSabeQueParou.current = true;
      if (etapaRef.current === "ouvindo" && ditadoRef.current.fase === "gravando") ditadoRef.current.alternar();
    };
    const aoTeclar = (evento: KeyboardEvent) => {
      if (evento.key === "Escape" && !capturandoAtalho.current) cancelar();
    };
    const pararDeComecar = ponte.aoComecar(comecar);
    const pararDeParar = ponte.aoParar(parar);
    window.addEventListener("keydown", aoTeclar);
    return () => {
      pararDeComecar();
      pararDeParar();
      window.removeEventListener("keydown", aoTeclar);
    };
  }, [ponte, cancelar, limparTimers, mudarEtapa]);

  useEffect(() => {
    let vivo = true;
    apiDaVoz.lerConfiguracao().then(
      (lida) => {
        if (!vivo) return;
        configuracaoRef.current = lida;
        setConfiguracao(lida);
      },
      (motivo: unknown) => console.error("Não foi possível ler os ajustes da voz:", motivo),
    );
    return () => {
      vivo = false;
    };
  }, []);

  useEffect(() => limparTimers, [limparTimers]);

  const aoMudarConfiguracao = useCallback((nova: ConfiguracaoDaVoz) => {
    configuracaoRef.current = nova;
    setConfiguracao(nova);
  }, []);

  const aoCapturar = useCallback((capturando: boolean) => {
    capturandoAtalho.current = capturando;
  }, []);

  const responderPermissao = async (resolucao: "permitida" | "recusada") => {
    const atual = andamentoRef.current;
    const orquestradorId = orquestradorIdRef.current;
    if (atual.etapa !== "permissao" || orquestradorId === null) return;
    setRespondendo(true);
    setErroDaPermissao(null);
    try {
      await api.resolverPermissao(orquestradorId, atual.pedido.id, resolucao);
      if (andamentoRef.current !== atual) return;
      mudarAndamento(
        resolucao === "permitida"
          ? { etapa: "trabalhando", turnoId: atual.turnoId, atividade: null }
          : { etapa: "concluido", turnoId: atual.turnoId, resposta: t("voz.recusada") },
      );
    } catch (motivo) {
      setErroDaPermissao(mensagemDeErro(motivo));
    } finally {
      setRespondendo(false);
    }
  };

  const gravando = etapa === "ouvindo" && (ditado.fase === "gravando" || ditado.fase === "pedindo-microfone");
  const transcrevendo = etapa === "ouvindo" && ditado.fase === "transcrevendo";
  const estadoVisual =
    etapa === "andamento" ? andamento.etapa : transcrevendo ? "transcrevendo" : gravando ? "ouvindo" : etapa;

  const titulo: Record<string, ChaveDeTexto> = {
    pronto: "voz.titulo.pronto",
    ouvindo: "voz.titulo.ouvindo",
    transcrevendo: "voz.titulo.transcrevendo",
    confirmando: "voz.titulo.confirmando",
    enviando: "voz.titulo.enviando",
    trabalhando: "voz.titulo.trabalhando",
    permissao: "voz.titulo.permissao",
    concluido: "voz.titulo.concluido",
    erro: "voz.titulo.erro",
  };
  const chaveDoTitulo = titulo[estadoVisual];

  return (
    <div
      className="card voz-painel"
      data-estado={estadoVisual}
      onMouseEnter={() => {
        mouseSobre.current = true;
      }}
      onMouseLeave={() => {
        mouseSobre.current = false;
        if (fecharAoSair.current) fechar();
      }}
    >
      <header className="voz-topo">
        <span className="voz-indicador" aria-hidden="true">
          {estadoVisual === "ouvindo"
            ? Array.from({ length: BARRAS_DA_ONDA }, (_, indice) => (
                <span
                  key={indice}
                  className="voz-barra"
                  style={{ transform: `scaleY(${Math.max(0.15, Math.min(1, nivel * (0.6 + 0.4 * Math.sin(indice + 1))))})` }}
                />
              ))
            : <span className="voz-ponto" />}
        </span>
        <h1 className="voz-titulo" role="status">
          {chaveDoTitulo !== undefined ? t(chaveDoTitulo) : ""}
        </h1>
        <button
          type="button"
          className="btn btn-outline btn-sm voz-icone"
          aria-label={t("voz.ajustes")}
          aria-expanded={ajustesAbertos}
          onClick={() => setAjustesAbertos((abertos) => !abertos)}
        >
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <path
              fill="currentColor"
              d="M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.3 7.3 0 0 0-1.7-1L15 3h-4l-.4 2.7a7.3 7.3 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.3 7.3 0 0 0 1.7 1L11 21h4l.4-2.7a7.3 7.3 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z"
            />
          </svg>
        </button>
        <button type="button" className="btn btn-outline btn-sm voz-icone" aria-label={t("voz.fecharEsc")} onClick={cancelar}>
          ×
        </button>
      </header>

      <div className="voz-corpo">
        {(etapa === "confirmando" || etapa === "enviando" || etapa === "andamento") && textoEntendido !== "" && (
          <p className="voz-entendido" aria-live="polite">
            “{textoEntendido}”
          </p>
        )}

        {etapa === "confirmando" && (
          <button type="button" className="btn btn-outline btn-sm" onClick={cancelar}>
            {t("comum.cancelar")}
          </button>
        )}

        {gravando && (
          <button type="button" className="btn btn-outline btn-sm" onClick={cancelar}>
            {t("comum.cancelar")}
          </button>
        )}

        {etapa === "andamento" && andamento.etapa === "trabalhando" && andamento.atividade !== null && (
          <p className="voz-atividade">{andamento.atividade}</p>
        )}

        {etapa === "andamento" && andamento.etapa === "permissao" && (
          <div className="voz-permissao" role="group" aria-label={t("voz.pedidoDePermissao")}>
            {andamento.resposta !== "" && <p className="voz-resposta">{andamento.resposta}</p>}
            <p className="voz-permissao-texto">
              {t("voz.possoUsar")} <strong>{alvoDaPermissao(andamento.pedido)}</strong>? {andamento.pedido.motivo}
            </p>
            <div className="voz-acoes">
              <button type="button" className="btn btn-cta btn-sm" disabled={respondendo} onClick={() => void responderPermissao("permitida")}>
                {t("voz.permitir")}
              </button>
              <button type="button" className="btn btn-outline btn-sm" disabled={respondendo} onClick={() => void responderPermissao("recusada")}>
                {t("voz.agoraNao")}
              </button>
            </div>
            {erroDaPermissao !== null && (
              <p className="alert alert-error" role="alert">
                {erroDaPermissao}
              </p>
            )}
          </div>
        )}

        {etapa === "andamento" && andamento.etapa === "concluido" && (
          <p className="voz-resposta" aria-live="polite">
            {andamento.resposta}
          </p>
        )}

        {etapa === "andamento" && andamento.etapa === "erro" && (
          <p className="alert alert-error" role="alert">
            {andamento.mensagem}
          </p>
        )}

        {etapa === "erro" && erro !== null && (
          <p className="alert alert-error" role="alert">
            {erro}
          </p>
        )}
      </div>

      {ajustesAbertos && (
        <AjustesDaVoz
          ponte={ponte}
          configuracao={configuracao}
          aoMudarConfiguracao={aoMudarConfiguracao}
          aoCapturar={aoCapturar}
          noMac={rodandoNoMac()}
        />
      )}
    </div>
  );
}
