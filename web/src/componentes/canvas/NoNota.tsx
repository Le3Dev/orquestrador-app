import { type NodeProps, NodeResizer } from "@xyflow/react";
import { memo, useEffect, useRef, useState } from "react";

import { api, ErroDaApi, mensagemDeErro } from "../../shared/api/cliente";
import type { DadosDaNota } from "../../shared/api/tipos";
import { TAMANHO_MINIMO_DA_NOTA } from "../../shared/canvas/layout";
import { ALCA_DA_NOTA, type NoNota as TipoDoNo } from "../../shared/canvas/nos";
import { useAcoesDasNotas, useErroAoCarregarNotas, useLojaDasNotas, useNota } from "../../shared/canvas/notas";
import { escreverPedidoArrastado } from "../../shared/canvas/pedidoArrastado";
import { alternarItem, linhasDaNota } from "../../shared/checklistDaNota";
import { type SituacaoDoSalvamento, useEdicaoDaNota } from "../../shared/hooks/useEdicaoDaNota";
import { rodandoNoDesktop } from "../../shared/ponteDoDesktop";
import { IconeAlerta, IconeDocumento, IconeFalha } from "../Icones";
import { ControlesDoNo } from "./ControlesDoNo";
import { JanelaEmTelaCheia } from "./JanelaEmTelaCheia";
import { t } from "../../i18n";

export const CONFIRMACAO_PARA_APAGAR = t("canvasNos.nota.confirmarApagar");
const TAMANHO_MAXIMO_DO_TITULO = 120;
const TAMANHO_MAXIMO_DO_TEXTO = 100_000;

/** A primeira linha com texto: a prévia da nota minimizada. */
function primeiraLinha(texto: string): string {
  return (
    texto
      .split("\n")
      .map((linha) => linha.trim())
      .find((linha) => linha !== "") ?? ""
  );
}


function IconeLista() {
  return (
    <svg width={13} height={13} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4 6.5l1.5 1.5 3-3M4 13.5l1.5 1.5 3-3M11 7h9M11 14h9M5 19.5h.01M11 19.5h9"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function IconeEditar() {
  return (
    <svg width={13} height={13} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17v3zM14 8l3 3"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Seis pontinhos: o desenho de "pegue aqui para arrastar". */
function IconeDeArrastar() {
  return (
    <svg width={8} height={12} viewBox="0 0 8 12" aria-hidden="true">
      {[2, 6].flatMap((x) => [2, 6, 10].map((y) => <circle key={`${x}-${y}`} cx={x} cy={y} r={1.1} fill="currentColor" />))}
    </svg>
  );
}

/**
 * Pega um trecho da nota (uma linha ou o texto todo) para soltar num terminal
 * como pedido. É um arraste do navegador, e não do React Flow: `nodrag` não
 * move a nota, e `nopan` não move o canvas — o canvas cancelaria o arraste.
 * Em branco, não arrasta.
 */
function AlcaDeArraste({ texto, notaId, rotulo, className = "" }: { texto: string; notaId: string; rotulo: string; className?: string }) {
  const temTexto = texto.trim() !== "";
  return (
    <span
      role="img"
      aria-label={rotulo}
      title={temTexto ? t("canvasNos.nota.soltar", { nome: rotulo }) : rotulo}
      className={`alca-de-arraste nodrag nopan ${className}`}
      draggable={temTexto}
      onDragStart={(evento) => {
        if (!temTexto) {
          evento.preventDefault();
          return;
        }
        escreverPedidoArrastado(evento.dataTransfer, { texto, notaId });
      }}
    >
      <IconeDeArrastar />
    </span>
  );
}

type ModoDaNota = "editar" | "lista";

/**
 * O texto da nota linha a linha: as linhas de checklist (`[ ]`, `[x]`) viram
 * caixas de marcar, e cada linha com texto pode ser arrastada até um terminal.
 */
function ListaDaNota({
  texto,
  notaId,
  aoAlternar,
}: {
  texto: string;
  notaId: string;
  aoAlternar: (indiceDaLinha: number) => void;
}) {
  if (texto.trim() === "") {
    return (
      <p className="lista-da-nota lista-da-nota-vazia nodrag nowheel nopan">{t("canvasNos.nota.vazia")}</p>
    );
  }
  return (
    <ul className="lista-da-nota custom-scrollbar nodrag nowheel nopan" aria-label={t("canvasNos.nota.linhasAria")}>
      {linhasDaNota(texto).map((linha, indice) => {
        if (linha.tipo === "vazia") {
          // A posição na lista é o índice da linha no texto: é o que o checklist reescreve.
          return <li key={indice} className="linha-da-nota linha-da-nota-vazia" aria-hidden="true" />;
        }
        return (
          <li key={indice} className="linha-da-nota">
            <AlcaDeArraste texto={linha.texto} notaId={notaId} rotulo={t("canvasNos.nota.arrastarLinha")} />
            {linha.tipo === "item" ? (
              <label className="item-da-nota">
                <input type="checkbox" checked={linha.marcado} onChange={() => aoAlternar(indice)} />
                <span className={`texto-da-linha ${linha.marcado ? "item-da-nota-marcado" : ""}`}>{linha.texto}</span>
              </label>
            ) : (
              <span className="texto-da-linha">{linha.texto}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** As alças de redimensionar. Memorizadas: o arraste não as re-renderiza a cada quadro. */
const RedimensionadorDaNota = memo(function RedimensionadorDaNota({ visivel }: { visivel: boolean }) {
  return (
    <NodeResizer
      isVisible={visivel}
      minWidth={TAMANHO_MINIMO_DA_NOTA.largura}
      minHeight={TAMANHO_MINIMO_DA_NOTA.altura}
      lineClassName="redimensionador-linha"
      handleClassName="redimensionador-alca"
    />
  );
});

/**
 * Uma nota no canvas: um bloco de notas que se arrasta pela barra de título,
 * se redimensiona pelas bordas quando selecionado, se minimiza à barra e se
 * amplia em tela cheia (o mesmo editor, num modal). Fechar apaga a nota.
 *
 * Como no terminal, aqui fica só a moldura (o React Flow re-renderiza o nó a
 * cada quadro do arraste); o conteúdo está na `JanelaDaNota`, memorizada.
 */
export const NoNota = memo(function NoNota({ data, selected }: NodeProps<TipoDoNo>) {
  return (
    <>
      <RedimensionadorDaNota visivel={selected && !data.minimizada} />
      <JanelaDaNota notaId={data.notaId} minimizada={data.minimizada} />
    </>
  );
});

interface PropsDaJanela {
  notaId: string;
  minimizada: boolean;
}

/** Espera o conteúdo da nota chegar do servidor; daí em diante, quem manda é o editor. */
const JanelaDaNota = memo(function JanelaDaNota({ notaId, minimizada }: PropsDaJanela) {
  const nota = useNota(notaId);
  const erroAoCarregar = useErroAoCarregarNotas();

  if (nota === undefined) {
    return (
      <div className={`janela-nota ${minimizada ? "janela-nota-minimizada" : ""}`}>
        <div className={`barra-da-nota ${ALCA_DA_NOTA}`}>
          <span className="titulo-da-nota text-muted">{t("canvasNos.nota.rotulo")}</span>
        </div>
        {!minimizada && (
          <p className={`mono texto-longo px-3 py-2 ${erroAoCarregar === null ? "text-muted" : "text-error"}`}>
            {erroAoCarregar === null ? (
              t("canvasNos.nota.carregando")
            ) : (
              <>
                <IconeFalha className="mr-1.5" />
                {t("canvasNos.nota.carregarFalhou", { erro: erroAoCarregar })}
              </>
            )}
          </p>
        )}
      </div>
    );
  }

  return <EditorDaNota inicial={nota} minimizada={minimizada} />;
});

function IndicadorDeSalvamento({
  situacao,
  aoTentarDeNovo,
}: {
  situacao: SituacaoDoSalvamento;
  aoTentarDeNovo: () => void;
}) {
  if (situacao !== "erro") return null;
  return (
    <button type="button" className="botao-de-texto text-error nodrag" onClick={aoTentarDeNovo}>
      {t("canvasNos.nota.erroSalvar")}
    </button>
  );
}

/** Campo do título, aberto no clique duplo. Enter confirma; Esc desiste. */
function CampoDoTitulo({ titulo, aoConcluir }: { titulo: string; aoConcluir: (novo: string | null) => void }) {
  const campo = useRef<HTMLInputElement>(null);
  const desistiu = useRef(false);

  useEffect(() => {
    // Sem rolar: o foco num elemento do canvas faria o navegador deslocá-lo.
    campo.current?.focus({ preventScroll: true });
    campo.current?.select();
  }, []);

  return (
    <input
      ref={campo}
      className="campo-do-titulo-da-nota nodrag"
      aria-label={t("canvasNos.nota.tituloAria")}
      defaultValue={titulo}
      placeholder={t("canvasNos.nota.semTitulo")}
      maxLength={TAMANHO_MAXIMO_DO_TITULO}
      onKeyDown={(evento) => {
        if (evento.key === "Enter") {
          evento.currentTarget.blur();
        } else if (evento.key === "Escape") {
          desistiu.current = true;
          evento.currentTarget.blur();
        }
      }}
      onBlur={(evento) => aoConcluir(desistiu.current ? null : evento.currentTarget.value)}
    />
  );
}

interface PropsDoEditor {
  inicial: DadosDaNota;
  minimizada: boolean;
}

/**
 * O título e o texto em edição. O texto fica no estado daqui, e não no canvas:
 * digitar re-renderiza só esta nota.
 *
 * Dois modos: "editar" (o texto puro, no campo) e "lista" (linha a linha, com
 * os itens de checklist marcáveis e cada linha arrastável até um terminal).
 */
function ConteudoDoEditor({ inicial, minimizada }: PropsDoEditor) {
  const loja = useLojaDasNotas();
  const acoes = useAcoesDasNotas();
  const notaId = inicial.id;
  const edicao = useEdicaoDaNota(inicial, loja.guardar);
  const [editandoTitulo, setEditandoTitulo] = useState(false);
  // Fica no estado da nota: sobrevive a minimizar e restaurar, mas não a recarregar a página.
  const [modo, setModo] = useState<ModoDaNota>("editar");
  const [apagando, setApagando] = useState(false);
  const [erroAoApagar, setErroAoApagar] = useState<string | null>(null);
  // Em tela cheia, o editor (o mesmo estado, o mesmo texto) sai do canvas e vai para o modal.
  const [ampliada, setAmpliada] = useState(false);
  const campo = useRef<HTMLTextAreaElement>(null);

  // Recém-criada pelo "+ notas": já dá para escrever.
  useEffect(() => {
    if (loja.consumirFoco(notaId)) {
      campo.current?.focus({ preventScroll: true });
    }
  }, [loja, notaId]);

  // Fechar a aba logo depois de digitar perderia o que ainda não foi gravado.
  // Só enquanto há gravação pendente: salva na hora e, no navegador, pede
  // confirmação. No app desktop não bloqueia (o Electron cancelaria o
  // fechamento sem perguntar nada): só salva na hora, também no pagehide.
  const gravacaoPendente = edicao.situacao !== "salvo";
  const { salvarAgora } = edicao;
  useEffect(() => {
    if (!gravacaoPendente) {
      return;
    }
    const noDesktop = rodandoNoDesktop();
    const aoSair = (evento: BeforeUnloadEvent) => {
      salvarAgora();
      if (!noDesktop) {
        evento.preventDefault();
        // Navegadores antigos só perguntam com o returnValue preenchido.
        evento.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", aoSair);
    if (noDesktop) {
      window.addEventListener("pagehide", salvarAgora);
    }
    return () => {
      window.removeEventListener("beforeunload", aoSair);
      window.removeEventListener("pagehide", salvarAgora);
    };
  }, [gravacaoPendente, salvarAgora]);

  // Na tela cheia, já dá para escrever: o foco vai ao campo depois de o modal focar a si mesmo.
  useEffect(() => {
    if (!ampliada) {
      return;
    }
    const quadro = requestAnimationFrame(() => campo.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(quadro);
  }, [ampliada]);

  /** Marcar ou desmarcar um item reescreve o texto e salva na hora, como ao perder o foco. */
  function alternarItemDaLista(indiceDaLinha: number): void {
    const novo = alternarItem(edicao.texto, indiceDaLinha);
    if (novo !== edicao.texto) {
      edicao.mudarTexto(novo);
      edicao.salvarAgora();
    }
  }

  function concluirTitulo(novo: string | null): void {
    if (novo !== null) {
      edicao.renomear(novo);
    }
    setEditandoTitulo(false);
  }

  /** O fechar da nota: apaga. Só pergunta antes quando há texto a perder, como o rascunho. */
  async function apagar(): Promise<void> {
    if (apagando) {
      return;
    }
    if (edicao.texto.trim() !== "" && !window.confirm(CONFIRMACAO_PARA_APAGAR)) {
      return;
    }
    setErroAoApagar(null);
    setApagando(true);
    try {
      await api.removerNota(notaId);
    } catch (falha) {
      // Já apagada (em outra aba, por exemplo): basta tirá-la do canvas.
      if (!(falha instanceof ErroDaApi && falha.status === 404)) {
        setErroAoApagar(t("canvasNos.nota.apagarFalhou", { erro: mensagemDeErro(falha) }));
        setApagando(false);
        return;
      }
    }
    edicao.descartarPendencias();
    acoes.notaApagada(notaId);
  }

  const problema = edicao.situacao === "erro" ? t("canvasNos.nota.salvarFalhou", { erro: edicao.erro ?? "" }) : erroAoApagar;

  // A nota não tem um "fechar" que a tire do canvas sem apagar: o fechar é o apagar (a lixeira saiu da barra).
  const controlesDaJanela = {
    objeto: t("canvasNos.objeto.nota"),
    aoFechar: () => void apagar(),
    dicaDoFechar: t("canvasNos.nota.fecharDica"),
    aoMinimizar: () => {
      setAmpliada(false);
      acoes.minimizarOuRestaurar(notaId);
    },
    minimizada,
    aoAmpliar: () => setAmpliada(!ampliada),
    ampliada,
  };

  const botaoDoModo = (
    <button
      type="button"
      className="botao-icone nodrag"
      title={modo === "editar" ? t("canvasNos.nota.listaTitle") : t("canvasNos.nota.editarTexto")}
      aria-label={modo === "editar" ? t("canvasNos.nota.verComoLista") : t("canvasNos.nota.editarTexto")}
      onClick={() => setModo(modo === "editar" ? "lista" : "editar")}
    >
      {modo === "editar" ? <IconeLista /> : <IconeEditar />}
    </button>
  );

  const corpoDaNota = (
    <>
      {modo === "editar" ? (
        <textarea
          ref={campo}
          className="texto-da-nota custom-scrollbar nodrag nowheel nopan"
          aria-label={t("canvasNos.nota.textoAria")}
          placeholder={t("canvasNos.nota.escrevaAqui")}
          value={edicao.texto}
          maxLength={TAMANHO_MAXIMO_DO_TEXTO}
          onChange={(evento) => edicao.mudarTexto(evento.target.value)}
          onBlur={edicao.salvarAgora}
        />
      ) : (
        <ListaDaNota texto={edicao.texto} notaId={notaId} aoAlternar={alternarItemDaLista} />
      )}
      {(edicao.situacao === "erro" || erroAoApagar !== null) && (
        <div className="rodape-da-nota">
          <IndicadorDeSalvamento situacao={edicao.situacao} aoTentarDeNovo={edicao.salvarAgora} />
          {edicao.situacao === "erro" && edicao.erro !== null && <span className="text-error">{edicao.erro}</span>}
          {erroAoApagar !== null && <span className="text-error">{erroAoApagar}</span>}
        </div>
      )}
    </>
  );

  return (
    <div className={`janela-nota ${minimizada ? "janela-nota-minimizada" : ""}`}>
      <div className={`barra-da-nota ${ALCA_DA_NOTA}`}>
        <ControlesDoNo lado="inicio" {...controlesDaJanela} />
        {editandoTitulo ? (
          <CampoDoTitulo titulo={edicao.titulo} aoConcluir={concluirTitulo} />
        ) : (
          <strong
            className="titulo-da-nota"
            title={t("canvasNos.nota.renomearTitle")}
            onDoubleClick={() => setEditandoTitulo(true)}
          >
            {edicao.titulo || t("canvasNos.nota.semTitulo")}
          </strong>
        )}
        {minimizada ? (
          <span className="previa-da-nota" data-testid="previa-da-nota">
            {primeiraLinha(edicao.texto)}
          </span>
        ) : (
          <>
            <span className="flex-1" />
            <AlcaDeArraste
              texto={edicao.texto}
              notaId={notaId}
              rotulo={t("canvasNos.nota.arrastarNota")}
              className="alca-de-arraste-da-nota"
            />
            {!ampliada && botaoDoModo}
          </>
        )}
        {/* Minimizada, o rodapé some: o problema aparece aqui, e clicar restaura a nota para resolvê-lo. */}
        {minimizada && problema !== null && (
          <button
            type="button"
            className="botao-icone nodrag text-error"
            title={t("canvasNos.nota.problemaTitle", { problema })}
            aria-label={t("canvasNos.nota.problemaAria")}
            onClick={() => acoes.minimizarOuRestaurar(notaId)}
          >
            <IconeAlerta tamanho={16} />
          </button>
        )}
        <ControlesDoNo lado="fim" {...controlesDaJanela} />
      </div>

      {!minimizada &&
        (ampliada ? <p className="grid flex-1 place-items-center mono text-muted">{t("canvasNos.nota.telaCheia")}</p> : corpoDaNota)}

      {ampliada && (
        <JanelaEmTelaCheia
          titulo={edicao.titulo || t("canvasNos.nota.semTitulo")}
          icone={<IconeDocumento tamanho={14} className="shrink-0 text-warning" />}
          acoes={botaoDoModo}
          aoFechar={() => setAmpliada(false)}
        >
          <div className="nota-em-tela-cheia">{corpoDaNota}</div>
        </JanelaEmTelaCheia>
      )}
    </div>
  );
}

/**
 * `inicial` só vale na montagem: depois, a tela mostra a edição, e a versão
 * salva que volta do servidor (a cada salvamento) não precisa re-renderizar.
 */
const EditorDaNota = memo(
  ConteudoDoEditor,
  (antes, depois) => antes.inicial.id === depois.inicial.id && antes.minimizada === depois.minimizada,
);
