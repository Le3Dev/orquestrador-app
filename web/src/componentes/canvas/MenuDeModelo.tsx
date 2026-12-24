import { type KeyboardEvent, type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { t } from "../../i18n";
import type { EsforcoDeRaciocinio, Motor } from "../../shared/api/tipos";
import { aceitaEsforco, esforcoQueValeNoMotor, esforcosDoMotor } from "../../shared/esforcoDosMotores";
import {
  aceitaModelosClaude, comoModeloClaude, MODELO_PADRAO_DO_CLI, MODELOS_DO_CHAT, modelosDoCli, nomeDoModeloDoMotor,
  PADRAO_DO_ID_DE_MODELO, ROTULO_DO_MODELO_PADRAO_DO_CLI, rotuloDoEsforco,
} from "../../shared/modelos";
import { IconeMarcado } from "../Icones";

interface Props {
  id?: string;
  /** Nome acessível do botão, que diz de quem é o ajuste. Ex.: "Modelo do orquestrador". */
  rotulo: string;
  motor: Motor;
  modelo: string;
  esforco: EsforcoDeRaciocinio;
  /** Oferece "ultracode" no esforço (só o orquestrador: o servidor recusa nos subagentes). */
  comUltracode?: boolean;
  aoEscolherModelo: (modelo: string) => void;
  aoEscolherEsforco: (esforco: EsforcoDeRaciocinio) => void;
  /**
   * Aberto por fora, sem o botão-resumo (o /model e o /effort do prompt): a vista em que abre, ou `null` fechado.
   * Ausente, o menu é o de sempre, com o botão.
   */
  abertoPorFora?: Exclude<Vista, "id"> | null;
  /** Aberto por fora: onde o menu se posiciona e para onde o foco volta. */
  ancora?: RefObject<HTMLElement | null>;
  /** Aberto por fora: o menu fechou (Esc, clique fora ou uma escolha). */
  aoFecharPorFora?: () => void;
}

type Vista = "raiz" | "esforco" | "id";

const MARGEM = 8;
const LARGURA_DA_FOLHA = 520;

function ehFolha(): boolean {
  return (
    window.innerWidth < LARGURA_DA_FOLHA ||
    (typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches)
  );
}

/**
 * Modelo e esforço de um ajuste da configuração, num botão-resumo que abre um
 * menu como o do Chat rápido. É controlado: só chama os callbacks. O menu vive
 * num portal no body (o canvas tem transformações e corta o que vaza).
 */
export function MenuDeModelo(props: Props) {
  const { id, rotulo, motor, comUltracode = false, aoEscolherModelo, aoEscolherEsforco, abertoPorFora, ancora, aoFecharPorFora } = props;
  const porFora = abertoPorFora !== undefined;
  const claude = aceitaModelosClaude(motor);
  const modelo = claude ? comoModeloClaude(props.modelo, comUltracode ? "opus" : "sonnet") : props.modelo;
  const esforco = esforcoQueValeNoMotor(motor, props.esforco);
  const comEsforco = aceitaEsforco(motor);
  const opcoes = [{ modelo: MODELO_PADRAO_DO_CLI, nome: ROTULO_DO_MODELO_PADRAO_DO_CLI }, ...modelosDoCli(motor)];
  const personalizado = !opcoes.some((item) => item.modelo === modelo);
  const [aberto, setAberto] = useState(false);
  const [vista, setVista] = useState<Vista>("raiz");
  const [folha, setFolha] = useState(false);
  const [posicao, setPosicao] = useState<{ top: number; left: number } | null>(null);
  const raiz = useRef<HTMLDivElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const lista = useRef<HTMLDivElement>(null);
  const idDoMenu = useId();
  const nome = nomeDoModeloDoMotor(motor, modelo) || t("canvasConfiguracoes.menuDeModelo.outroModelo");
  const nomeDoEsforco = rotuloDoEsforco(esforco);
  const esforcos = esforcosDoMotor(motor, comUltracode ? "orquestrador" : "subagentes");
  const invalido = !claude && !PADRAO_DO_ID_DE_MODELO.test(modelo);

  function abrir(): void {
    setFolha(ehFolha());
    setVista("raiz");
    setPosicao(null);
    setAberto(true);
  }

  // Aberto por fora: a âncora e o aviso de fechar vão por ref, para o `fechar` só usar refs e setters estáveis.
  const deFora = useRef({ ancora, aoFecharPorFora });
  deFora.current = { ancora, aoFecharPorFora };

  function fechar(devolverFoco = true): void {
    setAberto(false);
    setVista("raiz");
    if (devolverFoco) {
      (botao.current ?? deFora.current.ancora?.current)?.focus();
    }
    deFora.current.aoFecharPorFora?.();
  }

  // Aberto por fora: abre na vista pedida (o fechar avisa quem abriu, que volta a `null`).
  useEffect(() => {
    if (abertoPorFora === undefined || abertoPorFora === null) {
      return;
    }
    setFolha(ehFolha());
    setVista(abertoPorFora);
    setPosicao(null);
    setAberto(true);
  }, [abertoPorFora]);

  // Abre para baixo; se não couber, para cima; limita à largura da janela.
  useLayoutEffect(() => {
    const elemento = lista.current;
    const referencia = botao.current ?? ancora?.current ?? null;
    if (!aberto || folha || elemento === null || referencia === null) {
      return;
    }
    const alvo = referencia.getBoundingClientRect();
    const altura = elemento.offsetHeight;
    const largura = elemento.offsetWidth;
    const embaixo = alvo.bottom + 4;
    const cabeEmbaixo = embaixo + altura <= window.innerHeight - MARGEM;
    const top = cabeEmbaixo ? embaixo : Math.max(MARGEM, alvo.top - 4 - altura);
    const left = Math.max(MARGEM, Math.min(alvo.left, window.innerWidth - largura - MARGEM));
    setPosicao((atual) => (atual?.top === top && atual.left === left ? atual : { top, left }));
  }, [aberto, folha, vista, ancora]);

  // Foco no item escolhido (ou no primeiro) ao abrir e ao trocar de vista.
  useEffect(() => {
    if (!aberto) {
      return;
    }
    if (vista === "id") {
      const campo = lista.current?.querySelector("input");
      campo?.focus();
      campo?.select();
      return;
    }
    const itens = lista.current?.querySelectorAll<HTMLButtonElement>("button") ?? [];
    const marcado = [...itens].find((item) => item.getAttribute("aria-checked") === "true");
    (marcado ?? (vista === "esforco" ? itens[1] : itens[0]))?.focus();
  }, [aberto, vista]);

  // Esc, clique fora, rolagem e redimensionamento fecham.
  useEffect(() => {
    if (!aberto) {
      return;
    }
    const aoTeclar = (evento: globalThis.KeyboardEvent) => {
      if (evento.key === "Escape") {
        evento.preventDefault();
        evento.stopPropagation();
        fechar();
      }
    };
    const aoApertar = (evento: PointerEvent) => {
      const alvo = evento.target as Node | null;
      if (!raiz.current?.contains(alvo) && !lista.current?.contains(alvo)) {
        fechar(false);
      }
    };
    const aoRolar = (evento: Event) => {
      if (!lista.current?.contains(evento.target as Node | null)) {
        fechar(false);
      }
    };
    const aoRedimensionar = () => fechar(false);
    document.addEventListener("keydown", aoTeclar, true);
    document.addEventListener("pointerdown", aoApertar);
    window.addEventListener("scroll", aoRolar, true);
    window.addEventListener("resize", aoRedimensionar);
    return () => {
      document.removeEventListener("keydown", aoTeclar, true);
      document.removeEventListener("pointerdown", aoApertar);
      window.removeEventListener("scroll", aoRolar, true);
      window.removeEventListener("resize", aoRedimensionar);
    };
    // `fechar` só usa refs e setters estáveis.
  }, [aberto]);

  function aoTeclarNaLista(evento: KeyboardEvent<HTMLDivElement>): void {
    if (vista === "id" || (evento.key !== "ArrowDown" && evento.key !== "ArrowUp")) {
      return;
    }
    evento.preventDefault();
    const itens = [...evento.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
    const atual = itens.indexOf(document.activeElement as HTMLButtonElement);
    const passo = evento.key === "ArrowDown" ? 1 : -1;
    itens[(atual + passo + itens.length) % itens.length]?.focus();
  }

  const estilo = folha || posicao === null ? undefined : { top: posicao.top, left: posicao.left };
  // Antes de medir, o menu fica invisível (mas medido) para não piscar fora do lugar.
  const estiloFinal = folha ? undefined : { position: "fixed" as const, visibility: posicao === null ? ("hidden" as const) : undefined, ...estilo };

  return (
    <div ref={raiz} className="menu-de-modelo">
      {!porFora && <button
        ref={botao}
        id={id}
        type="button"
        className="menu-de-modelo-botao"
        aria-haspopup="menu"
        aria-expanded={aberto}
        aria-controls={aberto ? idDoMenu : undefined}
        aria-invalid={invalido || undefined}
        title={nome}
        aria-label={rotulo + ": " + nome + (comEsforco ? ", " + t("canvasConfiguracoes.menuDeModelo.esforcoMin") + " " + nomeDoEsforco.toLowerCase() : "")}
        onClick={() => (aberto ? fechar() : abrir())}
      >
        <span className="menu-de-modelo-nome">{nome}</span>
        {comEsforco && <span className={`menu-de-modelo-detalhe ${esforco !== "padrao" ? "menu-de-modelo-detalhe-personalizado" : ""}`}>
          · {t("canvasConfiguracoes.menuDeModelo.esforcoMin")} {nomeDoEsforco.toLowerCase()}
        </span>}
        <svg
          className="menu-de-modelo-seta"
          aria-hidden="true"
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>}

      {aberto &&
        createPortal(
          <div
            ref={lista}
            id={idDoMenu}
            role={vista === "id" ? "dialog" : "menu"}
            aria-label={vista === "esforco" ? t("canvasConfiguracoes.menuDeModelo.esforco") : rotulo}
            className={`menu-de-modelo-lista nodrag nowheel ${folha ? "menu-de-modelo-folha" : ""}`}
            style={estiloFinal}
            onKeyDown={aoTeclarNaLista}
          >
            {vista === "id" ? (
              <div className="flex flex-col gap-2 p-2">
                <label htmlFor={idDoMenu + "-id"} className="menu-de-modelo-titulo">{t("canvasConfiguracoes.menuDeModelo.idDo", { rotulo: rotulo.toLowerCase() })}</label>
                <input
                  id={idDoMenu + "-id"}
                  className="input campo-escuro campo-do-id-do-modelo mono"
                  aria-invalid={invalido}
                  aria-describedby={idDoMenu + "-ajuda"}
                  value={modelo}
                  maxLength={64}
                  placeholder={t("canvasConfiguracoes.menuDeModelo.exemplo")}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(evento) => aoEscolherModelo(evento.target.value.trim())}
                  onKeyDown={(evento) => {
                    if (evento.key === "Enter") {
                      evento.preventDefault();
                      evento.stopPropagation();
                      if (!invalido) fechar();
                    }
                  }}
                />
                <span className="hint" id={idDoMenu + "-ajuda"}>{t("canvasConfiguracoes.menuDeModelo.ajudaId")}</span>
                <button type="button" className="menu-de-modelo-item" onClick={() => setVista("raiz")}>{t("canvasConfiguracoes.menuDeModelo.voltar")}</button>
              </div>
            ) : vista === "raiz" ? (
              <>
                {claude ? MODELOS_DO_CHAT.map((item) => {
                  const escolhido = item.modelo === modelo;
                  return (
                    <button
                      key={item.modelo}
                      type="button"
                      role="menuitemradio"
                      aria-checked={escolhido}
                      className="menu-de-modelo-item"
                      onClick={() => {
                        aoEscolherModelo(item.modelo);
                        fechar();
                      }}
                    >
                      <span className="menu-de-modelo-texto">
                        <span className="menu-de-modelo-titulo">
                          {item.nome} {item.versao}
                        </span>
                        <span className="menu-de-modelo-descricao">{item.descricao}</span>
                      </span>
                      <span aria-hidden="true" className="menu-de-modelo-marca">
                        {escolhido && <IconeMarcado tamanho={13} />}
                      </span>
                    </button>
                  );
                }) : (
                  <>
                    {opcoes.map((item) => (
                      <button key={item.modelo} type="button" role="menuitemradio" aria-checked={modelo === item.modelo}
                        className="menu-de-modelo-item" onClick={() => {
                          aoEscolherModelo(item.modelo);
                          fechar();
                        }}>
                        <span className="menu-de-modelo-titulo">{item.nome}</span>
                        <span aria-hidden="true" className="menu-de-modelo-marca">{modelo === item.modelo && <IconeMarcado tamanho={13} />}</span>
                      </button>
                    ))}
                    <button type="button" role="menuitemradio" aria-checked={personalizado} aria-haspopup="dialog"
                      className="menu-de-modelo-item" onClick={() => {
                        if (!personalizado) aoEscolherModelo("");
                        setVista("id");
                      }}>
                      <span className="menu-de-modelo-texto">
                        <span className="menu-de-modelo-titulo">{t("canvasConfiguracoes.menuDeModelo.outroModelo")}</span>
                        {personalizado && <span className="menu-de-modelo-descricao mono break-all">{modelo}</span>}
                      </span>
                      <span aria-hidden="true" className="menu-de-modelo-marca">{personalizado && <IconeMarcado tamanho={13} />}</span>
                    </button>
                  </>
                )}
                {comEsforco && (
                  <>
                    <hr className="menu-de-modelo-separador" />
                    <button
                      type="button"
                      role="menuitem"
                      aria-haspopup="menu"
                      className="menu-de-modelo-item"
                      onClick={() => setVista("esforco")}
                    >
                      <span className="menu-de-modelo-titulo">{t("canvasConfiguracoes.menuDeModelo.esforco")}</span>
                      <span className="menu-de-modelo-valor">
                        {nomeDoEsforco} <span aria-hidden="true">›</span>
                      </span>
                    </button>
                  </>
                )}
              </>
            ) : (
              <>
                <div className="menu-de-modelo-cabecalho">
                  <button type="button" className="menu-de-modelo-voltar" aria-label={t("canvasConfiguracoes.menuDeModelo.voltar")} onClick={() => setVista("raiz")}>
                    <span aria-hidden="true">‹</span>
                  </button>
                  <span className="menu-de-modelo-titulo">{t("canvasConfiguracoes.menuDeModelo.esforco")}</span>
                </div>
                {esforcos.map((nivel) => {
                  const escolhido = nivel === esforco;
                  return (
                    <button
                      key={nivel}
                      type="button"
                      role="menuitemradio"
                      aria-checked={escolhido}
                      className="menu-de-modelo-item"
                      onClick={() => {
                        aoEscolherEsforco(nivel);
                        // Aberto pelo /effort, a escolha encerra; no botão, volta à raiz.
                        if (porFora) fechar();
                        else setVista("raiz");
                      }}
                    >
                      <span className="menu-de-modelo-titulo">{!claude && nivel === "padrao" ? t("canvasConfiguracoes.menuDeModelo.padraoDoCli") : rotuloDoEsforco(nivel)}</span>
                      <span aria-hidden="true" className="menu-de-modelo-marca">
                        {escolhido && <IconeMarcado tamanho={13} />}
                      </span>
                    </button>
                  );
                })}
              </>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
