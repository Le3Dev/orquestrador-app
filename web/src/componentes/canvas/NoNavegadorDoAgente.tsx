import { Handle, type NodeProps, NodeResizer, Position, useStoreApi } from "@xyflow/react";
import { memo, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { mensagemDeErro } from "../../shared/api/cliente";
import { useAcoesDoCanvas, useSeletorDoCanvas } from "../../shared/canvas/contexto";
import { TAMANHO_MINIMO_DO_NAVEGADOR } from "../../shared/canvas/layout";
import { acompanharCorpo, type MedidaDoCorpo, medirCorpo } from "../../shared/canvas/medirCorpo";
import { ALCA_DO_NAVEGADOR, type Ancora, type NoNavegadorDoAgente as TipoDoNo } from "../../shared/canvas/nos";
import {
  type ApiDoNavegadorDoAgente,
  apiDoNavegadorDoAgente,
  type EstadoDoNavegadorDoAgente,
} from "../../shared/canvas/ponteDoNavegador";
import { mesmoRetangulo, mesmoTamanho, type RetanguloDaVista } from "../../shared/previaNativa";
import { IconeNavegador, IconeRecarregar } from "../Icones";
import { BolinhaDeLigacao } from "./BolinhaDeLigacao";
import { BotoesDeNavegacao } from "./BotoesDeNavegacao";
import { ControlesDoNo } from "./ControlesDoNo";
import { JanelaEmTelaCheia } from "./JanelaEmTelaCheia";
import "../../theme/navegador-do-agente.css";
import { t } from "../../i18n";

export const MENSAGEM_SEM_O_APP_DESKTOP =
  t("canvasNos.navegador.semDesktop");
export const MENSAGEM_SEM_NAVEGADOR_ABERTO =
  t("canvasNos.navegador.semNavegador");

/** Espera depois de uma mudança na página (ou de a vista descer) até tirar a foto. */
export const ESPERA_DA_FOTO_MS = 200;
/** De quanto em quanto tempo a foto é renovada enquanto a vista nativa está por cima (ela precisa estar atual quando a vista descer). */
export const INTERVALO_DA_FOTO_MS = 2000;
/**
 * Com o controle assumido o usuário rola, digita e clica dentro da página sem que o endereço ou o título mudem:
 * a foto precisa ser renovada mais vezes, senão ao mexer no canvas ela mostra a página de segundos atrás.
 */
export const INTERVALO_DA_FOTO_ASSUMIDO_MS = 500;
/** Depois de recusada, quanto esperar até pedir para mostrar a vista de novo. */
const ESPERA_APOS_RECUSA_MS = 1500;
/**
 * Depois do último movimento do canvas (pan, zoom) ou da mudança de tamanho do corpo, quanto esperar até a vista
 * nativa subir de novo: enquanto o canvas se mexe, a vista fica embaixo e o corpo mostra a foto.
 */
export const ESPERA_APOS_MOVER_MS = 250;
/** Depois de descer por cobertura, quanto o corpo precisa ficar livre, sem interrupção, até a vista subir de novo. */
export const ESPERA_DA_COBERTURA_LIVRE_MS = 300;

/** As alças de redimensionar. Memorizadas: o arraste não as re-renderiza a cada quadro. */
const RedimensionadorDoNavegador = memo(function RedimensionadorDoNavegador({ visivel }: { visivel: boolean }) {
  return (
    <NodeResizer
      isVisible={visivel}
      minWidth={TAMANHO_MINIMO_DO_NAVEGADOR.largura}
      minHeight={TAMANHO_MINIMO_DO_NAVEGADOR.altura}
      lineClassName="redimensionador-linha"
      handleClassName="redimensionador-alca"
    />
  );
});

/** Onde chega a linha do terminal de que o navegador saiu: o meio de cada lado (`ladoDaPrevia`). */
const ANCORAS_DO_NAVEGADOR: readonly { id: Ancora; posicao: Position }[] = [
  { id: "cima", posicao: Position.Top },
  { id: "baixo", posicao: Position.Bottom },
  { id: "esquerda", posicao: Position.Left },
  { id: "direita", posicao: Position.Right },
];

const AncorasDoNavegador = memo(function AncorasDoNavegador() {
  return (
    <>
      {ANCORAS_DO_NAVEGADOR.map(({ id, posicao }) => (
        <Handle key={id} id={id} type="target" position={posicao} className="ancora" isConnectable={false} />
      ))}
    </>
  );
});

/**
 * O navegador do agente de um Orquestrador no canvas: o Chromium que os agentes controlam (no app desktop),
 * com o título e o endereço da página (só leitura: quem navega é o agente), voltar, avançar e recarregar, o
 * botão de assumir o controle (que pausa o agente) e de devolvê-lo, a faixa de quem está no controle e a última
 * ação do agente. Arrasta pela barra de título, redimensiona pelas bordas quando selecionado e se minimiza à barra
 * (a vista nativa desce e o agente segue usando o navegador; restaurar a traz de volta).
 *
 * Aqui fica só a moldura (o React Flow re-renderiza o nó a cada quadro do arraste); a janela é memorizada. `dragging`
 * só muda no começo e no fim do arraste: enquanto o nó é arrastado, a vista nativa desce e o corpo mostra a foto.
 * A mesma foto cobre o pan, o zoom e o redimensionar do canvas e qualquer coisa que cubra o corpo (veja
 * `useVistaNativaDoNavegador`); o app mantém a página no tamanho de layout do corpo, então a foto tem a mesma
 * proporção dele.
 */
export const NoNavegadorDoAgente = memo(function NoNavegadorDoAgente({ id, data, selected, dragging }: NodeProps<TipoDoNo>) {
  const minimizada = data.minimizada === true;
  return (
    <>
      <RedimensionadorDoNavegador visivel={selected && !minimizada} />
      <AncorasDoNavegador />
      <BolinhaDeLigacao noId={id} tipoDoNo="navegador" />
      <JanelaDoNavegador orquestradorId={data.orquestradorId} arrastando={dragging === true} minimizada={minimizada} />
    </>
  );
});

/**
 * O estado do navegador de um Orquestrador: o que o app já tem aberto (`estados`) e cada mudança (`aoMudar`).
 * Nulo sem a ponte, ou enquanto o navegador não foi aberto (o agente ainda não o usou).
 */
function useEstadoDoNavegador(
  api: ApiDoNavegadorDoAgente | null,
  orquestradorId: string,
): EstadoDoNavegadorDoAgente | null {
  const [estado, setEstado] = useState<EstadoDoNavegadorDoAgente | null>(null);
  useEffect(() => {
    if (api === null) {
      return undefined;
    }
    let ativo = true;
    const cancelar = api.aoMudar((novo) => {
      if (ativo && novo.orquestradorId === orquestradorId) {
        setEstado(novo);
      }
    });
    // O que já estava aberto antes de o nó existir; uma mudança que chegou antes da resposta vale mais.
    api
      .estados()
      .then((abertos) => {
        const meu = abertos.find((aberto) => aberto.orquestradorId === orquestradorId);
        if (ativo && meu !== undefined) {
          setEstado((atual) => atual ?? meu);
        }
      })
      .catch(() => undefined);
    return () => {
      ativo = false;
      cancelar();
    };
  }, [api, orquestradorId]);
  return estado;
}

/** Uma chamada à ponte cujo resultado não importa: se o app falhar, a tela segue (a vista só fica onde estava). */
function semFalhar(chamada: Promise<unknown>): void {
  void Promise.resolve(chamada).catch(() => undefined);
}

/**
 * Mantém a vista nativa do app sobre o corpo do nó: mostra com o retângulo INTEIRO do corpo (sem corte: x e y
 * podem ser negativos e a caixa pode passar da borda da janela, que corta; a página nunca é espremida) e o acompanha
 * com `acompanharCorpo` (a cada quadro só enquanto algo se mexe; parado, confere de tempos em tempos). Ela desce
 * (e o corpo passa a mostrar a foto) quando:
 * - o nó é arrastado (`ligada` falso);
 * - o canvas faz pan ou zoom, ou o corpo muda de tamanho (redimensionar, janela): o IPC de posição chega um quadro
 *   atrás e a vista se descolaria do nó, e redimensionar a cada quadro faria o site refazer o layout a cada quadro.
 *   Ela só volta `ESPERA_APOS_MOVER_MS` depois do último movimento;
 * - o corpo sai da tela, passa de uma borda do canvas que não é a da janela ou algo (painel, menu, ilha flutuante,
 *   outra janela) cobre o corpo. Depois de descer por cobertura, só sobe quando o corpo fica livre por
 *   `ESPERA_DA_COBERTURA_LIVRE_MS` seguidos (histerese: sem isso a vista sobe e desce sem parar).
 *
 * Uma escuta só do canvas: a que move o acompanhamento (`useStoreApi().subscribe`, uma por nó, sem ocupar o
 * `onViewportChangeStart/End` do React Flow, que tem uma vaga só por canvas) também avisa o pan e o zoom
 * (`aoMexerACamera`), na hora e sem re-renderizar o nó, e a vista desce antes do quadro seguinte. A mudança de
 * tamanho do retângulo medido cobre o zoom por outros caminhos e o redimensionar. Só a posição mudar (sem pan)
 * segue sendo acompanhada.
 *
 * Nenhuma espera roda por quadro: quando a vista não pode subir ainda (movimento recente, cobertura, recusa do
 * app), um temporizador mede de novo no fim da espera, com o corpo como ele está então.
 *
 * Ao desmontar (o nó fecha), a vista desce e o agente segue usando. Devolve se a vista está por cima agora.
 */
function useVistaNativaDoNavegador(
  api: ApiDoNavegadorDoAgente | null,
  orquestradorId: string,
  corpo: RefObject<HTMLDivElement | null>,
  ligada: boolean,
  corpoAmpliado: HTMLElement | null,
): boolean {
  const [mostrando, setMostrando] = useState(false);
  const loja = useStoreApi();
  useEffect(() => {
    const elemento = corpo.current;
    if (api === null || elemento === null || !ligada) {
      return undefined;
    }
    let ativo = true;
    let naTela = false;
    let ultimo: RetanguloDaVista | null = null;
    let recusadaAte = 0;
    // Qual pedido de `mostrar` está valendo: a recusa tardia de um pedido antigo não derruba o atual.
    let pedido = 0;
    // O retângulo da medida anterior (para ver o tamanho mudar) e o temporizador do fim da espera.
    let anterior: RetanguloDaVista | null = null;
    let espera: ReturnType<typeof setTimeout> | undefined;
    // A vista só sobe depois destes instantes: o canvas parou de se mexer / o corpo ficou livre.
    let paradaAte = 0;
    let livreAPartirDe = 0;

    const descer = (): void => {
      naTela = false;
      ultimo = null;
      setMostrando(false);
    };
    const esconder = (): void => {
      if (naTela) {
        descer();
        semFalhar(api.ocultar(orquestradorId));
      }
    };
    const moveu = (): void => {
      paradaAte = Date.now() + ESPERA_APOS_MOVER_MS;
      esconder();
    };

    const decidir = (medida: MedidaDoCorpo | null): void => {
      if (!ativo) {
        return;
      }
      clearTimeout(espera);
      espera = undefined;
      const agora = Date.now();
      if (medida === null) {
        anterior = null;
      } else {
        if (anterior !== null && !mesmoTamanho(anterior, medida.retangulo)) {
          moveu();
        }
        anterior = medida.retangulo;
      }
      if (medida === null || medida.coberta) {
        if (medida !== null) {
          // Coberta agora: a espera de corpo livre recomeça.
          livreAPartirDe = agora + ESPERA_DA_COBERTURA_LIVRE_MS;
        }
        esconder();
      } else if (!naTela) {
        const liberadaEm = Math.max(recusadaAte, paradaAte, livreAPartirDe);
        if (agora < liberadaEm) {
          // Em repouso o acompanhamento só mede a cada `INTERVALO_DA_COBERTURA_MS`: no fim da espera, mede de novo.
          espera = setTimeout(() => decidir(medirCorpo(elemento, { semCorte: true })), liberadaEm - agora);
          return;
        }
        naTela = true;
        ultimo = medida.retangulo;
        setMostrando(true);
        const meuPedido = ++pedido;
        const recusar = (): void => {
          if (ativo && naTela && meuPedido === pedido) {
            recusadaAte = Date.now() + ESPERA_APOS_RECUSA_MS;
            descer();
          }
        };
        // O app recusou (sem navegador aberto, modo invisível) ou falhou: fica a foto, e tenta de novo depois.
        void Promise.resolve(api.mostrar(orquestradorId, medida.retangulo))
          .then((aceita) => {
            if (!aceita) {
              recusar();
            }
          })
          .catch(recusar);
      } else if (!mesmoRetangulo(ultimo, medida.retangulo)) {
        ultimo = medida.retangulo;
        api.posicionar(orquestradorId, medida.retangulo);
      }
    };

    const pararDeAcompanhar = acompanharCorpo(elemento, loja, decidir, {
      semCorte: true,
      aoMexerACamera: moveu,
    });

    return () => {
      ativo = false;
      clearTimeout(espera);
      pararDeAcompanhar();
      if (naTela) {
        semFalhar(api.ocultar(orquestradorId));
      }
      setMostrando(false);
    };
    // Trocar de corpo (ampliar, sair da tela cheia) refaz o acompanhamento no corpo novo.
  }, [api, loja, orquestradorId, corpo, ligada, corpoAmpliado]);
  return mostrando;
}

/** Pede a foto à ponte uma de cada vez: um pedido que chega com outro em andamento é refeito quando o outro termina. */
interface CapturadorDeFoto {
  pedir: () => void;
  parar: () => void;
}

/** Deixa a imagem pronta na memória do navegador; sem `decode` (ou se falhar) segue sem esperar. */
async function decodificar(foto: string): Promise<void> {
  if (typeof Image === "undefined" || typeof Image.prototype.decode !== "function") {
    return;
  }
  const imagem = new Image();
  imagem.src = foto;
  await imagem.decode().catch(() => undefined);
}

function criarCapturadorDeFoto(
  api: ApiDoNavegadorDoAgente,
  orquestradorId: string,
  aoReceber: (foto: string) => void,
): CapturadorDeFoto {
  let ativo = true;
  let emAndamento = false;
  let repetir = false;
  const pedir = (): void => {
    if (!ativo) {
      return;
    }
    if (emAndamento) {
      repetir = true;
      return;
    }
    emAndamento = true;
    // Uma captura que falha não apaga a foto que já estava.
    new Promise<string | null>((resolver) => resolver(api.foto(orquestradorId)))
      .then(async (nova) => {
        if (nova === null) {
          return;
        }
        // Decodifica antes de trocar: um `<img>` que recebe um data URI novo fica em branco até decodificar, e é
        // isso que piscava quando a foto era renovada com a vista por baixo (durante o pan e o zoom).
        await decodificar(nova);
        if (ativo) {
          aoReceber(nova);
        }
      })
      .catch(() => undefined)
      .then(() => {
        emAndamento = false;
        if (repetir) {
          repetir = false;
          pedir();
        }
      });
  };
  return {
    pedir,
    parar: () => {
      ativo = false;
    },
  };
}

/**
 * A foto da página (data URI), para o corpo mostrar enquanto a vista nativa está por baixo (pan, zoom, arrasto,
 * cobertura). Ela precisa estar atual no instante em que a vista desce, então é renovada nos dois estados:
 * - com a vista por baixo: `ESPERA_DA_FOTO_MS` depois de a vista descer ou de a página mudar (endereço,
 *   carregamento, última ação do agente);
 * - com a vista por cima: depois de a página mudar e, além disso, a cada `INTERVALO_DA_FOTO_MS` (pausa com a
 *   aba escondida). Subir a vista de novo não tira outra foto se a página não mudou.
 * Há no máximo uma captura em andamento. O app mantém a página no tamanho de layout do corpo, então a foto tem a
 * mesma proporção do corpo (o CSS a estica sem cortar).
 */
function useFotoDoNavegador(
  api: ApiDoNavegadorDoAgente | null,
  orquestradorId: string,
  aberto: boolean,
  mostrando: boolean,
  versaoDaPagina: string,
  assumido = false,
): string | null {
  const [foto, setFoto] = useState<string | null>(null);
  const capturador = useRef<CapturadorDeFoto | null>(null);
  // A versão da página na última foto pedida: com a vista por cima, só uma página nova pede foto na hora.
  const versaoFotografada = useRef<string | null>(null);

  useEffect(() => {
    if (api === null || !aberto) {
      return undefined;
    }
    const meu = criarCapturadorDeFoto(api, orquestradorId, setFoto);
    capturador.current = meu;
    return () => {
      meu.parar();
      capturador.current = null;
      versaoFotografada.current = null;
    };
  }, [api, orquestradorId, aberto]);

  useEffect(() => {
    const atual = capturador.current;
    if (atual === null) {
      return undefined;
    }
    const pedir = (): void => {
      versaoFotografada.current = versaoDaPagina;
      atual.pedir();
    };
    const espera =
      !mostrando || versaoFotografada.current !== versaoDaPagina ? setTimeout(pedir, ESPERA_DA_FOTO_MS) : undefined;
    const periodica = mostrando
      ? setInterval(() => {
          if (!document.hidden) {
            pedir();
          }
        }, assumido ? INTERVALO_DA_FOTO_ASSUMIDO_MS : INTERVALO_DA_FOTO_MS)
      : undefined;
    return () => {
      clearTimeout(espera);
      clearInterval(periodica);
    };
    // `api`, `orquestradorId` e `aberto` recriam o capturador (primeiro efeito): este precisa rodar de novo.
  }, [api, orquestradorId, aberto, mostrando, versaoDaPagina, assumido]);
  return foto;
}

interface PropsDaJanela {
  orquestradorId: string;
  /** O nó está sendo arrastado: a vista nativa desce (e fica a foto) até soltar. */
  arrastando: boolean;
  /** Só a barra no canvas: a vista nativa desce (fora da tela cheia) e o agente segue usando o navegador. */
  minimizada: boolean;
}

const JanelaDoNavegador = memo(function JanelaDoNavegador({ orquestradorId, arrastando, minimizada }: PropsDaJanela) {
  const acoes = useAcoesDoCanvas();
  const nomeDoOrquestrador = useSeletorDoCanvas((canvas) => canvas.orquestradores.get(orquestradorId)?.nome);
  const [api] = useState(apiDoNavegadorDoAgente);
  const estado = useEstadoDoNavegador(api, orquestradorId);
  const corpo = useRef<HTMLDivElement>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [trocandoDeMao, setTrocandoDeMao] = useState(false);
  const aberto = estado !== null;
  const pausado = estado?.pausado === true;
  const emUso = estado?.emUsoPeloAgente === true;

  // Tela cheia: o corpo passa (por portal) para o modal, e a vista nativa o segue até lá.
  const [ampliada, setAmpliada] = useState(false);
  const [corpoDaTelaCheia, setCorpoDaTelaCheia] = useState<HTMLDivElement | null>(null);
  const corpoNaTelaCheia = ampliada ? corpoDaTelaCheia : null;
  const fecharAmpliada = useCallback(() => {
    setAmpliada(false);
    setCorpoDaTelaCheia(null);
  }, []);

  // Minimizada, o corpo some do canvas e a vista desce; em tela cheia, ela segue o corpo do modal.
  const escondida = minimizada && !ampliada;
  const mostrando = useVistaNativaDoNavegador(api, orquestradorId, corpo, aberto && !arrastando && !escondida, corpoNaTelaCheia);
  const foto = useFotoDoNavegador(
    api,
    orquestradorId,
    aberto,
    mostrando,
    estado === null ? "" : `${estado.url}|${estado.carregando}|${estado.ultimaAcao ?? ""}`,
    pausado,
  );

  const fechar = useCallback(() => acoes.fecharNavegador?.(orquestradorId), [acoes, orquestradorId]);

  /** Assumir pausa o agente (os comandos dele são recusados); devolver o retoma. O estado novo chega por `aoMudar`. */
  async function trocarDeMao(): Promise<void> {
    if (api === null) {
      return;
    }
    setErro(null);
    setTrocandoDeMao(true);
    try {
      if (pausado) {
        await api.retomar(orquestradorId);
      } else {
        await api.pausar(orquestradorId);
      }
    } catch (falha) {
      setErro(
        t(pausado ? "canvasNos.navegador.devolverFalhou" : "canvasNos.navegador.assumirFalhou", { erro: mensagemDeErro(falha) }),
      );
    } finally {
      setTrocandoDeMao(false);
    }
  }

  /** Voltar, avançar e recarregar são do usuário: só com o agente pausado, e só se o app os oferece. */
  async function comandar(comando: ((id: string) => Promise<boolean>) | undefined): Promise<void> {
    if (comando === undefined) {
      return;
    }
    setErro(null);
    try {
      await comando(orquestradorId);
    } catch (falha) {
      setErro(t("canvasNos.navegador.navegarFalhou", { erro: mensagemDeErro(falha) }));
    }
  }

  const titulo = estado?.titulo ?? "";
  const url = estado?.url ?? "";
  const podeNavegar = pausado && api !== null;
  const podeVoltar = podeNavegar && estado?.podeVoltar === true && api.voltar !== undefined;
  const podeAvancar = podeNavegar && estado?.podeAvancar === true && api.avancar !== undefined;
  const podeRecarregar = podeNavegar && url !== "" && api.recarregar !== undefined;

  const controlesDaJanela = {
    objeto: t("canvasNos.objeto.navegadorDoAgente"),
    aoFechar: fechar,
    dicaDoFechar: t("canvasNos.navegador.fecharDica"),
    // Em tela cheia, sai dela antes de minimizar, como o terminal.
    aoMinimizar: () => {
      fecharAmpliada();
      acoes.minimizarOuRestaurarNavegador?.(orquestradorId);
    },
    minimizada,
    aoAmpliar: () => setAmpliada(true),
    ampliarDesabilitado: !aberto,
  };

  const corpoDoNavegador = (
    <div ref={corpo} className="corpo-do-navegador" hidden={escondida}>
      {api === null ? (
        <p className="mensagem-da-previa">{MENSAGEM_SEM_O_APP_DESKTOP}</p>
      ) : !aberto ? (
        <p className="mensagem-da-previa">{MENSAGEM_SEM_NAVEGADOR_ABERTO}</p>
      ) : foto !== null ? (
        <img className="foto-do-navegador" src={foto} alt={t("canvasNos.navegador.fotoAlt", { pagina: titulo === "" ? url : titulo })} draggable={false} />
      ) : (
        <p className="mensagem-da-previa">{estado.carregando ? t("canvasNos.navegador.carregandoPagina") : t("canvasNos.navegador.semPagina")}</p>
      )}
    </div>
  );

  const faixa = minimizada ? null : pausado ? (
    <div className="faixa-do-navegador faixa-do-navegador-voce" role="status">
      {t("canvasNos.navegador.vocePausou")}
    </div>
  ) : emUso ? (
    <div className="faixa-do-navegador faixa-do-navegador-agente" role="status">
      <span className="pulso-do-agente" aria-hidden="true" />
      {t("canvasNos.navegador.agenteNoControle")}
      {estado?.carregando === true && <span className="font-normal text-secondary">{t("canvasNos.navegador.carregandoSufixo")}</span>}
    </div>
  ) : (
    <div className="faixa-do-navegador" role="status">
      {api === null
        ? t("canvasNos.navegador.indisponivel")
        : aberto
          ? estado.carregando ? t("canvasNos.navegador.agenteEmEsperaCarregando") : t("canvasNos.navegador.agenteEmEspera")
          : t("canvasNos.navegador.aguardando")}
    </div>
  );

  return (
    <div
      className={`janela-navegador ${emUso && !pausado ? "janela-navegador-em-uso" : ""} ${pausado ? "janela-navegador-pausada" : ""} ${minimizada ? "janela-navegador-minimizada" : ""}`}
      role="group"
      aria-label={
        nomeDoOrquestrador === undefined
          ? t("canvasNos.navegador.grupoAria")
          : t("canvasNos.navegador.grupoAriaDe", { nome: nomeDoOrquestrador })
      }
    >
      <div className={`barra-do-navegador ${ALCA_DO_NAVEGADOR}`}>
        <ControlesDoNo lado="inicio" {...controlesDaJanela} />
        <IconeNavegador className="shrink-0 text-info" />
        <strong className="titulo-do-navegador truncate" title={titulo === "" ? undefined : titulo}>
          {titulo === "" ? t("canvasNos.navegador.grupoAria") : titulo}
        </strong>
        <input
          readOnly
          className="endereco-do-navegador nodrag"
          aria-label={t("canvasNos.navegador.enderecoAria")}
          placeholder={t("canvasNos.navegador.semPaginaPlaceholder")}
          spellCheck={false}
          value={url}
        />
        <BotoesDeNavegacao
          podeVoltar={podeVoltar}
          podeAvancar={podeAvancar}
          aoVoltar={() => void comandar(api?.voltar)}
          aoAvancar={() => void comandar(api?.avancar)}
        />
        <button
          type="button"
          className="botao-icone nodrag"
          title={pausado ? t("canvasNos.navegador.recarregar") : t("canvasNos.navegador.recarregarAssuma")}
          aria-label={t("canvasNos.navegador.recarregar")}
          disabled={!podeRecarregar}
          onClick={() => void comandar(api?.recarregar)}
        >
          <IconeRecarregar />
        </button>
        <button
          type="button"
          className={`btn btn-sm nodrag botao-de-assumir ${pausado ? "btn-cta" : "btn-outline"}`}
          title={
            pausado
              ? t("canvasNos.navegador.devolverTitle")
              : t("canvasNos.navegador.assumirTitle")
          }
          disabled={!aberto || trocandoDeMao}
          aria-busy={trocandoDeMao}
          onClick={() => void trocarDeMao()}
        >
          {pausado ? t("canvasNos.navegador.devolver") : t("canvasNos.navegador.assumir")}
        </button>
        <ControlesDoNo lado="fim" {...controlesDaJanela} />
      </div>

      {faixa}

      {/* Aqui a vista nativa se encaixa (com o retângulo inteiro); a foto (ou a mensagem) fica por baixo dela. */}
      {corpoNaTelaCheia !== null ? (
        <div className="corpo-do-navegador" hidden={minimizada}>
          <p className="mensagem-da-previa">{t("canvasNos.navegador.telaCheia")}</p>
        </div>
      ) : (
        corpoDoNavegador
      )}

      <div className="rodape-do-navegador" hidden={minimizada}>
        {erro !== null ? (
          <span role="alert" className="texto-da-acao text-error">
            {erro}
          </span>
        ) : (
          <>
            <span className="shrink-0">{t("canvasNos.navegador.ultimaAcao")}</span>
            <span className="texto-da-acao" title={estado?.ultimaAcao ?? undefined}>
              {estado?.ultimaAcao ?? t("canvasNos.navegador.semAcao")}
            </span>
          </>
        )}
      </div>

      {ampliada && (
        <JanelaEmTelaCheia
          titulo={titulo === "" ? t("canvasNos.navegador.grupoAria") : titulo}
          icone={<IconeNavegador className="shrink-0 text-info" />}
          aoFechar={fecharAmpliada}
          corpoRef={setCorpoDaTelaCheia}
        >
          {/* O corpo (com a vista nativa e a foto) entra aqui por portal, sem ser recriado no app. */}
          {null}
        </JanelaEmTelaCheia>
      )}
      {corpoNaTelaCheia !== null && createPortal(corpoDoNavegador, corpoNaTelaCheia)}
    </div>
  );
});
