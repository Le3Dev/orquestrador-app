import { type KeyboardEvent as EventoDeTeclado, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import {
  avisoDosOrquestradoresTrabalhando,
  avisoDosPedidosEmAndamento,
  percentualDoDownload,
  resumirMensagem,
  textoDaEspera,
  textoDaEtapa,
} from "../../shared/atualizacao";
import type { JanelaDaCota, LeituraDeMemoria, SituacaoDoOrquestrador } from "../../shared/api/tipos";
import type { AjustesDoAplicativo } from "../../shared/hooks/useAjustesDoAplicativo";
import { useAtualizacao } from "../../shared/hooks/useAtualizacao";
import {
  type EstiloDosControlesDasJanelas,
  type PreferenciaDeTema,
  usePreferenciasDaTela,
} from "../../shared/hooks/usePreferenciasDaTela";
import { tocarSomDaPergunta, tocarSomDoErro, tocarSomDoTermino } from "../../shared/canvas/somDaPergunta";
import { definirIdioma, type Idioma, obterEscolhaDoIdioma, t } from "../../i18n";
import "../../theme/configuracoes-do-app.css";
import { Dica } from "../Dica";
import { IconeFechar } from "../Icones";
import { AbaDaConta } from "./AbaDaConta";
import { AbaDePadroesDasConfiguracoes } from "./AbaDePadroesDasConfiguracoes";
import { AbaDosAgentes } from "./AbaDosAgentes";
import { AbaDeIntegracoes } from "./AbaDeIntegracoes";
import { AbaDoSistema } from "./AbaDoSistema";
import { useEhModoSimples } from "../simples/navegacao";
import { DetalhesDoErro, ErroCompacto } from "./AvisoDeAtualizacao";
import {
  InterruptorDaConfiguracao,
  LinhaDaConfiguracao,
  type OpcaoDoSegmentado,
  SegmentadoDaConfiguracao,
} from "./ControlesDasConfiguracoes";

/** As abas, pelo assunto que a pessoa procura. */
export type AbaDasConfiguracoes = "orquestradores" | "motores" | "uso" | "conexoes" | "aparencia" | "conta";

/** Os ids de antes da reorganização: quem ainda os passa cai na aba nova certa. */
export type IdAntigoDaAba = "padroes" | "agentes" | "sistema" | "integracoes" | "atualizacao";

const ABAS: readonly { aba: AbaDasConfiguracoes; rotulo: string }[] = [
  { aba: "orquestradores", rotulo: t("canvasConfiguracoes.abas.orquestradores") },
  { aba: "motores", rotulo: t("canvasConfiguracoes.abas.motores") },
  { aba: "uso", rotulo: t("canvasConfiguracoes.abas.uso") },
  { aba: "conexoes", rotulo: t("canvasConfiguracoes.abas.conexoes") },
  { aba: "aparencia", rotulo: t("canvasConfiguracoes.abas.aparencia") },
  { aba: "conta", rotulo: t("canvasConfiguracoes.abas.conta") },
];

const ABAS_DO_MODO_SIMPLES: readonly AbaDasConfiguracoes[] = ["conexoes", "aparencia", "conta"];

const ABA_DO_ID_ANTIGO: Record<IdAntigoDaAba, AbaDasConfiguracoes> = {
  padroes: "orquestradores",
  agentes: "motores",
  sistema: "uso",
  integracoes: "conexoes",
  atualizacao: "conta",
};

/** A aba nova de um id (novo ou antigo); o que não existe vale Orquestradores. */
function resolverAbaDasConfiguracoes(id: string | undefined): AbaDasConfiguracoes {
  const nova = ABAS.find((item) => item.aba === id)?.aba;
  if (nova !== undefined) {
    return nova;
  }
  return id !== undefined && Object.hasOwn(ABA_DO_ID_ANTIGO, id)
    ? ABA_DO_ID_ANTIGO[id as IdAntigoDaAba]
    : "orquestradores";
}

/** O topo do painel por padrão: logo abaixo da ilha da direita (topo 16 + altura 50 + respiro de 8). */
const TOPO_PADRAO = 74;

interface Props {
  /** Os Ajustes do app desktop (pastas e Claude Code). */
  ajustes: AjustesDoAplicativo;
  aberto: boolean;
  aoFechar: () => void;
  /** A aba que abre selecionada (aceita os ids antigos); o que não existe vale Orquestradores. */
  abaInicial?: AbaDasConfiguracoes | IdAntigoDaAba;
  /** Fallback da aba Uso: o status antigo, mostrado no topo quando não há `memoria`. */
  sistema?: ReactNode;
  /** A leitura de memória do servidor (anel, nível e barra da aba Uso). */
  memoria?: LeituraDeMemoria | null;
  /** As janelas da cota por motor (aba Uso); nulo até o primeiro pedido. */
  cota?: JanelaDaCota[] | null;
  /** Os orquestradores da tabela de uso da aba Uso. */
  orquestradores?: { id: string; nome: string; situacao: SituacaoDoOrquestrador }[];
  /** Quantos orquestradores estão abertos no canvas (rodapé da tabela da aba Uso); sem ele, só o limite. */
  abertos?: number;
  /** Pedidos rodando agora: reiniciar para instalar a atualização os cancela. */
  pedidosEmAndamento?: number;
  /** Depois de salvar as instruções gerais: a página recarrega o que depende delas. */
  aoSalvarInstrucoes?: () => void;
  /** Distância do topo do contêiner, em px (há notificações empilhadas no canto). */
  topo?: number;
}

/**
 * Configurações do app como painel com abas (Orquestradores, Motores, Uso, Conexões,
 * Aparência e Conta), à direita da área do canvas: o contêiner é `relative` e o painel
 * se posiciona sozinho, com 540 px, abaixo da ilha da direita. Esc e o botão
 * fechar chamam `aoFechar`; o foco vai para a aba ao abrir e volta para quem
 * abriu ao fechar. Fechado, não renderiza nada.
 */
export function ConfiguracoesDoApp(props: Props) {
  return props.aberto ? <PainelAberto {...props} /> : null;
}

function PainelAberto({
  ajustes,
  aoFechar,
  abaInicial,
  sistema,
  memoria = null,
  cota = null,
  orquestradores,
  abertos,
  pedidosEmAndamento = 0,
  aoSalvarInstrucoes,
  topo = TOPO_PADRAO,
}: Props) {
  // Modo Simples: só Conexões, Aparência e Conta (os padrões técnicos, as IAs e o uso ficam no Avançado).
  const simples = useEhModoSimples();
  const abas = simples ? ABAS.filter((item) => ABAS_DO_MODO_SIMPLES.includes(item.aba)) : ABAS;
  const [aba, setAba] = useState<AbaDasConfiguracoes>(() => {
    const resolvida = resolverAbaDasConfiguracoes(abaInicial);
    return simples && !ABAS_DO_MODO_SIMPLES.includes(resolvida) ? "conexoes" : resolvida;
  });
  const id = useId();
  const painel = useRef<HTMLElement>(null);
  const corpo = useRef<HTMLDivElement>(null);
  const botoesDasAbas = useRef(new Map<AbaDasConfiguracoes, HTMLButtonElement>());
  const idDaAba = (item: AbaDasConfiguracoes) => `${id}-aba-${item}`;
  const idDoPainelDaAba = (item: AbaDasConfiguracoes) => `${id}-painel-${item}`;

  // O foco vai para a aba ativa ao abrir e volta para quem abriu ao fechar.
  useEffect(() => {
    const quemAbriu = document.activeElement;
    (botoesDasAbas.current.get(aba) ?? painel.current)?.focus({ preventScroll: true });
    return () => {
      if (quemAbriu instanceof HTMLElement && quemAbriu !== document.body && quemAbriu.isConnected) {
        quemAbriu.focus({ preventScroll: true });
      }
    };
    // Só na abertura e no fechamento: trocar de aba não rouba o foco de volta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // O corpo rola junto para todas as abas: cada aba abre no topo, e não onde a anterior estava.
  useLayoutEffect(() => {
    if (corpo.current !== null) {
      corpo.current.scrollTop = 0;
    }
  }, [aba]);

  // Esc fecha. Só o Esc dado no painel (ou sem nada focado): o painel não é
  // modal, e um Esc num terminal ou num menu aberto não pode fechá-lo.
  useEffect(() => {
    function aoTeclar(evento: KeyboardEvent) {
      const alvo = evento.target;
      const noPainel = alvo === document.body || (alvo instanceof Node && painel.current?.contains(alvo) === true);
      if (evento.key === "Escape" && !evento.defaultPrevented && noPainel) {
        aoFechar();
      }
    }
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [aoFechar]);

  const aoTeclarNasAbas = (evento: EventoDeTeclado<HTMLButtonElement>, indice: number) => {
    let destino: number;
    switch (evento.key) {
      case "ArrowRight":
        destino = (indice + 1) % abas.length;
        break;
      case "ArrowLeft":
        destino = (indice - 1 + abas.length) % abas.length;
        break;
      case "Home":
        destino = 0;
        break;
      case "End":
        destino = abas.length - 1;
        break;
      default:
        return;
    }
    evento.preventDefault();
    const proxima = abas[destino]?.aba;
    if (proxima === undefined) {
      return;
    }
    setAba(proxima);
    botoesDasAbas.current.get(proxima)?.focus();
  };

  return (
    <section
      ref={painel}
      tabIndex={-1}
      aria-label={t("canvasConfiguracoes.app.configuracoes")}
      className="configuracoes-do-app painel-flutuante vidro-modal surgir no-drag"
      style={{ top: topo, maxHeight: `calc(100% - ${topo + 16}px)` }}
    >
      <header className="configuracoes-do-app-cabecalho">
        <div className="min-w-0">
          <h2 className="text-[16px]">{t("canvasConfiguracoes.app.configuracoes")}</h2>
        </div>
        <button type="button" className="botao-icone shrink-0" aria-label={t("canvasConfiguracoes.app.fecharConfiguracoes")} title={t("canvasConfiguracoes.app.fecharEsc")} onClick={aoFechar}>
          <IconeFechar tamanho={16} />
        </button>
      </header>

      <div className="configuracoes-do-app-abas" role="tablist" aria-label={t("canvasConfiguracoes.app.secoes")}>
        {abas.map((item, indice) => (
          <button
            key={item.aba}
            ref={(elemento) => {
              if (elemento === null) {
                botoesDasAbas.current.delete(item.aba);
              } else {
                botoesDasAbas.current.set(item.aba, elemento);
              }
            }}
            id={idDaAba(item.aba)}
            type="button"
            role="tab"
            aria-selected={aba === item.aba}
            aria-controls={idDoPainelDaAba(item.aba)}
            tabIndex={aba === item.aba ? 0 : -1}
            onClick={() => setAba(item.aba)}
            onKeyDown={(evento) => aoTeclarNasAbas(evento, indice)}
          >
            {item.rotulo}
          </button>
        ))}
      </div>

      <div ref={corpo} className="configuracoes-do-app-corpo custom-scrollbar">
        {/* Orquestradores fica montada mesmo em outra aba: trocar de aba não perde o que está sendo editado. */}
        {!simples && (
          <div
            role="tabpanel"
            id={idDoPainelDaAba("orquestradores")}
            aria-labelledby={idDaAba("orquestradores")}
            hidden={aba !== "orquestradores"}
            className="configuracoes-do-app-aba"
          >
            <AbaDePadroesDasConfiguracoes aoSalvar={aoSalvarInstrucoes} ajustes={ajustes} />
          </div>
        )}
        {aba !== "orquestradores" && (
          <div
            role="tabpanel"
            id={idDoPainelDaAba(aba)}
            aria-labelledby={idDaAba(aba)}
            className="configuracoes-do-app-aba"
          >
            {aba === "motores" && <AbaDosAgentes />}
            {aba === "uso" && (
              <AbaDoSistema
                cota={cota}
                sistema={sistema}
                memoria={memoria}
                orquestradores={orquestradores}
                abertos={abertos}
              />
            )}
            {aba === "conexoes" && <AbaDeIntegracoes />}
            {aba === "aparencia" && <AbaDeAparencia />}
            {aba === "conta" && (
              <>
                <AbaDaConta />
                <h3 className="cfgapp-titulo">{t("canvasConfiguracoes.app.versao")}</h3>
                <SecaoDaVersao pedidosEmAndamento={pedidosEmAndamento} />
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

// ---------------- Conta: Versão ----------------

/** "0.2.1" (sem o "v" que algumas versões trazem). */
function semPrefixo(versao: string): string {
  return versao.trim().replace(/^v/i, "");
}

/** A seção Versão da aba Conta: a versão do app, o estado da atualização e procurar ou instalar. */
function SecaoDaVersao({ pedidosEmAndamento }: { pedidosEmAndamento: number }) {
  const { estado, erroAoInstalar, suportaEspera, verificar, instalarAgora, instalarQuandoLivre, cancelarEspera } =
    useAtualizacao();
  const [confirmando, setConfirmando] = useState(false);
  /** Ponte nova: quantos orquestradores fizeram o app recusar o reinício (null: não recusou). */
  const [trabalhando, setTrabalhando] = useState<number | null>(null);
  // Se os pedidos terminam com a confirmação na tela, ela some e reiniciar fica direto.
  const pedirConfirmacao = confirmando && pedidosEmAndamento > 0;
  if (trabalhando !== null && estado?.situacao !== "pronta") {
    // Ajuste durante o render: saiu de "pronta" (reiniciou, passou a aguardar…), a pergunta some.
    setTrabalhando(null);
  }

  if (estado === null) {
    return (
      <div className="cfgapp-cartao">
        <LinhaDaConfiguracao titulo={t("canvasConfiguracoes.app.atualizacoesAuto")} descricao={t("canvasConfiguracoes.app.soNoAppInstalado")} />
      </div>
    );
  }

  const versaoAtual = semPrefixo(estado.versaoAtual);
  const titulo = versaoAtual === "" ? t("canvasConfiguracoes.app.versaoDoApp") : t("canvasConfiguracoes.app.versaoN", { versao: versaoAtual });
  const versaoNova = estado.versaoNova === null ? t("canvasConfiguracoes.app.aNovaVersao") : t("canvasConfiguracoes.app.aVersaoN", { versao: semPrefixo(estado.versaoNova) });
  const versaoNovaNoInicio = versaoNova.charAt(0).toUpperCase() + versaoNova.slice(1);
  const percentual = percentualDoDownload(estado.progresso);
  const comPercentual = percentual === null ? "" : ` (${percentual}%)`;
  const etapa = textoDaEtapa(estado.etapa);
  const podeVerificar = estado.situacao === "em-dia" || estado.situacao === "erro";
  // No Mac a mensagem de erro pode ser o fim do log: a descrição leva só a primeira linha.
  const erro = estado.situacao === "erro" && estado.mensagemDeErro !== null ? resumirMensagem(estado.mensagemDeErro) : null;

  let descricao: ReactNode;
  switch (estado.situacao) {
    case "indisponivel":
      descricao = t("canvasConfiguracoes.app.atualizacaoSoNoApp");
      break;
    case "verificando":
      descricao = etapa ?? t("canvasConfiguracoes.app.procurando");
      break;
    case "em-dia":
      descricao = t("canvasConfiguracoes.app.naMaisRecente");
      break;
    case "baixando":
      descricao =
        etapa === null
          ? t("canvasConfiguracoes.app.baixando", { versao: versaoNova, pct: comPercentual })
          : t("canvasConfiguracoes.app.preparando", { versao: versaoNova, etapa, pct: comPercentual });
      break;
    case "pronta":
      descricao = t("canvasConfiguracoes.app.prontaInstala", { versao: versaoNovaNoInicio });
      break;
    case "aguardando":
      descricao = t("canvasConfiguracoes.app.prontaEspera", { versao: versaoNovaNoInicio, espera: textoDaEspera(estado.orquestradoresTrabalhando) });
      break;
    case "erro":
      descricao = erro === null || erro.resumo === "" ? t("canvasConfiguracoes.app.naoProcurou") : t("canvasConfiguracoes.app.naoProcurouMotivo", { motivo: erro.resumo });
      break;
  }

  const reiniciarAgora = async () => {
    if (!suportaEspera) {
      // Ponte antiga: o app reinicia sem perguntar, então a tela confirma antes.
      if (pedidosEmAndamento > 0) {
        setConfirmando(true);
      } else {
        void instalarAgora();
      }
      return;
    }
    const resultado = await instalarAgora();
    if (resultado !== null && !resultado.iniciou && resultado.orquestradoresTrabalhando > 0) {
      setTrabalhando(resultado.orquestradoresTrabalhando);
    }
  };

  const reiniciarQuandoTerminarem = () => {
    setTrabalhando(null);
    void instalarQuandoLivre();
  };

  // Mostra a barra no download do Windows com percentual e, no Mac, em toda etapa (indeterminada sem percentual).
  const mostrarBarra = estado.situacao === "baixando" && (percentual !== null || etapa !== null);

  return (
    <div className="cfgapp-cartao">
      <LinhaDaConfiguracao titulo={titulo} descricao={descricao}>
        {podeVerificar && (
          <button type="button" className="btn btn-sm btn-outline" onClick={() => void verificar()}>
            {estado.situacao === "erro" ? t("canvasConfiguracoes.app.tentarDeNovo") : t("canvasConfiguracoes.app.procurarAgora")}
          </button>
        )}
        {estado.situacao === "pronta" && !pedirConfirmacao && trabalhando === null && (
          <button type="button" className="btn btn-sm btn-cta" onClick={() => void reiniciarAgora()}>
            {t("canvasConfiguracoes.app.reiniciarAgora")}
          </button>
        )}
        {estado.situacao === "aguardando" && (
          <button type="button" className="btn btn-sm btn-outline" onClick={() => void cancelarEspera()}>
            {t("canvasConfiguracoes.app.cancelarEspera")}
          </button>
        )}
      </LinhaDaConfiguracao>
      {erro !== null && erro.detalhes !== null && (
        <div className="cfgapp-erro-solto">
          <DetalhesDoErro texto={erro.detalhes} />
        </div>
      )}
      {mostrarBarra && (
        <div className="cfgapp-progresso">
          {percentual === null ? (
            <span className="medidor medidor-largo medidor-indeterminado" role="progressbar" aria-label={t("canvasConfiguracoes.app.preparoAtualizacao")}>
              <span />
            </span>
          ) : (
            <span
              className="medidor medidor-largo"
              role="progressbar"
              aria-label={etapa === null ? t("canvasConfiguracoes.app.downloadAtualizacao") : t("canvasConfiguracoes.app.preparoAtualizacao")}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percentual}
            >
              <span style={{ width: `${percentual}%` }} />
            </span>
          )}
        </div>
      )}
      {estado.situacao === "pronta" && trabalhando !== null && (
        <div className="cfgapp-confirmacao">
          <p role="alert">{avisoDosOrquestradoresTrabalhando(trabalhando)}</p>
          <div className="cfgapp-confirmacao-botoes">
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setTrabalhando(null)}>
              {t("canvasConfiguracoes.app.voltar")}
            </button>
            <button type="button" className="btn btn-sm btn-cta" onClick={reiniciarQuandoTerminarem}>
              {t("canvasConfiguracoes.app.reiniciarQuandoTerminarem")}
            </button>
            <button type="button" className="btn btn-sm btn-danger" onClick={() => void instalarAgora({ forcar: true })}>
              {t("canvasConfiguracoes.app.reiniciarMesmoAssim")}
            </button>
          </div>
        </div>
      )}
      {estado.situacao === "pronta" && pedirConfirmacao && (
        <div className="cfgapp-confirmacao">
          <p role="alert">{avisoDosPedidosEmAndamento(pedidosEmAndamento)}</p>
          <div className="cfgapp-confirmacao-botoes">
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmando(false)}>
              {t("canvasConfiguracoes.app.voltar")}
            </button>
            <button type="button" className="btn btn-sm btn-danger" onClick={() => void instalarAgora()}>
              {t("canvasConfiguracoes.app.reiniciarMesmoAssim")}
            </button>
          </div>
        </div>
      )}
      {erroAoInstalar !== null && (
        <div className="cfgapp-erro-solto">
          <ErroCompacto mensagem={erroAoInstalar} />
        </div>
      )}
    </div>
  );
}

// ---------------- Aparência ----------------

/** Onde o chat rápido fica: no pé do canvas ou como coluna fixa de um dos lados. */
type PosicaoDoChat = "embaixo" | "esquerda" | "direita";

const POSICOES_DO_CHAT: readonly OpcaoDoSegmentado<PosicaoDoChat>[] = [
  { valor: "embaixo", rotulo: t("canvasConfiguracoes.app.embaixo"), dica: t("canvasConfiguracoes.app.embaixoDica") },
  { valor: "esquerda", rotulo: t("canvasConfiguracoes.app.esquerda"), dica: t("canvasConfiguracoes.app.esquerdaDica") },
  { valor: "direita", rotulo: t("canvasConfiguracoes.app.direita"), dica: t("canvasConfiguracoes.app.direitaDica") },
];

const ESTILOS_DOS_CONTROLES: readonly OpcaoDoSegmentado<EstiloDosControlesDasJanelas>[] = [
  { valor: "automatico", rotulo: t("canvasConfiguracoes.idioma.automatico"), dica: t("canvasConfiguracoes.app.controlesAutoDica") },
  { valor: "mac", rotulo: "Mac", dica: t("canvasConfiguracoes.app.macDica") },
  { valor: "windows", rotulo: "Windows", dica: t("canvasConfiguracoes.app.windowsDica") },
];

/** Play em traço, para o "Ouvir" dos sons. */
function IconeOuvir() {
  return (
    <svg
      aria-hidden="true"
      width="12"
      height="12"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 3.5v9l7.5-4.5z" />
    </svg>
  );
}

interface PropsDaLinhaDoSom {
  titulo: string;
  ligado: boolean;
  aoAlternar: () => void;
  tocar: () => void;
}

/** Um som dos avisos: "Ouvir" toca na hora (mesmo desligado) e o interruptor liga ou desliga. */
function LinhaDoSom({ titulo, ligado, aoAlternar, tocar }: PropsDaLinhaDoSom) {
  const idDoTitulo = `${useId()}-titulo`;
  return (
    <LinhaDaConfiguracao titulo={titulo} idDoTitulo={idDoTitulo}>
      <button
        type="button"
        className="btn btn-sm btn-ghost cfgapp-ouvir"
        aria-label={t("canvasConfiguracoes.app.ouvirAria", { titulo: titulo.toLowerCase() })}
        onClick={tocar}
      >
        <IconeOuvir />
        {t("canvasConfiguracoes.app.ouvir")}
      </button>
      <button
        type="button"
        role="switch"
        className="interruptor"
        aria-checked={ligado}
        aria-labelledby={idDoTitulo}
        onClick={aoAlternar}
      >
        <span className="interruptor-trilho" aria-hidden="true" />
      </button>
    </LinhaDaConfiguracao>
  );
}

function AbaDeAparencia() {
  const opcoesDeIdioma: readonly OpcaoDoSegmentado<Idioma | "automatico">[] = [
    { valor: "automatico", rotulo: t("canvasConfiguracoes.idioma.automatico") },
    { valor: "pt-BR", rotulo: t("canvasConfiguracoes.idioma.pt") },
    { valor: "en", rotulo: t("canvasConfiguracoes.idioma.en") },
  ];
  const opcoesDeTema: readonly OpcaoDoSegmentado<PreferenciaDeTema>[] = [
    { valor: "automatico", rotulo: t("canvasConfiguracoes.idioma.automatico") },
    { valor: "escuro", rotulo: t("canvasConfiguracoes.tema.escuro") },
    { valor: "claro", rotulo: t("canvasConfiguracoes.tema.claro") },
  ];
  const { preferencias, mudarPreferencias } = usePreferenciasDaTela();
  const posicao: PosicaoDoChat = preferencias.chatFixoNaEsquerda ? preferencias.ladoDoChatFixo : "embaixo";

  // "Embaixo" solta o chat e guarda o último lado: voltar a fixar lembra de onde estava.
  const escolherPosicao = (nova: PosicaoDoChat) =>
    mudarPreferencias(
      nova === "embaixo" ? { chatFixoNaEsquerda: false } : { chatFixoNaEsquerda: true, ladoDoChatFixo: nova },
    );

  return (
    <>
      <h3 className="cfgapp-titulo">{t("canvasConfiguracoes.app.tela")}</h3>
      <div className="cfgapp-cartao">
        <SegmentadoDaConfiguracao
          titulo={t("canvasConfiguracoes.idioma.titulo")}
          descricao={t("canvasConfiguracoes.idioma.descricao")}
          opcoes={opcoesDeIdioma}
          valor={obterEscolhaDoIdioma() ?? "automatico"}
          aoEscolher={(escolha) => void definirIdioma(escolha === "automatico" ? null : escolha)}
        />
        <SegmentadoDaConfiguracao
          titulo={t("canvasConfiguracoes.tema.titulo")}
          descricao={t("canvasConfiguracoes.tema.descricao")}
          opcoes={opcoesDeTema}
          valor={preferencias.tema}
          aoEscolher={(tema) => mudarPreferencias({ tema })}
        />
        <SegmentadoDaConfiguracao
          titulo={t("canvasConfiguracoes.app.posicaoDoChat")}
          opcoes={POSICOES_DO_CHAT}
          valor={posicao}
          aoEscolher={escolherPosicao}
        />
        <SegmentadoDaConfiguracao
          titulo={t("canvasConfiguracoes.app.controlesDasJanelas")}
          descricao={t("canvasConfiguracoes.app.automaticoSegue")}
          opcoes={ESTILOS_DOS_CONTROLES}
          valor={preferencias.controlesDasJanelas}
          aoEscolher={(estilo) => mudarPreferencias({ controlesDasJanelas: estilo })}
        />
        <InterruptorDaConfiguracao
          titulo={t("canvasConfiguracoes.app.botaoArquivos")}
          descricao={t("canvasConfiguracoes.app.botaoArquivosDica")}
          ligado={preferencias.visualizadorDeCodigo}
          aoAlternar={() => mudarPreferencias({ visualizadorDeCodigo: !preferencias.visualizadorDeCodigo })}
        />
        <InterruptorDaConfiguracao
          titulo={t("canvasConfiguracoes.app.manterBixinhos")}
          descricao={t("canvasConfiguracoes.app.manterBixinhosDica")}
          ligado={preferencias.manterBixinhosAteLimpar}
          aoAlternar={() => mudarPreferencias({ manterBixinhosAteLimpar: !preferencias.manterBixinhosAteLimpar })}
        />
      </div>

      <h3 className="cfgapp-titulo">{t("canvasConfiguracoes.app.avisos")}</h3>
      <div className="cfgapp-cartao">
        <InterruptorDaConfiguracao
          titulo={t("canvasConfiguracoes.app.notificacao")}
          descricao={
            <>
              {t("canvasConfiguracoes.app.emSegundoPlano")}
              <Dica sobre={t("canvasConfiguracoes.app.notificacao")} titulo={t("canvasConfiguracoes.app.avisoDoSistema")}>
                {t("canvasConfiguracoes.app.notificacaoQuando")}
              </Dica>
            </>
          }
          ligado={preferencias.notificacaoNoComputador}
          aoAlternar={() => mudarPreferencias({ notificacaoNoComputador: !preferencias.notificacaoNoComputador })}
        />
        <LinhaDoSom
          titulo={t("canvasConfiguracoes.app.somPergunta")}
          ligado={preferencias.somDaPergunta}
          aoAlternar={() => mudarPreferencias({ somDaPergunta: !preferencias.somDaPergunta })}
          tocar={tocarSomDaPergunta}
        />
        <LinhaDoSom
          titulo={t("canvasConfiguracoes.app.somConcluido")}
          ligado={preferencias.somDoTermino}
          aoAlternar={() => mudarPreferencias({ somDoTermino: !preferencias.somDoTermino })}
          tocar={tocarSomDoTermino}
        />
        <LinhaDoSom
          titulo={t("canvasConfiguracoes.app.somFalha")}
          ligado={preferencias.somDoErro}
          aoAlternar={() => mudarPreferencias({ somDoErro: !preferencias.somDoErro })}
          tocar={tocarSomDoErro}
        />
      </div>
    </>
  );
}
