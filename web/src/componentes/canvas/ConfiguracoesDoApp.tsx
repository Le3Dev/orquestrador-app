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
  usePreferenciasDaTela,
} from "../../shared/hooks/usePreferenciasDaTela";
import "../../theme/configuracoes-do-app.css";
import {
  IconeAlerta,
  IconeBrilho,
  IconeEngrenagem,
  IconeFechar,
  IconeOrquestrador,
  IconePessoas,
  IconeRaio,
  IconeRecarregar,
  IconeSkills,
} from "../Icones";
import { AbaDaConta } from "./AbaDaConta";
import { AbaDePadroesDasConfiguracoes } from "./AbaDePadroesDasConfiguracoes";
import { AbaDosAgentes } from "./AbaDosAgentes";
import { AbaDeIntegracoes } from "./AbaDeIntegracoes";
import { AbaDoSistema } from "./AbaDoSistema";
import { DetalhesDoErro, ErroCompacto } from "./AvisoDeAtualizacao";
import {
  InterruptorDaConfiguracao,
  LinhaDaConfiguracao,
  type OpcaoDoSegmentado,
  SegmentadoDaConfiguracao,
} from "./ControlesDasConfiguracoes";
import { type AbaDasConfiguracoes, contarResultados, GRUPOS, normalizarParaBusca, SECOES } from "./secoesDasConfiguracoes";

export type { AbaDasConfiguracoes };

/** O ícone de cada seção do menu lateral. */
const ICONES: Record<AbaDasConfiguracoes, (props: { tamanho?: number }) => ReactNode> = {
  padroes: IconeOrquestrador,
  agentes: IconeSkills,
  integracoes: IconeRaio,
  aparencia: IconeBrilho,
  notificacoes: IconeAlerta,
  sistema: IconeEngrenagem,
  conta: IconePessoas,
  atualizacao: IconeRecarregar,
};

/** O topo do painel por padrão: logo abaixo da ilha da direita (topo 16 + altura 50 + respiro de 8). */
const TOPO_PADRAO = 74;

interface Props {
  /** Os Ajustes do app desktop (pastas e Claude Code). */
  ajustes: AjustesDoAplicativo;
  aberto: boolean;
  aoFechar: () => void;
  /** A aba que abre selecionada; o que não existe vale Padrões. */
  abaInicial?: AbaDasConfiguracoes;
  /** Fallback da aba Sistema: o status antigo, mostrado no topo quando não há `memoria`. */
  sistema?: ReactNode;
  /** A leitura de memória do servidor (anel, nível e barra da aba Sistema). */
  memoria?: LeituraDeMemoria | null;
  /** As janelas da cota do Claude (aba Conta); nulo até o primeiro pedido. */
  cota?: JanelaDaCota[] | null;
  /** Os orquestradores da tabela de uso da aba Sistema. */
  orquestradores?: { id: string; nome: string; situacao: SituacaoDoOrquestrador; pastaDeTrabalho?: string }[];
  /** Pedidos rodando agora: reiniciar para instalar a atualização os cancela. */
  pedidosEmAndamento?: number;
  /** Depois de salvar as instruções gerais: a página recarrega o que depende delas. */
  aoSalvarInstrucoes?: () => void;
  /** Distância do topo do contêiner, em px (há notificações empilhadas no canto). */
  topo?: number;
}

/**
 * Configurações do app como painel com abas (Padrões, Agentes de IA, Sistema, Conta,
 * Atualização e Aparência), à direita da área do canvas: o contêiner é `relative` e o painel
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
  pedidosEmAndamento = 0,
  aoSalvarInstrucoes,
  topo = TOPO_PADRAO,
}: Props) {
  const [aba, setAba] = useState<AbaDasConfiguracoes>(() =>
    SECOES.some((item) => item.aba === abaInicial) ? (abaInicial as AbaDasConfiguracoes) : "padroes",
  );
  const [busca, setBusca] = useState("");
  const id = useId();
  const painel = useRef<HTMLElement>(null);
  const corpo = useRef<HTMLDivElement>(null);
  const botoesDasAbas = useRef(new Map<AbaDasConfiguracoes, HTMLButtonElement>());
  const idDaAba = (item: AbaDasConfiguracoes) => `${id}-aba-${item}`;
  const idDoPainelDaAba = (item: AbaDasConfiguracoes) => `${id}-painel-${item}`;
  const { estado: estadoDaAtualizacao } = useAtualizacao();
  const versaoNova =
    estadoDaAtualizacao?.situacao === "baixando" ||
    estadoDaAtualizacao?.situacao === "pronta" ||
    estadoDaAtualizacao?.situacao === "aguardando";

  const temBusca = busca.trim() !== "";
  const resultados = (consulta: string) =>
    new Map(SECOES.map((secao) => [secao.aba, contarResultados(secao, consulta)] as const));
  const contagens = resultados(busca);
  const visiveis = temBusca ? SECOES.filter((secao) => (contagens.get(secao.aba) ?? 0) > 0) : SECOES;
  const secaoAtual = SECOES.find((secao) => secao.aba === aba) ?? SECOES[0];
  // Com a busca ativa e a seção atual fora dos resultados, o primeiro item visível leva o foco do teclado.
  const abaFocavel = visiveis.some((secao) => secao.aba === aba) ? aba : visiveis[0]?.aba;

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

  // Destaca no conteúdo as linhas cujo título casa com a busca. O conteúdo de algumas abas chega
  // depois (pedidos ao servidor), então o observador remarca quando as linhas mudam.
  useLayoutEffect(() => {
    const raiz = corpo.current;
    if (raiz === null) {
      return undefined;
    }
    const consulta = normalizarParaBusca(busca);
    const marcar = () => {
      let primeira: Element | null = null;
      for (const linha of raiz.querySelectorAll(".cfgapp-linha")) {
        const titulo = linha.querySelector(".cfgapp-linha-texto b")?.textContent ?? "";
        const casa = consulta !== "" && normalizarParaBusca(titulo).includes(consulta);
        if (casa) {
          linha.setAttribute("data-achado", "");
          primeira ??= linha;
        } else {
          linha.removeAttribute("data-achado");
        }
      }
      return primeira;
    };
    const primeira = marcar();
    if (primeira !== null && typeof primeira.scrollIntoView === "function") {
      primeira.scrollIntoView({ block: "nearest" });
    }
    const observador = new MutationObserver(() => void marcar());
    observador.observe(raiz, { childList: true, subtree: true });
    return () => observador.disconnect();
  }, [aba, busca]);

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

  const mudarBusca = (texto: string) => {
    setBusca(texto);
    if (texto.trim() === "") {
      return;
    }
    // A seção atual sem resultado, e outra com: vai para a primeira que tem.
    const novas = resultados(texto);
    if ((novas.get(aba) ?? 0) === 0) {
      const primeira = SECOES.find((secao) => (novas.get(secao.aba) ?? 0) > 0);
      if (primeira !== undefined) {
        setAba(primeira.aba);
      }
    }
  };

  const aoTeclarNaBusca = (evento: EventoDeTeclado<HTMLInputElement>) => {
    if (evento.key === "Escape" && busca !== "") {
      // O primeiro Esc limpa a busca; o painel só fecha no seguinte.
      evento.preventDefault();
      setBusca("");
    } else if (evento.key === "ArrowDown" && abaFocavel !== undefined) {
      evento.preventDefault();
      botoesDasAbas.current.get(abaFocavel)?.focus();
    }
  };

  const aoTeclarNasAbas = (evento: EventoDeTeclado<HTMLButtonElement>, indice: number) => {
    let destino: number;
    switch (evento.key) {
      case "ArrowDown":
        destino = (indice + 1) % visiveis.length;
        break;
      case "ArrowUp":
        destino = (indice - 1 + visiveis.length) % visiveis.length;
        break;
      case "Home":
        destino = 0;
        break;
      case "End":
        destino = visiveis.length - 1;
        break;
      default:
        return;
    }
    evento.preventDefault();
    const proxima = visiveis[destino]?.aba;
    if (proxima === undefined) {
      return;
    }
    setAba(proxima);
    botoesDasAbas.current.get(proxima)?.focus();
  };

  const totalAchado = visiveis.reduce((soma, secao) => soma + (contagens.get(secao.aba) ?? 0), 0);

  return (
    <section
      ref={painel}
      tabIndex={-1}
      aria-label="Configurações"
      className="configuracoes-do-app painel-flutuante surgir no-drag"
      style={{ top: topo, height: `min(640px, calc(100% - ${topo + 16}px))` }}
    >
      <nav className="configuracoes-do-app-menu" aria-label="Menu de Configurações">
        <div className="configuracoes-do-app-menu-topo">
          <span className="text-support">Computador e app</span>
          <strong>Configurações</strong>
        </div>
        <input
          type="search"
          className="configuracoes-do-app-busca"
          aria-label="Buscar nas configurações"
          placeholder="Buscar…"
          autoComplete="off"
          value={busca}
          onChange={(evento) => mudarBusca(evento.target.value)}
          onKeyDown={aoTeclarNaBusca}
        />
        <p className="sr-only" role="status">
          {temBusca ? (totalAchado === 0 ? "Nada encontrado" : `${totalAchado} resultados em ${visiveis.length} seções`) : ""}
        </p>
        <div
          className="configuracoes-do-app-abas"
          role="tablist"
          aria-orientation="vertical"
          aria-label="Seções de Configurações"
        >
          {GRUPOS.map((grupo) => {
            const doGrupo = grupo.secoes.filter((secao) => visiveis.includes(secao));
            if (doGrupo.length === 0) {
              return null;
            }
            return (
              <div key={grupo.rotulo} role="presentation" className="configuracoes-do-app-grupo">
                <span className="configuracoes-do-app-grupo-rotulo" aria-hidden="true">
                  {grupo.rotulo}
                </span>
                {doGrupo.map((secao) => {
                  const Icone = ICONES[secao.aba];
                  const contagem = contagens.get(secao.aba) ?? 0;
                  const comBolinha = secao.aba === "atualizacao" && versaoNova;
                  return (
                    <button
                      key={secao.aba}
                      ref={(elemento) => {
                        if (elemento === null) {
                          botoesDasAbas.current.delete(secao.aba);
                        } else {
                          botoesDasAbas.current.set(secao.aba, elemento);
                        }
                      }}
                      id={idDaAba(secao.aba)}
                      type="button"
                      role="tab"
                      aria-selected={aba === secao.aba}
                      aria-controls={idDoPainelDaAba(secao.aba)}
                      tabIndex={abaFocavel === secao.aba ? 0 : -1}
                      title={comBolinha ? `${secao.rotulo} (há uma versão nova)` : secao.rotulo}
                      onClick={() => setAba(secao.aba)}
                      onKeyDown={(evento) => aoTeclarNasAbas(evento, visiveis.indexOf(secao))}
                    >
                      <Icone tamanho={16} />
                      <span className="configuracoes-do-app-rotulo">{secao.rotulo}</span>
                      {temBusca && contagem > 0 && (
                        <span className="configuracoes-do-app-contagem" aria-hidden="true">
                          {contagem}
                        </span>
                      )}
                      {comBolinha && <span className="configuracoes-do-app-bolinha" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
        {temBusca && totalAchado === 0 && <p className="configuracoes-do-app-nada">Nada encontrado</p>}
      </nav>

      <div className="configuracoes-do-app-conteudo">
        <header className="configuracoes-do-app-cabecalho">
          <div className="min-w-0">
            <h2 className="text-[16px]">{secaoAtual?.rotulo}</h2>
            <p className="text-support">{secaoAtual?.descricao}</p>
          </div>
          <button type="button" className="botao-icone shrink-0" aria-label="Fechar Configurações" title="Fechar (Esc)" onClick={aoFechar}>
            <IconeFechar tamanho={16} />
          </button>
        </header>

        <div ref={corpo} className="configuracoes-do-app-corpo custom-scrollbar">
          {/* Padrões fica montada mesmo em outra aba: trocar de aba não perde o que está sendo editado. */}
          <Painel aba="padroes" atual={aba} idDaAba={idDaAba} idDoPainel={idDoPainelDaAba} sempreMontado>
            <AbaDePadroesDasConfiguracoes aoSalvar={aoSalvarInstrucoes} />
          </Painel>
          <Painel aba="agentes" atual={aba} idDaAba={idDaAba} idDoPainel={idDoPainelDaAba}>
            <AbaDosAgentes />
          </Painel>
          <Painel aba="integracoes" atual={aba} idDaAba={idDaAba} idDoPainel={idDoPainelDaAba}>
            <AbaDeIntegracoes orquestradores={orquestradores} />
          </Painel>
          <Painel aba="aparencia" atual={aba} idDaAba={idDaAba} idDoPainel={idDoPainelDaAba}>
            <AbaDeAparencia />
          </Painel>
          <Painel aba="notificacoes" atual={aba} idDaAba={idDaAba} idDoPainel={idDoPainelDaAba}>
            <AbaDeNotificacoes />
          </Painel>
          <Painel aba="sistema" atual={aba} idDaAba={idDaAba} idDoPainel={idDoPainelDaAba}>
            <AbaDoSistema ajustes={ajustes} sistema={sistema} memoria={memoria} orquestradores={orquestradores} />
          </Painel>
          <Painel aba="conta" atual={aba} idDaAba={idDaAba} idDoPainel={idDoPainelDaAba}>
            <AbaDaConta cota={cota} />
          </Painel>
          <Painel aba="atualizacao" atual={aba} idDaAba={idDaAba} idDoPainel={idDoPainelDaAba}>
            <AbaDeAtualizacao pedidosEmAndamento={pedidosEmAndamento} />
          </Painel>
        </div>
      </div>
    </section>
  );
}

interface PropsDoPainel {
  aba: AbaDasConfiguracoes;
  atual: AbaDasConfiguracoes;
  idDaAba: (aba: AbaDasConfiguracoes) => string;
  idDoPainel: (aba: AbaDasConfiguracoes) => string;
  /** Fica montado (só escondido) fora da aba, para não perder o que está sendo editado. */
  sempreMontado?: boolean;
  children: ReactNode;
}

/** O tabpanel de uma seção: só a atual é montada, salvo `sempreMontado`. */
function Painel({ aba, atual, idDaAba, idDoPainel, sempreMontado = false, children }: PropsDoPainel) {
  if (aba !== atual && !sempreMontado) {
    return null;
  }
  return (
    <div
      role="tabpanel"
      id={idDoPainel(aba)}
      aria-labelledby={idDaAba(aba)}
      hidden={aba !== atual}
      className="configuracoes-do-app-aba"
    >
      {children}
    </div>
  );
}

// ---------------- Atualização ----------------

/** "0.2.1" (sem o "v" que algumas versões trazem). */
function semPrefixo(versao: string): string {
  return versao.trim().replace(/^v/i, "");
}

function AbaDeAtualizacao({ pedidosEmAndamento }: { pedidosEmAndamento: number }) {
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
        <LinhaDaConfiguracao
          titulo="Atualizações automáticas"
          descricao="Funcionam só no app instalado. Aqui, no navegador, não há o que verificar."
        />
      </div>
    );
  }

  const versaoAtual = semPrefixo(estado.versaoAtual);
  const titulo = versaoAtual === "" ? "Versão do app" : `Versão ${versaoAtual}`;
  const versaoNova = estado.versaoNova === null ? "A nova versão" : `A versão ${semPrefixo(estado.versaoNova)}`;
  const percentual = percentualDoDownload(estado.progresso);
  const etapa = textoDaEtapa(estado.etapa);
  const podeVerificar = estado.situacao === "em-dia" || estado.situacao === "erro";
  // No Mac a mensagem de erro pode ser o fim do log: a descrição leva só a primeira linha.
  const erro = estado.situacao === "erro" && estado.mensagemDeErro !== null ? resumirMensagem(estado.mensagemDeErro) : null;

  let descricao: ReactNode;
  switch (estado.situacao) {
    case "indisponivel":
      descricao = "As atualizações só funcionam no app instalado.";
      break;
    case "verificando":
      descricao = etapa ?? "Procurando atualizações…";
      break;
    case "em-dia":
      descricao = "Você está na versão mais recente.";
      break;
    case "baixando":
      descricao =
        etapa === null
          ? `${versaoNova} está sendo baixada${percentual === null ? "" : ` (${percentual}%)`} e será instalada quando você fechar o app.`
          : `${versaoNova} está sendo preparada. ${etapa}${percentual === null ? "" : ` (${percentual}%)`}`;
      break;
    case "pronta":
      descricao = `${versaoNova} foi baixada. Ela será instalada quando você fechar o app, ou reinicie agora.`;
      break;
    case "aguardando":
      descricao = `${versaoNova} está pronta. ${textoDaEspera(estado.orquestradoresTrabalhando)}.`;
      break;
    case "erro":
      descricao =
        erro === null || erro.resumo === "" ? "Não foi possível verificar." : `Não foi possível verificar: ${erro.resumo}`;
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
            {estado.situacao === "erro" ? "Tentar de novo" : "Procurar agora"}
          </button>
        )}
        {estado.situacao === "pronta" && !pedirConfirmacao && trabalhando === null && (
          <button type="button" className="btn btn-sm btn-cta" onClick={() => void reiniciarAgora()}>
            Reiniciar agora
          </button>
        )}
        {estado.situacao === "aguardando" && (
          <button type="button" className="btn btn-sm btn-outline" onClick={() => void cancelarEspera()}>
            Cancelar espera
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
            <span className="medidor medidor-largo medidor-indeterminado" role="progressbar" aria-label="Preparo da atualização">
              <span />
            </span>
          ) : (
            <span
              className="medidor medidor-largo"
              role="progressbar"
              aria-label={etapa === null ? "Download da atualização" : "Preparo da atualização"}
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
              Voltar
            </button>
            <button type="button" className="btn btn-sm btn-cta" onClick={reiniciarQuandoTerminarem}>
              Reiniciar quando terminarem
            </button>
            <button type="button" className="btn btn-sm btn-danger" onClick={() => void instalarAgora({ forcar: true })}>
              Reiniciar mesmo assim
            </button>
          </div>
        </div>
      )}
      {estado.situacao === "pronta" && pedirConfirmacao && (
        <div className="cfgapp-confirmacao">
          <p role="alert">{avisoDosPedidosEmAndamento(pedidosEmAndamento)}</p>
          <div className="cfgapp-confirmacao-botoes">
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmando(false)}>
              Voltar
            </button>
            <button type="button" className="btn btn-sm btn-danger" onClick={() => void instalarAgora()}>
              Reiniciar mesmo assim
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
  { valor: "embaixo", rotulo: "Embaixo", dica: "O chat rápido flutua no pé do canvas" },
  { valor: "esquerda", rotulo: "Esquerda", dica: "O chat rápido vira uma coluna fixa à esquerda do canvas" },
  { valor: "direita", rotulo: "Direita", dica: "O chat rápido vira uma coluna fixa à direita do canvas" },
];

const ESTILOS_DOS_CONTROLES: readonly OpcaoDoSegmentado<EstiloDosControlesDasJanelas>[] = [
  { valor: "automatico", rotulo: "Automático", dica: "Os controles das janelas seguem o sistema" },
  { valor: "mac", rotulo: "Estilo Mac", dica: "Bolinhas à esquerda do cabeçalho das janelas" },
  { valor: "windows", rotulo: "Estilo Windows", dica: "Botões à direita do cabeçalho das janelas" },
];

function AbaDeAparencia() {
  const { preferencias, mudarPreferencias } = usePreferenciasDaTela();
  const posicao: PosicaoDoChat = preferencias.chatFixoNaEsquerda ? preferencias.ladoDoChatFixo : "embaixo";

  // "Embaixo" solta o chat e guarda o último lado: voltar a fixar lembra de onde estava.
  const escolherPosicao = (nova: PosicaoDoChat) =>
    mudarPreferencias(
      nova === "embaixo" ? { chatFixoNaEsquerda: false } : { chatFixoNaEsquerda: true, ladoDoChatFixo: nova },
    );

  return (
    <div className="cfgapp-cartao">
      <SegmentadoDaConfiguracao
        titulo="Posição do chat"
        descricao="Barra no pé do canvas ou coluna fixa ao lado."
        opcoes={POSICOES_DO_CHAT}
        valor={posicao}
        aoEscolher={escolherPosicao}
      />
      <InterruptorDaConfiguracao
        titulo="Visualizador de código"
        descricao="Mostra o botão Arquivos nos terminais."
        ligado={preferencias.visualizadorDeCodigo}
        aoAlternar={() => mudarPreferencias({ visualizadorDeCodigo: !preferencias.visualizadorDeCodigo })}
      />
      <InterruptorDaConfiguracao
        titulo="Manter bixinhos até limpar à mão"
        descricao="Desligado, os que terminam saem sozinhos do canvas."
        ligado={preferencias.manterBixinhosAteLimpar}
        aoAlternar={() => mudarPreferencias({ manterBixinhosAteLimpar: !preferencias.manterBixinhosAteLimpar })}
      />
      <SegmentadoDaConfiguracao
        titulo="Controles das janelas"
        opcoes={ESTILOS_DOS_CONTROLES}
        valor={preferencias.controlesDasJanelas}
        aoEscolher={(estilo) => mudarPreferencias({ controlesDasJanelas: estilo })}
      />
    </div>
  );
}

// ---------------- Notificações e sons ----------------

function AbaDeNotificacoes() {
  const { preferencias, mudarPreferencias } = usePreferenciasDaTela();

  return (
    <div className="cfgapp-cartao">
      <InterruptorDaConfiguracao
        titulo="Som ao receber uma pergunta"
        descricao="Dois tons subindo quando o Claude pergunta e espera sua resposta."
        ligado={preferencias.somDaPergunta}
        aoAlternar={() => mudarPreferencias({ somDaPergunta: !preferencias.somDaPergunta })}
      />
      <InterruptorDaConfiguracao
        titulo="Som ao terminar um pedido"
        descricao="Um acorde suave quando o Orquestrador conclui sem perguntas."
        ligado={preferencias.somDoTermino}
        aoAlternar={() => mudarPreferencias({ somDoTermino: !preferencias.somDoTermino })}
      />
      <InterruptorDaConfiguracao
        titulo="Som quando um pedido falha"
        descricao="Dois tons descendo quando o pedido falha ou é interrompido."
        ligado={preferencias.somDoErro}
        aoAlternar={() => mudarPreferencias({ somDoErro: !preferencias.somDoErro })}
      />
      <InterruptorDaConfiguracao
        titulo="Notificação no computador"
        descricao="Avisa quando um pedido termina, pergunta ou falha com o app em segundo plano."
        ligado={preferencias.notificacaoNoComputador}
        aoAlternar={() => mudarPreferencias({ notificacaoNoComputador: !preferencias.notificacaoNoComputador })}
      />
    </div>
  );
}
